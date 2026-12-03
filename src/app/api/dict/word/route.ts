import { NextRequest, NextResponse } from "next/server"
import { getSession } from "@/lib/auth/session"
import { db } from "@/lib/db"
import { wordDictionaryCache, wordbookItems } from "@/lib/db/schema"
import { and, eq } from "drizzle-orm"
import { extractJson, llmCall } from "@/lib/llm"
import { checkRateLimit } from "@/lib/rate-limit"
import { AI_ZH_KEY, readAiChinese } from "@/lib/dict-chinese"
// 再导出：单测（word-detail-detail.test.ts）从这里拿，别改调用点。
export { readAiChinese }
import { getWordImage } from "@/lib/word-images"
import { fetchYoudaoDict, isYoudaoDictEnabled } from "@/lib/dict-youdao"
import { lookupEcdict } from "@/lib/ecdict"
import {
  ensureWordDetails,
  readWordDetailsCache,
  type WordDetails,
  type WordFacts,
} from "@/lib/word-details"

type RawSense = {
  definition?: string
  tags?: string[]
  examples?: string[]
  synonyms?: string[]
  antonyms?: string[]
  translations?: { language?: { code?: string; name?: string }; word?: string }[]
  /** 义项下面还有一层更细的分义（`cat` 有 17 条），不展开就丢了一大半释义 */
  subsenses?: RawSense[]
}

type RawEntry = {
  language?: { code?: string; name?: string }
  partOfSpeech?: string
  pronunciations?: { type?: string; text?: string; tags?: string[] }[]
  forms?: { word?: string; tags?: string[] }[]
  /** 词目级同义词/反义词：比 sense 级的那份全（cat 有 18 条） */
  synonyms?: string[]
  antonyms?: string[]
  senses?: RawSense[]
}

type RawResponse = {
  word?: string
  entries?: RawEntry[]
  source?: { url?: string; license?: { name?: string; url?: string } }
}

/**
 * 上游（freedictionaryapi.com）把「中文」这一坨混在一起，只按 code 过滤会取到垃圾。
 *
 * 实测 tomorrow 的上游响应有 468 条 translation、约 200 种语言，其中
 * `language.code === "zh"` 的条目既包含我们要的普通话，也包含**根本不是中文**的：
 *
 *   {code:"zh", name:"Chinese",          word:"минтян"}   ← 西里尔字母（鞑靼语一类被误标成 zh）
 *   {code:"zh", name:"Chinese",          word:"мир"}
 *   {code:"zh", name:"Chinese",          word:"миргә"}
 *   {code:"zh", name:"Chinese",          word:"明仔日"}    ← 闽南语
 *   {code:"zh", name:"Chinese",          word:"明仔载"}
 *   {code:"zh", name:"Chinese Mandarin", word:"明天"}      ← 这才是要的
 *
 * 而原来的实现只看 code、按顺序取前 5 条，于是界面上出现了
 * 「минтян；мир；миргә；明仔日；明仔载」这种四不像。
 *
 * 所以这里加三道闸：
 *   1. **普通话优先**：name 含 "Mandarin"（或 code 为 cmn）的排最前，
 *      有普通话就别用那个大杂烩的 "Chinese" 桶；
 *   2. **必须含汉字**：滤掉西里尔/纯拉丁拼写 —— "中文释义"里不该出现 "минтян"；
 *   3. 繁简并存的形式（"明兒 /明儿"）取斜杠后的简体。
 */
const CJK_RE = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/

function isMandarin(t: { language?: { code?: string; name?: string } }): boolean {
  const code = (t.language?.code ?? "").toLowerCase()
  const name = (t.language?.name ?? "").toLowerCase()
  return code === "cmn" || name.includes("mandarin")
}

/** 只保留真正含汉字的条目，并把「繁 /简」取简体那一半。 */
export function cleanChineseWord(word: string): string | null {
  let w = word.trim()
  if (!w) return null
  // 上游用 "AA /BB" 表示「繁体 /简体」。取后半（简体）——
  // 本站面向简体用户，展示 "明兒 /明儿" 这种双写反而像数据坏了。
  // 只有一侧有内容时（"明天/"、"/明天"）就用那一侧：否则斜杠会被留在释义里。
  if (w.includes("/")) {
    const parts = w.split("/").map((x) => x.trim()).filter(Boolean)
    if (parts.length >= 1) w = parts[parts.length - 1]
  }
  if (!CJK_RE.test(w)) return null
  return w
}

