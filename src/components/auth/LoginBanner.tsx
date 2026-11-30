"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { ArrowLeft, Mic, Puzzle, Keyboard, BookOpen } from "lucide-react"

/**
 * 登录页左栏轮播。
 *
 * 结构与文案：四屏轮播（用户 m01483 明确「尽量保持一致」）。
 * 实现是 React state（3s 自动切换 + 圆点可点），不是静态 HTML + jQuery 定时器。
 *
 * 图标：不引入 iconfont（`icon-yuyin1` / `icon-pintueditor-puzzle`
 * / `icon-jianpan` / `icon-shuji` 这类字形），改用 lucide 的同类图标。
 * 尺寸保持 32px 圆形底，所以版式不变、只有字形不同。
 */

interface Slide {
 /** 标题第一行（strong 的正文） */
  title: string
 /** 标题第二行（strong 里的 b，带本屏专属颜色） */
  highlight: string
  desc: string
  icon: typeof Mic
  /** 卡片左上角的玩法名（图标右侧那行字） */
  label: string
  /** 卡片右上角的评级角标 */
  badge: string
  /** 进度条左侧说明 */
  metric: string
  /** 进度条右侧数值 */
  percent: string
}

const SLIDES: Slide[] = [
  {
    title: "开口跟读",
    highlight: "当场知道对错",
    desc: "每句都配标准示范音，跟读后马上评分；读得不准的地方，再练一遍就行。",
    icon: Mic,
    label: "口语测评",
    badge: "Excellent",
    metric: "流利度",
    percent: "92%",
  },
  {
    title: "像玩游戏一样",
    highlight: "把句子拼出来",
    desc: "中文在上，英文词块打乱在下；把词块拼对的过程，就是理清句子结构的过程。",
    icon: Puzzle,
    label: "语法构建",
    badge: "Perfect",
    metric: "完成度",
    percent: "90%",
  },
  {
    title: "听一句",
    highlight: "敲一句",
    desc: "全键盘听写：听英文，把整句敲出来；卡住的词点开就有音标和释义，错了会标出来重练。",
    icon: Keyboard,
    label: "键盘听写",
    badge: "Great",
    metric: "正确率",
    percent: "96%",
  },
  {
    title: "700+ 门课程",
    highlight: "课本口语都有",
    desc: "中小学课本、日常口语、考试备考都有。跟着课程按顺序学，也可以从任何一句开始练。",
    icon: BookOpen,
    label: "课程体系",
    badge: "Rich",
    metric: "覆盖率",
    percent: "92%",
  },
]

const AUTOPLAY_MS = 3000

export function LoginBanner() {
  const [current, setCurrent] = useState(0)

 // 固定 3s 自动轮播；圆点被点后重新计时。
 // 开了「减少动态效果」就不自动播 —— 属于无障碍底线的一条。
  useEffect(() => {
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    if (reduced) return
    const timer = setInterval(() => {
      setCurrent((prev) => (prev + 1) % SLIDES.length)
    }, AUTOPLAY_MS)
    return () => clearInterval(timer)
  }, [current])

  return (
    <div className="loginBanner login-ref__banner">
      <div className="banner">
        <ul>
          {SLIDES.map((slide, i) => {
            const Icon = slide.icon
            return (
              <li key={slide.title} className={i === current ? "on" : undefined}>
                <strong>
                  {slide.title}
                  <b>{slide.highlight}</b>
                </strong>
                <small>{slide.desc}</small>
                <div className="inner">
                  <div className="rotate">
                    <h5>
                      <label>
                        <i>
                          <Icon aria-hidden />
                        </i>
                        {slide.label}
                      </label>
                    </h5>
                    <span>{slide.badge}</span>
                    <div className="progress">
                      <p>
                        <em style={{ width: slide.percent }} />
                      </p>
                      <label>
                        {slide.metric}
                        <b>{slide.percent}</b>
                      </label>
                    </div>
                  </div>
                  <div className="translate">
                    <label>
                      <i className="op1" />
                      <i className="op2" />
                      <i className="op3" />
                    </label>
                    <b>10k+ 学员</b>
                  </div>
                </div>
              </li>
            )
          })}
        </ul>
      </div>

      <div className="backIndex">
        <Link href="/">
          <i>
            <ArrowLeft aria-hidden />
          </i>
          返回首页
        </Link>
        <p>
          {SLIDES.map((slide, i) => (
            <button
              key={slide.title}
              type="button"
              aria-label={`切换到第 ${i + 1} 屏`}
              aria-current={i === current}
              className={i === current ? "on" : undefined}
              onClick={() => setCurrent(i)}
            />
          ))}
        </p>
      </div>
    </div>
  )
}
