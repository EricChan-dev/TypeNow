/**
 * 课节句子「words + chunks」懒生成的纯函数层：提示词构建 + LLM 输出校验。
 *
 * ── 为什么存在 ────────────────────────────────────────────────────────────────
 *
 * 教材同步（school_sync）的新建课程只有句子原文，words / chunks 全空，导致：
 * 核心词汇/短语派生不出（详情页空态文案）、学习计划按 isNotNull(sentences.words)
 * 过滤会整门缺席、分段练习退化为整句听写。决议（用户 m01553/m01554）：不做批量
 * 回填，沿用课节 AI 分析（/api/lessons/[id]/ai）的同一条策略——**首次被使用时
 * 实时生成，产物写回 sentences 列当缓存，后续用户零成本命中**。
 *
 * 本文件是无副作用的纯函数（与 lib/course-ai.ts 同一理由）：决定「什么能进库」
 * 的规则必须可单测。模型输出逐句校验，合法的照存；words 非法的句子整句放弃
 * （words 留 NULL，下次展开自然重试），绝不降级造假。
 *
 * ── 契约（与库里既有数据同构，绝不能漂移）──────────────────────────────────
 *
 * words：expand-lessons.ts 的原始契约 —— 逐词 {english 原样, chinese 词义,
 *   phonetic {uk,us} IPA 不带斜杠（不确定给 null）, pos 只能取 UD 白名单}；
 *   标点也是一项，pos=PUNCT、chinese/phonetic=null。
 * chunks：analyze-chunks.ts 写库的扁平形态 [{text, order, chinese}...] ——
 *   base 2-6 个连续意群（text 逐字符来自原句、按顺序、拼接==原句）在前，
 *   相邻合并与整句依次续号在后；base 校验失败时整句兜底（练习侧退化=整句
 *   听写，与 chunks 为 NULL 等价；短语面板由 isUsablePhrase 挡掉整句不污染）。
 */

/** 单次 LLM 调用最多生成几句——控制首访延迟（实测 flash 12 句 ~15-25s）。 */
export const FILL_BATCH_SIZE = 12

/** words[].pos 的 UD 白名单（与 expand-lessons.ts 同一份，SYM/X 不给模型）。 */
export const UD_POS = new Set([
  "ADJ", "ADP", "ADV", "AUX", "CCONJ", "DET", "INTJ",
  "NOUN", "NUM", "PART", "PRON", "PROPN", "PUNCT", "SCONJ", "VERB",
])

export interface FillSentenceInput {
  id: string
  english: string
  chinese: string | null
}

/** 与 sentences.words 列同构的单词条目。 */
export interface FillWord {
  english: string
  chinese: string | null
  /** 只在 uk/us 齐全时是对象；半缺或不齐全时为 null（库里无残缺对象形态）。 */
  phonetic: { uk: string; us: string } | null
  /** 白名单内的 UD 标签；模型给了白名单外的词性时归为 "X"（UD 的「未归类」）。 */
  pos: string
}

/** 与 sentences.chunks 列同构的分段条目（扁平、带 order）。 */
export interface FillChunk {
  text: string
  order: number
  chinese: string
}

export interface FillResult {
  words: FillWord[]
  chunks: FillChunk[]
}

const MAX_WORDS_PER_SENTENCE = 60

/** 归一化比对：大小写、空白、标点全部容忍（analyze-chunks.ts 同一口径）。 */
function normComparable(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "")
}

// ─── 提示词 ───────────────────────────────────────────────────────────────────