function pickPhonetic(entries: RawEntry[], wanted: "us" | "uk"): string | null {
  const usTags = ["General American", "GenAm", "American"]
  const ukTags = ["Received Pronunciation", "RP", "British"]
  const wantedTags = wanted === "us" ? usTags : ukTags
  for (const e of entries) {
    for (const p of e.pronunciations ?? []) {
      if (p.type !== "ipa" || !p.text) continue
      if ((p.tags ?? []).some((t) => wantedTags.includes(t))) return p.text
    }
  }
  // fallback: first IPA available
  if (wanted === "us") {
    for (const e of entries) {
      for (const p of e.pronunciations ?? []) {
        if (p.type === "ipa" && p.text) return p.text
      }
    }
  }
  return null
}

/**
 * 中文释义不足时，用 LLM 补一份（并按词缓存），写进 `web_translations` 列。
 *
 * 为什么需要：上游（freedictionaryapi / Wiktionary）的中文翻译**非常薄** ——
 * 实测 `the` / `needs` / `apple` / `must` / `were` 查出来一条中文都没有，
 * `tomorrow` 只有闽南语（会被本文件的清洗闸剔掉）。用户看到的就是
 * "只有英文释义和英文例句"（反馈原话：「点击查出来的单词怎么没有中文翻译」）。
 *
 * 三条约束：
 *   · 水位线是 `MIN_UPSTREAM_ZH`：上游中文**少于 2 条**就补，不覆盖已有数据 ——
 *     原来是「一条都没有才补」，可上游经常给一条错的（tomorrow → 闽南语被剔光后
 *     是 0 条，但别的词可能剩 1 条），于是永远不触发；
 *   · 结果落库（`web_translations` 这列本来就有，不需要 DDL），同词只花一次钱；
 *   · 未配 key / 超时 / 解析失败一律**静默返回空数组** —— 中文是增强项，
 *     不能因为它把整个查词打成 500。
 */
/**
 * 「上游中文少到这个数以下就该让 LLM 补」。
 *
 * 1 条中文只是碰巧翻到的某个义项，指望它撑起「中文释义」这块标题不现实
 * （`tomorrow` 那种只剩闽南语的情况会被清洗成 0 条，但别的词可能留 1 条）。
 */
const MIN_UPSTREAM_ZH = 2
/** 等 LLM 的上限：查词是交互路径，宁缺勿卡 */
const AI_ZH_TIMEOUT_MS = 4500

function llmConfigured(): boolean {
  if (process.env.DEEPSEEK_API_KEY) return true
  return !!(
    process.env.CUSTOM_LLM_BASE_URL &&
    process.env.CUSTOM_LLM_API_KEY &&
    process.env.CUSTOM_LLM_MODEL
  )
}

/** 从 `web_translations` 列里读回之前生成的中文。 */

/**
 * 生成中文释义。
 *
 * 提示词要求「词性缩写 + 中文」，最多 4 条：给学习爱好者看的词典卡，
 * 要的是"这个词大概是什么意思"，不是抄一本词典。
 */
async function generateAiChinese(
  word: string,
  defs: { pos: string; meaning: string }[],
): Promise<string[]> {
  // 本地 ECDICT 已有权威中文释义时，前端优先直接渲染 ecdict.zh，无需再阻塞 1.5~4.5s 调大模型
  if ((lookupEcdict(word)?.zh.length ?? 0) > 0) return []
  if (!llmConfigured()) return []
  const refs = defs
    .slice(0, 4)
    .map((d) => `(${d.pos || "?"}) ${d.meaning}`)
    .join("\n")
  const run = (async () => {
    try {
      const raw = await llmCall({
        systemPrompt:
          "你是英汉词典编写助手。根据英文单词与英文释义给出简体中文释义，" +
          "每条以词性缩写开头（n. / v. / adj. / adv. / pron. / prep. / conj. / det.）。" +
          '只返回纯 JSON，不要 markdown：{"zh":["n. 猫","v. 呕吐"]}。最多 4 条，不要重复。',
        userMessage: `单词：${word}\n英文释义（参考）：\n${refs || "（无）"}`,
        temperature: 0.2,
      })
      const parsed = JSON.parse(extractJson(raw)) as { zh?: unknown }
      const list = Array.isArray(parsed?.zh) ? parsed.zh : []
      return list
        .filter((v): v is string => typeof v === "string")
        .map((v) => v.trim())
        .filter((v) => v !== "")
        .slice(0, 4)
    } catch (e) {
      console.error("dict ai zh failed:", word, e instanceof Error ? e.message : e)
      return []
    }
  })()
  // 超时保护：`llmCall` 自己没有 AbortSignal，这里用竞速兜底
  const timeout = new Promise<string[]>((resolve) => setTimeout(() => resolve([]), AI_ZH_TIMEOUT_MS))
  return Promise.race([run, timeout])
}

