"use client"

import { useEffect, useState } from "react"

/**
 * 进练习页时的过渡页。
 *
 * 为什么要单独做一个：练习页一进来就要拉这一集的视频地址和全部句子（300KB 量级），
 * 真实网络下这段空白在 1~3 秒，本地开发库里甚至要十几秒。之前只放了一行
 * 「正在载入视频课…」，白屏一片，像是点坏了。
 *
 * 用户 2026-11 的要求：过渡页显示 logo、**不带「喵学社」文案**、下面一条进度条、
 * 中间一句友好提示。所以这里有三个刻意的决定：
 *   1. logo 用熊/猫头 icon（`/brand/icon-180.png`），不使用带字标的 logotype；
 *   2. 进度条不是真实进度 —— 句子是一次性返回的，没有中间刻度可报。做成
 *      「越接近 92% 越慢」的渐近曲线，只表达「还在动」，不谎报具体百分比；
 *   3. 文案按时间轮播，比一句静止的「加载中」更让人愿意等。
 */

const TIPS = [
  "正在把这一集准备好…",
  "正在给每一句对时间轴…",
  "正在铺开台词，马上就好…",
]

export function VideoLoading({ tip }: { tip?: string }) {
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
    <div className="anim-loading" role="status" aria-live="polite">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="anim-loading-logo" src="/brand/icon-180.png" alt="" width={72} height={72} />
      <div className="anim-loading-bar">
        <i style={{ width: `${progress}%` }} />
      </div>
      <div className="anim-loading-tip">{tip ?? TIPS[tipIndex]}</div>
    </div>
  )
}
