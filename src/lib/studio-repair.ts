/**
 * 审校台的**批量修复**逻辑（纯函数，客户端与服务端共用）。
 *
 * 设计稿 §7 列了五种批量修复，V1 先做三种，而且全部要求"先查缓存、再问模型"：
 *
 *   1. 补音标 / 补词性 —— 只查 `word_dictionary_cache`，**0 成本**，即时；
 *   2. AI 补齐 —— 对「有缺口」的句子重跑一次词析（音标/词性/中文）；
 *   3. 重译全部 —— 同上，但覆盖到所有句子。
 *
 * 为什么拆成"免费查库"与"花钱调模型"两条而不是一个按钮：
 * 一次误点「重译全部」就是几十次 LLM 调用，用户需要看到**将要花什么**再决定。
 *
 * 放在独立文件的原因同 `studio-review` / `studio-rights`：本文件要能被客户端
 * import，而 `lib/studio.ts` 带 `node:crypto` 与 LLM。
 */

import { reviewIssue, wordCount } from "@/lib/studio-review"

/** 一次请求最多"问模型"多少句（超出部分不发，返回 remaining 让用户再点一次）。 */
export const REPAIR_MAX_SENTENCES = 30
/** 每次 LLM 调用带多少句（与设计稿 §6 的"一次 20 句"同量级，取 10 是为了输出不被截断）。 */
export const REPAIR_BATCH_SIZE = 10

export interface RepairWord {
  english: string
  chinese: string
  phonetic: string
  pos: string
}

export interface RepairSentence {
  english: string
  chinese: string
  difficulty: number
  words: RepairWord[]
}

/**
 * 句子的匹配键：小写、去标点、压空格、去零宽字符。
 *
 * 三件事缺一不可：
 *   · 去标点 —— 官方 75 万句里有大量同一句带不同收尾标点；
 *   · 压空格 —— 中英混排导入常带双空格；
 *   · 去零宽 —— 句乐部系数据的历史水印（U+200B..U+2064）曾混进过本库，
 *     有一个字符对不上就缓存全 miss，等于白花钱。
 */
