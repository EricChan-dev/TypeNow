#!/usr/bin/env tsx
/**
 * 知识库文章批量生成（四个落库频道：核心语法 / 词汇宝典 / 常用句型 / 日常英文）。
 *
 * 用法：
 *   npm run kb:generate                                # 干跑：连库查已有篇目，打印将新增几篇，不调 LLM 不写库
 *   npm run kb:generate -- --channel=grammar           # 只跑一个频道
 *   npm run kb:generate -- --channel=daily --count=3 --apply   # 真跑 3 篇（小批冒烟）
 *   npm run kb:generate -- --apply --channel=grammar --count=12
 *   可选 env：KB_CONCURRENCY=3（默认 3，LLM 调用并发）
 *
 * ⚠️ 必须在能连生产库的环境跑（生产 MySQL 不对开发机开放，见
 *    scripts/preburn-knowledge.ts 文件头同一条说明）。
 *
 * 三条不变量：
 *   1. **只产草稿**：写库一律 status='draft'。发布是人的动作，脚本永远不发布 ——
 *      未经审阅的 AI 正文直接对外，等于把「内容质量」这件事交给模型。
 *   2. **幂等**：以 (channel_key, slug) 为键，已存在的直接跳过（不覆盖）。
 *      所以重跑只会补新的，不会把人工改过的文章冲掉。
 *   3. **门禁同源**：写库前必过 src/lib/knowledge-content.ts 的
 *      validateKnowledgeContent —— 与后台表单、公开页读路径是同一份校验器，
 *      脚本不通过的内容不会以「特殊情况」混进库。
 */
import { config } from "dotenv"
import { join, dirname } from "path"
import { fileURLToPath } from "url"
import { drizzle } from "drizzle-orm/mysql2"
import mysql from "mysql2/promise"
import { eq } from "drizzle-orm"

const __dirname = dirname(fileURLToPath(import.meta.url))
config({ path: join(__dirname, "..", ".env.local") })

import { knowledgeLessons } from "../src/lib/db/schema"
import { DB_CHANNELS, findChannel } from "../src/lib/knowledge-channels"
import { validateKnowledgeContent, type KnowledgeSection } from "../src/lib/knowledge-content"
import { normalizeSlug } from "../src/lib/knowledge-admin"
import { chat, activeProvider } from "./llm-provider"

const args = process.argv.slice(2)

function argValue(name: string): string | null {
  const eq = args.find((a) => a.startsWith(`--${name}=`))
  if (eq) return eq.slice(name.length + 3)
  const i = args.indexOf(`--${name}`)
  if (i !== -1 && args[i + 1] && !args[i + 1].startsWith("--")) return args[i + 1]
  return null
}

const APPLY = args.includes("--apply")
const channelArg = argValue("channel")
const COUNT = (() => {
  const raw = argValue("count")
  if (raw === null) return 12
  const n = Number(raw)
  // --count 只控成本，非法值必须报错退出，不能 fail-open 成全量
  if (!Number.isFinite(n) || n < 1) throw new Error(`--count 非法：${raw}（示例 --count=3）`)
  return Math.min(60, Math.round(n))
})()
const CONC = (() => {
  const n = Number(process.env.KB_CONCURRENCY ?? 3)
  return Number.isFinite(n) && n >= 1 ? Math.min(8, Math.round(n)) : 3
})()

if (channelArg && !findChannel(channelArg)) {
  throw new Error(
    `未知频道：${channelArg}。可选：${DB_CHANNELS.map((c) => c.key).join(" / ")}`
  )
}
const targets = channelArg ? DB_CHANNELS.filter((c) => c.key === channelArg) : DB_CHANNELS
if (targets.length === 0) {
  throw new Error(`频道 ${channelArg} 不落库（音标 / 16 时态沿用既有页面），不能生成文章`)
}