export function buildFillPrompt(sentences: readonly FillSentenceInput[]): {
  systemPrompt: string
  userMessage: string
} {
  const systemPrompt = `你是英语教材编辑，为教材例句标注「逐词词表」和「意群切分」，供英语学习产品使用。只返回纯 JSON，不要 markdown 代码块或任何说明文字。

输入是若干句子（id / english / chinese）。对每个 id 返回：

{
  "items": [
    {
      "id": "原样返回输入的 id",
      "words": [
        { "english": "原句里的词（保持原大小写）", "chinese": "词义中文（标点给 null）", "phonetic": { "uk": "英式音标或null", "us": "美式音标或null" }, "pos": "词性" }
      ],
      "chunks": {
        "base": [ { "text": "原句里的连续片段", "chinese": "该片段的中文" } ],
        "combos": [ { "text": "相邻片段合并后的较大片段", "chinese": "中文" } ]
      }
    }
  ]
}

words 规则：
- 逐词给出 english（原样，含标点项）、chinese（词义；标点的 chinese/phonetic 给 null）、phonetic（{"uk","us"} IPA 不带斜杠，无法确定给 null）、pos。
- pos 只能取：ADJ ADP ADV AUX CCONJ DET INTJ NOUN NUM PART PRON PROPN PUNCT SCONJ VERB。标点用 PUNCT。

chunks 规则：
- base：2-6 个连续意群，按原句顺序；text 必须逐字符来自原句（只能在词边界切分、以单空格相连），全部 base 拼接后与原句完全一致。
- combos：base 中相邻 1-3 个片段合并成的较大片段，给 1-3 个；text 同样逐字符来自原句。
- 整句档系统会自动补，不要输出整句。`
  const userMessage = JSON.stringify(
    sentences.map(({ id, english, chinese }) => ({ id, english, chinese })),
  )
  return { systemPrompt, userMessage }
}

// ─── 输出校验 ─────────────────────────────────────────────────────────────────

/** 从模型原文剥 JSON（与 lib/llm 的 extractJson 同逻辑；此处保持零依赖）。 */
function sliceJson(raw: string): string {
  const fence = raw.match(/```(?:json)?\s*([\s\S]*?)```/)
  const text = fence ? fence[1] : raw
  const start = text.indexOf("{")
  const end = text.lastIndexOf("}")
  if (start !== -1 && end > start) return text.slice(start, end + 1)
  const arrStart = text.indexOf("[")
  const arrEnd = text.lastIndexOf("]")
  if (arrStart !== -1 && arrEnd > arrStart) return text.slice(arrStart, arrEnd + 1)
  return text
}

function normPhonetic(v: unknown): { uk: string; us: string } | null {
  if (!v || typeof v !== "object") return null
  const o = v as Record<string, unknown>
  const pick = (x: unknown): string | null =>
    typeof x === "string" && x.trim() ? x.trim() : null
  const uk = pick(o.uk)
  const us = pick(o.us)
  // 只在 uk/us 齐全时保留对象形态：库里对象形态从不带 null 字段（实测 1774 行 0 例，
  // schema 的 $type 也是这么声明的）；半缺时整体归 null——「无音标」是既有的一等
  // 状态，展示侧本就有占位样式，比引入一种新的残缺形态安全。
  return uk && us ? { uk, us } : null
}

/** 单句 words 校验：非法条目剔掉；整句无有效词返回 null（该句留 NULL 待重试）。 */
function validateWords(rawWords: unknown): FillWord[] | null {
  if (!Array.isArray(rawWords) || rawWords.length === 0) return null
  const out: FillWord[] = []
  for (const w of rawWords.slice(0, MAX_WORDS_PER_SENTENCE)) {
    if (!w || typeof w !== "object") continue
    const o = w as Record<string, unknown>
    const english = typeof o.english === "string" ? o.english.trim() : ""
    if (!english) continue
    const chinese = typeof o.chinese === "string" && o.chinese.trim() ? o.chinese.trim() : null
    const phonetic = normPhonetic(o.phonetic)
    const posRaw = typeof o.pos === "string" ? o.pos.trim().toUpperCase() : ""
    // 白名单外/缺失 → "X"（UD「未归类」；FUNCTION_POS 含 X，词汇面板会保守排除，
    // 逐词练习视图不受影响），保证写库的 pos 恒为字符串，与老数据同构。
    const pos = UD_POS.has(posRaw) ? posRaw : "X"
    out.push({ english, chinese, phonetic, pos })
  }
  return out.length > 0 ? out : null
}

