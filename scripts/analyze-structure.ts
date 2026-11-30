#!/usr/bin/env tsx
/**
 * Batch-generate sentence structure（短语/成分）for sentences where sentence_structure IS NULL or empty.
 * Run: npx tsx scripts/analyze-structure.ts [课程标题LIKE子串] [--limit=N] [--dry]
 *
 * Idempotent: skips sentences that already have structure.
 * Concurrency=10, same pace as analyze-words.
 *
 * start/end 必须与 src/lib/dictation-tokens.ts 的 dictationTokens() 对齐 ——
 * structured-answer.ts 的「聚焦第 N 格 → 高亮所属成分」直接用这对下标，
 * 错一个词高亮就错位，所以写入前逐项校验：tokens[start..end] 归一后必须
 * 与组件 text 一致，不一致直接丢弃该成分（宁可缺数据，不可高亮错词）。
 */

import { config } from "dotenv"
import { join, dirname } from "path"
import { fileURLToPath } from "url"
import { drizzle } from "drizzle-orm/mysql2"
import mysql from "mysql2/promise"
import { isNull, eq, or, sql, like, and, inArray, desc } from "drizzle-orm"

const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)

config({ path: join(__dirname, "..", ".env.local") })

import { sentences, lessons, courses } from "../src/lib/db/schema"
import { chat, isProviderDown, activeProvider } from "./llm-provider"
import { dictationTokens } from "../src/lib/dictation-tokens"

const pool = mysql.createPool(process.env.DATABASE_URL!)
const db = drizzle(pool, { schema: { sentences }, mode: "default" })

type Component = {
  start: number
  end: number
  role: string
  text: string
  type: string
  explanation: string
}

/** role(中文) ↔ type(英文) 对照。role 直接进 UI 标签，type 只进 CSS 类名。 */
const ROLE_TYPE: Array<{ role: string; type: string }> = [
  { role: "主语", type: "subject" },
  { role: "谓语", type: "predicate" },
  { role: "宾语", type: "object" },
  { role: "表语", type: "predicative" },
  { role: "定语", type: "attribute" },
  { role: "状语", type: "adverbial" },
  { role: "补语", type: "complement" },
  { role: "宾语补足语", type: "object_complement" },
  { role: "同位语", type: "appositive" },
  { role: "插入语", type: "parenthesis" },
  { role: "形式主语", type: "formal_subject" },
]
const ROLE_SET = new Map(ROLE_TYPE.map((r) => [r.role, r.type]))
const TYPE_SET = new Map(ROLE_TYPE.map((r) => [r.type, r.role]))

const SYSTEM_PROMPT = `你是英语语法专家。请把英文句子按成分切分，返回 JSON 数组，每项格式：
{"start":起词下标,"end":止词下标,"role":"中文成分名","type":"英文类型","text":"成分原文","explanation":"中文解释"}

start/end 是给定分词表中的下标（含两端）。
role 只能用：主语 / 谓语 / 宾语 / 表语 / 定语 / 状语 / 补语 / 宾语补足语 / 同位语 / 插入语 / 形式主语
type 是 role 对应的英文小写（subject/predicate/object/predicative/attribute/adverbial/complement/object_complement/appositive/parenthesis/formal_subject）。
text 写成分原文（以原句大小写为准，可带上紧邻标点）。
explanation 用一两句中文解释该成分的结构和作用（如「这是一个名词短语，'Daddy's' 是名词所有格作定语，修饰 'number'，整个短语作宾语」）。

规则：
- 短句通常 2-4 个成分，长句可更多；助动词、虚词可以不归入任何成分（允许缺口）。
- 同一成分跨多个连续词时合并为一个对象，不要逐词拆。
- 谓语必须是限定动词（含助动词+实义动词整体），不定式短语按其句法功能归成分。
- 只输出 JSON 数组，不要任何解释或 markdown。`

function extractJsonArray(raw: string): string {
  const block = raw.match(/```(?:json)?\s*([\s\S]*?)```/)
  if (block) return block[1].trim()
  const start = raw.indexOf("[")
  const end = raw.lastIndexOf("]")
  if (start !== -1 && end > start) return raw.slice(start, end + 1)
  return raw
}