// 干跑也连库：要先知道已有哪些 slug 才能算出"这次会新增几篇"
const pool = mysql.createPool(process.env.DATABASE_URL!)
const db = drizzle(pool, { mode: "default" })

/** 每个频道的选题方向，避免四个频道生成出同质内容。 */
const CHANNEL_BRIEF: Record<string, string> = {
  grammar: `语法要点（句法成分、时态语态、从句、非谓语、介词冠词、易错点）。
每篇聚焦**一个**具体问题，不要把整个时态系统塞进一篇。`,
  vocabulary: `词汇辨析与搭配（近义词差别、固定搭配、词根词缀、易混词、场景高频词）。
每篇聚焦**一组**词或**一个**词族的用法，必须给出对比。`,
  phrases: `句型框架（可替换的口语句型、转折衔接、礼貌委婉、议论文常用句型）。
每篇讲**一个**句型框架：结构公式 + 两个可替换位置的例句 + 使用场合。`,
  daily: `真实生活与职场场景表达（点单、问路、寒暄、开会、邮件、社交礼仪）。
每篇聚焦**一个**场景，给出该场景下真正会用的句子，不要课本腔。`,
}

const SYSTEM = `你是一位资深英语教学编辑，为中文母语的学习者写知识库文章。

输出**严格**的 JSON 对象（不要代码围栏、不要任何解释文字）：
{"title":"中文标题（不超过 30 字）","slug":"lowercase-english-slug","summary":"一句话摘要（不超过 60 字，说清这篇解决什么问题）","tags":["标签1","标签2"],"minutes":5,"sections":[{"heading":"小标题","paragraphs":["讲解段落"],"example":{"en":"English example.","zh":"中文翻译"},"tip":"小贴士"}]}

硬性要求：
- sections 3~6 节，每节至少包含 paragraphs / example / tip 之一。
- 每个 paragraphs 段落不超过 300 字，用中文讲解；example 的 en 必须是语法正确的地道英语。
- tip 只在真的有可操作建议时给，没有就省略该字段（不要写"多练习"这种空话）。
- slug 只能用 a-z0-9-，全库唯一、能反映主题，长度不超过 60。
- 讲解要具体：说清"什么时候用/为什么"，不要只罗列定义。`

interface Draft {
  title: string
  slug: string
  summary: string
  tags: string[]
  minutes: number
  sections: KnowledgeSection[]
}

/** 两阶段生成的第一阶段产物：先规划互不重叠的选题，再逐题写正文。 */
interface TopicPlan {
  title: string
  slug: string
  angle: string
}

const TOPIC_SYSTEM = `你是英语教学编辑的选题策划。输出**严格**的 JSON 对象（不要代码围栏、不要任何解释文字）：
{"topics":[{"title":"中文标题（不超过 30 字）","slug":"lowercase-english-slug","angle":"这篇切入的具体角度，一句话不超过 40 字"}]}

硬性要求：
- 每个选题与「已有篇目」主题完全不同：不仅标题不同，核心知识点也不能重叠（不许同主题换皮）。
- 选题之间也互不重叠；角度要具体到「看完能解决一个什么问题」。
- slug 只能用 a-z0-9-，全库唯一，长度不超过 60。`