/**
 * 收一条同/反义词。
 *
 * 丢掉带冒号的那种 —— 上游把「分类名: 具体词」编成一条同义词，
 * 例如 dog 的 `"taxonomic names: Canis familiaris"`，直接铺成标签
 * 会变成一串看不懂的拉丁学名。单词本身仍然保留。
 */
function addTerm(set: Set<string>, term: string | undefined) {
  const t = (term ?? "").trim()
  if (!t || t.includes(":")) return
  set.add(t)
}

/** 一个词能带多少「其他读音」：`tomorrow` 上游有 17 条，全给就成了音标墙 */
const VARIANT_CAP = 8
/** 词形变化条数上限（`be` 那种不规则动词会有十来个） */
const FORM_CAP = 16

/**
 * 解析上游词条。
 *
 * 上游（Wiktionary 派生）给的字段比我们原来用的多得多，原来的实现只取了
 * `pos / translations / synonyms / examples`，把下面这些直接丢了：
 *
 *   · `forms`        词形变化（复数、过去式、过去分词…）——「查单词」最容易想到的一项
 *   · `antonyms`     反义词（词目级 + 义项级）
 *   · `senses[].subsenses`  更细的分义（`cat` 有 17 条，不展开等于丢了小半本词典）
 *   · `pronunciations` 里带地区标签的其他读音（苏格兰、加拿大、波士顿…）
 *   · `source.url`   词条出处（Wiktionary，CC BY-SA，本来就该给出来）
 *
 * 上限不是"截断数据"，而是"别把弹窗做成一张没法读的纸"：
 * 释义 20 条、同/反义词 20 条、例句 6 条、其他读音 8 条。
 */
