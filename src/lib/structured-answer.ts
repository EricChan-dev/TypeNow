/**
 * 结构化答案视图（「看答案」浮层 + 复习屏的语法结构视图）。
 *
 * 结构视图把句子按成分切成
 * 一串 `<span class="answer-component component-<type>">`，每块里再嵌
 * `.component-label`（「主语」）/`.component-text`（内部是 `.clickable-word`）/
 * `.component-phonetics`（音标）/`.component-meaning`（成分释义）；没有成分
 * 标签的块降级成 `.answer-component-plain`。外层容器：hint 浮层用
 * `.structured-answer`，复习屏用 `.structure-view-wrapper`。
 *
 * 这里把同一套逻辑抽成**纯函数返回数据**，由 React 渲染（不拼 HTML 字符串 ——
 * 句子来自用户可编辑的题库，拼串就得自己负责转义）。CSS 类名与嵌套结构
 * 保持稳定，既有样式表可直接生效。
 *
 * ## 设计要点：成分的单词下标来自数据库
 *
 * 成分的 `data-word-start/end` **不是**顺序累加每个片段的单词数现算出来的：
 * 本来就是权威下标（而且已实测与 `dictationTokens()` 的切法完全一致）。
 *
 * 这不是可有可无的替换：我们的结构数据**允许有缺口**，顺序累加会算错。
 * 实测 `They are often used to decorate windows and doors during festivals`
 * 的成分是 `They[0-0] / often[2-2] / to decorate…[4-8] / during…[9-10]`
 * —— 下标 1（are）与 3（used）没有任何成分覆盖。顺序累加会把 often 算成
 * 1、把 to decorate… 算成 2..5，于是**聚焦时高亮的成分全都是错的**。
 * 用 `start/end` 才能让「聚焦第 N 格 → 高亮第 N 格所属成分」成立。
 */
import type { Sentence, SentenceComponent, Word } from "@/types"
import type { Accent } from "@/lib/annotated-sentence"
import { extractPhonetic } from "@/lib/annotated-sentence"
import { wrapPhonetic } from "@/lib/dict-display"
import { normalizeQuotes } from "@/lib/dictation-tokens"

/** `.component-text` 里的一小段：可能可点（`query` 非空），也可能是标点/空白。 */
export interface ClickableToken {
  text: string
  /** 查词键（原形，小写）；null 表示这段不可点。 */
  query: string | null
}

/** 一个句子成分块。 */
export interface StructuredPart {
  /** 成分原文（保留原始大小写与标点）。 */
  text: string
  /** 英文成分类型，小写（subject/predicate/…）；空串表示数据里没有。 */
  componentType: string
  /** 中文标签（主语/谓语/…）。**空串表示走 `.answer-component-plain` 分支。** */
  label: string
  /**
   * 成分的中文（`.component-meaning`，2026-11 起默认展示这一行）。
   *
   * 来源优先级见 `resolveTranslation()`：LLM 生成的 `translation` > 短语级
   * `chunks[].chinese` > 单词 `words[].chinese` > 逐词拼装。空串表示一条都
   * 没拿到，UI 回落展示 `explanation`。
   */
  translation: string
  /** 这条中文是怎么来的 —— UI 用它区分「短语翻译」与「逐词拼装」。 */
  translationSource: ComponentTranslationSource
  /**
   * 语法说明 —— **不再直接展示**，改为点/悬浮成分时进下方说明栏。
   * 空串表示该成分没有说明。
   */
  explanation: string
  /**
   * 旧字段，等价于 `explanation`。
   *
   * @deprecated 用 `explanation`；保留是因为 `meaning` 这个名字在渲染层与
   * 测试里已经用了一轮，改名会连带改一片无意义的差异。
   */
  meaning: string
  /**
   * `data-word-start` / `data-word-end`。`null` 表示**禁用高亮** ——
   * 存在以撇号开头的片段时整句都不输出这两个属性
   * （缩写的切法与输入框不兼容，高亮会错位）。
   */
  wordStart: number | null
  wordEnd: number | null
  /** 缩写后半截（`'s` / `'re`），CSS 用它拉近与前词的间距。 */
  contractionSuffix: boolean
  tokens: ClickableToken[]
  /** 该成分每个词的音标（查不到的词不占位）。 */
  phonetics: string[]
  /** 句末标点（只挂在最后一个非空成分上）；空串表示不补。 */
  trailingPunctuation: string
  /**
   * 缩写后缀且查不到音标时，插一个 `visibility:hidden` 的占位 span，
 * 让它的中文释义与相邻成分对齐。
   */
  phoneticsPlaceholder: boolean
}

