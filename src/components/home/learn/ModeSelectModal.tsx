"use client"

import { useEffect, useState } from "react"
import { createPortal } from "react-dom"
import { useRouter } from "next/navigation"
import {
  BookOpen,
  Check,
  Headphones,
  Keyboard,
  Mic,
  Puzzle,
  X,
  type LucideIcon,
} from "lucide-react"
import { PRACTICE_MODES, PRACTICE_MODE_LABELS, type PracticeMode } from "@/lib/practice-mode"

/**
 * 「选择练习模式」弹窗 —— 进入学习之前先选模式。
 *
 * 触发点在课程详情页（CourseDetailClient.startLesson）：点课节不再直接跳
 * `/home/learn/...`，而是先弹这个弹窗；「开始练习」才带 `&mode=` 跳转，
 * 「取消」/ESC/点遮罩关闭并留在详情页。
 *
 * 结构参考哇学社的「选择练习模式」弹窗（玻璃弹窗 + 头部标题/关闭 + 模式卡
 * + 底部 取消｜开始练习 分半布局），视觉走本仓 course-detail 一族：白底
 * 卡片、#1a2b42 标题、#1e5ff8 主蓝，全部写死浅色——课程详情页没有暗色
 * 主题（本仓 2026-10 已删暗色令牌），不需要跟练习壳那套 CSS 变量走。
 *
 * 为什么 portal 到 body：详情页外层有多层定位容器，fixed 若落在带
 * transform 的祖先里遮罩就盖不满视口（ModeSwitcher 的确认弹窗踩过同一坑）；
 * 弹窗配色全部写死、不读主题变量，挂 body 没有变量作用域问题。
 *
 * 卡片背景图当前是各模式一支渐变占位（.msm-card-bg--<mode>）；智谱生成的
 * 五张模式图到位后，在 mode-select-modal.css 里给对应类补
 * `background-image: url(/mode-cards/<mode>.png)` 即可，渐变保留作加载兜底。
 */

/** 每个模式的角标文案（仿哇学社 modeCard.tag；占位文案，产品可随时改）。 */
const MODE_TAGS: Record<PracticeMode, string> = {
  dictation: "新手推荐",
  puzzle: "趣味闯关",
  learning: "打牢基础",
  speaking: "开口神器",
  fingering: "输入强化",
}

/** 每个模式的一句描述（card 底部小字）。 */
const MODE_DESCS: Record<PracticeMode, string> = {
  dictation: "全键盘听写，在敲击中捕捉语音细节",
  puzzle: "点词块拼句子，直观掌握语法结构",
  learning: "逐句精讲词汇与语法，先学后练",
  speaking: "跟读句子练发音，AI 实时纠错",
  fingering: "键位指法跟打，练速度与准确率",
}

/** 占位期的卡片图形（图片到位后仅作加载兜底，见文件头注释）。 */
const MODE_ICONS: Record<PracticeMode, LucideIcon> = {
  dictation: Headphones,
  puzzle: Puzzle,
  learning: BookOpen,
  speaking: Mic,
  fingering: Keyboard,
}

export function ModeSelectModal({
  courseId,
  lessonId,
  initialMode,
  onClose,
}: {
  courseId: string
  lessonId: string
  /** 打开时预选的模式：本课时上次用的（localStorage），没有则听写。 */
  initialMode: PracticeMode
  onClose: () => void
}) {
  const router = useRouter()
  const [selected, setSelected] = useState<PracticeMode>(initialMode)

  /**
   * ESC 关闭。组件只在用户点击后挂载（父组件条件渲染），effect 里挂
   * document 监听没有 SSR 问题；onClose 是父组件的 setState 包装，
   * 用事件回调触发而不是在 effect 体里调，绕开 set-state-in-effect。
   */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return
      e.preventDefault()
      onClose()
    }
    document.addEventListener("keydown", onKey)
    return () => document.removeEventListener("keydown", onKey)
  }, [onClose])

  /** 弹窗期间锁背景滚动（练习壳的浮层同理，但那边靠遮罩自滚动吸收）。 */
  useEffect(() => {
    const prev = document.body.style.overflow
    document.body.style.overflow = "hidden"
    return () => {
      document.body.style.overflow = prev
    }
  }, [])

  const start = (m: PracticeMode) => {
    onClose()
    router.push(`/home/learn/${courseId}?lesson=${lessonId}&mode=${m}`)
  }

  return createPortal(
    <div
      className="msm-overlay"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="msm-dialog" role="dialog" aria-modal="true" aria-label="选择练习模式">
        <div className="msm-head">
          <div className="msm-title">选择练习模式</div>
          <button type="button" className="msm-close" aria-label="关闭" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div className="msm-cards">
          {PRACTICE_MODES.map((m) => {
            const Icon = MODE_ICONS[m]
            return (
              <button
                key={m}
                type="button"
                data-mode={m}
                className={`msm-card${selected === m ? " selected" : ""}`}
                onClick={() => setSelected(m)}
              >
                <span className={`msm-card-bg msm-card-bg--${m}`} />
                <span className="msm-card-icon">
                  <Icon size={30} strokeWidth={1.6} />
                </span>
                <span className="msm-card-mask" />
                <span className="msm-card-tag">{MODE_TAGS[m]}</span>
                <span className="msm-card-body">
                  <span className="msm-card-title">{PRACTICE_MODE_LABELS[m]}</span>
                  <span className="msm-card-desc">{MODE_DESCS[m]}</span>
                </span>
                <span className="msm-card-check">
                  <Check size={12} />
                </span>
              </button>
            )
          })}
        </div>

        <div className="msm-footer">
          <div className="msm-footer-half">
            <button type="button" className="msm-btn-cancel" onClick={onClose}>
              取消
            </button>
          </div>
          <div className="msm-footer-divider" />
          <div className="msm-footer-half">
            <button type="button" className="msm-btn-confirm" onClick={() => start(selected)}>
              开始练习
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  )
}
