"use client"

/**
 * 口语评分卡的共用零件。
 *
 * ── 为什么要抽出来 ──────────────────────────────────────────────────────────
 *
 * 同一份有道评测数据有**两处**渲染：练习页的口语模式（`SpeakingPractice`）和
 * 答案回顾屏点开的评测弹窗（`InlineSpeakingBar`）。2026-11 练习页那张卡按用户
 * 选定的「诊断报告」稿重做后，如果弹窗还各写一遍，两边的等级文案、颜色阈值、
 * 「暖黄」档、指标行布局会立刻分叉 —— 用户在同一份数据上看到两套长相。
 *
 * 这里只放**纯展示**：不持有状态、不碰录音与网络。颜色与等级一律取自
 * `lib/speaking-score.ts`（CSS 变量而非硬编码色值），本文件不引入第二套色表。
 */

import {
  getFeedbackMessage,
  getScoreColor,
  getSpeakingScoreLevel,
} from "@/lib/speaking-score"

/**
 * 环形进度的路径。
 *
 * 背景弧与进度弧必须用**同一条** `d`，否则因为路径长度/起点不同，两圈对不齐
 * （`viewBox="0 0 36 36"`、r≈15.9155 → 周长正好 100，见
 * `SCORE_RING_CIRCUMFERENCE`）。
 */
const RING_PATH =
  "M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"

/**
 * 「偏弱」阈值：**低于 80** 算偏弱。
 *
 * 必须与 `speakingWordStatus()` 的 warning 档同口径 —— 同一个 78 分，句子区
 * 是黄色、指标条是青色的话，用户会以为那是两个不同的分数。
 */
export const WEAK_SCORE = 80

/** 诊断区最多显示几个词条，其余收成「等 N 个词」。 */
export const WEAK_WORD_LIMIT = 3

/** 三项指标的一行。`value` 为 null 表示这一维评测没给分（显示「—」）。 */
export interface ScoreMetricItem {
  label: string
  value: number | null
  /** 进度条元素 id（练习页的历史 id，外部无引用，保留只为不破坏既有选择器）。 */
  fillId?: string
  /** 分数元素 id。 */
  valueId?: string
}

/** 环 + 总分数字。 */
export function ScoreDial({
  score,
  ringId,
  scoreId,
}: {
  score: number
  ringId?: string
  scoreId?: string
}) {
  const color = getScoreColor(score)
  return (
    <div className="sfc-ring">
      <svg viewBox="0 0 36 36" className="circular-chart">
        <path className="circle-bg" d={RING_PATH} />
        {/* stroke 与 dasharray 只能写行内：颜色是 CSS 变量，换主题要跟着翻 */}
        <path
          className="circle"
          id={ringId}
          d={RING_PATH}
          style={{ strokeDasharray: `${score}, 100`, stroke: color }}
        />
      </svg>
      <div className="sfc-score" id={scoreId} style={{ color }}>
        {Math.round(score)}
      </div>
    </div>
  )
}

/** 等级 + 评语 +（可选）一句诊断提示。 */
export function ScoreVerdict({
  score,
  note,
  levelId,
  msgId,
}: {
  score: number
  note?: string | null
  levelId?: string
  msgId?: string
}) {
  const level = getSpeakingScoreLevel(score)
  return (
    <div className="sfc-verdict">
      <div className={`sfc-level ${level.className}`} id={levelId}>
        {level.text}
      </div>
      <div className="sfc-msg" id={msgId}>
        {getFeedbackMessage(score)}
      </div>
      {note ? <div className="sfc-note">{note}</div> : null}
    </div>
  )
}

/** 三项指标：标签 → 5px 条 → 分数，一行一维。 */
export function MetricRows({ items }: { items: ScoreMetricItem[] }) {
  return (
    <div className="sfc-metrics">
      {items.map((item) => {
        // null 不是 0 分：不画进度、不显示数字，只留一个破折号
        const warm = item.value !== null && item.value < WEAK_SCORE
        return (
          <div className="sfc-metric" key={item.label}>
            <span className="sfc-k">{item.label}</span>
            <span className="sfc-bar">
              <i
                className={warm ? "warm" : undefined}
                id={item.fillId}
                style={{ width: item.value === null ? "0%" : `${item.value}%` }}
              />
            </span>
            <span className={`sfc-v${warm ? " warm" : ""}`} id={item.valueId}>
              {item.value === null ? "—" : Math.round(item.value)}
            </span>
          </div>
        )
      })}
    </div>
  )
}

/**
 * 「需要重读」词条。
 *
 * 由调用方负责筛选与排序（升序 = 先修最差的），这里只截断到 `WEAK_WORD_LIMIT`
 * 并把多出来的收成「等 N 个词」；没有低分词就整体不渲染 —— 全绿的评分不需要
 * 安慰，塞一句固定文案反而像模板。
 */
export function WeakWordChips({
  words,
}: {
  words: { text: string; score: number }[]
}) {
  if (words.length === 0) return null
  const shown = words.slice(0, WEAK_WORD_LIMIT)
  return (
    <div className="sfc-diagnosis">
      <span className="sfc-diagnosis-tag">需要重读</span>
      {shown.map((w, i) => (
        /*
          红/黄两档复用 `--score-poor` / `--score-fair`，与句子区的逐词着色
          同一套变量，两处颜色才能对上。
        */
        <span
          className={`sfc-chip ${w.score < 60 ? "error" : "warning"}`}
          key={`${w.text}-${i}`}
        >
          <span className="sfc-chip-word">{w.text}</span>
          <b>{Math.round(w.score)}</b>
        </span>
      ))}
      {words.length > shown.length ? (
        <span className="sfc-more">等 {words.length} 个词</span>
      ) : null}
    </div>
  )
}

/** 从逐词数据里挑出「偏弱」的词，升序（最差的排最前）。 */
export function pickWeakWords<T>(
  words: T[],
  scoreOf: (w: T) => number,
  isMissing: (w: T) => boolean,
  textOf: (w: T) => string,
): { text: string; score: number }[] {
  // 排除漏读：漏读没有分数可比，硬塞进来会显示成「0 分」，而句子区已有标记
  return words
    .filter((w) => !isMissing(w) && scoreOf(w) < WEAK_SCORE)
    .map((w) => ({ text: textOf(w), score: scoreOf(w) }))
    .sort((a, b) => a.score - b.score)
}
