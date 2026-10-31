"use client"

import { useEffect, useState } from "react"

/**
 * 练习页过渡页（加载中）—— 文本课与视频课共用一个。
 *
 * 为什么要有：两个练习页一进来都要拉全量内容（视频课还要拉视频地址与时间轴），
 * 真实网络下这段空白在 1~3 秒。原先一边是一行「正在加载课程内容…」、
 * 一边是「正在载入视频课…」，白屏一片，像是点坏了。
 *
 * 2026-11 用户反馈「加载组件太小气，要大一些、效果强一些」，所以这一版：
 *   · logo 放大到 132px，外面套一圈**旋转的渐变光环**（不是静态边框）；
 *   · 进度条加宽到 340px / 6px，走一条会流动的高饱和渐变，并且带外发光；
 *   · 加一行标题「正在准备这一课」，与下方轮播的提示句分成两层
 *     （原来只有一行小字，在整屏空白里几乎没有存在感）。
 *
 * 三个沿用的决定：
 *   1. logo 用 `/brand/icon-180.png`（趴着看书的猫），**不带「喵学社」字标**；
 *   2. 进度条不是真实进度 —— 内容是**一次性**返回的，没有中间刻度可报。做成
 *      「越接近 92% 越慢」的渐近曲线，只表达「还在动」，不谎报百分比；
 *   3. 文案按时间轮播，比一句静止的「加载中」更让人愿意等。
 */

const TIPS = [
  "正在把这一课准备好…",
  "正在铺开台词，马上就好…",
  "正在给每一句对好位置…",
]

export function PracticeLoading({ tip }: { tip?: string }) {
  const [progress, setProgress] = useState(6)
  const [tipIndex, setTipIndex] = useState(0)

  // 渐近曲线：每 220ms 往 92% 逼近 6%，永远到不了终点，但一直有动静。
  useEffect(() => {
    const timer = setInterval(() => {
      setProgress((p) => (p >= 92 ? p : p + Math.max(0.6, (92 - p) * 0.06)))
    }, 220)
    return () => clearInterval(timer)
  }, [])

  useEffect(() => {
    const timer = setInterval(() => {
      setTipIndex((i) => (i + 1) % TIPS.length)
    }, 2400)
    return () => clearInterval(timer)
  }, [])

  return (
    <div className="pl-loading" role="status" aria-live="polite">
      <div className="pl-loading-badge">
        <span className="pl-loading-halo" aria-hidden="true" />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="pl-loading-logo" src="/brand/icon-180.png" alt="" width={132} height={132} />
      </div>

      <div className="pl-loading-title">正在准备这一课</div>

      <div className="pl-loading-bar">
        <i style={{ width: `${progress}%` }} />
      </div>

      <div className="pl-loading-tip">{tip ?? TIPS[tipIndex]}</div>
    </div>
  )
}
