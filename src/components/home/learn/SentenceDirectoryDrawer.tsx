"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import type { Sentence } from "@/types"

export interface SentenceDirectoryDrawerProps {
  open: boolean
  lessonTitle: string
  sentences: Sentence[]
  currentIndex: number
  completed: ReadonlySet<number>
  onSelect: (index: number) => void
  onResetProgress: () => void
  onClose: () => void
}

export function SentenceDirectoryDrawer({
  open,
  lessonTitle,
  sentences,
  currentIndex,
  completed,
  onSelect,
  onResetProgress,
  onClose,
}: SentenceDirectoryDrawerProps) {
  const [query, setQuery] = useState("")
  const [confirmReset, setConfirmReset] = useState(false)
  const activeItemRef = useRef<HTMLButtonElement | null>(null)
  const onCloseRef = useRef(onClose)

  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  useEffect(() => {
    if (!open) {
      setQuery("")
      setConfirmReset(false)
      return
    }
    const timer = window.setTimeout(() => {
      activeItemRef.current?.scrollIntoView({ block: "center", behavior: "smooth" })
    }, 60)
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault()
        e.stopPropagation()
        onCloseRef.current()
      }
    }
    window.addEventListener("keydown", onKey, true)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener("keydown", onKey, true)
    }
  }, [open])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return sentences.map((s, index) => ({ s, index }))
    return sentences
      .map((s, index) => ({ s, index }))
      .filter(
        ({ s, index }) =>
          String(index + 1).includes(q) ||
          s.english.toLowerCase().includes(q) ||
          (s.chinese ?? "").toLowerCase().includes(q),
      )
  }, [query, sentences])

  if (!open) return null

  return (
    <div className="sdd-overlay" role="dialog" aria-modal="true" aria-label="本课句子目录">
      <div className="sdd-backdrop" onClick={onClose} />
      <aside className="sdd-drawer">
        <header className="sdd-head">
          <div className="sdd-head-top">
            <div className="sdd-titles">
              <h3 className="sdd-title">本课句表</h3>
              <p className="sdd-sub">
                {lessonTitle || "当前课节"} · 已完成 {completed.size}/{sentences.length} 句
              </p>
            </div>
            <button type="button" className="sdd-close" onClick={onClose} aria-label="关闭目录">
              ×
            </button>
          </div>
          <div className="sdd-toolbar">
            <input
              type="search"
              className="sdd-search"
              placeholder="搜索英文、中文或题号…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <button
              type="button"
              className={`sdd-reset-btn${confirmReset ? " is-confirm" : ""}`}
              onClick={() => {
                if (!confirmReset) {
                  setConfirmReset(true)
                  return
                }
                setConfirmReset(false)
                onResetProgress()
              }}
              onBlur={() => setConfirmReset(false)}
            >
              {confirmReset ? "确认重置？" : "重置进度"}
            </button>
          </div>
        </header>

        <div className="sdd-list">
          {filtered.length === 0 ? (
            <div className="sdd-empty">没有匹配的句子</div>
          ) : (
            filtered.map(({ s, index }) => {
              const isCurrent = index === currentIndex
              const isDone = completed.has(index)
              return (
                <button
                  key={s.id || index}
                  ref={isCurrent ? activeItemRef : undefined}
                  type="button"
                  className={`sdd-item${isCurrent ? " is-current" : ""}${isDone ? " is-done" : ""}`}
                  onClick={() => {
                    onSelect(index)
                    onClose()
                  }}
                >
                  <span className="sdd-idx">{String(index + 1).padStart(2, "0")}</span>
                  <span className="sdd-body">
                    <span className="sdd-en">{s.english}</span>
                    {s.chinese ? <span className="sdd-zh">{s.chinese}</span> : null}
                  </span>
                  <span className="sdd-badge" aria-hidden="true">
                    {isCurrent ? "练习中" : isDone ? "✓" : ""}
                  </span>
                </button>
              )
            })
          )}
        </div>
      </aside>
    </div>
  )
}
