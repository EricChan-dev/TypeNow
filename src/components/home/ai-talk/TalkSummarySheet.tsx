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
  onClose: () => void
  onRestart: () => void
  onNewScene: () => void
}

export function TalkSummarySheet({
  open,
  summary,
  offline,
  rounds,
  onClose,
  onRestart,
  onNewScene,
}: TalkSummarySheetProps) {
  const [mounted, setMounted] = useState(false)

  useEffect(() => {
    setMounted(true)
  }, [])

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
                  {summary.phrases.map((p, i) => (
                    <div key={i} className="at-card at-card-pad" style={{ padding: "10px 12px" }}>
                      <div style={{ fontSize: 14, fontWeight: 600 }}>{p.en}</div>
                      <div className="at-muted at-tiny">{p.zh}</div>
                    </div>
                  ))}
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