/**
 * 拼装 chunks 列文档：base 在前（order 1..n），combos 续号，整句垫底。
 * base 铺不满原句时返回整句兜底（与 analyze-chunks.ts 的兜底同构）。
 */
export function assembleChunkDoc(
  english: string,
  chinese: string | null,
  base: readonly { text: unknown; chinese: unknown }[] | undefined,
  combos: readonly { text: unknown; chinese: unknown }[] | undefined,
): FillChunk[] {
  const wholeChinese = (chinese ?? "").trim()
  const fallback: FillChunk[] = [{ text: english, order: 1, chinese: wholeChinese }]
  if (!Array.isArray(base)) return fallback
  const parts: { text: string; chinese: string }[] = []
  for (const b of base.slice(0, 6)) {
    if (!b || typeof b !== "object") return fallback
    const o = b as Record<string, unknown>
    // 收拢空白：模型偶发在片段间多打空格（实测 "He  cleaned"），写库前规整
    const text = typeof o.text === "string" ? o.text.replace(/\s+/g, " ").trim() : ""
    if (!text || text.length > 200) return fallback
    parts.push({ text, chinese: typeof o.chinese === "string" ? o.chinese.trim() : "" })
  }
  if (parts.length < 2) return fallback
  const joined = parts.map((p) => p.text).join(" ")
  if (normComparable(joined) !== normComparable(english)) return fallback
  const doc: FillChunk[] = parts.map((p, i) => ({ text: p.text, order: i + 1, chinese: p.chinese }))
  let order = parts.length
  if (Array.isArray(combos)) {
    for (const c of combos.slice(0, 3)) {
      if (!c || typeof c !== "object") continue
      const o = c as Record<string, unknown>
      const text = typeof o.text === "string" ? o.text.replace(/\s+/g, " ").trim() : ""
      if (!text || text.length > 200) continue
      if (normComparable(english).includes(normComparable(text)) && text !== english) {
        order += 1
        doc.push({ text, order, chinese: typeof o.chinese === "string" ? o.chinese.trim() : "" })
      }
    }
  }
  doc.push({ text: english, order: order + 1, chinese: wholeChinese })
  return doc
}

/**
 * 校验整批模型输出：返回「句子 id → 已校验产物」。
 * 未出现在返回里 / words 非法的句子不在 Map 中（调用方对其保持 words=NULL）。
 */
export function validateFillResult(
  raw: string,
  requested: readonly FillSentenceInput[],
): Map<string, FillResult> {
  const out = new Map<string, FillResult>()
  let parsed: unknown
  try {
    parsed = JSON.parse(sliceJson(raw))
  } catch {
    return out
  }
  const items = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === "object"
      ? (parsed as Record<string, unknown>).items
      : null
  if (!Array.isArray(items)) return out
  const byId = new Map<string, Record<string, unknown>>()
  for (const it of items) {
    if (!it || typeof it !== "object") continue
    const o = it as Record<string, unknown>
    if (typeof o.id === "string" && o.id) byId.set(o.id, o)
  }
  for (const req of requested) {
    const rec = byId.get(req.id)
    if (!rec) continue
    const words = validateWords(rec.words)
    if (!words) continue
    const chunksRaw = rec.chunks as { base?: unknown; combos?: unknown } | null | undefined
    const base = chunksRaw && typeof chunksRaw === "object" ? (chunksRaw.base as never) : undefined
    const combos =
      chunksRaw && typeof chunksRaw === "object" ? (chunksRaw.combos as never) : undefined
    out.set(req.id, {
      words,
      chunks: assembleChunkDoc(req.english, req.chinese, base, combos),
    })
  }
  return out
}