/** 第一阶段：为频道规划 count+3 个互不重叠的新选题（多 3 个备选，正文失败时替补）。 */
async function planTopics(channelKey: string, count: number, existingTitles: string[]): Promise<TopicPlan[]> {
  const channel = findChannel(channelKey)!
  const brief = CHANNEL_BRIEF[channelKey] ?? ""
  const raw = await chat(
    [
      { role: "system", content: TOPIC_SYSTEM },
      {
        role: "user",
        content: `频道：${channel.name}（${channel.enTitle}）
选题范围：${brief}
请策划 ${count + 3} 个互不重叠的新选题（多给 3 个备选）。

本频道已有篇目（新选题必须完全避开这些主题，不许同主题换皮）：
${existingTitles.map((t) => `· ${t}`).join("\n")}

直接输出 JSON。`,
      },
    ],
    { temperature: 0.9, maxTokens: 1800 }
  )

  const parsed = extractJsonObject(raw) as { topics?: unknown }
  if (!parsed || !Array.isArray(parsed.topics)) throw new Error("选题规划未返回 topics 数组")

  const seen = new Set<string>()
  const plans: TopicPlan[] = []
  for (const item of parsed.topics) {
    const t = item as Partial<TopicPlan>
    const title = String(t.title ?? "").trim()
    const angle = String(t.angle ?? "").trim()
    const slug = normalizeSlug(String(t.slug ?? "")) || normalizeSlug(title)
    if (!title || !slug || seen.has(slug)) continue
    seen.add(slug)
    plans.push({ title: title.slice(0, 255), slug, angle })
  }
  if (plans.length < count) throw new Error(`选题规划只给出 ${plans.length} 个可用选题（需 ${count}）`)
  return plans
}

async function generate(channelKey: string, index: number, existingTitles: string[], topic: TopicPlan): Promise<Draft> {
  const channel = findChannel(channelKey)!
  const brief = CHANNEL_BRIEF[channelKey] ?? ""
  const raw = await chat(
    [
      { role: "system", content: SYSTEM },
      {
        role: "user",
        content: `频道：${channel.name}（${channel.enTitle}）
本频道选题范围：${brief}
本篇选题已定：${topic.title}（slug：${topic.slug}）
切入角度：${topic.angle}

请严格按这个选题写，不要跑题，不要与已有篇目同主题换皮。直接输出 JSON。

本频道已有篇目（仅供避让参考）：
${existingTitles.map((t) => `· ${t}`).join("\n")}`,
      },
    ],
    { temperature: 0.8, maxTokens: 2600 }
  )

  const parsed = extractJsonObject(raw)
  const draft = parsed as Partial<Draft>

  // 标题与 slug 以选题规划为准（防跑题、防并发撞车），模型只负责正文与摘要。
  const title = topic.title
  const slug = topic.slug

  const content = validateKnowledgeContent(draft.sections)
  if (!content.ok) throw new Error(`正文未通过校验：${content.error}`)

  const minutesRaw = Number(draft.minutes)
  return {
    title: title.slice(0, 255),
    slug,
    summary: String(draft.summary ?? "").trim().slice(0, 500),
    tags: Array.isArray(draft.tags)
      ? draft.tags.map((t) => String(t).trim()).filter(Boolean).slice(0, 12)
      : [],
    minutes: Number.isFinite(minutesRaw) ? Math.min(120, Math.max(1, Math.round(minutesRaw))) : 5,
    sections: content.sections,
  }
}

/** 只取第一个完整 JSON 对象；模型偶尔在前后加说明或代码围栏。 */
function extractJsonObject(raw: string): unknown {
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/)
  const body = fenced ? fenced[1] : raw
  const start = body.indexOf("{")
  const end = body.lastIndexOf("}")
  if (start === -1 || end <= start) throw new Error("模型输出里找不到 JSON 对象")
  try {
    return JSON.parse(body.slice(start, end + 1))
  } catch (err) {
    throw new Error(`JSON 解析失败：${err instanceof Error ? err.message : "未知"}`)
  }
}

/** 简易并发闸门：保持 N 个在飞，避免一次性打爆限流。 */
async function runPool<T, R>(items: T[], limit: number, worker: (item: T, i: number) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length)
  let cursor = 0
  async function next(): Promise<void> {
    for (;;) {
      const i = cursor++
      if (i >= items.length) return
      results[i] = await worker(items[i], i)
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => next()))
  return results
}