export function normalizeSentenceKey(english: string): string {
  return english
    .toLowerCase()
    .replace(/[\u200b-\u200f\u2060-\u2064\ufeff]/g, "")
    .replace(/[’‘]/g, "'")
    .replace(/[^a-z0-9'\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
}

/** 单词的匹配键（词表里的 token 一般不带标点，但模型偶尔会带）。 */
export function normalizeWordKey(word: string): string {
  return word
    .toLowerCase()
    .replace(/[^a-z'-]/g, "")
    .trim()
}

export interface RepairStats {
  /** 句子总数 */
  sentences: number
  /** 词条总数（出现次数） */
  words: number
  /** 缺音标的词条数 */
  missingPhonetic: number
  /** 缺词性的词条数 */
  missingPos: number
  /** 中文为空的句子数 */
  emptyChinese: number
  /** 有"缺口"的句子数（中文空、或任一缺音标/词性） */
  sentencesWithGaps: number
  /** 有硬伤/待修的句子数（复用审校台同一套判定） */
  sentencesWithIssues: number
}

/** 统计缺口：按钮上的数字全部来自这里，避免 UI 与服务端各算一遍。 */
export function repairStats(sentences: readonly RepairSentence[]): RepairStats {
  let words = 0
  let missingPhonetic = 0
  let missingPos = 0
  let emptyChinese = 0
  let sentencesWithGaps = 0
  let sentencesWithIssues = 0

  for (const s of sentences) {
    const list = s.words ?? []
    let hasGap = s.chinese.trim() === ""
    if (hasGap) emptyChinese += 1
    for (const w of list) {
      words += 1
      if (!w.phonetic) {
        missingPhonetic += 1
        hasGap = true
      }
      if (!w.pos) {
        missingPos += 1
        hasGap = true
      }
    }
    if (hasGap) sentencesWithGaps += 1
    if (reviewIssue(s)) sentencesWithIssues += 1
  }

  return {
    sentences: sentences.length,
    words,
    missingPhonetic,
    missingPos,
    emptyChinese,
    sentencesWithGaps,
    sentencesWithIssues,
  }
}

/** 词库里补出来的一个词条（音标/词性都可能缺）。 */
export interface DictEntry {
  phonetic?: string
  pos?: string
}

/**
 * 用词库补音标/词性。**只填空，不改已有值** —— 旧值是作者或上一轮模型给的，
 * 批量修复不该悄悄覆盖人工改过的内容。
 */
export function applyDictionaryFill(
  sentences: readonly RepairSentence[],
  dict: Readonly<Record<string, DictEntry>>,
): { sentences: RepairSentence[]; filledPhonetic: number; filledPos: number } {
  let filledPhonetic = 0
  let filledPos = 0

  const next = sentences.map((s) => ({
    ...s,
    words: (s.words ?? []).map((w) => {
      const entry = dict[normalizeWordKey(w.english)]
      if (!entry) return w
      let out = w
      if (!w.phonetic && entry.phonetic) {
        out = { ...out, phonetic: entry.phonetic }
        filledPhonetic += 1
      }
      if (!w.pos && entry.pos) {
        out = { ...out, pos: entry.pos }
        filledPos += 1
      }
      return out
    }),
  }))

  return { sentences: next, filledPhonetic, filledPos }
}

/** 「问模型」的取样范围。 */
export type RepairScope = "gaps" | "issues" | "all"

/**
 * 挑出这次要修的句子下标。
 *
 * - `gaps`  有缺口（中文空 / 缺音标 / 缺词性）—— 对应「AI 补齐词表」；
 * - `issues` 审校台标黄标红的句子；
 * - `all`   全部（含没有英文的句子会被跳过，没英文没法重译）；
 * 结果按句序排列并截断到 `limit`，调用方用返回的 `remaining` 提示"还有多少没处理"。
 */
export function pickRepairIndexes(
  sentences: readonly RepairSentence[],
  scope: RepairScope,
  limit = REPAIR_MAX_SENTENCES,
): { indexes: number[]; remaining: number } {
  const candidates: number[] = []
  for (let i = 0; i < sentences.length; i++) {
    const s = sentences[i]
    if (s.english.trim() === "") continue
    if (scope === "all") {
      candidates.push(i)
      continue
    }
    if (scope === "issues") {
      if (reviewIssue(s)) candidates.push(i)
      continue
    }
    // gaps：中文空、或缺任一音标/词性
    const list = s.words ?? []
    const gap =
      s.chinese.trim() === "" ||
      list.some((w) => !w.phonetic || !w.pos)
    if (gap) candidates.push(i)
  }
  const indexes = candidates.slice(0, limit)
  return { indexes, remaining: candidates.length - indexes.length }
}

/** 模型返回的一条修复结果。 */
export interface RepairResult {
  index: number
  chinese?: string
  words?: RepairWord[]
}

/**
 * 合并模型结果。
 *
 * 三条保守规则（AI 批量改内容，宁可不改也不能改坏）：
 *   · 中文只在返回非空时覆盖 —— 空串多半是模型漏了，不是"该清空"；
 *   · 词表只在返回非空时替换；
 *   · 词性/音标保留原值（模型可能给了空值，那不代表原来的是错的）。
 * 返回 `changed` 便于 UI 提示"没有变化"而不是假装成功。
 */
export function mergeRepairResults(
  sentences: readonly RepairSentence[],
  results: readonly RepairResult[],
): { sentences: RepairSentence[]; changed: number } {
  const byIndex = new Map<number, RepairResult>()
  for (const r of results) {
    if (!Number.isInteger(r.index) || r.index < 0 || r.index >= sentences.length) continue
    byIndex.set(r.index, r)
  }

  let changed = 0
  const next = sentences.map((s, i) => {
    const r = byIndex.get(i)
    if (!r) return s
    const chinese = (r.chinese ?? "").trim()
    const words = r.words ?? []
    if (!chinese && words.length === 0) return s
    changed += 1
    return {
      ...s,
      chinese: chinese || s.chinese,
      words:
        words.length > 0
          ? words.map((w, k) => {
              const prev = s.words?.[k]
              return {
                english: w.english || prev?.english || "",
                chinese: w.chinese || prev?.chinese || "",
                phonetic: w.phonetic || prev?.phonetic || "",
                pos: w.pos || prev?.pos || "",
              }
            })
          : s.words,
    }
  })

  return { sentences: next, changed }
}

/** 这次修复会不会真的动到内容（用于"没有可修项"的早期提示）。 */
export function hasRepairable(stats: RepairStats): boolean {
  return stats.sentencesWithGaps > 0 || stats.sentencesWithIssues > 0
}

/** 单词数（沿用审校台同一实现，供回填时校验英文长度）。 */
export { wordCount }
