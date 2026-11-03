/**
 * 审校台的**结构修复**：拆分长句 / 合并碎句（设计稿 §7）。
 *
 * 为什么这两件事必须做成"确定性规则"而不是丢给 AI：
 *
 *   · 拆分/合并首先是**结构**操作，判定标准是标点与词数，不需要理解语义；
 *   · 一次 AI 调用只能处理一句，几十句长句就是几十次调用，而规则的边际成本是 0；
 *   · 规则的结果可预测、可单测 —— 用户点一下就知道会发生什么，不用赌模型心情。
 *
 * 只有一种情况规则会留下"半成品"：拆分后后半句没有中文。那是刻意的 ——
 * 中文无法按英文标点机械地对齐，乱切会切出病句。这里的做法是**留空**，
 * 让已有的「AI 补齐」去填（那条链路本来就有，且会先查同句缓存）。
 *
 * 与 `studio-repair` 一样是纯函数、客户端可 import。
 */

import { wordCount } from "@/lib/studio-review"
import type { RepairSentence, RepairWord } from "@/lib/studio-repair"

/** 一句超过这个词数就认为"太长"（与发布关卡的上限一致）。 */
export const SPLIT_LONGER_THAN = 25
/** 拆分后每一段至少要有这么多词，否则不切（切出 2 个词的碎片更糟）。 */
export const SPLIT_MIN_PART_WORDS = 3
/** 合并后不能超过这个词数，避免把两句并成一句 40 词的怪物。 */
export const MERGE_MAX_WORDS = 30

/** 句末标点（含中文全角与省略号）。 */
const TERMINAL = /[.!?。！？…]$/
/** 可以独立成句的从句分隔符：分号、冒号、破折号。 */
const CLAUSE_END = /[;:;：—–]$/i
/** 逗号 + 并列/因果连词：`..., and ...` 这类位置是最自然的断点。 */
const CONJ_AFTER_COMMA = /,$/

const SPLIT_CONJUNCTIONS = new Set([
  "and", "but", "so", "or", "yet", "then",
  "because", "although", "though", "while", "whereas",
])

/** 词序列：按空白切，标点仍粘在词尾。 */
function tokens(english: string): string[] {
  return english.trim().split(/\s+/).filter(Boolean)
}

/** 段落首字母大写（拆分后后半句需要）。 */
function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/** 把结尾的分号/冒号/破折号整理成句号：拆开之后它是独立句子。 */
function asSentenceEnd(text: string): string {
  const t = text.trim()
  if (TERMINAL.test(t)) return t
  return t.replace(/[;:：—–,]+$/, "") + "."
}

/**
 * 一句英文是否"太长，值得拆"。
 *
 * 只看词数：标点再多、没有可切的位置也拆不动（`trySplit` 会返回 null）。
 */
export function isLongSentence(s: RepairSentence): boolean {
  return wordCount(s.english) > SPLIT_LONGER_THAN
}

/**
 * 一句英文是否是**碎片**（该与下一句合并）。
 *
 * 判据是"没有句末标点"：字幕/OCR 转写被硬切成两半时，前半句就是这样
 * （`I went to the`）。反过来，`Yes, I do.` 虽然短但有句末标点，是完整的
 * 口语答句 —— 合并它会把两句不同语气的话粘成一句，语义就错了。
 */
export function isFragment(s: RepairSentence): boolean {
  const t = s.english.trim()
  return t.length > 0 && !TERMINAL.test(t)
}

/**
 * 把一句长英文按"标点优先、连词次之"切成若干段。
 *
 * 规则（自上而下，取最靠前的合法断点，切完再递归处理剩余部分）：
 *   1. 分号 / 冒号 / 破折号结尾 → 这里天然是句子边界；
 *   2. `, and` / `, but` / `, so` … → 在逗号后断开，后半句首字母大写；
 *   3. 其余位置不切 —— 宁可留着长句让用户手动改，也不切出病句。
 *
 * 每个候选断点都要保证**切完两侧都还有 `SPLIT_MIN_PART_WORDS` 个词以上**，
 * 否则继续往后找。返回 `null` 表示这句拆不开。
 */
export function splitEnglish(english: string): string[] | null {
  const list = tokens(english)
  if (list.length <= SPLIT_LONGER_THAN) return null

  const parts: string[] = []
  let start = 0
  for (let i = start; i < list.length - 1; i++) {
    const word = list[i]
    const next = list[i + 1]
    const soFar = i - start + 1
    const remaining = list.length - i - 1
    if (soFar < SPLIT_MIN_PART_WORDS || remaining < SPLIT_MIN_PART_WORDS) continue

    let cutHere = false
    if (CLAUSE_END.test(word)) cutHere = true
    else if (CONJ_AFTER_COMMA.test(word) && SPLIT_CONJUNCTIONS.has(next.toLowerCase().replace(/[^a-z]/g, ""))) {
      cutHere = true
    }
    if (!cutHere) continue

    const head = list.slice(start, i + 1).join(" ")
    parts.push(asSentenceEnd(head))
    start = i + 1
    i = start - 1 // 下一轮从新段落开始
  }

  if (parts.length === 0) return null
  const tail = list.slice(start).join(" ")
  if (tail) parts.push(capitalize(tail))

  // 段数没变（其实没切）或某段过短 → 判定为拆不动
  if (parts.length < 2) return null
  if (parts.some((p) => wordCount(p) < SPLIT_MIN_PART_WORDS)) return null
  return parts
}