export function parseDictionary(raw: RawResponse) {
  const entries = raw.entries ?? []
  const phonetic = pickPhonetic(entries, "us")
  const phoneticUk = pickPhonetic(entries, "uk")

  const pos: { pos: string; meaning: string }[] = []
  const translations: string[] = []
  /** 普通话释义单独攒：大杂烩的 "Chinese" 桶（含闽南语等）不能排在它前面 */
  const mandarin: string[] = []
  const synonyms = new Set<string>()
  const antonyms = new Set<string>()
  const examples: { en: string; zh: string }[] = []
  const forms: { word: string; tags: string[] }[] = []
  const variants: { text: string; tags: string[] }[] = []

  for (const e of entries) {
    const partOfSpeech = e.partOfSpeech ?? ""

    // 词目级的同/反义词先收：这份比义项级更全（cat 有 18 条）
    for (const syn of e.synonyms ?? []) addTerm(synonyms, syn)
    for (const ant of e.antonyms ?? []) addTerm(antonyms, ant)

    for (const f of e.forms ?? []) {
      const w = (f.word ?? "").trim()
      if (!w) continue
      // 同形的词形（"cat" 自己）没有信息量
      if (w.toLowerCase() === (raw.word ?? "").toLowerCase()) continue
      const tags = (f.tags ?? []).filter(Boolean)
      /**
       * 过滤 wiktionary 的表格占位产物。
       *
       * `be` 的词目里 forms 混着：
       *   {word:"no-table-tags", tags:["table-tags"]}
       *   {word:"glossary",     tags:["inflection-template"]}
       * 它们是维基模板的锚点，不是词形 —— 原样当"词形变化"展示就是脏数据。
       */
      if (tags.some((t) => t === "table-tags" || t === "inflection-template")) continue
      // 表格占位（value 是 "-" 那种）和带括号/空格的都不是词形
      if (/[[\]{}|\s]/.test(w)) continue
      if (!/[a-z]/i.test(w)) continue
      if (forms.some((x) => x.word === w)) continue
      forms.push({ word: w, tags })
    }

    // 其他读音：只要带标签的（苏格兰/加拿大/波士顿…），没标签的多是残片
    for (const p of e.pronunciations ?? []) {
      if (p.type !== "ipa" || !p.text) continue
      const text = p.text.trim()
      const tags = (p.tags ?? []).filter(Boolean)
      if (!tags.length) continue
      if (text === phonetic || text === phoneticUk) continue
      if (variants.some((v) => v.text === text)) continue
      variants.push({ text, tags })
    }

    /** 义项 + 它下面的分义，都算释义 */
    const flatten = (s: RawSense): RawSense[] => [s, ...(s.subsenses ?? [])]

    for (const top of e.senses ?? []) {
      for (const s of flatten(top)) {
        if (s.definition) {
          pos.push({ pos: partOfSpeech, meaning: s.definition })
        }
        for (const syn of s.synonyms ?? []) addTerm(synonyms, syn)
        for (const ant of s.antonyms ?? []) addTerm(antonyms, ant)
        for (const ex of s.examples ?? []) {
          if (ex) examples.push({ en: ex, zh: "" })
        }
        for (const t of s.translations ?? []) {
          const code = (t.language?.code ?? "").toLowerCase()
          if ((code === "cmn" || code === "zh") && t.word) {
            const cleaned = cleanChineseWord(t.word)
            if (!cleaned) continue
            // 普通话优先：先分开攒、最后合并 ——
            // 否则那个大杂烩的 "Chinese" 桶（含闽南语）会插在普通话前面
            if (isMandarin(t)) mandarin.push(cleaned)
            else if (!translations.includes(cleaned)) translations.push(cleaned)
          }
        }
      }
    }
  }

  return {
    phonetic,
    phoneticUk,
    pos: pos.slice(0, 20),
    // 有普通话就**只用**普通话：那个大杂烩的 "Chinese" 桶里混着闽南语
    // （明仔日 / 明仔载）—— 是汉字但不是普通话，作为"中文释义"展示会误导
    // 一个在学普通话的人。只有整条词目都不含普通话时才回退到通用桶。
    translations: Array.from(new Set(mandarin.length > 0 ? mandarin : translations)).slice(0, 30),
    synonyms: Array.from(synonyms).slice(0, 20),
    antonyms: Array.from(antonyms).slice(0, 20),
    forms: forms.slice(0, FORM_CAP),
    variants: variants.slice(0, VARIANT_CAP),
    examples: examples.slice(0, 6),
    /** 词条出处：Wiktionary 是 CC BY-SA，给出链接既是溯源也是署名 */
    sourceUrl: raw.source?.url ?? null,
  }
}

async function fetchFreeDictionary(word: string) {
  const url = `https://freedictionaryapi.com/api/v1/entries/en/${encodeURIComponent(word)}?translations=true`
  try {
    const res = await fetch(url, {
      headers: { Accept: "application/json" },
      // 上游挂了/被墙时不能让用户对着转圈干等：3s 封顶，超时后优先由本地 ECDICT 兜底返回
      signal: AbortSignal.timeout(3000),
      next: { revalidate: 0 },
    })
    if (!res.ok) return { ok: false as const, status: res.status }
    const data = (await res.json()) as RawResponse
    return { ok: true as const, data }
  } catch (e) {
    // TimeoutError = 8s 超时；其余（网络不通 / 非 JSON 响应）一律按 502 归入 lookup_failed
    const status = e instanceof Error && e.name === "TimeoutError" ? 504 : 502
    return { ok: false as const, status }
  }
}


/**
 * 挂上 ECDICT 的本地补强数据（`db/seed/ecdict-words.tsv`，MIT）。
 *
 * ── 为什么是"只加不改"──────────────────────────────────────────────────
 * 上游（Wiktionary）给的东西里有几样 ECDICT 给不了：英文义项分层、例句、
 * 同反义词、地区读音、CC BY-SA 出处。这些一旦被 ECDICT 覆盖就是**信息减少**。
 * 所以这里只在**上游空缺**时补音标（`payload.phonetic ?? ec.phonetic`），
 * 其余全部挂到独立的 `ecdict` 字段上，由界面决定怎么呈现。
 *
 * ── 为什么音标只在空缺时补 ─────────────────────────────────────────────
 * 上游区分英美两套（`phonetic` / `phoneticUk`），ECDICT 只有一套且不分口音。
 * 覆写会把"这是美音"这个信息弄丢，而详情页是把 🇺🇸 / 🇬🇧 分开渲染的。
 */
