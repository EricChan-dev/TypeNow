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
 * 2026-11 用户决策：**只做极简清单**（色块图标 + 单选圈 + 一行描述，零图片）。
 * 此前有一版「五皮肤 + 顶部悬浮切换舱 + localStorage 记忆」的设计提案
 * （gallery / sheet / neon / mini / bento），用户选定了极简 —— 其余四套皮肤、
 * 切换舱、记忆键 `typenow:msm-skin` 与 neon 的数字键快选已全部删除。
 * 别再把切换舱加回来：一个弹窗五套外观是设计比稿的形态，不是产品形态。
 * （需要旧皮肤看 git 历史，a682f0b 之前的本文件与 mode-select-modal.css。）
 *
 * 为什么 portal 到 body：详情页外层有多层定位容器，fixed 若落在带
 * transform 的祖先里遮罩就盖不满视口（ModeSwitcher 的确认弹窗踩过同一坑）；
 * 弹窗配色全部写死、不读主题变量，挂 body 没有变量作用域问题。
 */

/** 每个模式的角标文案（占位文案，产品可随时改）。 */
const MODE_TAGS: Record<PracticeMode, string> = {
  dictation: "新手推荐",
  puzzle: "趣味闯关",
  learning: "打牢基础",
  speaking: "开口神器",
  fingering: "输入强化",
}

/** 每个模式的一句描述。 */
const MODE_DESCS: Record<PracticeMode, string> = {
  dictation: "全键盘听写，在敲击中捕捉语音细节",
  puzzle: "点词块拼句子，直观掌握语法结构",
  learning: "逐句精讲词汇与语法，先学后练",
  speaking: "跟读句子练发音，AI 实时纠错",
  fingering: "键位指法跟打，练速度与准确率",
}

/** 模式图标（极简清单的色块图标）。 */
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

  const start = (m: PracticeMode) => {
    onClose()
    router.push(`/home/learn/${courseId}?lesson=${lessonId}&mode=${m}`)
  }

  /**
   * ESC 关闭。
   * 组件只在用户点击后挂载，effect 里挂 document 监听没有 SSR 问题；
   * onClose 是父组件的 setState 包装，用事件回调触发而不是在 effect 体里
   * 调，绕开 set-state-in-effect。
   */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault()
        onClose()
      }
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

  return createPortal(
    <div
      className="msm-overlay"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="msm-dialog msm--mini" role="dialog" aria-modal="true" aria-label="选择练习模式">
        <div className="msm-head">
          <div className="msm-title">选择练习模式</div>
          <button type="button" className="msm-close" aria-label="关闭" onClick={onClose}>
            <X size={16} />
          </button>
        </div>
        <div className="msm-m-list">
          {PRACTICE_MODES.map((m) => {
            const Icon = MODE_ICONS[m]
            return (
              <button
                key={m}
                type="button"
                data-mode={m}
                aria-pressed={selected === m}
                className={`msm-m-row${selected === m ? " on" : ""}`}
                onClick={() => setSelected(m)}
              >
                <span className={`msm-m-ico msm-m-ico--${m}`}>
                  <Icon size={18} strokeWidth={1.9} />
                </span>
                <span className="msm-m-info">
                  <b>
                    {PRACTICE_MODE_LABELS[m]}
                    <i>{MODE_TAGS[m]}</i>
                  </b>
                  <span>{MODE_DESCS[m]}</span>
                </span>
                <span className="msm-m-radio">{selected === m ? <Check size={11} /> : null}</span>
              </button>
            )
          })}
        </div>
        <div className="msm-m-foot">
          <button type="button" className="msm-m-cancel" onClick={onClose}>
            取消
          </button>
          <button type="button" className="msm-m-start" onClick={() => start(selected)}>
            开始练习
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
