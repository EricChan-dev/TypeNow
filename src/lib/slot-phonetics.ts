/**
 * 输入框下方音标（逐词）的取数逻辑。
 *
 * 数据来源是 `sentences.words[].phonetic` —— 它与 `sentences.english` 同源，
 * 但**不一定与当前文本逐词对齐**：拆句重组的片段、FingeringPractice 的
 * 打字行、口语模式的句子都是按空格重新切的，标点还挂在词尾。所以这里按
 * “归一化后的词形”建映射、再按词查，而不是按下标硬对。
 *
 * 线上只有约四分之一的词条带音标（其余为空串或 null），查不到就返回空串，
 * 由调用方决定留白——绝不拿占位符冒充音标。
 */

import type { Word } from "@/types"
import { wrapPhonetic } from "@/lib/dict-display"

/**
 * 归一化用于查表的词形：小写、弯引号折直、剥掉首尾非字母数字撇号。
 *
 * 只剥首尾：`well-known`、`don't` 的内部连字符/撇号必须保留，否则和词表
 * 里的同一个词对不上。
 */
export function normalizePhoneticWord(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[\u2018\u2019\u201B\u2032]/g, "'")
    .replace(/^[^a-z0-9']+|[^a-z0-9']+$/g, "")
}

/**
 * `Word.phonetic` → 展示串（斜杠包裹、幂等）。
 *
 * 兼容新旧两种格式：旧格式是裸字符串，新格式是 `{ uk, us }`。对象形态优先
 * 英式（练习页「显示音标」的既有口径），没有英式再退回美式。
 */
export function phoneticText(phonetic: Word["phonetic"] | null | undefined): string {
  if (!phonetic) return ""
  if (typeof phonetic === "string") {
    return wrapPhonetic(phonetic, "slash")
  }
  return wrapPhonetic(phonetic.uk || phonetic.us, "slash")
}

/**
 * 词表 → `归一化词形 → 音标串`。
 *
 * 同一个词在一句里出现多次时保留**第一条**（与 `structured-answer` 处理
 * chunks 的口径一致：先到的更接近原句）。没有音标的词不占键，查表即空串。
 */
export function buildWordPhoneticMap(
  words: Word[] | null | undefined,
): Map<string, string> {
  const map = new Map<string, string>()
  for (const word of words ?? []) {
    const key = normalizePhoneticWord(word?.english ?? "")
    if (!key || map.has(key)) continue
    const phonetic = phoneticText(word?.phonetic)
    if (!phonetic) continue
    map.set(key, phonetic)
  }
  return map
}

/** 按当前 token 查音标；查不到返回空串（调用方留白）。 */
export function phoneticForToken(
  map: ReadonlyMap<string, string>,
  token: string | null | undefined,
): string {
  const key = normalizePhoneticWord(token ?? "")
  if (!key) return ""
  return map.get(key) ?? ""
}