function attachEcdict(word: string, payload: Record<string, unknown>) {
  const ec = lookupEcdict(word)
  const base = { ...payload, ecdict: null as unknown }
  if (!ec) return base
  return {
    ...payload,
    phonetic: (payload.phonetic as string | null | undefined) ?? ec.phonetic,
    ecdict: {
      zh: ec.zh,
      tagLabels: ec.tagLabels,
      collins: ec.collins,
      oxford: ec.oxford,
      rank: ec.rank,
      forms: ec.forms,
      source: ec.source,
    },
  }
}

/**
 * 把上游/缓存里的各种松散形状收成 `WordFacts`，喂给详解生成。
 *
 * 为什么要收：三个分支（缓存重解析 / 有道 / Wiktionary）给出的 `pos`、`forms`
 * 形状并不完全一致（`forms` 有时是 `{word,tags}[]`、有时是 `string[]`），
 * 而 `WordFacts` 参与**指纹计算** —— 形状抖动会让指纹每次都变，等于每次都重生成。
 * 所以在这里一次性归一，generating 侧和指纹侧都只认这一份。
 */
function wordFactsOf(word: string, data: Record<string, unknown>): WordFacts {
  const asString = (v: unknown): string | null =>
    typeof v === "string" && v.trim() ? v.trim() : null
  const asStrings = (v: unknown): string[] =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, 12) : []

  const pos = Array.isArray(data.pos)
    ? (data.pos as unknown[])
        .map((item) => {
          if (!item || typeof item !== "object") return null
          const o = item as Record<string, unknown>
          const p = asString(o.pos)
          const m = asString(o.meaning)
          return p && m ? { pos: p, meaning: m } : null
        })
        .filter((x): x is { pos: string; meaning: string } => x !== null)
        .slice(0, 8)
    : []

  const examples = Array.isArray(data.examples)
    ? (data.examples as unknown[])
        .map((item) => {
          if (!item || typeof item !== "object") return null
          const o = item as Record<string, unknown>
          const en = asString(o.en)
          return en ? { en, zh: asString(o.zh) ?? "" } : null
        })
        .filter((x): x is { en: string; zh: string } => x !== null)
        .slice(0, 5)
    : []

  const forms = Array.isArray(data.forms)
    ? (data.forms as unknown[])
        .map((item) => {
          if (typeof item === "string") return item
          if (item && typeof item === "object") return asString((item as Record<string, unknown>).word)
          return null
        })
        .filter((x): x is string => !!x)
        .slice(0, 10)
    : []

  return {
    word,
    phonetic: asString(data.phonetic),
    phoneticUk: asString(data.phoneticUk),
    translations: asStrings(data.translations),
    pos,
    examples,
    forms,
  }
}

/**
 * 给返回体挂上「单词详解」（AI 生成的 13 段教学内容）。
 *
 * 三条规则：
 *   1. **缓存永远优先**。有旧版本内容也照样返回 —— 内容旧一点远好过一片空白，
 *      重生成是脚本和显式请求的事。
 *   2. **默认不打模型**。只有 `?details=1` 才现生成：查词是高频动作，
 *      打开词条就烧一次 LLM 会把成本曲线拉成直线（批量脚本负责预热）。
 *   3. 拿不到就返回 `null`，前端整块隐藏。绝不因为详解缺失让查词失败。
 */
async function attachWordDetails<T extends Record<string, unknown>>(
  word: string,
  payload: T,
  opts: { generate: boolean }
): Promise<T & { details: WordDetails | null }> {
  const cached = await readWordDetailsCache(word)
  if (cached) return { ...payload, details: cached.details }
  if (!opts.generate) return { ...payload, details: null }
  const facts = wordFactsOf(word, payload)
  return { ...payload, details: await ensureWordDetails(facts) }
}

