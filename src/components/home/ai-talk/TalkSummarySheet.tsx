"use client"

/**
 * 结算报告面板 —— 五个方案共用。
 *
 * 为什么单独抽一个：结算内容（分数环 + 优点 + 待改进 + 金句）在每套方案里都一模一样，
 * 差别只在「怎么触发」（聊天室点结束、闯关打完最后一关、专注做完一叠卡）。
 * 复制五份必然漂移，尤其是离线兜底的提示文案。
 */

import { useEffect, useState } from "react"
import { createPortal } from "react-dom"
import type { TalkSummary } from "@/lib/ai-talk/types"

export interface TalkSummarySheetProps {
  open: boolean
  summary: TalkSummary | null
  offline: boolean
  rounds: number
  onSpeak?: (text: string) => void
  onClose: () => void
  onRestart: () => void
  onNewScene: () => void
}

export function TalkSummarySheet({
  open,
  summary,
  offline,
  rounds,
  onSpeak,
  onClose,
  onRestart,
  onNewScene,
}: TalkSummarySheetProps) {
  const [mounted, setMounted] = useState(false)
  const [savedPhrases, setSavedPhrases] = useState<ReadonlySet<string>>(() => new Set())
  const [savingPhrase, setSavingPhrase] = useState<string | null>(null)

  useEffect(() => {
    setMounted(true)
  }, [])

  useEffect(() => {
    if (!open) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose()
    }
    document.addEventListener("keydown", onKeyDown)
    return () => document.removeEventListener("keydown", onKeyDown)
  }, [open, onClose])

  async function saveToWordbook(en: string) {
    const key = en.trim().slice(0, 64)
    if (!key || savedPhrases.has(key) || savingPhrase === key) return
    setSavingPhrase(key)
    try {
      const res = await fetch("/api/wordbook", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ word: key }),
      })
      if (res.ok) {
        setSavedPhrases((prev) => {
          const next = new Set(prev)
          next.add(key)
          return next
        })
      }
    } catch {
      // 网络失败静默恢复，允许再次点击
    } finally {
      setSavingPhrase(null)
    }
  }

  if (!mounted || !open) return null

  const score = summary?.score ?? 0

  return createPortal(
    <div className="at-sheet-mask" role="dialog" aria-modal="true" aria-label="本次结算" onClick={onClose}>
      <div className="at-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="at-sheet-title">本次练习结算</div>
        <div className="at-sheet-sub">
          共 {rounds} 轮对话
          {offline && " · 离线估算（网络恢复后可重新结算）"}
        </div>

        {!summary ? (
          <div className="at-empty">
            <span>正在生成报告…</span>
          </div>
        ) : (
          <>
            <div className="at-row" style={{ gap: 16, alignItems: "center" }}>
              <div className="at-ring" style={{ ["--at-ring-pct" as string]: score }}>
                <span className="at-ring-value">
                  {score}
                  <small>分</small>
                </span>
              </div>
              <div className="at-grow">
                <div style={{ fontSize: 14, lineHeight: 1.55 }}>{summary.verdict}</div>
              </div>
            </div>

            {summary.strengths.length > 0 && (
              <>
                <div className="at-section-title">做得好的</div>
                <ul className="at-summary-list">
                  {summary.strengths.map((s, i) => (
                    <li key={i}>
                      <span className="at-dot-good" aria-hidden>
                        ✓
                      </span>
                      {s}
                    </li>
                  ))}
                </ul>
              </>
            )}

            {summary.improvements.length > 0 && (
              <>
                <div className="at-section-title">下次可以改进</div>
                <ul className="at-summary-list">
                  {summary.improvements.map((s, i) => (
                    <li key={i}>
                      <span className="at-dot-warn" aria-hidden>
                        ↑
                      </span>
                      {s}
                    </li>
                  ))}
                </ul>
              </>
            )}

            {summary.phrases.length > 0 && (
              <>
                <div className="at-section-title">值得记住的表达</div>
                <div className="at-option-grid">
                  {summary.phrases.map((p, i) => {
                    const key = p.en.trim().slice(0, 64)
                    const isSaved = savedPhrases.has(key)
                    const isSaving = savingPhrase === key
                    return (
                      <div key={i} className="at-card at-card-pad" style={{ padding: "10px 12px" }}>
                        <div style={{ fontSize: 14, fontWeight: 600 }}>{p.en}</div>
                        <div className="at-muted at-tiny" style={{ marginTop: 2 }}>{p.zh}</div>
                        <div className="at-row" style={{ gap: 6, marginTop: 8 }}>
                          {onSpeak && (
                            <button
                              type="button"
                              className="at-chip"
                              onClick={() => onSpeak(p.en)}
                              aria-label={`朗读 ${p.en}`}
                            >
                              🔊 听读
                            </button>
                          )}
                          <button
                            type="button"
                            className={isSaved ? "at-chip" : "at-chip at-chip-primary"}
                            disabled={isSaved || isSaving}
                            onClick={() => void saveToWordbook(p.en)}
                          >
                            {isSaved ? "✓ 已加生词本" : isSaving ? "收藏中…" : "+ 生词本"}
                          </button>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </>
            )}
          </>
        )}

        <div className="at-row" style={{ gap: 10, marginTop: 18 }}>
          <button className="at-btn at-grow" onClick={onNewScene}>
            换场景
          </button>
          <button className="at-btn at-btn-primary at-grow" onClick={onRestart}>
            再练一次
          </button>
        </div>
        <button className="at-btn at-btn-ghost at-btn-block" style={{ marginTop: 8 }} onClick={onClose}>
          先看看对话
        </button>
      </div>
    </div>,
    document.body,
  )
}
