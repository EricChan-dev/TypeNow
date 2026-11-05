"use client"

/**
 * 方案三 · 任务闯关。
 *
 * 一轮 = 一张任务卡。卡上只有一个目标和一句提示表达，说到了就翻卡。
 * 和聊天室/剧场的根本差别：**用户的目标是可见的、可完成的**，
 * 而不是「随便聊」。对「知道该练什么但懒得开口」的人，这是最有效的一套。
 *
 * 关卡直接复用会话里的三个目标（goals），所以换主题就是换一整组关卡，
 * 不需要另外维护一份关卡表。
 */

import Link from "next/link"
import { useEffect, useRef, useState } from "react"
import { useAiTalk } from "@/components/home/ai-talk/useAiTalk"
import { TalkSetupSheet } from "@/components/home/ai-talk/TalkSetupSheet"
import { TalkSummarySheet } from "@/components/home/ai-talk/TalkSummarySheet"
import type { TalkConfig } from "@/lib/ai-talk/types"

export function QuestClient({ initialConfig }: { initialConfig: Partial<TalkConfig> }) {
  const engine = useAiTalk({ variant: "quest", initialConfig })
  const {
    persona,
    topic,
    level,
    purpose,
    config,
    messages,
    goals,
    rounds,
    status,
    error,
    summary,
    summaryStatus,
    start,
    send,
    retry,
    finish,
    reset,
    saved,
    resumeSaved,
  } = engine

  const [draft, setDraft] = useState("")
  const [setupOpen, setSetupOpen] = useState(false)
  const [summaryOpen, setSummaryOpen] = useState(false)
  const [clearAt, setClearAt] = useState<number | null>(null)
  const [logOpen, setLogOpen] = useState(false)
  const taRef = useRef<HTMLTextAreaElement>(null)
  const prevDone = useRef(0)

  // 开始前 goals 还是空的（要等服务端回填），先拿主题自带的三个目标占位，
  // 否则开局按钮会写成「开始闯关（0 关）」，看起来像坏了
  const shownGoals = goals.length > 0 ? goals : topic.goals.map((label, i) => ({ id: `g${i + 1}`, label, done: false }))
  const doneCount = goals.filter((g) => g.done).length
  const currentIdx = goals.length > 0 ? goals.findIndex((g) => !g.done) : 0
  const currentGoal = currentIdx >= 0 ? goals[currentIdx] : null
  const allDone = goals.length > 0 && currentIdx === -1

  // 有过关就弹一下「过关」浮层
  useEffect(() => {
    if (doneCount > prevDone.current) {
      setClearAt(Date.now())
      const t = setTimeout(() => setClearAt(null), 1400)
      prevDone.current = doneCount
      return () => clearTimeout(t)
    }
    prevDone.current = doneCount
  }, [doneCount])

  useEffect(() => {
    if (allDone && messages.length > 0) void finish()
  }, [allDone, messages.length, finish])

  useEffect(() => {
    if (summaryStatus === "ready" || summaryStatus === "offline") setSummaryOpen(true)
  }, [summaryStatus])

  function submit() {
    const text = draft.trim()
    if (!text || status === "thinking") return
    setDraft("")
    void send(text)
  }

  const hint = topic.keyPhrases[Math.min(currentIdx < 0 ? topic.keyPhrases.length - 1 : currentIdx, topic.keyPhrases.length - 1)]

  return (
    <div className="at-stage quest-stage">
      <header className="at-topbar">
        <Link href="/ai-talk" className="at-back" aria-label="返回">
          ‹
        </Link>
        <span className="at-avatar">{topic.icon}</span>
        <span className="at-topbar-title at-grow">
          {topic.name}
          <small>
            {persona.name} · {level.name} · 第 {Math.min(rounds + (messages.length ? 1 : 0), 99)} 轮
          </small>
        </span>
        <button className="at-back" onClick={() => setSetupOpen(true)} aria-label="换场景">
          ⚙
        </button>
      </header>

      {/* 关卡进度 */}
      <div className="quest-progress">
        <div className="quest-bar">
          <i style={{ width: `${shownGoals.length ? (doneCount / shownGoals.length) * 100 : 0}%` }} />
        </div>
        <div className="quest-steps">
          {shownGoals.map((g, i) => (
            <div className="quest-step" data-done={g.done} data-active={i === currentIdx} key={g.id}>
              <span className="quest-step-dot">{g.done ? "✓" : i + 1}</span>
              <span className="quest-step-label">{g.label}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="at-stage-body quest-body">
        {messages.length === 0 ? (
          <div className="at-scene">
            <div className="at-scene-icon">{topic.icon}</div>
            <div className="at-scene-title">{topic.name}</div>
            <div className="at-scene-brief">{topic.brief}</div>
            <div className="at-row" style={{ gap: 5, flexWrap: "wrap", marginTop: 10 }}>
              <span className="at-chip at-chip-primary">{level.name}</span>
              <span className="at-chip">
                {purpose.icon} {purpose.name}
              </span>
            </div>
            <div className="at-phrase-row">
              {topic.keyPhrases.map((p) => (
                <div className="at-phrase" key={p.en}>
                  <b>{p.en}</b>
                  <span>{p.zh}</span>
                </div>
              ))}
            </div>
            <button
              className="at-btn at-btn-primary at-btn-block"
              style={{ marginTop: 14 }}
              onClick={() => void start()}
              disabled={status === "thinking"}
            >
              {status === "thinking" ? "发牌中…" : `开始闯关（${shownGoals.length} 关）`}
            </button>
            {saved && (
              <button className="at-btn at-btn-ghost at-btn-block" style={{ marginTop: 8 }} onClick={resumeSaved}>
                接着上次（{saved.rounds} 轮）
              </button>
            )}
          </div>
        ) : (
          <>
            {/* 当前任务卡 */}
            {currentGoal ? (
              <div className="quest-card" key={currentGoal.id}>
                <div className="quest-card-tag">任务 {currentIdx + 1}</div>
                <div className="quest-card-goal">{currentGoal.label}</div>
                {hint && (
                  <div className="quest-card-hint">
                    <b>可以这么说</b>
                    <span>{hint.en}</span>
                    <em>{hint.zh}</em>
                  </div>
                )}
                <div className="quest-card-tip">说到了就会翻卡，不用等 AI 问完</div>
              </div>
            ) : (
              <div className="quest-card quest-card-done">
                <div className="quest-card-tag">全部达成</div>
                <div className="quest-card-goal">三关都过了 🎉</div>
              </div>
            )}

            {/* 最近一条 AI 的话 */}
            {(() => {
              const last = [...messages].reverse().find((m) => m.role === "assistant")
              if (!last) return null
              return (
                <div className="quest-say">
                  <span className="at-avatar at-avatar-sm">{persona.avatar}</span>
                  <div className="quest-say-body">
                    <div className="quest-say-text">{last.text}</div>
                    {last.translation && <div className="quest-say-trans">{last.translation}</div>}
                    {last.correction && (
                      <div className="quest-say-fix">更自然：{last.correction.fixed}</div>
                    )}
                    {last.tip && <div className="quest-say-tip">{last.tip}</div>}
                  </div>
                </div>
              )
            })()}

            <button className="quest-log-toggle" onClick={() => setLogOpen(!logOpen)}>
              {logOpen ? "收起对话记录" : `看全部 ${messages.length} 条`}
            </button>

            {logOpen && (
              <div className="quest-log">
                {messages.map((m) => (
                  <div className="quest-log-row" data-role={m.role} key={m.id}>
                    <span>{m.role === "user" ? "你" : persona.name}</span>
                    <p>{m.text}</p>
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        {status === "thinking" && <div className="at-thinking"><i /><i /><i /></div>}

        {status === "error" && error && (
          <div className="at-card at-card-pad" style={{ borderLeft: "3px solid var(--at-bad)" }}>
            <div style={{ fontSize: 13.5 }}>{error}</div>
            <button className="at-btn at-btn-sm at-btn-primary" style={{ marginTop: 8 }} onClick={() => void retry()}>
              重试
            </button>
          </div>
        )}
      </div>

      {/* 过关浮层 */}
      {clearAt && (
        <div className="quest-clear" key={clearAt} aria-live="polite">
          <span>过关</span>
        </div>
      )}

      <div className="at-dock">
        {messages.length > 0 &&
          (() => {
            const last = [...messages].reverse().find((m) => m.role === "assistant")
            const sugg = last?.suggestions ?? []
            if (!sugg.length) return null
            return (
              <div className="at-suggest-row">
                {sugg.map((s) => (
                  <button
                    key={s}
                    className="at-suggest"
                    onClick={() => {
                      setDraft(s)
                      taRef.current?.focus()
                    }}
                  >
                    {s}
                  </button>
                ))}
              </div>
            )
          })()}
        <div className="at-composer">
          <textarea
            ref={taRef}
            rows={1}
            value={draft}
            placeholder={messages.length === 0 ? "先点「开始闯关」" : "完成这个任务…"}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault()
                submit()
              }
            }}
          />
          <button className="at-send" onClick={submit} disabled={!draft.trim() || status === "thinking"}>
            ↑
          </button>
        </div>
      </div>

      <TalkSetupSheet
        open={setupOpen}
        config={config}
        inProgress={messages.length > 0}
        onClose={() => setSetupOpen(false)}
        onApply={(next) => {
          engine.updateConfig(next)
          if (messages.length > 0) reset()
        }}
      />

      <TalkSummarySheet
        open={summaryOpen}
        summary={summary}
        offline={summaryStatus === "offline"}
        rounds={rounds}
        onClose={() => setSummaryOpen(false)}
        onRestart={() => {
          setSummaryOpen(false)
          reset()
          void start({ fresh: true })
        }}
        onNewScene={() => {
          setSummaryOpen(false)
          setSetupOpen(true)
        }}
      />
    </div>
  )
}
