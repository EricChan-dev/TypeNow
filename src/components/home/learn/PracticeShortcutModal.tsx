"use client"

import { useEffect, useRef, useState } from "react"
import { toast } from "sonner"
import { useIsMacPlatform } from "@/lib/use-platform"
import {
  resetShortcuts,
  saveShortcuts,
  shortcutKbdParts,
  validateCombo,
  VISIBLE_SHORTCUT_IDS,
  type ShortcutBinding,
  type ShortcutId,
} from "@/lib/practice-shortcuts"

export interface PracticeShortcutModalProps {
  open: boolean
  shortcuts: Record<ShortcutId, ShortcutBinding>
  onShortcutsChange: (next: Record<ShortcutId, ShortcutBinding>) => void
  onClose: () => void
  actionIds?: readonly ShortcutId[]
}

/**
 * 快捷键录制弹窗（与句子练习页 `.shortcut-modal` 共用同一套样式与存储）。
 */
export function PracticeShortcutModal({
  open,
  shortcuts,
  onShortcutsChange,
  onClose,
  actionIds = VISIBLE_SHORTCUT_IDS,
}: PracticeShortcutModalProps) {
  const isMac = useIsMacPlatform()
  const [recordingId, setRecordingId] = useState<ShortcutId | null>(null)
  const [recordingWarning, setRecordingWarning] = useState<string | null>(null)
  const modifiersPressedRef = useRef(0)

  useEffect(() => {
    if (!open) {
      setRecordingId(null)
      setRecordingWarning(null)
      modifiersPressedRef.current = 0
    }
  }, [open])

  useEffect(() => {
    if (!open || recordingId === null) return
    const actionId = recordingId

    const stopRecording = () => {
      setRecordingId(null)
      modifiersPressedRef.current = 0
      setRecordingWarning(null)
    }

    const commit = (combo: {
      key: string
      ctrl: boolean
      meta?: boolean
      shift: boolean
      alt: boolean
    }) => {
      const rejection = validateCombo(actionId, combo, shortcuts)
      if (rejection) {
        setRecordingWarning(rejection.inline)
        toast.warning(rejection.message, { duration: 3500 })
        return
      }
      const updated: ShortcutBinding = combo.meta
        ? {
            label: shortcuts[actionId].label,
            key: combo.key,
            ctrl: combo.ctrl,
            meta: true,
            shift: combo.shift,
            alt: combo.alt,
          }
        : {
            label: shortcuts[actionId].label,
            key: combo.key,
            ctrl: combo.ctrl,
            shift: combo.shift,
            alt: combo.alt,
          }
      const next = { ...shortcuts, [actionId]: updated }
      onShortcutsChange(next)
      saveShortcuts(next)
      stopRecording()
      toast.info("快捷键已更新", { duration: 2000 })
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault()
        e.stopPropagation()
        stopRecording()
        return
      }
      e.preventDefault()
      e.stopPropagation()
      if (["Control", "Meta", "Shift", "Alt"].includes(e.key)) {
        modifiersPressedRef.current += 1
        return
      }
      commit({
        key: e.key.length === 1 ? e.key.toLowerCase() : e.key,
        ctrl: e.ctrlKey,
        ...(e.metaKey ? { meta: true } : {}),
        shift: e.shiftKey,
        alt: e.altKey,
      })
    }

    const onKeyUp = (e: KeyboardEvent) => {
      if (!["Control", "Meta", "Shift", "Alt"].includes(e.key)) return
      if (modifiersPressedRef.current === 1) {
        commit({ key: e.key, ctrl: false, shift: false, alt: false })
      }
      modifiersPressedRef.current = 0
    }

    document.addEventListener("keydown", onKeyDown, true)
    document.addEventListener("keyup", onKeyUp, true)
    return () => {
      document.removeEventListener("keydown", onKeyDown, true)
      document.removeEventListener("keyup", onKeyUp, true)
    }
  }, [open, recordingId, shortcuts, onShortcutsChange])

  useEffect(() => {
    if (!open || recordingId !== null) return
    const onEsc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return
      e.preventDefault()
      e.stopPropagation()
      onClose()
    }
    document.addEventListener("keydown", onEsc, true)
    return () => document.removeEventListener("keydown", onEsc, true)
  }, [open, recordingId, onClose])

  return (
    <div
      className={`shortcut-modal${open ? " show" : ""}`}
      id="shortcutModal"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="shortcut-modal-content">
        <div className="shortcut-modal-header">
          <div className="isp-head-l">
            <span className="isp-eyebrow">Shortcuts</span>
            <h3>快捷键设置</h3>
          </div>
          <button
            type="button"
            className="shortcut-close-btn"
            aria-label="关闭"
            onClick={onClose}
          >
            ✕
          </button>
        </div>
        <div className="shortcut-modal-body">
          {actionIds.map((id) => {
            const isRecording = recordingId === id
            return (
              <div
                key={id}
                className={`shortcut-row${isRecording ? " recording" : ""}`}
                data-action-id={id}
              >
                <span className="shortcut-label">{shortcuts[id].label}</span>
                <div className="shortcut-key-display">
                  {isRecording ? (
                    <span className="shortcut-recording-text">
                      {recordingWarning ?? "⏺ 请按下新快捷键..."}
                    </span>
                  ) : (
                    shortcutKbdParts(id, shortcuts).map((p, i) => (
                      <span key={i}>
                        {i > 0 && "+"}
                        <kbd>{p}</kbd>
                      </span>
                    ))
                  )}
                </div>
                <button
                  type="button"
                  className="shortcut-edit-btn"
                  data-action={id}
                  title={isRecording ? "取消" : "修改"}
                  onClick={() => {
                    if (isRecording) {
                      setRecordingId(null)
                      setRecordingWarning(null)
                      modifiersPressedRef.current = 0
                    } else {
                      setRecordingWarning(null)
                      modifiersPressedRef.current = 0
                      setRecordingId(id)
                    }
                  }}
                >
                  {isRecording ? "✕" : "✏️"}
                </button>
              </div>
            )
          })}
        </div>
        <div className="shortcut-modal-hint">
          💡 支持修饰键（
          {isMac ? "Option / Control / Command / Shift" : "Alt / Ctrl / Win / Shift"}
          ）或功能键单按。⚠️ 字母键需搭配修饰键以防打字冲突。
        </div>
        <div className="shortcut-modal-footer">
          <button
            type="button"
            className="shortcut-reset-btn"
            onClick={() => {
              onShortcutsChange(resetShortcuts())
              setRecordingId(null)
              setRecordingWarning(null)
              toast.info("快捷键已恢复默认")
            }}
          >
            恢复默认
          </button>
          <button
            type="button"
            className="shortcut-close-action-btn"
            onClick={onClose}
          >
            关闭
          </button>
        </div>
      </div>
    </div>
  )
}
