"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { ArrowLeft } from "lucide-react"
import {
  PracticeModeShowcase,
  SHOWCASE_MODES,
  type ShowcaseModeId,
} from "@/components/common/PracticeModeShowcase"

/**
 * 登录页左栏（及手机端顶部）五大练习模式动态展台。
 *
 * 2026-12 升级：
 * - 将原本静态倾斜的百分比小卡升级为可交互、自动循环演示的「五大核心练法实时动态舞台」
 *   （键盘听写 / 词块拼图 / 跟打指法 / 口语跟读 / 视频跟练）；
 * - 标题文案随当前激活的练习模式同步联动；
 * - 手机竖屏（≤767px）自动切换为紧凑预览卡片，让移动端访客也能直观看到练习效果。
 */
export function LoginBanner() {
  const [activeMode, setActiveMode] = useState<ShowcaseModeId>("dictation")
  const [compact, setCompact] = useState(false)

  useEffect(() => {
    const mq = window.matchMedia?.("(max-width: 767px)")
    if (!mq) return
    const sync = () => setCompact(mq.matches)
    sync()
    mq.addEventListener("change", sync)
    return () => mq.removeEventListener("change", sync)
  }, [])

  const currentMeta =
    SHOWCASE_MODES.find((m) => m.id === activeMode) ?? SHOWCASE_MODES[0]

  return (
    <div className="loginBanner login-ref__banner">
      {/* 桌面端同步大标题与卖点说明 */}
      <div className="login-stage-copy" key={currentMeta.id}>
        <strong>
          {currentMeta.headline}
          <b>{currentMeta.highlight}</b>
        </strong>
        <small>{currentMeta.summary}</small>
      </div>

      {/* 五大核心模式实时微缩动画展台 */}
      <div className="login-stage-showcase">
        <PracticeModeShowcase
          variant="login"
          compact={compact}
          activeMode={activeMode}
          onModeChange={setActiveMode}
        />
      </div>

      {/* 底部小咪伴学信任条 + 返回首页 */}
      <div className="login-stage-foot">
        <div className="login-mimi-companion">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/mimi/mimi-awake-static.png"
            alt=""
            aria-hidden
            className="login-mimi-avatar"
          />
          <div className="login-mimi-tags">
            <span>🐾 700+ 门课本与口语课</span>
            <span>·</span>
            <span>错题自动复习</span>
            <span>·</span>
            <span>双端进度同步</span>
          </div>
        </div>

        <Link href="/" className="login-back-home">
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden />
          <span>返回首页</span>
        </Link>
      </div>
    </div>
  )
}
