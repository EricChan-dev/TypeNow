"use client"

/**
 * 八套方案共用的演示数据与小零件（2026-11）。
 *
 * 抽出来的原因：每套方案都要环形进度、进度条、折线、勾选框，各写一份的话
 * 改一个像素要改八处；而数据（练习时长、连续天数…）必须**八套完全一致**，
 * 否则比较的就不是版式而是数据。
 *
 * 数据量级取自真实用户，但**不是任何人的真实数据**：它们只用来让版式有真实的
 * 松紧（数字太长会撑破卡片、太短会让卡片显得空）。
 */

/** 方案标识（与 variants.ts 同源，这里只 re-export 类型方便局部使用） */
import type { Variant } from "./variants"

/** 三套方向共用的演示数据 —— 量级取自真实用户（见 docs 里练习数据的口径），
 *  数字只用于让版式有真实的松紧，**不是任何人的真实数据**。 */
export const D = {
  mom: "朵朵妈妈",
  kid: "朵朵",
  streak: 12,
  todaySentences: 18,
  goal: 20,
  todayMinutes: 26,
  weekMinutes: 142,
  weekDelta: 42,
  accuracy: 86,
  accuracyDelta: 4,
  totalSentences: 1284,
  pendingReview: 7,
  mistakes: 12,
  words: 42,
  coins: 320,
  level: 7,
  stars: 24,
  course: { title: "牛津树 · 起床与清晨", step: 6, total: 12, cat: "分级阅读" },
}

/** 本周 / 上周的每日分钟数（给 B 的折线用） */
export const WEEK = [22, 30, 26, 34, 28, 38, 26]
export const LAST_WEEK = [18, 22, 24, 26, 22, 30, 24]

export const NAV = {
  main: ["首页", "我的课程", "课程广场", "教材同步", "视频跟练", "单词课"],
  fix: ["错题本", "单词本", "趣学音标"],
  tool: ["查单词", "知识库", "会员中心"],
}

/* ── 小零件 ──────────────────────────────────────────────────────────────── */

/** 环形进度：用 conic-gradient 画，不引图表库（设计稿不需要交互） */
export function Ring({ pct, size = 128, tone = "a", children }: {
  pct: number
  size?: number
  tone?: Variant
  children?: React.ReactNode
}) {
  const deg = Math.max(0, Math.min(100, pct)) * 3.6
  return (
    <div
      className={`ring ring-${tone}`}
      style={{
        width: size,
        height: size,
        background: `conic-gradient(var(--accent) ${deg}deg, var(--ringTrack) ${deg}deg)`,
      }}
    >
      <div className="ring-in">{children}</div>
    </div>
  )
}

/** 细长进度条 */
export function Bar({ pct, tone = "" }: { pct: number; tone?: string }) {
  return (
    <div className="bar">
      <i className={tone} style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} />
    </div>
  )
}

/** 迷你趋势线（纯 SVG polyline，两条：本周实线、上周虚线） */
export function Spark({ data, prev, width = 520, height = 132 }: {
  data: number[]
  prev?: number[]
  width?: number
  height?: number
}) {
  const max = Math.max(...data, ...(prev ?? []), 40)
  const path = (arr: number[]) =>
    arr
      .map((v, i) => {
        const x = (i / (arr.length - 1)) * (width - 8) + 4
        const y = height - 10 - (v / max) * (height - 24)
        return `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`
      })
      .join(" ")
  return (
    <svg className="spark" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-hidden>
      {prev && <path d={path(prev)} className="spark-prev" />}
      <path d={path(data)} className="spark-line" />
      {data.map((v, i) => {
        const x = (i / (data.length - 1)) * (width - 8) + 4
        const y = height - 10 - (v / max) * (height - 24)
        return <circle key={i} cx={x} cy={y} r={i === data.length - 1 ? 4 : 2.4} className="spark-dot" />
      })}
    </svg>
  )
}

export function Check({ on }: { on: boolean }) {
  return (
    <span className={`chk ${on ? "on" : ""}`} aria-hidden>
      {on ? "✓" : ""}
    </span>
  )
}

