"use client"

import { useEffect, useState } from "react"
import { PRACTICE_LOADING_QUOTES } from "@/lib/practice-loading-quotes"
import { LoadingCatLogo } from "@/components/common/LoadingCatLogo"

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
 * 2026-11-07 又一次调整（用户：进度条往下放、更宽更高，并随机给一句中文提示）：
 *   · 顺序改成 徽标 → 标题 → 随机句 → 进度条，条被压到最下面，视线先读句再看进度；
 *   · 条 560×12（窄屏 82vw×10），原来 340×6 在大屏上细得像一条分割线；
 *   · 提示句不再是「正在铺开台词…」这类状态文案 —— 状态由光环和进度条表达，
 *     这块位置留给一句真正的学习技巧 / 打气话，每次进入随机一条。
 *
 * 三个沿用的决定：
 *   1. logo 用 `/brand/icon-180.png`（趴着看书的猫），**不带「喵学未来」字标**；
 *   2. 进度条不是真实进度 —— 内容是**一次性**返回的，没有中间刻度可报。做成
 *      「越接近 92% 越慢」的渐近曲线，只表达「还在动」，不谎报百分比；
 *   3. 随机句在 `useEffect` 里抽，不在渲染期抽 —— 服务端与客户端各抽一次会
 *      水合不一致（首屏文案闪一下还会报警告）。
 *
 * 2026-12-02 用户决策：徽标区换成全站统一的**奔跑猫加载动图**（common/
 * RunningCatLoader，纯 SVG + CSS 关键帧；该组件后被 LoadingCatLogo 取代，
 * 2026-12-03 已删除），icon-180 logo 与旋转光环退役，
 * 徽标位的柔光呼吸垫底保留。
 *
 * 同日晚些再改（用户：选 muse 批次 B 的视频，抠背景做成透明 webp 当加载 logo）：
 * 动图从纯 SVG 换成视频生成的透明动画 webp（media/loading-cat.webp），组件改用
 * common/LoadingCatLogo（高度 120px，宽幅 16:9），reduced-motion 由它自己管。
 */

export function PracticeLoading({ tip }: { tip?: string }) {
  const [progress, setProgress] = useState(6)
  const [quote, setQuote] = useState<string | null>(null)

  // 渐近曲线：每 220ms 往 92% 逼近 6%，永远到不了终点，但一直有动静。
  useEffect(() => {
    const timer = setInterval(() => {
      setProgress((p) => (p >= 92 ? p : p + Math.max(0.6, (92 - p) * 0.06)))
    }, 220)
    return () => clearInterval(timer)
  }, [])

  // 随机取一句。不能在渲染期抽（SSR/CSR 各抽一次会水合不一致），也不能在 effect
  // 体内同步 setState（react-hooks/set-state-in-effect 直接拦截），所以放进
  // setTimeout 回调：首帧与 SSR 一样是空位占行高，下一拍填入真句。
  useEffect(() => {
    const id = window.setTimeout(() => {
      setQuote(PRACTICE_LOADING_QUOTES[Math.floor(Math.random() * PRACTICE_LOADING_QUOTES.length)])
    }, 0)
    return () => window.clearTimeout(id)
  }, [])

  return (
    <div className="pl-loading" role="status" aria-live="polite">
      <div className="pl-loading-badge">
        <LoadingCatLogo size={120} />
      </div>

      <div className="pl-loading-title">正在准备这一课</div>

      {/* 用不换行空格占位：抽句前后高度一致，进度条不会跳一下 */}
      <p className="pl-loading-quote">{tip ?? quote ?? "\u00a0"}</p>

      <div className="pl-loading-bar">
        <i style={{ width: `${progress}%` }} />
      </div>
    </div>
  )
}
