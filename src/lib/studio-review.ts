/**
 * 审校台的**逐句状态判定**（纯函数，可单测）。
 *
 * 设计稿 §7 要求审校台左侧列表带颜色标记：灰=未确认 / 绿=已确认 /
 * 黄=待修 / 红=不合格，并支持「⌘Enter 跳到下一个黄/红」。这些判定必须与
 * 发布关卡（`lib/studio.ts` 的 `checkStudioDraft`）同源，否则会出现
 * 「台面上全绿、提交却被关卡拦住」这种最伤人的不一致。
 *
 * 为什么单独一个文件：`StudioEditor` 是客户端组件，`lib/studio.ts` 里有
 * `node:crypto` 与 LLM，不能进客户端包（与 `studio-tier` / `studio-rights`
 * 拆出去的理由相同）。
 */

/** 逐句状态：未确认 / 已确认 / 待修（长句短句）/ 不合格（空、中英互串）。 */
export type ReviewMark = "todo" | "ok" | "warn" | "bad"

export interface ReviewSentenceLike {
  english: string
  chinese: string
}

const CJK = /[\u4e00-\u9fa5]/
const LATIN = /[a-zA-Z]/

/** 英文词数（按空白切；与关卡口径一致）。 */
export function wordCount(english: string): number {
  return english.trim().split(/\s+/).filter(Boolean).length
}

/**
 * 一句的**问题等级**。`null` = 没有硬伤（还需要人确认才算 `ok`）。
 *
 * `bad` 与关卡里「中英文互串为 0」对应 —— 那是最典型的 AI 漏译，用户一眼能看到，
 * 必须先修；`warn` 对应句长，属于"能练但不理想"，可以带着上架。
 */
export function reviewIssue(s: ReviewSentenceLike): "bad" | "warn" | null {
  const english = s.english.trim()
  const chinese = s.chinese.trim()
  if (!english || !chinese) return "bad"
  if (CJK.test(english)) return "bad"
  if (LATIN.test(chinese)) return "bad"
  const words = wordCount(english)
  if (words < 3 || words > 40) return "warn"
  return null
}

/**
 * 句子的展示状态：**硬伤优先于"已确认"**。
 *
 * 用户按过 Enter 但句子里有中英互串，标记仍应是红色 —— 否则「确认」这个动作
 * 会掩盖质量判定，审校台也就失去意义。
 */
export function reviewMark(s: ReviewSentenceLike, confirmed: boolean): ReviewMark {
  const issue = reviewIssue(s)
  if (issue) return issue
  return confirmed ? "ok" : "todo"
}

/**
 * 从 `from` 之后开始找第一句「黄/红」，返回下标（找不到返回 null）。
 *
 * 只往后找、不绕回开头：审校是单向的从上往下过，绕回会让人以为刚才那句还在上面。
 * 到最后一句之后返回 null，UI 提示「后面没有待修句」即可。
 */
export function nextIssueIndex(
  sentences: readonly ReviewSentenceLike[],
  from: number,
): number | null {
  for (let i = Math.max(0, from + 1); i < sentences.length; i++) {
    if (reviewIssue(sentences[i])) return i
  }
  return null
}

/** 从头开始的第一个待修句（进入页面时给一个"从这开始"的落点）。 */
export function firstIssueIndex(sentences: readonly ReviewSentenceLike[]): number | null {
  return nextIssueIndex(sentences, -1)
}

export interface ReviewProgress {
  total: number
  /** 已按 Enter 确认过的句数（只算没有硬伤的）。 */
  confirmed: number
  /** 有硬伤/待修的句数（红 + 黄）。 */
  issues: number
  /** 还没确认、也没硬伤的句数。 */
  untouched: number
}

/**
 * 进度统计。`confirmed` 只统计**既确认过、又没有硬伤**的句子 ——
 * 拿"点过的次数"当进度会给出虚高的完成感（改坏的句子也算进去）。
 */
export function reviewProgress(
  sentences: readonly ReviewSentenceLike[],
  confirmedIndexes: ReadonlySet<number>,
): ReviewProgress {
  let confirmed = 0
  let issues = 0
  for (let i = 0; i < sentences.length; i++) {
    const issue = reviewIssue(sentences[i])
    if (issue) {
      issues += 1
      continue
    }
    if (confirmedIndexes.has(i)) confirmed += 1
  }
  return {
    total: sentences.length,
    confirmed,
    issues,
    untouched: sentences.length - confirmed - issues,
  }
}