/**
 * 归一比较：小写、只留字母数字与撇号 —— 与 dictationTokens 的口径对齐。
 *
 * ⚠️ 必须先把弯撇号折成直撇号再抹字符：`dictationTokens` 走 `normalizeQuotes`，
 * 它把 `’`(U+2019) 折成 `'` 并保留；而 `[^a-z0-9']` 会把 `’` **直接删掉**。
 * 模型照原句回写 `Don’t` 时，旧实现得到 `dont`，期望侧是 `don't`，比较必然不等，
 * 整句成分全部被丢弃 → 该句计为失败且保持 NULL。
 * 线上实测（2026-10-30）：含弯撇号的 4,680 句失败率 0.66%，直撇号 417,334 句仅 0.0026%，
 * 250 倍差距全部来自这一处口径不一致。
 */
function norm(s: string): string {
  return s
    .toLowerCase()
    .replace(/[\u2018\u2019\u201B\u2032]/g, "'")
    .replace(/[^a-z0-9']/g, "")
}

/** 校验并修复一个句子的一批成分；返回通过校验的部分。 */
function validateComponents(raw: string, english: string): Component[] {
  const tokens = dictationTokens(english)
  let list: Array<Record<string, unknown>>
  try {
    list = JSON.parse(extractJsonArray(raw)) as Array<Record<string, unknown>>
  } catch {
    throw new Error("JSON 解析失败")
  }
  if (!Array.isArray(list)) throw new Error("返回不是数组")

  const out: Component[] = []
  for (const item of list) {
    const start = Number(item.start)
    const end = Number(item.end)
    if (!Number.isInteger(start) || !Number.isInteger(end)) continue
    if (start < 0 || end < start || end >= tokens.length) continue
    // role/type 必须落在封闭词表里（只认 role；type 仅用于 CSS 类名，由 role 反查保证一致）
    const roleRaw = String(item.role ?? "").trim()
    const typeRaw = String(item.type ?? "").trim().toLowerCase()
    let role = roleRaw
    if (!ROLE_SET.has(role)) {
      const byType = TYPE_SET.get(typeRaw)
      if (!byType) continue
      role = byType
    }
    const type = ROLE_SET.get(role)!
    // 文本校验：text 归一后必须等于 tokens[start..end] 归一后拼接
    const text = String(item.text ?? "").trim()
    const expected = tokens.slice(start, end + 1).join(" ")
    if (norm(text) !== norm(expected)) continue
    const explanation = String(item.explanation ?? "").trim()
    out.push({ start, end, role, text, type, explanation })
  }
  // 按 start 排序 + 去重 + 剔除互相重叠的（保留先出现的）
  out.sort((a, b) => a.start - b.start || a.end - b.end)
  const dedup: Component[] = []
  for (const c of out) {
    if (dedup.some((d) => c.start <= d.end && d.start <= c.end)) continue
    dedup.push(c)
  }
  return dedup
}

async function analyzeStructure(english: string, chinese: string): Promise<Component[]> {
  const tokens = dictationTokens(english)
  const numbered = tokens.map((t, i) => `${i}:${t}`).join(" ")
  const raw = await chat(
    [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: `句子：${english}\n中文：${chinese}\n分词表：${numbered}` },
    ],
    { temperature: 0.2 }
  )
  return validateComponents(raw, english)
}

async function runWithConcurrency<T>(
  items: T[],
  concurrency: number,
  fn: (item: T, index: number) => Promise<void>
): Promise<void> {
  let index = 0
  async function worker(): Promise<void> {
    while (index < items.length) {
      const i = index++
      await fn(items[i], i)
    }
  }
  await Promise.all(Array.from({ length: concurrency }, () => worker()))
}

async function main(): Promise<void> {
  // 外层 worker 池：实际并发还会被 llm-provider 的 Limiter 再夹一层（CUSTOM_LLM_CONCURRENCY），
  // 大跑提速时两者要一起调大才生效。
  const CONCURRENCY = Number(process.env.STRUCTURE_CONCURRENCY ?? 10)
  const args = process.argv.slice(2)
  const dry = args.includes("--dry")
  const limitArg = args.find((a) => a.startsWith("--limit="))
  const limit = limitArg ? Number(limitArg.split("=")[1]) : null
  const scope = args.find((a) => !a.startsWith("--"))?.trim() || null
  const topArg = args.find((a) => a.startsWith("--top="))
  const topN = topArg ? Number(topArg.split("=")[1]) : 0
  /**
   * --include-unpublished：把 is_published = 0 的课也纳入范围。
   *
   * 默认不带这个开关，因为给「用户根本看不到的课」烧模型钱是浪费。
   * 但上线前有一批课必须**先补完再上架**：2026 版课本同步课（389 门、24 万句）
   * 是整批 is_published = 0 待审的，按默认口径一句都跑不到。
   * 用 `--include-unpublished "2026版课本同步"` 精确圈定这批即可。
   */
  const includeUnpublished = args.includes("--include-unpublished")

  // 待补 = sentence_structure IS NULL **或空数组**（与 analyze-words 同口径：
  // 空数组同样是批量导入的遗留）。
  //
  // ⚠️ 必须带软删除过滤：线上 `sentences` 里有 4 万条 `deleted_at` 非空的句子
  // （`sentence_structure` 同样为空），不加过滤等于白花这 4 万次模型调用。
  const pendingWhere = or(
    isNull(sentences.sentenceStructure),
    sql`JSON_LENGTH(${sentences.sentenceStructure}) = 0`
  )
  // --top=N：按 learner_count 取热度前 N 门已发布课程，只跑这些课里的句子。
  // 文档的「Top 50 / Top 100」成本分档就是这条口径（课程标题 LIKE 表达不了）。
  let topCourseIds: string[] | null = null
  if (topN > 0) {
    const rows = await db
      .select({ id: courses.id })
      .from(courses)
      .where(
        and(
          isNull(courses.deletedAt),
          includeUnpublished ? undefined : eq(courses.isPublished, 1)
        )
      )
      .orderBy(desc(courses.learnerCount), courses.id)
      .limit(topN)
    topCourseIds = rows.map((r) => r.id)
  }

  const pendingQuery = db
    .select({ id: sentences.id, english: sentences.english, chinese: sentences.chinese })
    .from(sentences)
  /**
   * 待补句子**只在「已发布课程」范围内捞取**（is_published = 1）。
   *
   * 为什么必须过滤：下架课用户根本看不到，给它们生成结构是纯烧钱的死数据。
   * 线上实测（2026-10-29）全库待补 279,733 句里，下架课占 **114,309 句（41%）** ——
   * 也就是说「全库」模式有一小半开销花在没人能看见的句子上。
   *
   * 代价是三种范围（全库 / 标题子串 / --top=N）现在都必须 join 到 courses，
   * 不能再走「全库就不 join」的快捷分支 —— 省掉两次 join 换来 41% 的浪费不值得。
   */
  const pendingBase = pendingQuery
    .innerJoin(lessons, eq(sentences.lessonId, lessons.id))
    .innerJoin(courses, eq(lessons.courseId, courses.id))
    .where(
      and(
        pendingWhere,
        isNull(sentences.deletedAt),
        isNull(lessons.deletedAt),
        isNull(courses.deletedAt),
        includeUnpublished ? undefined : eq(courses.isPublished, 1),
        scope ? like(courses.title, `%${scope}%`) : undefined,
        topCourseIds ? inArray(courses.id, topCourseIds) : undefined
      )
    )
  let pending = await pendingBase

  // 没有可分词（空串 / 纯标点）的句子生成不出成分：**过滤掉而不是写空数组**。
  // 写空数组会被「IS NULL 或空数组」这条待补口径反复捞回来，永远跑不完；
  // 直接跳过则每次运行都只是多算一次分词（零成本）。
  const beforeFilter = pending.length
  pending = pending.filter((s) => dictationTokens(s.english ?? "").length > 0)
  const tokenless = beforeFilter - pending.length

  /**
   * 再滤掉**根本不是句子**的行：词表、中英对照、选择题选项。
   *
   * 课本同步课的 PDF 抽取会把单词表整行当句子导进来，例如
   *   `run 奔跑 find 找到 strong 强壮的 try 尝试`（中英逐词对照）
   *   `A. jump B. swim C. fly a kite D. dance`（选择题选项）
   * 模型照样会给它们编出「主语/谓语/宾语」，但那是纯粹的幻觉 —— 写进库里
   * 会污染「点词看成分」的高亮，而且清理比不写更贵。
   *
   * 判据刻意只认这两种**强特征**，并已用生产数据校准过误伤率：
   *   · 含 CJK —— 中英混排，真句子不会有中文（老课已标注样本里占 0.18%）
   *   · 一行里出现两个以上 A./B. 式标号 —— 选项行（老课已标注样本里占 0.04%）
   * 反面教训：一开始想用「必须以句末标点结尾」，结果老课里 37% 已正常标注的
   * 句子（`I have a ruler`、`Hello, I'm Wu Binbin`）都被判死 ——
   * 教材语料天然缺标点，这条判据不可用。
   */
  const CJK_RE = /[\u4e00-\u9fff]/
  const OPTIONS_RE = /(^|\s)[A-Da-d][.、)）]\s*\S+\s+[A-Da-d][.、)）]/
  const beforeJunk = pending.length
  pending = pending.filter((s) => {
    const e = s.english ?? ""
    return !CJK_RE.test(e) && !OPTIONS_RE.test(e)
  })
  const junk = beforeJunk - pending.length

  /**
   * 按英文原文去重，同一句只调一次模型。
   *
   * 课本同步课的语料里重复率很高（2026 这批实测：23.96 万句里去重后 19.75 万，
   * 重复 17.6% —— 因为不同版本教材共用同一批例句，同一课的不同课时也会撞）。
   * 句子成分是**纯文本的确定性标注**，与它在哪门课里无关：
   * 同一句英文无论出现在哪本书，切分结果都应该一模一样。
   * 所以算一次、回填到所有同文句子，既省钱又不产生不一致。
   *
   * 组内第一个 id 作为「代表」参与调度，实际写库时把成分刷给整组。
   */
  const groups = new Map<string, { ids: string[]; chinese: string }>()
  for (const s of pending) {
    const key = s.english ?? ""
    const g = groups.get(key)
    if (g) g.ids.push(s.id)
    else groups.set(key, { ids: [s.id], chinese: s.chinese ?? "" })
  }
  const dupSaved = pending.length - groups.size
  const reps = [...groups.entries()].map(([english, g]) => ({ english, ids: g.ids, chinese: g.chinese }))

  if (limit && reps.length > limit) reps.splice(limit)

  console.log(`\n📖 Analyze Structure Script${dry ? " (DRY)" : ""}`)
  console.log(`   Scope: ${scope ? `标题含「${scope}」` : topN > 0 ? `Top ${topN} 课（按 learner_count，共 ${topCourseIds?.length ?? 0} 门）` : "全库"}${includeUnpublished ? "（含未发布课程）" : "（仅已发布课程）"}`)
  console.log(`   Pending (no structure): ${pending.length}` + (tokenless > 0 ? `（另跳过 ${tokenless} 条无分词句子）` : "") + (junk > 0 ? `（另跳过 ${junk} 条词表/选项行）` : ""))
  console.log(`   Unique sentences: ${reps.length}` + (dupSaved > 0 ? `（去重省下 ${dupSaved} 次调用，${((dupSaved / pending.length) * 100).toFixed(1)}%）` : ""))
  console.log(`   Concurrency: ${CONCURRENCY}`)
  console.log(`   LLM: ${activeProvider()}`)
  console.log(`   Estimated time: ~${Math.ceil((reps.length / CONCURRENCY) * 10 / 60)} minutes\n`)

  if (reps.length === 0) {
    console.log("✅ All sentences already have structure!")
    await pool.end()
    return
  }

  let done = 0
  let failed = 0
  let empty = 0
  /**
   * 连续 DB 写入失败次数。
   *
   * 长跑（40 万句、几十小时）最怕的不是模型失败，而是**写不进去还在花钱**：
   * 本地连库走 SSH 隧道（127.0.0.1:13307），隧道一断每条 UPDATE 都会抛错，
   * 而模型调用已经付过钱了。连续 20 条写不进去就当作「库不可用」直接中断，
   * 待补口径天然可续跑。
   */
  let dbFailStreak = 0
  /** 本次「连续写库失败」的起点；成功一次就清零。 */
  let dbFailSince = 0
  const startTime = Date.now()

  await runWithConcurrency(reps, CONCURRENCY, async (r, i) => {
    try {
      // 中文释义取同组任意一条即可：模型只看它辅助理解，不参与成分下标。
      const components = await analyzeStructure(r.english, r.chinese)
      if (components.length === 0) {
        // LLM 正常返回但没有任何成分通过校验 —— 记为失败，不写空数组
        failed++
        if (failed <= 20) console.error(`  EMPTY [${i}] ${r.english.slice(0, 60)}`)
        return
      }
      if (!dry) {
        try {
          // 一次写完整组同文句子（通常 1 条，重复语料时可达几十条）
          await db
            .update(sentences)
            .set({ sentenceStructure: components })
            .where(inArray(sentences.id, r.ids))
        } catch (dbErr) {
          dbFailStreak++
          failed++
          if (dbFailSince === 0) dbFailSince = Date.now()
          /**
           * 判定要同时满足「连续失败够多」和「已经持续够久」。
           *
           * 只数次数在 20 条/秒的速率下 1 秒就凑满，而隧道自愈要 ~50 秒
           * （3×15s 保活 + 5s 重连，见 docs/ops-server-notes.md）——
           * 那样每次网络抖动都会把 6 小时的任务干掉。持续 2 分钟还写不进去，
           * 才是「库真的不可用」。
           */
          if (dbFailStreak >= 100 && Date.now() - dbFailSince > 120_000) {
            console.error(
              `\n❌ 写库连续失败 ${dbFailStreak} 次、持续 ` +
                `${Math.round((Date.now() - dbFailSince) / 1000)}s，中断（继续跑只会白花模型钱）：` +
                `${dbErr instanceof Error ? dbErr.message.slice(0, 200) : dbErr}`
            )
            console.error(`   已成功 ${done}/${pending.length}。修好数据库/隧道后重跑即可续。`)
            await pool.end()
            process.exit(2)
          }
          // 歇一下再继续：库不可用时这条 sleep 会自然把整批降速，
          // 相当于给隧道自愈留出时间，也避免继续按 20/s 烧模型钱。
          await new Promise((r) => setTimeout(r, 1000))
          return
        }
        dbFailStreak = 0
        dbFailSince = 0
      }
      done++
      if (dry && done <= 5) {
        console.log(`  样例 ${r.english.slice(0, 60)}`)
        console.log("    " + JSON.stringify(components))
      }
      if (done % 50 === 0 || done <= 10) {
        const elapsed = Math.round((Date.now() - startTime) / 1000)
        const rate = done / elapsed
        const remaining = Math.round((reps.length - done) / rate)
        console.log(`  [${done}/${reps.length}] ✓ ~${Math.ceil(remaining / 60)}min left`)
      }
    } catch (err) {
      // 所有 provider 都失效（余额/鉴权）时立刻中断，不把剩余句子全刷成失败
      if (isProviderDown(err)) {
        console.error(`\n❌ 中断: ${err instanceof Error ? err.message : err}`)
        console.error(`   已成功 ${done}/${reps.length}（失败 ${failed}）。待补条件天然续跑，恢复后重跑即可。`)
        await pool.end()
        process.exit(1)
      }
      failed++
      if (failed <= 20) {
        console.error(`  FAIL [${i}] ${r.english.slice(0, 50)}: ${err instanceof Error ? err.message : err}`)
      }
    }
  })

  const elapsed = Math.round((Date.now() - startTime) / 1000)
  console.log(`\n✅ Analyze complete!`)
  console.log(`   Done:    ${done}`)
  console.log(`   Failed:  ${failed}`)
  console.log(`   Elapsed: ${Math.floor(elapsed / 60)}m ${elapsed % 60}s`)

  await pool.end()
}

main().catch((err) => {
  console.error("Fatal error:", err)
  process.exit(1)
})