/** 拆分的预览：只列出"确实能拆"的句子，供 UI 显示数量。 */
export interface SplitPlanItem {
  index: number
  parts: string[]
}

export function planSplits(sentences: readonly RepairSentence[]): SplitPlanItem[] {
  const items: SplitPlanItem[] = []
  for (let i = 0; i < sentences.length; i++) {
    const s = sentences[i]
    if (!isLongSentence(s)) continue
    const parts = splitEnglish(s.english)
    if (parts && parts.length > 1) items.push({ index: i, parts })
  }
  return items
}

/** 合并的预览：返回每对 `[前者, 后者]` 的下标。 */
export interface MergePlanItem {
  from: number
  to: number
  english: string
}

const MERGE_NEXT_MAX = MERGE_MAX_WORDS

export function planMerges(sentences: readonly RepairSentence[]): MergePlanItem[] {
  const items: MergePlanItem[] = []
  let i = 0
  while (i < sentences.length - 1) {
    const cur = sentences[i]
    const next = sentences[i + 1]
    const fragment = isFragment(cur)
    const merged = `${cur.english.trim()} ${next.english.trim()}`.trim()
    const mergedWords = wordCount(merged)
    if (fragment && mergedWords <= MERGE_NEXT_MAX && next.english.trim() !== "") {
      items.push({ from: i, to: i + 1, english: merged })
      i += 2 // 同一句只参与一次合并，避免把三句粘成一句
      continue
    }
    i += 1
  }
  return items
}

/**
 * 按计划拆分。
 *
 * 词表按**顺序对齐**切：原句的 words 是按英文出现顺序给的，切成 n 段后
 * 第 k 段吃掉的词数 = 该段英文里"能在 words 里找到的词"数量。找不到就留空 ——
 * 宁可少标注，也不把词挂到错误的句子上。
 *
 * 中文：整段留在第一段，其余留空（见文件头注释：等「AI 补齐」来填）。
 */
export function applySplit(
  sentences: readonly RepairSentence[],
  plans: readonly SplitPlanItem[],
): { sentences: RepairSentence[]; changed: number; emptyChinese: number } {
  if (plans.length === 0) return { sentences: [...sentences], changed: 0, emptyChinese: 0 }
  const byIndex = new Map(plans.map((p) => [p.index, p.parts]))
  const out: RepairSentence[] = []
  let changed = 0
  let emptyChinese = 0

  for (let i = 0; i < sentences.length; i++) {
    const parts = byIndex.get(i)
    const src = sentences[i]
    if (!parts || parts.length < 2) {
      out.push(src)
      continue
    }
    let wordCursor = 0
    const srcWords = src.words ?? []
    parts.forEach((english, k) => {
      const partWords: RepairWord[] = []
      const partTokens = tokens(english)
      for (const token of partTokens) {
        // 只从"还没被前面段落吃掉"的词里按顺序找，避免同一个词被挂两次
        for (let w = wordCursor; w < srcWords.length; w++) {
          if (srcWords[w].english.toLowerCase() === token.toLowerCase().replace(/[^a-z'-]/g, "")) {
            partWords.push(srcWords[w])
            wordCursor = w + 1
            break
          }
        }
      }
      const chinese = k === 0 ? src.chinese : ""
      if (chinese === "") emptyChinese += 1
      out.push({
        english,
        chinese,
        difficulty: src.difficulty,
        words: partWords,
      })
    })
    changed += 1
  }

  return { sentences: out, changed, emptyChinese }
}

/** 按计划合并：英文空格相连、中文直接相连、词表拼接。 */
export function applyMerge(
  sentences: readonly RepairSentence[],
  plans: readonly MergePlanItem[],
): { sentences: RepairSentence[]; changed: number } {
  if (plans.length === 0) return { sentences: [...sentences], changed: 0 }
  const byFrom = new Map(plans.map((p) => [p.from, p]))
  const consumed = new Set(plans.map((p) => p.to))
  const out: RepairSentence[] = []
  let changed = 0

  for (let i = 0; i < sentences.length; i++) {
    if (consumed.has(i)) continue
    const plan = byFrom.get(i)
    if (!plan) {
      out.push(sentences[i])
      continue
    }
    const a = sentences[i]
    const b = sentences[plan.to]
    out.push({
      english: plan.english,
      chinese: `${a.chinese}${b.chinese}`,
      difficulty: Math.max(a.difficulty, b.difficulty),
      words: [...(a.words ?? []), ...(b.words ?? [])],
    })
    changed += 1
  }

  return { sentences: out, changed }
}
