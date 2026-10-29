"use client"

import { useEffect, useState } from "react"
import { createPortal } from "react-dom"
import { Check, X, type LucideIcon } from "lucide-react"

/**
 * 「选择练习模式」弹窗的**外壳**，只负责画，不负责去哪。
 *
 * 为什么要抽出来：文本课（听写/拼图/学习/口语）与视频跟练（观看/中译英/听写/
 * 跟读）是两套模式取值，但**选择框必须是同一个框** —— 用户 2026-11 明确要求
 * 「复用之前的句子练习模式的选择框」。所以把弹窗结构与样式收在这里，两处各传
 * 一份 options 进来，跳转目标由调用方自己决定（文本课去 /home/learn，视频课去
 * /home/animation）。
 *
 * 视觉规格来自 `app/home/courses/mode-select-modal.css`（极简清单：色块图标 +
 * 单选圈 + 一行描述，零图片）。图标底色按 `msm-m-ico--<key>` 取，所以新增模式
 * 要在那份 CSS 里补一条底色，否则图标块没有背景。
 */

export interface ModeOption {
  key: string
  label: string
  /** 标签后的小角标，如「新手推荐」 */
  tag: string
  /** 一行描述 */
  desc: string
  icon: LucideIcon
}

export function ModePicker({
  title,
  options,
  initial,
  ctaLabel = "开始练习",
  onConfirm,
  onClose,
}: {
  title: string
  options: readonly ModeOption[]
  initial: string
  ctaLabel?: string
  onConfirm: (key: string) => void
  onClose: () => void
}) {
  const [selected, setSelected] = useState(initial)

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
      <div className="msm-dialog msm--mini" role="dialog" aria-modal="true" aria-label={title}>
        <div className="msm-head">
          <div className="msm-title">{title}</div>
          <button type="button" className="msm-close" aria-label="关闭" onClick={onClose}>
            <X size={16} />
          </button>
        </div>
        <div className="msm-m-list">
          {options.map((m) => {
            const Icon = m.icon
            return (
              <button
                key={m.key}
                type="button"
                data-mode={m.key}
                aria-pressed={selected === m.key}
                className={`msm-m-row${selected === m.key ? " on" : ""}`}
                onClick={() => setSelected(m.key)}
              >
                <span className={`msm-m-ico msm-m-ico--${m.key}`}>
                  <Icon size={18} strokeWidth={1.9} />
                </span>
                <span className="msm-m-info">
                  <b>
                    {m.label}
                    <i>{m.tag}</i>
                  </b>
                  <span>{m.desc}</span>
                </span>
                <span className="msm-m-radio">{selected === m.key ? <Check size={11} /> : null}</span>
              </button>
            )
          })}
        </div>
        <div className="msm-m-foot">
          <button type="button" className="msm-m-cancel" onClick={onClose}>
            取消
          </button>
          <button type="button" className="msm-m-start" onClick={() => onConfirm(selected)}>
            {ctaLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
