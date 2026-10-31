/**
 * 从哇学社「单词仓库」导入教材配套词表，补建我们自己的「背单词」课程。
 *
 * ── 为什么要这个脚本 ────────────────────────────────────────────────────────
 * 我们的教材同步课有 395 门、覆盖 249 个「册次」（版本+年级+册），但
 * `vocabulary / school_vocab` 只有 38 门词表课、覆盖 22 个册次 —— 绝大多数
 * 教材同步课在单词仓库里没有对应的背单词课。哇学社的做法是给每个册次都配一门
 * 单词课（627 门里 347 门挂着教材），我们缺的正是这层配套。
 *
 * ── 数据来源（外部）──────────────────────────────────────────────────────────
 * 哇学社的单词仓库接口（需要用户自己的登录 token，放在环境变量 `WX_TOKEN`）：
 *
 *   GET /api/v2/word/lesson                      公开，给课程清单 + wordCount
 *   GET /api/v2/word/lesson_practice?id=<课程>    需鉴权，给 group_list（各 Unit 的词数）
 *   GET /api/v2/word/chapter_details?lesson_id=<课程>&unit_no=<n>&sort=0&is_filter=0
 *                                                需鉴权，给该 Unit 的单词数组
 *
 * ⚠️ 词条本体在登录墙后（未带 token 时 `lesson_practice` 返回 401）。脚本只在
 * 本地跑、token 只从环境变量读、不写盘、不进 git；抓下来的词表缓存到 `--cache`
 * 指向的 /tmp 文件，落库后即可删除。
 *
 * ⚠️ `chapter_details` 的 `unit_no=0` 只回 20 条且 `last_id` 游标不前进（实测
 * 翻页拿不到第二页），所以只能**逐 Unit** 抓：Unit 数来自 `group_list`。
 *
 * ── 落库形态（与现有 38 门词表课同构）──────────────────────────────────────
 *   课程：category_key=vocabulary, sub_category_key=school_vocab（沿用教材同步课的
 *         年级段），textbook_version 沿用、封面沿用、标题把【课本同步】换成【单词】
 *   课时：每 20 词一组，标题 第1组 / 第2组 …
 *   句子：一行一个单词 —— english=单词、chinese=释义、
 *         words=[{english,chinese,phonetic:{uk,us},pos}]、chunks=[{text,order:1,chinese}]
 *
 * ── 用法 ────────────────────────────────────────────────────────────────────
 *   # 1) 出计划：从教材同步课推待建册次，并匹配哇学社同册次的单词课 id
 *   npx tsx scripts/import-wx-wordbooks.ts --wx-list=/tmp/wb/wx-list.json \
 *       --out-plan=/tmp/wb/wb-plan.json
 *
 *   # 2) 抓词表 + 报表（只读，不写库）
 *   WX_TOKEN=xxx npx tsx scripts/import-wx-wordbooks.ts --plan=/tmp/wb/wb-plan.json
 *
 *   # 3) 试点/全量写入
 *   WX_TOKEN=xxx npx tsx scripts/import-wx-wordbooks.ts --plan=/tmp/wb/wb-plan.json \
 *       --apply --version=pep --max-courses=12
 *
 * 回滚：脚本把新建课程 id 写进 `--report` 文件，用仓库既有的
 * `npx tsx scripts/soft-delete-courses.ts --ids-file <report> --apply` 级联软删。
 */

import fs from "node:fs"
import path from "node:path"
import { randomUUID } from "node:crypto"

const argv = process.argv.slice(2)
const flag = (name: string, fallback?: string) => {
  const i = argv.findIndex((a) => a === `--${name}` || a.startsWith(`--${name}=`))
  if (i < 0) return fallback
  const a = argv[i]
  if (a.includes("=")) return a.slice(a.indexOf("=") + 1)
  return argv[i + 1] ?? fallback
}
const has = (name: string) => argv.includes(`--${name}`)

const WX_API = "https://api.waxueshe.com/api/v2"
const APPLY = has("apply")
const WX_LIST = flag("wx-list")
const OUT_PLAN = flag("out-plan")
const PLAN_IN = flag("plan")
const CACHE = flag("cache", "/tmp/wb/wx-words-cache.json")
const REPORT = flag("report", `/tmp/wb/wb-report-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "")}.json`)
const VERSION_FILTER = flag("version")
const MAX_COURSES = Number(flag("max-courses", "0")) || 0
const PER_LESSON = Number(flag("per-lesson", "20")) || 20
const ONLY_KEYS = flag("keys")?.split(",").map((s) => s.trim()).filter(Boolean)
const CONCURRENCY = Number(flag("concurrency", "2")) || 2