async function main() {
  console.log(`\n知识库生成  provider=${activeProvider()}  concurrency=${CONC}`)
  console.log(`模式：${APPLY ? "写入（草稿）" : "干跑（不调 LLM、不写库）"}`)
  console.log(`频道：${targets.map((c) => `${c.name}(${c.key})`).join("、")}  每频道 ${COUNT} 篇\n`)

  let inserted = 0
  let skipped = 0
  let failed = 0

  for (const channel of targets) {
    const existing = await db
      .select({ slug: knowledgeLessons.slug, title: knowledgeLessons.title })
      .from(knowledgeLessons)
      .where(eq(knowledgeLessons.channelKey, channel.key))
    const existingSlugs = new Set(existing.map((r) => r.slug))
    const existingTitles = existing.map((r) => r.title)
    console.log(`── ${channel.name}（${channel.key}）现有 ${existingSlugs.size} 篇`)

    if (!APPLY) {
      console.log(`   [干跑] 将尝试生成 ${COUNT} 篇，已存在的 slug 会被跳过。加 --apply 才真跑（先选题规划、再逐题写正文）。\n`)
      continue
    }

    // 第一阶段：先规划互不重叠的选题（COUNT+3 个备选），再逐题写正文 ——
    // 并发直写会撞主题（同一频道 20 个并发尝试都挑最"显眼"的新题目）。
    let plans: TopicPlan[]
    try {
      plans = await planTopics(channel.key, COUNT, existingTitles)
      console.log(`   选题规划：${plans.length} 个候选`)
    } catch (err) {
      console.log(`   ✗ 选题规划失败：${err instanceof Error ? err.message : String(err)}`)
      failed += 1
      continue
    }
    const results = await runPool(
      plans,
      CONC,
      async (topic, i) => {
        try {
          return { ok: true as const, draft: await generate(channel.key, i, existingTitles, topic) }
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err)
          console.log(`   ✗ 「${topic.title}」生成失败：${msg}`)
          return { ok: false as const, error: msg }
        }
      }
    )

    const seen = new Set<string>()
    // 每个频道各自计数：--count 是「每频道 N 篇」，不是全局总数。
    // 用全局 inserted 判断会让第二个频道一开始就满足退出条件、白生成一轮。
    let insertedHere = 0
    for (const r of results) {
      if (!r.ok) {
        failed += 1
        continue
      }
      const { draft } = r
      if (insertedHere >= COUNT) break
      if (existingSlugs.has(draft.slug) || seen.has(draft.slug)) {
        skipped += 1
        console.log(`   · 跳过重复 slug：${draft.slug}`)
        continue
      }
      seen.add(draft.slug)

      try {
        await db.insert(knowledgeLessons).values({
          channelKey: channel.key,
          slug: draft.slug,
          title: draft.title,
          summary: draft.summary || null,
          tags: draft.tags.length > 0 ? draft.tags : null,
          minutes: draft.minutes,
          content: draft.sections,
          // 排序按生成顺序留出间隔，运营可在后台改
          sortOrder: (existingSlugs.size + seen.size) * 10,
          // 永不发布：发布是人的动作
          status: "draft",
          model: activeProvider(),
        })
        inserted += 1
        insertedHere += 1
        console.log(`   ✓ ${draft.slug}  ${draft.title}`)
      } catch (err) {
        const code = (err as { code?: string })?.code
        if (code === "ER_DUP_ENTRY") {
          skipped += 1
          console.log(`   · 并发撞唯一索引，跳过：${draft.slug}`)
        } else {
          failed += 1
          console.log(`   ✗ 写库失败 ${draft.slug}：${err instanceof Error ? err.message : String(err)}`)
        }
      }
      if (insertedHere >= COUNT) break
    }
    console.log("")
  }

  console.log(`完成：新增草稿 ${inserted} 篇，跳过 ${skipped}，失败 ${failed}`)
  if (inserted > 0) {
    console.log("下一步：到 /admin/knowledge 逐篇审核，改 status 为已发布才会对外。")
  }
  await pool.end()
}

main().catch(async (err) => {
  console.error("\n[generate-knowledge-lessons] 失败：", err)
  await pool.end().catch(() => {})
  process.exit(1)
})
