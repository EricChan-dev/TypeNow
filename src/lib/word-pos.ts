/**
 * 词性归类：只服务一件事 —— **配图该画哪个词**。
 *
 * ── 为什么需要有这一层 ────────────────────────────────────────────────────────
 *
 * 2026-11 用户反馈：「他妹妹两岁了。」配了一张老头图。查下来不是句图配错，
 * 而是没有句图、退到词图时把 `old` 当成了画面主体（`words-v2/old.webp` 就是
 * 一位拄拐杖的老人）。而这句话里 `old` 是表语形容词，意思是「……岁」，
 * 跟「老人」毫无关系。
 *
 * 挑词规则（`lib/fragment-image`）本来是给**短名词短语**设计的，用「从右往左
 * 第一个有图的实词」就够；但退化到整句时，最靠右的实词经常是形容词（old /
 * young / big）、数词（two / five）或抽象动词（look），画出来必然跑偏。
 *
 * 句子里每个词的词性，接口本来就带（`Sentence.words[].pos`，生产库是中文标签
 * 「名词 / 形容词 / 数词 / 动词 …」，也有英文标签 `NOUN / ADJ …` 的历史数据），
 * 不需要另做 NLP，只要归个类就能让挑词「先找名词」。
 *
 * ── 为什么不是查词典 ──────────────────────────────────────────────────────────
 *
 * 同一个词在不同句子里词性会变（`old` 形容词、`two` 数词、`running` 动词），
 * 静态词典给的是「最常见词性」，而这里要的是**这一句里**的词性。句子的词性
 * 标注是导入时就落库的，比任何静态表都准。
 */

/** 配图挑词只区分这几档，其余一律 other（介词、连词、标点、量词……）。 */
export type WordPosCategory = "noun" | "adjective" | "numeral" | "verb" | "adverb" | "other"

/** 归类时只需要这两个字段；`Sentence.words` 直接就能传进来。 */
export interface PosTaggedWord {
  english: string
  pos?: string | null
}

/** 英文词性缩写里算「名词」的（PROPN 专有名词也是名词）。 */
const NOUN_TAGS = ["NOUN", "PROPN", "N", "NN", "NNS", "NNP", "NNPS"]

/**
 * 词性字符串 → 归类。认不出就返回 null（**不是** other）。
 *
 * null 与 other 的区别是有意义的：null 表示「不知道」，调用方据此决定要不要
 * 收紧配图（不知道就别乱删）；other 表示「知道它不是名词」，可以放心跳过。
 */
export function wordPosCategory(pos: string | null | undefined): WordPosCategory | null {
  const raw = String(pos ?? "").trim()
  if (!raw) return null

  // 中文标签（当前生产库就是这套）
  if (raw.includes("名词")) return "noun"
  if (raw.includes("形容词")) return "adjective"
  if (raw.includes("数词")) return "numeral"
  if (raw.includes("动词")) return "verb"
  if (raw.includes("副词")) return "adverb"
  // 限定词 / 代词 / 介词 / 连词 / 标点 / 量词 都落到 other
  if (/[代词介词连词标点量冠限定助]/.test(raw)) return "other"

  // 英文标签（`NOUN` / `VERB,ADJ` 这类多标签也能认）
  const tags = raw.toUpperCase().split(/[^A-Z]+/).filter(Boolean)
  if (tags.length === 0) return null
  if (tags.some((t) => NOUN_TAGS.includes(t))) return "noun"
  if (tags.includes("ADJ")) return "adjective"
  if (tags.includes("NUM")) return "numeral"
  if (tags.includes("VERB") || tags.includes("AUX")) return "verb"
  if (tags.includes("ADV")) return "adverb"
  return "other"
}

/** 这个词性是不是名词（配图在整句阶段只认名词，见 `lib/practice-image`）。 */
export function isNounPos(pos: string | null | undefined): boolean {
  return wordPosCategory(pos) === "noun"
}

/** 词表里查词性用的 key：小写、只留字母和撇号连字符（`Mum's` → `mum's`）。 */
function posKey(english: string): string {
  return String(english ?? "")
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[^a-z'-]+/g, "")
    .replace(/^-+|-+$/g, "")
}

/**
 * 把 `Sentence.words` 折成 `词 → 词性归类` 的索引。
 *
 * 返回 null 表示「完全没有词性信息」（没传 words、或传了空数组），调用方要区分
 * 这两种情况：全站老句子如果丢了 words，不能让配图集体消失。
 * 词性字符串认不出时值是 null（知道这个词存在，但不知道词性）。
 */
export function buildPosIndex(
  words: readonly PosTaggedWord[] | null | undefined,
): Map<string, WordPosCategory | null> | null {
  if (!words || words.length === 0) return null
  const index = new Map<string, WordPosCategory | null>()
  for (const word of words) {
    const key = posKey(word?.english)
    if (!key) continue
    // 同一句里重复出现同一个词（`is ... is`）时保留先出现的那个：词性一样，
    // 无所谓先后，这里只是避免无意义的覆盖。
    if (!index.has(key)) index.set(key, wordPosCategory(word.pos))
  }
  return index
}
