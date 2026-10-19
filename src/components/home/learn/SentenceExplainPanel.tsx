"use client"

import { useCallback, useState } from "react"
import { Sparkles } from "lucide-react"
import { toast } from "sonner"
import type { SentenceKnowledge } from "@/types/course"
import { describeKnowledgeFailure } from "@/lib/knowledge-failure"
import { EXPLAIN_FIELDS, LOADING_COPY } from "@/lib/sentence-explain"

/**
 * 复习屏「AI 讲解」内嵌面板。
 *
 * 数据流：POST /api/knowledge/analyze（后端缓存优先：首用实时生成 5–15s，
 * 之后所有用户命中 sentence_knowledge 秒回）→ 渲染 7 段讲解。
 * 失败展示复用 describeKnowledgeFailure（与管理端同一套决策）：
 * toast 提示标题，面板内给标题+详情，canRetry 才显示重试按钮。
 * 收起再展开不重新请求；句子切换由父级 key 重新挂载来重置状态。
 */
type PanelState =
  | { phase: "idle" }
  | { phase: "loading" }
  | { phase: "done"; data: SentenceKnowledge }
  | { phase: "error"; title: string; detail: string; canRetry: boolean }

export function SentenceExplainPanel({ english }: { english: string }) {
  const [open, setOpen] = useState(false)
  const [state, setState] = useState<PanelState>({ phase: "idle" })

  const fetchExplain = useCallback(async () => {
    setState({ phase: "loading" })
    try {
      const res = await fetch("/api/knowledge/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sentence: english }),
      })
      const body: unknown = await res.json().catch(() => null)
      if (
        res.ok &&
        body !== null &&
        typeof body === "object" &&
        "data" in body &&
        typeof (body as { data: unknown }).data === "object"
      ) {
        setState({ phase: "done", data: (body as { data: SentenceKnowledge }).data })
        return
      }
      const view = describeKnowledgeFailure(res.status, body)
      setState({ phase: "error", title: view.title, detail: view.detail, canRetry: view.canRetry })
      toast.error(view.title)
    } catch {
      const view = describeKnowledgeFailure(null, null)
      setState({ phase: "error", title: view.title, detail: view.detail, canRetry: view.canRetry })
      toast.error(view.title)
    }
  }, [english])

  const toggle = useCallback(() => {
    const next = !open
    setOpen(next)
    if (next && state.phase === "idle") void fetchExplain()
  }, [open, state.phase, fetchExplain])

  return (
    <div className="explain-panel">
      <button
        type="button"
        className="explain-toggle-btn"
        aria-expanded={open}
        onClick={toggle}
      >
        <Sparkles size={14} aria-hidden="true" />
        AI 讲解
      </button>
      {open && (
        <div className="explain-body">
          {state.phase === "loading" && <div className="explain-loading">{LOADING_COPY}</div>}
          {state.phase === "done" && (
            <div className="explain-fields">
              {EXPLAIN_FIELDS.map(({ key, label }) => (
                <div key={key} className="explain-field">
                  <div className="explain-field-label">{label}</div>
                  <div className="explain-field-text">{state.data[key]}</div>
                </div>
              ))}
            </div>
          )}
          {state.phase === "error" && (
            <div className="explain-error">
              <div className="explain-error-title">{state.title}</div>
              <div className="explain-error-detail">{state.detail}</div>
              {state.canRetry && (
                <button
                  type="button"
                  className="explain-retry-btn"
                  onClick={() => void fetchExplain()}
                >
                  重试
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