export async function GET(request: NextRequest) {
  const session = await getSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  /**
   * 限流：每用户每分钟 60 次查词。
   *
   * 为什么要加：这个接口在「词典源没有中文」时会调一次 LLM（见 generateAiChinese）。
   * 结果按词缓存，所以正常使用是收敛的；但**没有限流时可以被枚举生僻词**，
   * 每词一次模型调用就是真金白银。60 次/分钟远高于人手点词的频率，也不影响正常使用。
   */
  const dictLimit = checkRateLimit("dict-word-user", session.userId, 60, 60_000)
  if (!dictLimit.allowed) {
    return NextResponse.json(
      { error: "查词过于频繁，请稍后再试", code: "rate_limited" },
      { status: 429 },
    )
  }

  const rawWord = request.nextUrl.searchParams.get("word") ?? ""
  const word = rawWord.trim().toLowerCase()
  // 只有显式要 `details=1` 时才现生成详解（见 attachWordDetails 的注释）
  const wantDetails = request.nextUrl.searchParams.get("details") === "1"
  if (!word || word.length > 64 || !/^[a-z][a-z'\- ]*$/i.test(word)) {
    return NextResponse.json({ error: "invalid_word" }, { status: 400 })
  }

  const [[cached], [inBook], preloadedDetails] = await Promise.all([
    db.select().from(wordDictionaryCache).where(eq(wordDictionaryCache.word, word)).limit(1),
    db
      .select({ id: wordbookItems.id })
      .from(wordbookItems)
      .where(and(eq(wordbookItems.userId, session.userId), eq(wordbookItems.word, word)))
      .limit(1),
    readWordDetailsCache(word),
  ])

  /**
   * 命中缓存：**有 `raw` 就按 raw 重新解析**。
   *
   * 为什么要重解析：缓存表的列只存了老字段（`pos/translations/synonyms/examples`），
   * 而「词形变化 / 反义词 / 其他读音 / 出处」这些新字段并没有对应列。
   * 加列要手工在生产库执行 DDL（本仓没有迁移执行器），而 `raw` 列本来就是
   * 完整的上游快照 —— 重新解析一遍（纯 CPU，几毫秒）就能拿到全部字段，
   * 一行 DDL 都不用改。老字段仍作兜底，`raw` 为空的历史行照旧能返回。
   */
  if (cached) {
    const reparsed = cached.raw ? parseDictionary(cached.raw as RawResponse) : null
    const merged = reparsed
      ? {
          ...reparsed,
          // 重新解析比列更新：列是**写入当时代码**的产物，老行里没有分义、
          // 没有 forms；同一个 `raw` 用当前解析器再算一遍只会更全。
          // 只有解析结果为空（原始数据被截断之类）时才退回列值兜底。
          phonetic: reparsed.phonetic ?? cached.phonetic,
          phoneticUk: reparsed.phoneticUk ?? cached.phoneticUk,
          translations:
            reparsed.translations.length > 0 ? reparsed.translations : (cached.translations ?? []),
          pos: reparsed.pos.length > 0 ? reparsed.pos : (cached.pos ?? []),
        }
      : {
          phonetic: cached.phonetic,
          phoneticUk: cached.phoneticUk,
          translations: cached.translations ?? [],
          pos: cached.pos ?? [],
          synonyms: cached.synonyms ?? [],
          antonyms: [],
          forms: [],
          variants: [],
          examples: cached.examples ?? [],
          sourceUrl: null,
        }
    /**
     * 中文：缓存列里可能已有 AI 生成的那份；没有的话在这里补一次并回写
     * （历史行本来就是"只有英文"的那批，顺手补齐，不用等用户重查第二次）。
     */
    let aiTranslations = readAiChinese(cached.webTranslations)
    let backfill: string[] | null = null
    const upstreamZh = merged.translations ?? []
    if (aiTranslations.length === 0 && upstreamZh.length < MIN_UPSTREAM_ZH) {
      const generated = await generateAiChinese(word, merged.pos ?? [])
      if (generated.length > 0) {
        aiTranslations = generated
        backfill = generated
      }
    }
    if (backfill) {
      void db
        .update(wordDictionaryCache)
        .set({ webTranslations: [{ key: AI_ZH_KEY, value: backfill }] })
        .where(eq(wordDictionaryCache.word, word))
        .catch(() => {})
    }

    const payload = {
      word,
      ...merged,
      aiTranslations,
      // 配图与词典正文无关，缓存命中也要带上（见 lib/word-images）
      imageUrl: getWordImage(word),
      inWordbook: !!inBook,
      cached: true,
    }
    const withDetails = preloadedDetails
      ? { ...payload, details: preloadedDetails.details }
      : wantDetails
        ? await attachWordDetails(word, payload, { generate: true })
        : { ...payload, details: null }
    return NextResponse.json(attachEcdict(word, withDetails))
  }

  /**
   * 有道词典优先（默认关闭，见 `src/lib/dict-youdao.ts` 文件头）。
   *
   * 两条硬约束决定了这段的所有写法：
   *   · 服务没开通就返回 `errorCode=110`，所以**没开开关时连这次请求都不发**；
   *   · 有道条款「严禁缓存返回数据」—— 这里**故意不写 `word_dictionary_cache`**。
   *     一旦把结果落库，既是违约，也会让"这份中文到底谁给的"永远无法追溯。
   *
   * 取不到（未配置 / 未开通 / 超时 / 不是词）就静默落到下面的 Wiktionary 主上游，
   * 用户侧只会感知到"这次中文薄一点"，不会看到错误。
   */
  if (isYoudaoDictEnabled()) {
    const youdao = await fetchYoudaoDict(word)
    if (youdao.ok) {
      return NextResponse.json(attachEcdict(word, await attachWordDetails(word, {
        word,
        ...youdao.data,
        aiTranslations: [],
        imageUrl: getWordImage(word),
        inWordbook: !!inBook,
        cached: false,
        source: "youdao",
      }, { generate: wantDetails })))
    }
  }

  const result = await fetchFreeDictionary(word)
  if (!result.ok) {
    // 上游超时或未收录，但本地 ECDICT 命中时，立即返回本地词典 + 词图，不让用户吃报错
    const localEc = lookupEcdict(word)
    if (localEc) {
      return NextResponse.json(
        attachEcdict(word, {
          word,
          phonetic: localEc.phonetic,
          phoneticUk: null,
          translations: [],
          pos: [],
          synonyms: [],
          antonyms: [],
          forms: [],
          variants: [],
          examples: [],
          sourceUrl: null,
          aiTranslations: [],
          imageUrl: getWordImage(word),
          inWordbook: !!inBook,
          cached: false,
          details: preloadedDetails?.details ?? null,
        }),
      )
    }
    if (result.status === 404) {
      return NextResponse.json({ error: "not_found", word, inWordbook: !!inBook }, { status: 404 })
    }
    return NextResponse.json({ error: "lookup_failed", status: result.status }, { status: 502 })
  }

  const parsed = parseDictionary(result.data)
  if (parsed.pos.length === 0 && parsed.translations.length === 0) {
    return NextResponse.json({ error: "empty_result", word, inWordbook: !!inBook }, { status: 404 })
  }
  // 上游一条中文都没有 → 让 LLM 补（未配 key / 失败就当没有，不影响查词）
  const aiTranslations =
    parsed.translations.length < MIN_UPSTREAM_ZH ? await generateAiChinese(word, parsed.pos) : []

  await db.insert(wordDictionaryCache).values({
    word,
    phonetic: parsed.phonetic,
    phoneticUk: parsed.phoneticUk,
    translations: parsed.translations,
    pos: parsed.pos,
    synonyms: parsed.synonyms,
    examples: parsed.examples,
    webTranslations: aiTranslations.length > 0 ? [{ key: AI_ZH_KEY, value: aiTranslations }] : null,
    raw: result.data as unknown as object,
  }).onDuplicateKeyUpdate({
    set: {
      phonetic: parsed.phonetic,
      phoneticUk: parsed.phoneticUk,
      translations: parsed.translations,
      pos: parsed.pos,
      webTranslations: aiTranslations.length > 0 ? [{ key: AI_ZH_KEY, value: aiTranslations }] : null,
      synonyms: parsed.synonyms,
      examples: parsed.examples,
    },
  })

  return NextResponse.json(attachEcdict(word, await attachWordDetails(word, {
    word,
    phonetic: parsed.phonetic,
    phoneticUk: parsed.phoneticUk,
    translations: parsed.translations,
    pos: parsed.pos,
    synonyms: parsed.synonyms,
    antonyms: parsed.antonyms,
    forms: parsed.forms,
    variants: parsed.variants,
    examples: parsed.examples,
    sourceUrl: parsed.sourceUrl,
    aiTranslations,
    imageUrl: getWordImage(word),
    inWordbook: !!inBook,
    cached: false,
  }, { generate: wantDetails })))
}
