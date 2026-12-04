"use client"

import { useEffect, useState } from "react"
import { createPortal } from "react-dom"

export interface PracticeConfirmModalProps {
  open: boolean
  title: string
  message: string
  confirmLabel?: string
  cancelLabel?: string
  onConfirm: () => void
  onCancel: () => void
}

/**
 * 练习页统一确认弹窗（复用 `.custom-modal` 样式，portal 挂到 `.practice-shell` 以继承深浅色与主题变量）。
 * 用于替代会打断全屏的原生 `window.confirm`。
 */
export function PracticeConfirmModal({
  open,
  title,
  message,
  confirmLabel = "确定",
  cancelLabel = "取消",
  onConfirm,
  onCancel,
}: PracticeConfirmModalProps) {
  const [host, setHost] = useState<HTMLElement | null>(null)

  useEffect(() => {
    if (!open) return
    setHost(document.querySelector<HTMLElement>(".practice-shell") ?? document.body)
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return
      e.preventDefault()
      e.stopImmediatePropagation()
      onCancel()
    }
    document.addEventListener("keydown", onKey, true)
    return () => document.removeEventListener("keydown", onKey, true)
  }, [open, onCancel])

  if (!open || !host) return null

  return createPortal(
    <div className="mode-switcher-scope">
      <div
        className="custom-modal-overlay"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => {
          if (e.target === e.currentTarget) onCancel()
        }}
      >
        <div className="custom-modal">
          <div className="custom-modal-title">{title}</div>
          <div className="custom-modal-message">{message}</div>
          <div className="custom-modal-buttons">
            <button
              type="button"
              className="custom-modal-button custom-modal-button-cancel"
              onClick={onCancel}
            >
              {cancelLabel}
            </button>
            <button
              type="button"
              className="custom-modal-button custom-modal-button-confirm"
              onClick={onConfirm}
            >
              {confirmLabel}
            </button>
          </div>
        </div>
      </div>
    </div>,
    host,
  )
}