export interface StructuredAnswer {
  /** false 表示数据缺失/不一致降级 —— 调用方应渲染 `.answer-text-plain`。 */
  structured: boolean
  plainText: string
  parts: StructuredPart[]
}

/**
 * 成分中文的来源。
 *
 *   · `ai`    —— LLM 按整句生成的成分翻译（写回 `sentence_structure[].translation`）
 *   · `chunk` —— 命中 `chunks[].chinese`（短语级，质量仅次于 ai）
 *   · `word`  —— 单成分就是一个词，取 `words[].chinese`
 *   · `gloss` —— 逐词中文用 `·` 拼起来（能读，但不是真正的短语翻译）
 *   · `""`    —— 一条都没拿到
 */
export type ComponentTranslationSource = "ai" | "chunk" | "word" | "gloss" | ""

// ─── 纯文本工具 ───────────────────────────────────────────────────────────────

/**
 * 归一化用于比对的句子：小写、弯引号转直引号、只留字母数字空格撇号。
 * 标点/空格差异都会被抹平。
 */
export function normalizeSentenceForComparison(text: string | null | undefined): string {
  if (!text) return ""
  return normalizeQuotes(text)
    .toLowerCase()
    .replace(/[^a-z0-9'\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
}

/** 把 fragments 还原成一句话用于比对；以撇号开头的片段与前词直接拼接。 */
export function buildFragmentsTextForComparison(
  fragments: Array<{ text?: string | null }> | null | undefined,
): string {
  if (!Array.isArray(fragments) || fragments.length === 0) return ""
  let merged = ""
  for (const f of fragments) {
    const fragmentText = (f.text ?? "").trim()
    if (!fragmentText) continue
    if (/^['\u2018\u2019]/.test(fragmentText)) {
      merged += fragmentText
      continue
    }
    merged += (merged ? " " : "") + fragmentText
  }
  return merged
}

/** 提取句末标点（含结尾引号/括号）。 */
export function extractSentenceTerminalPunctuation(text: string | null | undefined): string {
  if (!text) return ""
  const match = text.trim().match(/([.!?。！？]+["'”’）)\]]*)$/)
  return match ? match[1] : ""
}

/** 文本是否已自带句末标点。 */
export function hasSentenceTerminalPunctuation(text: string | null | undefined): boolean {
  if (!text) return false
  return /[.!?。！？]["'”’）)\]]*$/.test(text.trim())
}

// ─── 可点击单词 ───────────────────────────────────────────────────────────────

const WORD_RE = /([a-zA-Z]+(?:'[a-zA-Z]+)?)/g

/** 缩写取原形：`don't`→`do`、`Farmer's`→`farmer`。 */
function queryFor(lower: string): string {
  if (lower.endsWith("n't")) return lower.slice(0, -3)
  if (lower.includes("'")) return lower.split("'")[0]
  return lower
}

/**
 * 把一个成分的文本切成「可点/不可点」的小段。
 *
 * **不含空格**的文本走特殊分支（整段当一个词处理，避免正则把
 * `trees` 之类切错），含空格的才走 `[a-zA-Z]+(?:'[a-zA-Z]+)?` 正则。
 * 两个分支对单字母词的处理不一致（特殊分支不过滤长度），保持原样。
 */
export function clickableTokens(text: string): ClickableToken[] {
  if (!text) return []
  const trimmed = text.trim()
  if (!trimmed.includes(" ")) {
    const cleanText = trimmed.replace(/^[.,!?;:"()—]+|[.,!?;:"()—]+$/g, "")
    if (cleanText.length > 0 && /[a-zA-Z]/.test(cleanText)) {
      const at = trimmed.indexOf(cleanText)
      const out: ClickableToken[] = []
      if (at > 0) out.push({ text: trimmed.slice(0, at), query: null })
      out.push({ text: cleanText, query: queryFor(cleanText.toLowerCase()) })
      const tail = at + cleanText.length
      if (tail < trimmed.length) out.push({ text: trimmed.slice(tail), query: null })
      return out
    }
  }

  const out: ClickableToken[] = []
  let last = 0
  WORD_RE.lastIndex = 0
  let m: RegExpExecArray | null
  while ((m = WORD_RE.exec(text)) !== null) {
    const match = m[1]
    if (m.index > last) out.push({ text: text.slice(last, m.index), query: null })
    const lower = match.toLowerCase()
    // 单字母不查词，a / i 除外
    if (match.length < 2 && lower !== "a" && lower !== "i") {
      out.push({ text: match, query: null })
    } else {
      out.push({ text: match, query: queryFor(lower) })
    }
    last = m.index + match.length
  }
  if (last < text.length) out.push({ text: text.slice(last), query: null })
  // 整段没有任何词时仍保留原文，避免渲染成空
  if (out.length === 0) out.push({ text, query: null })
  return out
}

// ─── 音标 ────────────────────────────────────────────────────────────────────

/**
 * 词 → 音标队列。同一个词出现多次时按**出现顺序**逐条消费
 * （队列用 `shift()` 逐条出队）。
 */
function buildPhoneticQueues(
  words: Word[] | null | undefined,
  accent: Accent,
): Map<string, string[]> | null {
  if (!Array.isArray(words) || words.length === 0) return null
  const map = new Map<string, string[]>()
  for (const w of words) {
    const word = normalizeQuotes(w.english ?? "").toLowerCase().trim()
    if (!word) continue
    // 入队时就带斜杠：结构视图直接 `join(" ")` 输出，渲染处不再处理
    const phonetic = wrapPhonetic(extractPhonetic(w.phonetic, accent), "slash")
    const list = map.get(word)
    if (list) list.push(phonetic)
    else map.set(word, [phonetic])
  }
  return map.size > 0 ? map : null
}

const CONTRACTION_SUFFIXES = ["'s", "'re", "'ve", "'ll", "'d", "'t", "'m"]

/** 取一个词的音标，带缩写回溯与短语拆分。 */
function phoneticForWord(map: Map<string, string[]> | null, word: string): string {
  if (!map) return ""
  const cleaned = normalizeQuotes(word).replace(/[.,!?;:"()—\-]/g, "").trim()
  if (!cleaned) return ""
  // 缩写后缀（'s / 're …）跳过：音标已由基词查找消费
  if (/^['\u2018\u2019][a-z]*$/i.test(cleaned)) return ""

  const key = cleaned.toLowerCase()
  const entries = map.get(key)
  if (entries && entries.length > 0) return entries.shift() ?? ""

  // 整体匹配失败 → 缩写回溯（what → what's / what're …）
  for (const suffix of CONTRACTION_SUFFIXES) {
    const cEntries = map.get(key + suffix)
    if (cEntries && cEntries.length > 0) return cEntries.shift() ?? ""
  }

  // 仍失败 → 拆成多个词逐个匹配（短语场景）
  const parts = cleaned.split(/\s+/).filter((w) => w.length > 0)
  if (parts.length <= 1) return ""
  const got: string[] = []
  for (const w of parts) {
    const p = phoneticForWord(map, w)
    if (p) got.push(p)
  }
  return got.join(" ")
}

// ─── 成分中文 ────────────────────────────────────────────────────────────────

/**
 * 成分文本的归一化键：小写、去标点、压空白。
 *
 * 「成分」与「短语（chunks）」是两套独立标注，同一个短语在两边常常只差结尾
 * 标点（成分 `or that white one` vs 短语 `or that white one?`），所以匹配前
 * 一律走这里。**服务端写回 LLM 翻译时用的是同一个键**，两边必须一致。
 */
export function normalizeComponentKey(text: string | null | undefined): string {
  if (!text) return ""
  return normalizeQuotes(text)
    .toLowerCase()
    .replace(/[^a-z0-9'\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
}

/**
 * 清洗 `words[].chinese` 这类「词典式短释义」。
 *
 * 线上词表里的中文并不总是干净的一个词，实测有：
 *   `pick up（短语动词）: 捡起`      → 取冒号后的正文：捡起
 *   `迹象（复数）`                  → 去括注：迹象
 *   `明天（名词）`                  → 明天
 * 不清洗直接拼，界面上就会出现「可能·pick up（短语动词）: 捡起」这种四不像。
 */
export function cleanGloss(raw: string | null | undefined): string {
  let s = String(raw ?? "").trim()
  if (!s) return ""
  const colon = Math.max(s.lastIndexOf("："), s.lastIndexOf(":"))
  if (colon >= 0 && colon < s.length - 1) s = s.slice(colon + 1)
  s = s.replace(/（[^）]*）/g, "").replace(/\([^)]*\)/g, "")
  s = s.replace(/\s+/g, " ")
  return s.replace(/^[\s，、；;,.:：]+/, "").replace(/[\s，、；;,.:：]+$/, "").trim()
}

/**
 * 逐词拼装最多几个词。
 *
 * 超过就不拼了：逐词中文没有语序调整（`ahead of time` → 「提前·的·时间」），
 * 两个词还能读，五个词以上纯属误导 —— 那部分回落到显示语法说明。
 * 实测样本里 ≥5 词的成分占 6%。
 */
export const GLOSS_MAX_WORDS = 4

interface ResolvedTranslation {
  translation: string
  source: ComponentTranslationSource
}

/**
 * 造一个「成分 → 中文」的解析器（按 §来源优先级 逐级回退）。
 *
 * @param sentence 句子，读 `chunks` / `words`
 * @param aiByKey  LLM 刚返回、还没写回库的成分翻译（键是 `normalizeComponentKey`）
 * @param hideGuesses **正在等 LLM 成分翻译**时置 true（见 hideGuesses 的调用方注释）。
 *   此时第 ②③④ 级兜底一律不命中、返回空 —— 否则用户会先看到一份逐词拼的中文，
 *   请求回来又被换成另一份，读起来像「同一句里出现了两种翻译」。
 */
export function buildTranslationResolver(
  sentence: Sentence | null | undefined,
  aiByKey?: Record<string, string> | null,
  hideGuesses = false,
): (fragment: SentenceComponent) => ResolvedTranslation {
  const chunkMap = new Map<string, string>()
  for (const chunk of sentence?.chunks ?? []) {
    const key = normalizeComponentKey(chunk?.text)
    const zh = (chunk?.chinese ?? "").trim()
    // 同一短语出现多次时保留第一条：chunks 是层级累积的，先到的更接近原子短语
    if (key && zh && !chunkMap.has(key)) chunkMap.set(key, zh)
  }

  const words = Array.isArray(sentence?.words) ? sentence.words : []
  /**
   * ⚠️ 按「真词」过滤掉标点条目。
   *
   * 接口下发的 `words` 是 `alignWordsWithEnglish()` 的产物：它以
   * `tokenizeEnglish(english)` 为骨架，**每个标点也占一条**（pos=`标点`）。
   * 而成分的 `start/end` 是 `dictationTokens()` 口径的下标 —— 那里标点被抹掉、
   * 不占位。两者直接对下标会错位，`Yes , we will` 的 `we`（start=1）会取到
   * `words[1]`（那条逗号），翻译直接串词。
   *
   * 判据「至少含一个字母或数字」与 `word-align.ts` 的 `WORD_RE` 同一口径。
   */
  const realWords = words.filter((w) => /[a-zA-Z0-9]/.test(String(w?.english ?? "")))
  const aiMap = new Map<string, string>()
  for (const [k, v] of Object.entries(aiByKey ?? {})) {
    const key = normalizeComponentKey(k)
    const zh = (v ?? "").trim()
    if (key && zh) aiMap.set(key, zh)
  }

  const wordZhAt = (index: number): string => {
    const w = realWords[index] as (Word & { definition?: string | null }) | undefined
    if (!w) return ""
    return cleanGloss(w.chinese) || cleanGloss(w.definition)
  }

  return (fragment) => {
    const key = normalizeComponentKey(fragment?.text)
    if (!key) return { translation: "", source: "" }

    // ① LLM 翻译：库里写回的那份优先，其次是本次刚拿到的。
    // 库里已有的这份**不受 hideGuesses 影响**：它是最终答案，先显示它不存在
    // 「等下被换掉」的问题，也没理由让用户为它多等一次请求。
    const stored = (fragment.translation ?? "").trim()
    if (stored) return { translation: stored, source: "ai" }
    const fresh = aiMap.get(key)
    if (fresh) return { translation: fresh, source: "ai" }

    // 等 LLM 期间不再逐级猜：与其先亮一份「提前·的·时间」再整行换成
    // 「提前」，不如这一格先空着 —— 空着是「还没出」，换字是「刚才那句是错的」。
    if (hideGuesses) return { translation: "", source: "" }

    // ② 短语级翻译（chunks）
    const chunkZh = chunkMap.get(key)
    if (chunkZh) return { translation: chunkZh, source: "chunk" }

    const start = typeof fragment.start === "number" ? fragment.start : -1
    const end = typeof fragment.end === "number" ? fragment.end : start
    if (start < 0) return { translation: "", source: "" }

    // ③ 单成分就是一个词
    const tokens = key.split(" ").filter(Boolean)
    if (tokens.length === 1) {
      const zh = wordZhAt(start)
      return zh ? { translation: zh, source: "word" } : { translation: "", source: "" }
    }

    // ④ 逐词拼装（限长，且区间内每个词都要有中文，否则宁可空着）
    if (tokens.length > GLOSS_MAX_WORDS) return { translation: "", source: "" }
    const glosses: string[] = []
    for (let i = start; i <= end; i++) {
      const zh = wordZhAt(i)
      if (!zh) return { translation: "", source: "" }
      glosses.push(zh)
    }
    if (glosses.length === 0) return { translation: "", source: "" }
    return { translation: glosses.join("·"), source: "gloss" }
  }
}

// ─── 主入口 ────────────────────────────────────────────────────────────────

/** 数据缺失/不一致时的降级结果（`.answer-text-plain`）。 */
function plainAnswer(text: string): StructuredAnswer {
  return { structured: false, plainText: text, parts: [] }
}

/**
 * 构造结构化答案。
 *
 * @param sentence      句子（读 `english` / `sentenceStructure` / `chunks` / `words`）
 * @param accent 音标口音（默认美音）
 * @param enableFallback 结构与原句不一致时是否降级为纯文本。
 * 两种调用口径是**有意**区分的：练习中「看答案」传 `true`（宁可给纯文本也
 *   不能给错的标注），复习/学习界面传 `false`（即使不一致也照渲结构）。
 * @param aiTranslations LLM 刚返回、还没写回库的成分中文（键 `normalizeComponentKey`）。
 * 只在「首次查看、接口刚拉回来」时传；下次进页面时 `sentence_structure` 里
 * 已经有 `translation`，不再需要它。
 * @param opts.hideGuesses 正在等 LLM 成分翻译时置 true：没有库里那份的成分
 *   先显示为空，而不是先亮一份逐词拼的猜测再被换成正式翻译（练习页的
 *   「翻译先是一段文本、马上变成另一段」就是它）。请求失败时调用方要把
 *   pending 清掉，猜测才会回来 —— 宁可晚一点出，也不要先错后对。
 */
export interface BuildStructuredAnswerOptions {
  hideGuesses?: boolean
}

export function buildStructuredAnswer(
  sentence: Sentence | null | undefined,
  accent: Accent = "us",
  enableFallback = false,
  aiTranslations?: Record<string, string> | null,
  opts?: BuildStructuredAnswerOptions,
): StructuredAnswer {
  const fallbackText = sentence?.english ?? ""
  const raw = sentence?.sentenceStructure
  if (!raw || !Array.isArray(raw) || raw.length === 0) return plainAnswer(fallbackText)

  try {
    let fragments: SentenceComponent[] = raw
    let fragmentsText = buildFragmentsTextForComparison(fragments)
    const originalNormalized = normalizeSentenceForComparison(fallbackText)
    let fragmentsNormalized = normalizeSentenceForComparison(fragmentsText)

    // 容错：结构与原句不一致时，先试「结构在句首多补了一个隐含主语 You」
    // （祈使句常见），去掉它再比一次。
    if (
      originalNormalized &&
      fragmentsNormalized &&
      originalNormalized !== fragmentsNormalized
    ) {
      const firstNonEmpty = fragments.findIndex((f) => (f.text ?? "").trim() !== "")
      if (firstNonEmpty >= 0) {
        const first = fragments[firstNonEmpty]
        const firstText = normalizeSentenceForComparison(first.text)
        const firstType = (first.type ?? "").toLowerCase().trim()
        const isImplicitYou =
          firstText === "you" &&
          (firstType === "subject" || firstType === "pronoun" || firstType === "nsubj" || firstType === "")
        if (isImplicitYou && !originalNormalized.startsWith("you ")) {
          const trimmed = fragments.slice(firstNonEmpty + 1)
          const trimmedText = buildFragmentsTextForComparison(trimmed)
          if (normalizeSentenceForComparison(trimmedText) === originalNormalized) {
            fragments = trimmed
            fragmentsText = trimmedText
            fragmentsNormalized = normalizeSentenceForComparison(trimmedText)
          }
        }
      }
    }

    if (
      originalNormalized &&
      fragmentsNormalized &&
      originalNormalized !== fragmentsNormalized &&
      enableFallback
    ) {
      return plainAnswer(fallbackText)
    }

    // 存在以撇号开头的成分 → 分段切法与输入框不兼容，整句禁用高亮属性。
    const hasContractionSplit = fragments.some((f) => /^['\u2018\u2019]/.test((f.text ?? "").trim()))

    const terminalPunctuation = extractSentenceTerminalPunctuation(fallbackText)
    const shouldAppendTerminalPunctuation =
      terminalPunctuation !== "" && !hasSentenceTerminalPunctuation(fragmentsText)

    let lastNonEmptyIndex = -1
    for (let i = fragments.length - 1; i >= 0; i--) {
      if ((fragments[i].text ?? "").trim()) {
        lastNonEmptyIndex = i
        break
      }
    }

    const phoneticMap = buildPhoneticQueues(sentence?.words, accent)
    // 成分中文：LLM > 短语(chunks) > 单词(words) > 逐词拼装，逐级回退。
    const resolveTranslation = buildTranslationResolver(
      sentence,
      aiTranslations,
      opts?.hideGuesses ?? false,
    )

    const parts: StructuredPart[] = []
    fragments.forEach((f, index) => {
      const text = f.text ?? ""
      if (!text.trim()) return

      const componentType = (f.type ?? "").trim().toLowerCase()
      const explanation = (f.explanation ?? "").trim()
      // 中文标签直接用库里的 role（已是「主语/谓语/…」）。
 // role 比英文 type 更权威（比如认识 predicative=表语）。
      const label = (f.role ?? "").trim() || componentType
      const { translation, source } = resolveTranslation(f)

      const trimmedText = text.trim()
      const contractionSuffix = /^['\u2018\u2019]/.test(trimmedText)

      const wordStart = hasContractionSplit ? null : (f.start ?? 0)
      const wordEnd = hasContractionSplit ? null : Math.max(f.start ?? 0, f.end ?? f.start ?? 0)

 // 逐个词的音标（按顺序消费，与输入框口径一致）
      const componentWords = trimmedText.split(/\s+/).filter((w) => w.length > 0)
      const phonetics = componentWords
        .map((w) => phoneticForWord(phoneticMap, w))
        .filter((p) => p !== "")

      parts.push({
        text,
        componentType,
        label,
        translation,
        translationSource: source,
        explanation,
        meaning: explanation,
        wordStart,
        wordEnd,
        contractionSuffix,
        tokens: clickableTokens(text),
        phonetics,
        trailingPunctuation:
          index === lastNonEmptyIndex && shouldAppendTerminalPunctuation ? terminalPunctuation : "",
        phoneticsPlaceholder: contractionSuffix && phonetics.length === 0,
      })
    })

    return { structured: true, plainText: fallbackText, parts }
  } catch {
    return plainAnswer(fallbackText)
  }
}