// 先手动加载 .env.local，再动态 import @/lib/db —— lib/db 在模块顶层读 DATABASE_URL。
function loadEnvLocal(): void {
  const p = path.join(process.cwd(), ".env.local")
  if (!fs.existsSync(p)) return
  for (const line of fs.readFileSync(p, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/)
    if (!m) continue
    if (process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "").replace(/\r$/, "")
  }
}
loadEnvLocal()

const t0 = Date.now()
const P = (s: string) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1)}s] ${s}`)

// ── 标题 → 册次签名 ─────────────────────────────────────────────────────────
const CN: Record<string, number> = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, "1": 1, "2": 2, "3": 3, "4": 4, "5": 5, "6": 6, "7": 7, "8": 8, "9": 9 }

/** 版本别名 → 稳定 key。顺序有意义：先窄后宽（新起点/精通/大同要先于「人教」）。 */
const VERSIONS: Array<[RegExp, string]> = [
  [/新起点/, "pep_xqd"],
  [/精通/, "pep_jt"],
  [/大同/, "pep_dt"],
  [/PEP|人教版|人教/, "pep"],
  [/Join\s*in/i, "fltrp_join"],
  [/孙主编/, "fltrp_sun"],
  [/陈主编/, "fltrp_chen"],
  [/外研/, "fltrp"],
  [/译林/, "yilin"],
  [/北师大/, "bnup"],
  [/北京/, "beijing"],
  [/牛津上海|牛津/, "oxford_sh"],
  [/沪教/, "shsj"],
  [/鲁科/, "luke"],
  [/鲁教/, "lujiao"],
  [/冀教/, "hebei"],
  [/湘少/, "xiangshao"],
  [/湘鲁/, "xianglu"],
  [/陕旅/, "shaanxi"],
  [/川教/, "chuanjiao"],
  [/重庆大学|重大/, "chongqing"],
  [/闽教/, "fujian"],
  [/粤教|沪外教/, "yuejiao"],
  [/科普|仁爱/, "renai"],
  [/辽宁师大|辽师大/, "liaoning"],
  [/清华/, "tsinghua"],
  [/EEC/i, "eec"],
  [/广州/, "jiaoke_gz"],
  [/教科/, "jiaoke"],
  [/接力/, "jieli"],
]

interface Sig {
  ver: string | null
  grade: number | string | null
  vol: "上" | "下" | "全" | null
}

function parseSig(title: string): Sig {
  const t = String(title ?? "")
  let ver: string | null = null
  for (const [re, v] of VERSIONS) if (re.test(t)) { ver = v; break }
  let grade: number | string | null = null
  const g = t.match(/([一二三四五六七八九1-9])\s*年级/)
  if (g) grade = CN[g[1]]
  if (grade === null) {
    const v = t.match(/([一二三四五六七八九1-9])\s*[上下]/)
    if (v) grade = CN[v[1]]
  }
  if (grade === null) {
    const bx = t.match(/必修\s*第?\s*([一二三四五六七八九1-9])/)
    if (bx) grade = `必${CN[bx[1]]}`
  }
  if (grade === null) {
    const xx = t.match(/选修\s*第?\s*([一二三四五六七八九1-9])/)
    if (xx) grade = `选${CN[xx[1]]}`
  }
  if (grade === null) {
    const h = t.match(/高([一二三])/)
    if (h) grade = `高${CN[h[1]]}`
  }
  let vol: Sig["vol"] = null
  if (/全一册|全册/.test(t)) vol = "全"
  else if (/上册/.test(t) || /[一二三四五六七八九1-9]上/.test(t)) vol = "上"
  else if (/下册/.test(t) || /[一二三四五六七八九1-9]下/.test(t)) vol = "下"
  return { ver, grade, vol }
}

const sigKey = (s: Sig) => (s.ver && s.grade ? `${s.ver}|${s.grade}|${s.vol ?? "-"}` : null)
const keyOfTitle = (t: string) => sigKey(parseSig(t))

/** 同版本内的册次先后：年级 → 上/下/全。用于「新增词」口径与稳定排序。 */
function gradeOrder(g: number | string): number {
  if (typeof g === "number") return g
  const m = String(g).match(/^([必选高])([1-9])$/)
  if (m) return (m[1] === "必" ? 20 : m[1] === "选" ? 30 : 10) + Number(m[2])
  return 99
}

// ── 哇学社接口 ──────────────────────────────────────────────────────────────
interface WxWord {
  content: string
  chinese: string
  phonetic_uk?: string | null
  phonetic_us?: string | null
  dict_infos?: Array<{ translation?: string }>
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function wxGet<T>(pathname: string): Promise<T> {
  const token = process.env.WX_TOKEN?.trim()
  if (!token) throw new Error("缺少 WX_TOKEN（哇学社登录 token）")
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await fetch(`${WX_API}${pathname}`, {
      headers: { accept: "application/json", referer: "https://www.waxueshe.com/", authorization: `Bearer ${token}` },
    })
    if (res.status === 401) throw new Error(`401 未认证（token 过期？）${pathname}`)
    const json = (await res.json().catch(() => null)) as { code?: number; msg?: string; data?: T } | null
    if (res.ok && json && json.code === 0) return json.data as T
    if (attempt === 3) throw new Error(`接口失败 ${pathname}: ${json?.code} ${json?.msg ?? res.status}`)
    await sleep(800 * (attempt + 1))
  }
  throw new Error("unreachable")
}

/**
 * 释义清洗：哇学社的 `chinese` 有两种形态
 *   - 课本词表：短释义（"名字"）
 *   - 词典条目：多行词典体（"n. 好处；善行\nadj. 好的…"）
 * 统一成「一行 + 去掉词性前缀 + 最多到第一个分号」，避免练习页释义框被撑爆。
 */
function cleanChinese(raw: string): string {
  const firstLine = String(raw ?? "").split("\n")[0]?.trim() ?? ""
  const noPos = firstLine.replace(/^([a-z]{1,5})\.\s*/i, "").trim()
  const head = noPos.split(/[；;]/)[0]?.trim() || noPos
  return head.length > 28 ? `${head.slice(0, 28)}…` : head
}

/** 把 dict_infos[0].translation 的首行词性前缀折成 spaCy 风格的标签。 */
function posFromTranslation(translation?: string): string {
  const first = String(translation ?? "").split("\n")[0]?.trim() ?? ""
  const m = first.match(/^([a-z]{1,5})\./)
  const tag = m?.[1]?.toLowerCase() ?? ""
  const map: Record<string, string> = {
    n: "NOUN", v: "VERB", adj: "ADJ", adv: "ADV", pron: "PRON", prep: "ADP", conj: "CONJ",
    num: "NUM", int: "INTJ", interj: "INTJ", det: "DET", art: "DET", aux: "AUX", modal: "AUX",
    abbr: "X", phr: "X", phrase: "X",
  }
  return map[tag] ?? "X"
}

/**
 * 哇学社的单词正文有准入闸：lesson_practice 返回 `lesson.is_have === 0` 时，
 * chapter_details 一律 `code 3 请先加入学习计划`。前端就是先 `POST /word/lesson/add
 * {lesson_id}` 再加读（见 detail-*.js 的跳转逻辑），这里照做。
 *
 * ⚠️ 这是**对用户账号的写操作**（会把该册加进他的学习计划）。已获用户授权；
 * 加过的 id 记进 plan-added.json，抓完可用 --remove-from-plan 撤掉。
 */
async function ensureInPlan(lessonId: number, added: Set<number>): Promise<void> {
  const setup = await wxGet<{ lesson?: { is_have?: number } }>(`/word/lesson_practice?id=${lessonId}`)
  if (Number(setup.lesson?.is_have) === 1) return
  const res = await fetch(`${WX_API}/word/lesson/add`, {
    method: "POST",
    headers: {
      accept: "application/json",
      referer: "https://www.waxueshe.com/",
      "content-type": "application/json",
      authorization: `Bearer ${process.env.WX_TOKEN?.trim()}`,
    },
    body: JSON.stringify({ lesson_id: lessonId }),
  })
  const json = (await res.json().catch(() => null)) as { code?: number; msg?: string } | null
  if (!res.ok || json?.code !== 0) throw new Error(`加入学习计划失败 ${lessonId}: ${json?.code} ${json?.msg ?? res.status}`)
  added.add(lessonId)
  await sleep(200)
}

async function fetchLessonWords(lessonId: number, added: Set<number>): Promise<WxWord[]> {
  await ensureInPlan(lessonId, added)
  const setup = await wxGet<{ group_list?: Array<{ unit_no: number; word_count: number }>; lesson?: { name: string } }>(
    `/word/lesson_practice?id=${lessonId}`,
  )
  const units = (setup.group_list ?? []).map((u) => u.unit_no).sort((a, b) => a - b)
  if (units.length === 0) units.push(1)
  const out: WxWord[] = []
  for (const unit of units) {
    await sleep(260)
    const page = await wxGet<{ data?: WxWord[] }>(
      `/word/chapter_details?lesson_id=${lessonId}&sort=0&is_filter=0&unit_no=${unit}`,
    )
    for (const w of page.data ?? []) out.push(w)
  }
  return out
}

// ── 计划模式：从教材同步课推待建册次 ────────────────────────────────────────
interface PlanRow {
  key: string
  ver: string
  grade: number | string
  vol: string | null
  syncCourseId: string
  syncTitle: string
  coverUrl: string | null
  subCategoryKey: string
  textbookVersion: string | null
  wxLessonId: number | null
  wxName: string | null
  wxWordCount: number | null
  wxPaired: boolean
}

async function buildPlan(): Promise<PlanRow[]> {
  if (!WX_LIST) throw new Error("计划模式需要 --wx-list=<哇学社课程清单 json>")
  const { db } = await import("@/lib/db")
  if (!db) throw new Error("DATABASE_URL 未配置")
  const { courses, lessons, sentences } = await import("@/lib/db/schema")
  const { and, eq, isNull, sql } = await import("drizzle-orm")

  const wx = JSON.parse(fs.readFileSync(WX_LIST, "utf8")) as {
    words: Array<{ id: number; name: string; wordCount: number | string; related_lessons?: unknown[] }>
  }

  // 哇学社：同册次里优先「挂着教材」的、词数最多的那门
  const wxByKey = new Map<string, { id: number; name: string; wordCount: number; paired: boolean }>()
  for (const w of wx.words) {
    const k = keyOfTitle(w.name)
    if (!k) continue
    const cand = { id: w.id, name: w.name, wordCount: Number(w.wordCount) || 0, paired: (w.related_lessons ?? []).length > 0 }
    const prev = wxByKey.get(k)
    if (!prev || (cand.paired && !prev.paired) || (cand.paired === prev.paired && cand.wordCount > prev.wordCount)) wxByKey.set(k, cand)
  }

  // 我们的教材同步课：同册次取句子最多的一门当「母本」。
  // 句子数单独聚合一次再 merge —— 别写进 select 里的相关子查询：drizzle 在
  // 单表 select 里把 `courses.id` 渲染成裸 `id`，与外层子查询的 `l.id` 撞名
  // （ER_NON_UNIQ_ERROR: Column 'id' in where clause is ambiguous）。
  const sync = await db
    .select({
      id: courses.id,
      title: courses.title,
      coverUrl: courses.coverUrl,
      subCategoryKey: courses.subCategoryKey,
      textbookVersion: courses.textbookVersion,
    })
    .from(courses)
    .where(and(eq(courses.categoryKey, "school_sync"), eq(courses.isPublished, 1), isNull(courses.deletedAt)))

  const sentCounts = await db
    .select({ courseId: lessons.courseId, n: sql<number>`COUNT(${sentences.id})` })
    .from(lessons)
    .innerJoin(sentences, eq(sentences.lessonId, lessons.id))
    .where(and(isNull(lessons.deletedAt), isNull(sentences.deletedAt)))
    .groupBy(lessons.courseId)
  const nSentOf = new Map(sentCounts.map((r) => [r.courseId, Number(r.n)]))

  const byKey = new Map<string, (typeof sync)[number] & { nSent: number }>()
  for (const c of sync) {
    const k = keyOfTitle(c.title)
    if (!k) continue
    const row = { ...c, nSent: nSentOf.get(c.id) ?? 0 }
    const prev = byKey.get(k)
    if (!prev || row.nSent > prev.nSent) byKey.set(k, row)
  }

  // 已有词表课：按册次签名跳过
  const vocab = await db
    .select({ title: courses.title })
    .from(courses)
    .where(
      and(
        eq(courses.categoryKey, "vocabulary"),
        eq(courses.subCategoryKey, "school_vocab"),
        eq(courses.isPublished, 1),
        isNull(courses.deletedAt),
      ),
    )
  const have = new Set(vocab.map((v) => keyOfTitle(v.title)).filter((k): k is string => !!k))

  const rows: PlanRow[] = []
  for (const [k, c] of byKey) {
    if (have.has(k)) continue
    const sig = parseSig(c.title)
    if (!sig.ver || sig.grade === null) continue
    const w = wxByKey.get(k) ?? null
    rows.push({
      key: k,
      ver: sig.ver,
      grade: sig.grade,
      vol: sig.vol,
      syncCourseId: c.id,
      syncTitle: c.title,
      coverUrl: c.coverUrl,
      subCategoryKey: c.subCategoryKey ?? "high_school",
      textbookVersion: c.textbookVersion,
      wxLessonId: w?.id ?? null,
      wxName: w?.name ?? null,
      wxWordCount: w?.wordCount ?? null,
      wxPaired: w?.paired ?? false,
    })
  }
  rows.sort(
    (a, b) =>
      a.ver.localeCompare(b.ver) ||
      gradeOrder(a.grade) - gradeOrder(b.grade) ||
      String(a.vol ?? "").localeCompare(String(b.vol ?? "")),
  )
  return rows
}

// ── 主流程 ──────────────────────────────────────────────────────────────────
async function main() {
  if (OUT_PLAN) {
    const plan = await buildPlan()
    fs.writeFileSync(OUT_PLAN, JSON.stringify(plan, null, 1))
    const withWx = plan.filter((p) => p.wxLessonId).length
    P(`计划：待建 ${plan.length} 册次，其中 ${withWx} 个能在哇学社找到同册次词表`)
    const byVer: Record<string, number> = {}
    for (const p of plan) byVer[p.ver] = (byVer[p.ver] ?? 0) + 1
    console.log("  按版本：", Object.entries(byVer).sort((a, b) => b[1] - a[1]).map(([v, n]) => `${v}:${n}`).join("  "))
    console.log(`  已写入 ${OUT_PLAN}`)
    return
  }

  if (!PLAN_IN) throw new Error("需要 --plan=<计划 json>（或先用 --out-plan 生成）")
  const planAll = JSON.parse(fs.readFileSync(PLAN_IN, "utf8")) as PlanRow[]
  let plan = planAll.filter((p) => p.wxLessonId)
  if (VERSION_FILTER) plan = plan.filter((p) => p.ver === VERSION_FILTER)
  if (ONLY_KEYS?.length) plan = plan.filter((p) => ONLY_KEYS.includes(p.key))
  if (MAX_COURSES > 0) plan = plan.slice(0, MAX_COURSES)
  if (plan.length === 0) throw new Error("过滤后没有待建册次")

  const cacheFile = CACHE
  const planAddedFile = CACHE.replace(/\.json$/, "") + "-plan-added.json"
  const cache: Record<string, Array<{ content: string; chinese: string; uk: string; us: string; pos: string }>> =
    fs.existsSync(cacheFile) ? JSON.parse(fs.readFileSync(cacheFile, "utf8")) : {}
  const addedToPlan = new Set<number>(
    fs.existsSync(planAddedFile) ? (JSON.parse(fs.readFileSync(planAddedFile, "utf8")) as number[]) : [],
  )

  // 抓词表（可中断续跑：命中缓存的册次不再请求）
  const missing = plan.filter((p) => !cache[String(p.wxLessonId)])
  P(`待建 ${plan.length} 册次；需要抓取 ${missing.length} 个（缓存已有 ${plan.length - missing.length}）`)
  let fetched = 0
  const queue = [...missing]
  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      while (queue.length) {
        const p = queue.shift()!
        try {
          const words = await fetchLessonWords(p.wxLessonId!, addedToPlan)
          cache[String(p.wxLessonId)] = words.map((w) => {
            // 释义优先取词典条目的首行：`chinese` 那栏在多义词上按「名词优先」排
            // （good → "n. 好处…"），而课本要的是常用义（good → "adj. 好的"）。
            // dict_infos[0].translation 的首行就是常用义，且自带词性前缀。
            const trans = w.dict_infos?.[0]?.translation
            return {
              content: String(w.content ?? "").trim(),
              chinese: cleanChinese(String(trans || w.chinese || "")),
              uk: String(w.phonetic_uk ?? "").replace(/^\/|\/$/g, "").trim(),
              us: String(w.phonetic_us ?? "").replace(/^\/|\/$/g, "").trim(),
              pos: posFromTranslation(trans),
            }
          }).filter((w) => w.content && w.chinese)
          fetched++
          P(`  ${fetched}/${missing.length} ${p.syncTitle} ← ${cache[String(p.wxLessonId)].length} 词`)
          fs.writeFileSync(cacheFile, JSON.stringify(cache))
          fs.writeFileSync(planAddedFile, JSON.stringify([...addedToPlan]))
        } catch (e) {
          console.error(`  ✗ ${p.syncTitle}: ${(e as Error).message}`)
        }
      }
    }),
  )

  // 组装课程
  interface Built {
    plan: PlanRow
    title: string
    words: Array<{ content: string; chinese: string; uk: string; us: string; pos: string }>
  }
  const built: Built[] = []
  for (const p of plan) {
    const words = cache[String(p.wxLessonId)] ?? []
    if (words.length === 0) continue
    const title = /【(课本同步|课程同步)】/.test(p.syncTitle)
      ? p.syncTitle.replace(/【(课本同步|课程同步)】/g, "【单词】")
      : `${p.syncTitle}【单词】`
    built.push({ plan: p, title, words })
  }

  const totalWords = built.reduce((n, b) => n + b.words.length, 0)
  P(`可建 ${built.length} 门课 / ${totalWords} 词；每 ${PER_LESSON} 词一组，共 ${built.reduce((n, b) => n + Math.ceil(b.words.length / PER_LESSON), 0)} 个课时`)
  for (const b of built.slice(0, 5)) {
    console.log(`  ${b.title}  ${b.words.length} 词  例: ${b.words.slice(0, 6).map((w) => `${w.content}(${w.chinese})`).join(", ")}`)
  }

  if (!APPLY) {
    P("dry-run：未写库。加 --apply 才落库。")
    return
  }

  // ── 写库 ──
  const { db } = await import("@/lib/db")
  if (!db) throw new Error("DATABASE_URL 未配置")
  const { courses, lessons, sentences } = await import("@/lib/db/schema")
  const { and, eq, isNull } = await import("drizzle-orm")

  const created: Array<{ courseId: string; title: string; words: number }> = []
  for (const b of built) {
    const existing = await db
      .select({ id: courses.id })
      .from(courses)
      .where(and(eq(courses.title, b.title), isNull(courses.deletedAt)))
      .limit(1)
    if (existing.length) {
      P(`  跳过（同名课程已存在）：${b.title}`)
      continue
    }
    const courseId = randomUUID()
    const lessonChunks: Array<typeof b.words> = []
    for (let i = 0; i < b.words.length; i += PER_LESSON) lessonChunks.push(b.words.slice(i, i + PER_LESSON))

    await db.transaction(async (tx) => {
      await tx.insert(courses).values({
        id: courseId,
        title: b.title,
        description: `本册单词表（${b.words.length} 词）· 与《${b.plan.syncTitle}》同册次`,
        coverUrl: b.plan.coverUrl ?? null,
        source: "official",
        sourceName: "官方",
        categoryKey: "vocabulary",
        subCategoryKey: "school_vocab",
        textbookVersion: b.plan.textbookVersion ?? null,
        isPublished: 1,
      })
      for (let li = 0; li < lessonChunks.length; li++) {
        const lessonId = randomUUID()
        await tx.insert(lessons).values({
          id: lessonId,
          courseId,
          title: `第${li + 1}组`,
          summary: null,
          sortOrder: li,
        })
        const rows = lessonChunks[li].map((w, wi) => ({
          id: randomUUID(),
          chinese: w.chinese,
          english: w.content,
          wordsCount: 1,
          difficulty: 1,
          lessonId,
          words: [
            {
              english: w.content,
              chinese: w.chinese,
              phonetic: { uk: w.uk, us: w.us },
              pos: w.pos,
            },
          ],
          chunks: [{ order: 1, text: w.content, chinese: w.chinese }],
          sortOrder: wi + 1,
        }))
        if (rows.length) await tx.insert(sentences).values(rows)
      }
    })
    created.push({ courseId, title: b.title, words: b.words.length })
    P(`  ✓ 建课 ${b.title}（${lessonChunks.length} 组 / ${b.words.length} 词）`)
  }

  fs.writeFileSync(REPORT, JSON.stringify({ createdAt: new Date().toISOString(), created }, null, 1))
  P(`完成：新建 ${created.length} 门。回滚清单：${REPORT}`)
  if (created.length) {
    console.log(`\n回滚：npx tsx scripts/soft-delete-courses.ts --ids-file ${REPORT} --apply`)
    console.log("     （该脚本读的是 id 数组，本文件是对象 —— 需要先 jq '.created[].courseId' 提取）")
  }
}

main()
  // 显式退出：drizzle 的 mysql2 连接池会让事件循环一直活着，不 exit 时
  // `npx tsx ... | tail` 这类管道永远等不到 EOF（表现为「命令挂住」）。
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
