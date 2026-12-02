"use client"

import { useEffect, useState } from "react"
import { createPortal } from "react-dom"
import { X, type LucideIcon } from "lucide-react"

/**
 * 「选择练习模式」弹窗的**外壳**，只负责画，不负责去哪。
 *
 * 为什么要抽出来：文本课（听写/拼图/学习/口语）与视频跟练（观看/中译英/听写/
 * 跟读）是两套模式取值，但**选择框必须是同一个框** —— 用户 2026-11 明确要求
 * 「复用之前的句子练习模式的选择框」。所以把弹窗结构与样式收在这里，两处各传
 * 一份 options 进来，跳转目标由调用方自己决定（文本课去 /home/learn，视频课去
 * /home/animation）。
 *
 * 视觉规格来自 `app/home/courses/mode-select-modal.css`。
 * 2026-12-02 用户决策（方案D）：**极简清单 + 右侧大图预览分栏** —— 左侧保留
 * 2026-11 那版色块图标文字清单（含单选圆点），右侧只放一张大预览图
 * （**不放文案**，与左侧行重复）。悬停/键盘聚焦切换预览图；触屏没有 hover，
 * 点行即选中。当天试过「选中行与预览连成一体、去掉圆点」，用户看后要求
 * 回退：**圆点保留、不融合，右侧只留图**。插图由用户 AI 生成
 * （public/media/mode-select/<key>.webp），缺图/加载失败自动回退成色块图标，
 * 选择永远可用。也别再混回卡片网格或加皮肤切换舱。
 * 交互：点行=选中，底部「开始练习」确认；**双击行=选中并立即确认**（快路径）；
 * 取消/ESC/点遮罩关闭。
 */

export interface ModeOption {
  key: string
  label: string
  /** 标签后的小角标，如「新手推荐」 */
  tag: string
  /** 一行描述 */
  desc: string
  /** 兜底图标（插图缺图或加载失败时显示） */
  icon: LucideIcon
  /** 模式插图（public 下路径，如 /media/mode-select/dictation.webp） */
  image?: string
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
  /** 悬停/聚焦的行；预览优先跟着它走，鼠标离开清单回落到选中行。 */
  const [hovered, setHovered] = useState<string | null>(null)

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

  /** 预览目标 = 悬停行 ?? 选中行（触屏无 hover，点行选中后预览跟随）。 */
  const previewKey = hovered ?? selected
  const preview = options.find((m) => m.key === previewKey) ?? options[0]
  const PreviewIcon = preview.icon

  return createPortal(
    <div
      className="msm-overlay"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="msm-dialog msm--split" role="dialog" aria-modal="true" aria-label={title}>
        <div className="msm-head">
          <div className="msm-title">{title}</div>
          <button type="button" className="msm-close" aria-label="关闭" onClick={onClose}>
            <X size={16} />
          </button>
        </div>
        <div className="msm-split">
          <div className="msm-list" onMouseLeave={() => setHovered(null)}>
            {options.map((m) => {
              const Icon = m.icon
              return (
                <button
                  key={m.key}
                  type="button"
                  data-mode={m.key}
                  aria-pressed={selected === m.key}
                  className={`msm-row${selected === m.key ? " on" : ""}`}
                  onClick={() => setSelected(m.key)}
                  onDoubleClick={() => onConfirm(m.key)}
                  onMouseEnter={() => setHovered(m.key)}
                  onFocus={() => setHovered(m.key)}
                >
                  <span className={`msm-ico msm-ico--${m.key}`}>
                    <Icon size={18} strokeWidth={1.9} />
                  </span>
                  <span className="msm-row-info">
                    <b>
                      {m.label}
                      <i>{m.tag}</i>
                    </b>
                    <span>{m.desc}</span>
                  </span>
                  <span className="msm-row-dot" aria-hidden="true" />
                </button>
              )
            })}
          </div>
          {/* 右侧大图预览：只放图不放文案（与左侧行重复）。 */}
          <div className="msm-prev" aria-hidden="true" data-preview={preview.key}>
            <div className="msm-prev-art">
              {/* 兜底层：插图缺图/加载失败时露出来，选择不空转 */}
              <span className={`msm-ico msm-ico--fill msm-ico--${preview.key}`}>
                <PreviewIcon size={26} strokeWidth={1.9} />
              </span>
              {preview.image ? (
                <img
                  className="msm-prev-img"
                  src={preview.image}
                  alt=""
                  draggable={false}
                  onError={(e) => {
                    e.currentTarget.style.display = "none"
                  }}
                />
              ) : null}
            </div>
          </div>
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
