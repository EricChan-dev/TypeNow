/**
 * 教材 PDF → 课程草稿（draft JSON）。
 *
 * 一条流水线：pdftotext 逐页取文本 → 句级切分并过滤版面噪声 → 按单元/页序合并成课时
 * （中位 15–25 句，和竞品一章一页同档）→ DeepSeek 批量翻译 → 写 draft。
 *
 * 已经是 md5 命名的 draft 会跳过，所以中断后重跑只补没做完的。
 *
 * 用法：
 *   tsx scripts/build-textbook-drafts.mts [--limit=5] [--only=primary|北京版] [--concurrency=3]
 *   tsx scripts/build-textbook-drafts.mts --all
 */
import { createHash } from "node:crypto"
import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, readFileSync, writeFileSync, appendFileSync } from "node:fs"
import { basename, dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { config } from "dotenv"

const __dirname = dirname(fileURLToPath(import.meta.url))
config({ path: join(__dirname, "..", ".env.local") })

const args = new Map(
  process.argv.slice(2).map((a) => {
    const [k, ...rest] = a.replace(/^--/, "").split("=")
    return [k, rest.join("=") || "true"]
  }),
)
const LIMIT = Number(args.get("limit") ?? 0)
const ONLY = args.get("only") ?? ""
const CONCURRENCY = Number(args.get("concurrency") ?? 3)
const OUT_DIR = args.get("out-dir") ?? "/tmp/tb-drafts"
const SKIP_SCANNED = !args.has("include-scanned")
mkdirSync(OUT_DIR, { recursive: true })

const INV = JSON.parse(readFileSync("/tmp/tb-inventory.json", "utf8")) as {
  keep: { path: string; stage: string; edition: string; grade: string; term: string; year: number; pages: number; hasTextLayer: boolean }[]
}

interface RawSentence {
  en: string
  low?: boolean
}
interface Chapter {
  page: number
  last?: number
  unit?: string
  unitTitle?: string
  name: string
  sentences: RawSentence[]
}

const ABBREV = ["Mr", "Mrs", "Ms", "Dr", "St", "Jr", "Prof", "vs", "etc", "e.g", "i.e", "No"]

/** 一行文本 → 句子数组。保留引号内标点、处理缩写与小数点。 */
function splitSentences(line: string): string[] {
  let s = line.replace(/\s+/g, " ").trim()
  if (!s) return []
  for (const a of ABBREV) s = s.replace(new RegExp(`\\b${a.replace(/\./g, "\\.")}\\.`, "g"), `${a}<DOT>`)
  s = s.replace(/(\d)\.(\d)/g, "$1<DOT>$2")
  const parts = s.split(/(?<=[.!?])\s+(?=["“'A-Z])/)
  return parts.map((p) => p.replace(/<DOT>/g, ".").trim()).filter(Boolean)
}

/** 版面噪声：页码、纯数字、版权、重复页眉、纯中文 */
function isNoise(line: string): boolean {
  const t = line.trim().replace(/^[^A-Za-z"'(]+/, "")
  if (!t) return true
  if (/^[\d\s.,·\-—−_/|]+$/.test(t)) return true
  if (/^(unit|module|lesson)\s*\d+\s*$/i.test(t)) return true
  if (/^\d{1,3}$/.test(t)) return true
  if (/义务教育教科书|课程标准|定价|ISBN|版权所有|出版|印刷|http/i.test(t) && !/[a-z]{4,}/i.test(t)) return true
  if (!/[a-zA-Z]/.test(t)) return true // 纯中文/符号
  if (/^[A-Z\s]{1,3}$/.test(t)) return true
  const cjk = (t.match(/[\u4e00-\u9fa5]/g) || []).length
  if (cjk >= 4 && cjk / t.length > 0.25) return true // 教材中文说明/译文，不进打字队列
  if (/\(\d{1,3}\)/.test(t) && t.split(/\s+/).length < 12) return true // 书后词汇表 word (12)
  // 目录行：「Unit One Hello 3」「1 This Is Mike 4」
  if (/[A-Za-z].*\s\d{1,3}$/.test(t) && !/[.!?…]["'”’)]?$/.test(t)) return true
  // 纯标题行：Unit One / Lesson 3 / 1 Hello! / Module 2
  // OCR 特征噪声：字母占比低、词数太少、夹带大量怪符号（"HERR (CIP) Ste"、"SS UUH / Bag."）
  // OCR 会把中文前言/版权页识别成拉丁乱码（"AS BOB EIDE BCP STE"），
  // 用「常用词命中率」把它和真英文区分开：真句子至少有一半词是 the/and/you 这类高频词。
  const words = t.toLowerCase().match(/[a-z']{2,}/g) || []
  if (words.length >= 2) {
    const common = words.filter((w) => COMMON_WORDS.has(w)).length
    // 三个词以上的句子必须含至少 3 个高频词，否则基本是 OCR 把中文标题认成的拉丁乱码
    if (words.length >= 3 && (common < 3 || common / words.length < 0.4)) return true
  }
  const letters = (t.match(/[A-Za-z]/g) || []).length
  if (letters / t.length < 0.6) return true
  if (t.split(/\s+/).filter((w) => /[A-Za-z]{2,}/.test(w)).length < 2) return true
  if ((t.match(/[^A-Za-z0-9 ,.'"!?:;()\-]/g) || []).length > 2) return true
  if (/^(unit|lesson|module|section)\b[\s\dA-Za-z]{0,20}$/i.test(t)) return true
  if (/^\d{1,2}\s+[A-Z][^.!?]{0,30}$/.test(t)) return true
  // 活动/指令行：Listen and match / Act it out / Step 1 ... / Let's sing
  if (/^(listen|read|look|say|point|write|choose|match|tick|circle|act|sing|repeat|work in|work with|ask|answer|talk|discuss|think|fill|complete|draw|colour|color|trace|number|count|play|game|song|chant|revision|activity|project|let.?s|step\s*\d|now\s+(look|listen|read))/i.test(t)) return true
  return false
}

const COMMON_WORDS = new Set(
  ("the a an and or but if then than that this these those there here what when where who how why which is are was were be been being am do does did done have has had will would can could should may might must shall not no yes i you he she it we they me him her us them my your his its our their mine yours of to in on at by for with from about into over after before under between out up down off again very too also just only so as such more most much many some any all both each few other another own same one two three four five six seven eight nine ten first second next last new old good bad big small great little long high low right left same different next please thanks thank hello hi hey bye goodbye ok okay sorry excuse let get got go goes going went gone come comes came make makes made take takes took see sees saw look looks looked know knows knew want wants wanted like likes liked need needs needed use used using work works worked help helps helped tell tells told ask asks asked say says said speak speaks spoke read reads read write writes wrote listen listens listened play plays played find finds found give gives gave put puts try tries tried call calls called turn turns turned start starts started keep keeps kept mean means meant show shows showed hear hears heard think thinks thought feel feels felt leave leaves left bring brings brought begin begins began seem seems seemed talk talks talked although because while whether though since until unless during without within among across behind beyond")
    .split(/\s+/)
)

const UNIT_RE = /^\s*(UNIT|Unit|MODULE|Module)\s+(ONE|TWO|THREE|FOUR|FIVE|SIX|SEVEN|EIGHT|NINE|TEN|ELEVEN|TWELVE|[0-9]{1,2}|[IVX]{1,4})\b\s*[:：]?\s*(.*)$/i
const MODULE_RE = /^\s*(Module|MODULE)\s+([0-9]{1,2})\b\s*[:：]?\s*(.*)$/

function detectUnit(pages: string[]): (string | null)[] {
  return pages.map((p) => {
    for (const line of p.split("\n")) {
      const m = line.match(UNIT_RE) || line.match(MODULE_RE)
      if (m) {
        const tail = (m[3] || "").trim()
        // 只有「UNIT 1」而没有标题时不切换单元名
        const head = `${m[1].toUpperCase()} ${m[2]}`.replace(/\s+/g, " ")
        return tail.length >= 3 ? `${head} ${tail}`.replace(/\s+/g, " ").slice(0, 80) : head
      }
    }
    return null
  })
}

function pageLines(page: string): string[] {
  return page.split("\n").map((l) => l.replace(/\s+/g, " ").trim())
}

/** 一页的正文句子（已去噪、去重） */
function pageSentences(page: string): RawSentence[] {
  const out: RawSentence[] = []
  const seen = new Set<string>()
  // 教材是分栏排版：一句话常被折成两三行（"Good morning," / "Baobao."），先合并续行
  const merged: string[] = []
  for (const line of pageLines(page)) {
    if (isNoise(line)) continue
    const prev = merged[merged.length - 1]
    const continues = prev && !/[.!?…”’"']\s*$/.test(prev) && (/^[a-z,;]/.test(line) || /^[,.;!?)]/.test(line))
    if (continues) merged[merged.length - 1] = `${prev} ${line}`.trim()
    else merged.push(line)
  }
  for (const line of merged) {
    if (isNoise(line)) continue
    // 页眉：「英语 六年级 上册」这种
    if (/英语\s*[一二三四五六七八九]?\s*年级/.test(line) && line.length < 30) continue
    for (const s of splitSentences(line)) {
      if (s.length < 3 || s.length > 220) continue
      if (!/[a-zA-Z]{2,}/.test(s)) continue
      const key = s.toLowerCase().replace(/[^a-z]/g, "")
      if (seen.has(key)) continue
      seen.add(key)
      const words = s.split(/\s+/).length
      out.push({ en: s, ...(words <= 2 ? { low: true } : {}) })
    }
  }
  return out
}

/** 按单元 + 页合并课时：目标 12–26 句，单页超 26 句就自成章 */
function isTocPage(page: string): boolean {
  if (/目录|Contents/i.test(page)) return true
  const lines = page.split("\n").filter((l) => l.trim())
  const toc = lines.filter((l) => /[A-Za-z].*\s\d{1,3}$/.test(l.trim()) && !/[.!?…]$/.test(l.trim()))
  return lines.length > 0 && toc.length / lines.length > 0.35
}

function bodyRange(pages: string[], unitNames: (string | null)[]): [number, number, boolean] {
  // 正文起点不依赖单元标题（不同出版社的标题排版差异极大，靠它会从第 90 页才开始）：
  // 取第一张「非目录、不是版权/前言、且至少 8 句」的页。
  let start = 0
  for (let i = 0; i < pages.length; i++) {
    if (isTocPage(pages[i])) continue
    if (/版权|前言|Preface|Contents|目录|致谢|Acknowledg/i.test(pages[i])) continue
    // 扫描件 OCR 会把 CIP 数据页认成一堆短行，必须单独排掉
    if (/CIP|图书在版编目|ISBN\s*978|版权所有|出版发行|定价|Printed in/i.test(pages[i])) continue
    if (pageSentences(pages[i]).length >= 8) { start = i; break }
  }

  let end = pages.length
  for (let i = start + 6; i < pages.length; i++) {
    if (/词汇表|生词表|单词表|Vocabulary|Word List|附录|Appendix/i.test(pages[i])) { end = i; break }
  }

  // 单元标题要「从一开始就出现」才可信；否则忽略标题，按句子数切章
  const headerPages = unitNames.map((u, i) => (u ? i : -1)).filter((i) => i >= 0)
  const useUnits = headerPages.length >= 3 && headerPages[0] <= start + 6
  return [start, end, useUnits]
}

function buildChapters(pages: string[], unitNames: (string | null)[]): Chapter[] {
  const [startPage, endPage, useUnits] = bodyRange(pages, unitNames)
  const build = (useUnitsFlag: boolean): Chapter[] => {
    const chapters: Chapter[] = []
    let cur: Chapter | null = null
    let carryUnit = ""
    for (let i = startPage; i < endPage; i++) {
      const pageNo = i + 1
      const u = useUnitsFlag ? unitNames[i] : null
      if (u) carryUnit = u
      const sents = pageSentences(pages[i])
      if (!sents.length) continue
      const startsNewUnit = Boolean(u) && cur !== null && cur.unit !== u && cur.sentences.length >= 8
      if (!cur || startsNewUnit || cur.sentences.length >= 22) {
        if (cur) chapters.push(cur)
        cur = { page: pageNo, unit: carryUnit || undefined, name: "", sentences: [] }
      }
      cur.sentences.push(...sents)
      cur.last = pageNo
      if (cur.sentences.length >= 26) {
        chapters.push(cur)
        cur = null
      }
    }
    if (cur) chapters.push(cur)

    const merged: Chapter[] = []
    for (const c of chapters) {
      const prev = merged[merged.length - 1]
      if (prev && c.sentences.length < 6 && prev.sentences.length + c.sentences.length <= 30 && prev.unit === c.unit) {
        prev.sentences.push(...c.sentences)
        prev.last = c.last
      } else merged.push(c)
    }
    for (const c of merged) {
      const range = c.last && c.last !== c.page ? `p${c.page}-${c.last}` : `p${c.page}`
      c.name = `${c.unit ?? "正文"} · ${range}`
    }
    return merged
  }

  const count = (cs: Chapter[]) => cs.reduce((n, c) => n + c.sentences.length, 0)

  // 章数过多（>40）说明单元切分失效，按相邻两章合并到 ~40 章，避免课程页出现 80 个课时
  const capChapters = (cs: Chapter[], max: number): Chapter[] => {
    if (cs.length <= max) return cs
    const step = Math.ceil(cs.length / max)
    const out: Chapter[] = []
    for (let i = 0; i < cs.length; i += step) {
      const group = cs.slice(i, i + step)
      const head = group[0]
      const merged: Chapter = {
        page: head.page,
        last: group[group.length - 1].last ?? group[group.length - 1].page,
        unit: head.unit,
        name: "",
        sentences: group.flatMap((c) => c.sentences),
      }
      out.push(merged)
    }
    for (const c of out) {
      const range = c.last && c.last !== c.page ? `p${c.page}-${c.last}` : `p${c.page}`
      c.name = `${c.unit ?? "正文"} · ${range}`
    }
    return out
  }
  // 单元标题可信时优先按单元切；但如果切出来「章太少/句太少」（标题只出现在后半本、
  // 或整本标题被噪声过滤掉），退回按句子数切章，宁可章名朴素也不能只收半本书。
  let result = build(useUnits)
  if (useUnits && (result.length < 6 || count(result) < 400)) {
    const fallback = build(false)
    if (count(fallback) > count(result)) result = fallback
  }
  return capChapters(result, 40)
}

async function translateBatch(items: string[]): Promise<string[]> {
  const key = process.env.DEEPSEEK_API_KEY
  if (!key) throw new Error("缺少 DEEPSEEK_API_KEY")
  const payload = {
    model: process.env.DEEPSEEK_MODEL || "deepseek-chat",
    temperature: 0,
    response_format: { type: "json_object" },
    messages: [
      {
        role: "system",
        content:
          "你是英语教材编辑。把用户给出的每个英文句子翻译成简体中文，要求：1) 严格对应，不合并、不增删；2) 口语对话保持口语；3) 单词/短语只给中文释义；4) 只输出 JSON：{\"items\":[{\"i\":序号,\"zh\":\"译文\"}]}",
      },
      { role: "user", content: JSON.stringify(items.map((en, i) => ({ i, en }))) },
    ],
  }
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch("https://api.deepseek.com/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(180000),
      })
      if (!res.ok) throw new Error(`DeepSeek ${res.status}: ${(await res.text()).slice(0, 200)}`)
      const data = (await res.json()) as { choices: { message: { content: string } }[] }
      const parsed = JSON.parse(data.choices[0].message.content) as { items: { i: number; zh: string }[] }
      const out = new Array(items.length).fill("")
      for (const it of parsed.items) if (it.i >= 0 && it.i < items.length) out[it.i] = String(it.zh ?? "").trim()
      return out
    } catch (err) {
      if (attempt >= 4) throw err
      await new Promise((r) => setTimeout(r, 1500 * attempt))
    }
  }
}

async function buildOne(book: (typeof INV.keep)[number]) {
  const md5 = createHash("md5").update(book.path).digest("hex").slice(0, 12)
  const out = join(OUT_DIR, `${md5}.json`)
  if (existsSync(out)) return { path: out, skipped: true as const }

  // 扫描件没有文字层：优先用 OCR 出来的逐页文本（scripts/ocr-textbook.mts 产出）
  const ocrPath = `/tmp/tb-ocr/${md5}.txt`
  const txt = existsSync(ocrPath)
    ? readFileSync(ocrPath, "utf8")
    : execFileSync("pdftotext", ["-layout", book.path, "-"], {
        encoding: "utf8",
        maxBuffer: 256 * 1024 * 1024,
        timeout: 180000,
      })
  const pages = txt.split("\f")
  const units = detectUnit(pages)
  const chapters = buildChapters(pages, units)

  // 批量翻译：每 40 句一次请求
  const flat = chapters.flatMap((c) => c.sentences)
  for (let i = 0; i < flat.length; i += 40) {
    const slice = flat.slice(i, i + 40).map((s) => s.en)
    const zh = await translateBatch(slice)
    slice.forEach((_, j) => {
      ;(flat[i + j] as RawSentence & { zh?: string }).zh = zh[j] || ""
    })
  }

  const draft = {
    source: book.path,
    stage: book.stage,
    edition: book.edition,
    grade: book.grade,
    term: book.term,
    year: book.year,
    pages: book.pages,
    chapters: chapters.map((c) => ({
      page: c.page,
      last: c.last,
      unit: c.unit,
      name: c.name,
      sentences: c.sentences.map((s) => ({ en: s.en, zh: (s as RawSentence & { zh?: string }).zh ?? "", ...(s.low ? { low: true } : {}) })),
    })),
  }
  writeFileSync(out, JSON.stringify(draft, null, 1))
  return { path: out, skipped: false as const, chapters: chapters.length, sentences: flat.length }
}

// —— 主流程 ——
let books = INV.keep
if (SKIP_SCANNED) books = books.filter((b) => b.hasTextLayer)
if (ONLY) {
  const [stage, edition] = ONLY.split("|")
  books = books.filter((b) => (!stage || b.stage === stage) && (!edition || b.edition.includes(edition)))
}
if (LIMIT) books = books.slice(0, LIMIT)
console.log(`待处理 ${books.length} 本，并发 ${CONCURRENCY}，输出 ${OUT_DIR}`)

const logFile = "/tmp/tb-build.log"
let done = 0
let failed = 0
const queue = [...books]
async function worker(id: number) {
  while (queue.length) {
    const book = queue.shift()!
    const label = `${book.stage}/${book.edition}/${book.grade}/${book.term}`
    const t0 = Date.now()
    try {
      const r = await buildOne(book)
      done++
      const msg = `${r.skipped ? "skip" : "ok"} ${label} ${r.skipped ? "" : `${r.chapters}章/${r.sentences}句`} ${((Date.now() - t0) / 1000).toFixed(0)}s`
      appendFileSync(logFile, msg + "\n")
      console.log(`[${done + failed}/${books.length}] ${msg}`)
    } catch (err) {
      failed++
      appendFileSync(logFile, `FAIL ${label} ${(err as Error).message}\n`)
      console.log(`[${done + failed}/${books.length}] FAIL ${label}: ${(err as Error).message}`)
    }
  }
}
await Promise.all(Array.from({ length: CONCURRENCY }, (_, i) => worker(i)))
console.log(`完成 ${done}，失败 ${failed}`)
