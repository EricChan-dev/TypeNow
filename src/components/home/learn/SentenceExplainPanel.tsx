"use client"

import { useCallback, useState } from "react"
import { Sparkles } from "lucide-react"
import { toast } from "sonner"
import type { SentenceKnowledge } from "@/types/course"
import { describeKnowledgeFailure, hasQuotaCode } from "@/lib/knowledge-failure"
import { track } from "@/lib/analytics"
import { TRIAL_DAYS } from "@/lib/trial-days"
import {
  CACHE_HINT_COPY,
  EXPLAIN_FIELDS,
  LOADING_COPY,
  QUOTA_TOOLTIP,
  isQuotaExhausted,
  markQuotaExhausted,
} from "@/lib/sentence-explain"
import { UpgradeCta } from "@/components/home/UpgradeCta"

/**
 * 复习屏「AI 讲解」内嵌面板。
 *
 * 数据流：POST /api/knowledge/analyze（后端缓存优先：首用实时生成 5–15s，
 * 之后所有用户命中 sentence_knowledge 秒回）→ 渲染 7 段讲解。
 * 失败展示复用 describeKnowledgeFailure（与管理端同一套决策）：
 * toast 提示标题，面板内给标题+详情，canRetry 才显示重试按钮。
 * 收起再展开不重新请求；句子切换由父级 key 重新挂载来重置状态。
 * 每日额度用尽（429 + quota_exhausted）：按钮置灰 + 原生 title 提示，
 * 标记记在 lib 的模块级状态里，后续句子不再触发无效请求。
 */
type PanelState =
  | { phase: "idle" }
  | { phase: "loading" }
  | { phase: "done"; data: SentenceKnowledge }
  | { phase: "error"; title: string; detail: string; canRetry: boolean; needUpgrade: boolean }

export function SentenceExplainPanel({ english }: { english: string }) {
  const [open, setOpen] = useState(false)
  const [state, setState] = useState<PanelState>({ phase: "idle" })

  const fetchExplain = useCallback(async () => {
    setState({ phase: "loading" })
    try {
      // 30s 兜底：LLM 首次生成 hang 死时不能让面板永远停在 loading，
      // 超时走 describeKnowledgeFailure 的 timedOut 分支（可重试）。
      const res = await fetch("/api/knowledge/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sentence: english }),
        signal: AbortSignal.timeout(30_000),
      })
      const body: unknown = await res.json().catch(() => null)
      // 每日额度用尽：记录到模块级标记，置灰本句与后续所有句子的按钮
      if (res.status === 429 && hasQuotaCode(body)) markQuotaExhausted()
      if (
        res.ok &&
        body !== null &&
        typeof body === "object" &&
        "data" in body &&
        (body as { data: unknown }).data !== null &&
        typeof (body as { data: unknown }).data === "object"
      ) {
        // 超额兜底扣了钻石必须立刻告诉用户（不提示等于悄悄扣钱）；
        // 0 = 走的是每日额度，不提示。
        const diamondsSpent = (body as { diamondsSpent?: number }).diamondsSpent ?? 0
        if (diamondsSpent > 0) toast.info(`今日讲解额度已用完，本次消耗 ${diamondsSpent} 颗钻石`)
        // 埋点：缓存命中率是这项功能成本与体感的核心指标（命中 = 秒回且 0 成本）。
        track("explain_requested", {
          ok: true,
          cached: (body as { cached?: boolean }).cached === true,
        })
        setState({ phase: "done", data: (body as { data: SentenceKnowledge }).data })
        return
      }
      const view = describeKnowledgeFailure(res.status, body)
      track("explain_requested", { ok: false, cached: false })
      setState({
        phase: "error",
        title: view.title,
        detail: view.detail,
        canRetry: view.canRetry,
        needUpgrade: !!view.needUpgrade,
      })
      toast.error(view.title)
    } catch (err) {
      // AbortSignal.timeout 抛的是 name === "TimeoutError" 的 DOMException，
      // 与真正的网络故障要区分开 —— 两者的用户指引完全不同。
      const timedOut = (err as { name?: unknown } | null)?.name === "TimeoutError"
      const view = describeKnowledgeFailure(null, null, { timedOut })
      setState({
        phase: "error",
        title: view.title,
        detail: view.detail,
        canRetry: view.canRetry,
        needUpgrade: !!view.needUpgrade,
      })
      toast.error(view.title)
    }
  }, [english])

  const toggle = useCallback(() => {
    const next = !open
    setOpen(next)
    if (next && state.phase === "idle") void fetchExplain()
  }, [open, state.phase, fetchExplain])

  // 渲染期读取模块级标记：429 处理器先标记再 setState，重渲染即生效
  const quotaGone = isQuotaExhausted()
  return (
    <div className="explain-panel">
      <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}>
        <button
          type="button"
          className="explain-toggle-btn"
          aria-expanded={open}
          disabled={quotaGone}
          title={quotaGone ? QUOTA_TOOLTIP : undefined}
          onClick={toggle}
        >
          <Sparkles size={14} aria-hidden="true" />
          AI 讲解
        </button>
        {/*
          这里曾经还有一个「问小咪」按钮（2026-11 用户要求移除）。
          练习页是沉浸界面，AI 小咪浮窗本来就隐藏，那个按钮是练习页唯一能叫出
          小咪的入口 —— 既然去掉了，练习页就不再有对话入口；全站其它页面照旧。
        */}
      </div>
      {quotaGone && !open && (
        <p
          className="explain-quota-note"
          style={{ fontSize: "0.75rem", opacity: 0.72, textAlign: "center", marginTop: 6, lineHeight: 1.4 }}
        >
          {QUOTA_TOOLTIP}
        </p>
      )}
      {open && (
        <div className="explain-body">
          {/* practice.css 由脚本生成、不能手改，新增元素用内联样式（InlineSpeakingBar 的 Kbd 先例） */}
          <div
            className="explain-cache-hint"
            style={{ fontSize: "0.72rem", opacity: 0.55, lineHeight: 1.5, marginBottom: 8 }}
          >
            {CACHE_HINT_COPY}
          </div>
          {state.phase === "loading" && <div className="explain-loading">{LOADING_COPY}</div>}
          {state.phase === "done" && (
            <div className="explain-fields">
              {EXPLAIN_FIELDS.map(({ key, label }) => (
                <div key={key} className="explain-field">
                  <div className="explain-field-label">{label}</div>
                  <div className="explain-field-text">{state.data[key]}</div>
                </div>
              ))}
              {/* practice.css 由脚本生成、不能手改，标注用内联样式 */}
              <p style={{ fontSize: "0.72rem", opacity: 0.55, lineHeight: 1.5, marginTop: 10 }}>
                内容由 AI 生成，仅供参考
              </p>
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
              {/* 额度用尽：只给「明天再来」等于断了路，这里补领取/开通入口 */}
              {state.needUpgrade && (
                <UpgradeCta
                  className="mt-2 text-[13px]"
                  claimLabel={`免费领 ${TRIAL_DAYS} 天体验会员`}
                  upgradeLabel="开通会员继续讲解"
                />
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
