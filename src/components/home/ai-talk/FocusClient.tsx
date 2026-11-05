"use client"

/**
 * 方案五 · 专注分栏。
 *
 * 桌面端左右分栏：左边是「这一场要练成什么」，右边是对话本身。
 * 手机端左栏收进抽屉，顶部只留一条目标进度。
 *
 * 这套方案解决的是聊天室最大的问题：目标藏在 AI 的回复里，
 * 聊了十轮也不知道自己到底达没达成。把目标钉在左边，
 * 每达成一条就亮一格——「带着任务练」比「随便聊」更容易坚持。
 */

import Link from "next/link"
import { useEffect, useRef, useState } from "react"
import { useAiTalk } from "@/components/home/ai-talk/useAiTalk"
import { TalkSetupSheet } from "@/components/home/ai-talk/TalkSetupSheet"
import { TalkSummarySheet } from "@/components/home/ai-talk/TalkSummarySheet"
import type { TalkConfig } from "@/lib/ai-talk/types"

export function FocusClient({ initialConfig }: { initialConfig: Partial<TalkConfig> }) {
  const engine = useAiTalk({ variant: "focus", initialConfig })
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
    speaking,
    speak,
    stopSpeak,
    autoSpeak,
    setAutoSpeak,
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
  const [drawerOpen, setDrawerOpen] = useState(false)
  const listRef = useRef<HTMLDivElement>(null)
  const taRef = useRef<HTMLTextAreaElement>(null)

  // 开始前 goals 为空：用主题自带的目标占位，别让侧栏显示「0/0」
  const shownGoals = goals.length > 0 ? goals : topic.goals.map((label, i) => ({ id: `g${i + 1}`, label, done: false }))
  const doneCount = goals.filter((g) => g.done).length
  const pct = goals.length ? Math.round((doneCount / goals.length) * 100) : 0

  useEffect(() => {
    const el = listRef.current
    if (!el) return
    const id = requestAnimationFrame(() => {
      el.scrollTop = el.scrollHeight
    })
    return () => cancelAnimationFrame(id)
  }, [messages.length, status])

  useEffect(() => {
    if (summaryStatus === "ready" || summaryStatus === "offline") setSummaryOpen(true)
  }, [summaryStatus])

  function submit() {
    const text = draft.trim()
    if (!text || status === "thinking") return
    setDraft("")
    stopSpeak()
    void send(text)
  }

  const sidebar = (
    <aside className={`focus-side${drawerOpen ? " is-open" : ""}`}>
      <div className="focus-side-scene">
        <span className="focus-side-icon">{topic.icon}</span>
        <div>
          <div className="focus-side-title">{topic.name}</div>
          <div className="focus-side-sub">{topic.sceneEn}</div>
        </div>
      </div>

      <div className="focus-goals">
        <div className="focus-goals-head">
          <span>本场目标</span>
          <b>
            {doneCount}/{shownGoals.length}
          </b>
        </div>
        <div className="focus-goals-bar">
          <i style={{ width: `${pct}%` }} />
        </div>
        <ul>
          {shownGoals.map((g) => (
            <li key={g.id} data-done={g.done}>
              <span className="focus-goal-check">{g.done ? "✓" : ""}</span>
              {g.label}
            </li>
          ))}
        </ul>
      </div>

      <div className="focus-meta">
        <div className="focus-meta-row">
          <span>助教</span>
          <b>
            {persona.avatar} {persona.name}
          </b>
        </div>
        <div className="focus-meta-row">
          <span>音色</span>
          <b>{persona.voiceLabel}</b>
        </div>
        <div className="focus-meta-row">
          <span>难度</span>
          <b>{level.name}</b>
        </div>
        <div className="focus-meta-row">
          <span>目的</span>
          <b>
            {purpose.icon} {purpose.name}
          </b>
        </div>
        <div className="focus-meta-row">
          <span>轮数</span>
          <b>{rounds}</b>
        </div>
      </div>

      <div className="focus-side-actions">
        <button className="at-btn at-btn-sm" onClick={() => setSetupOpen(true)}>
          换组合
        </button>
        <button className="at-btn at-btn-sm at-btn-ghost" onClick={() => reset()} disabled={messages.length === 0}>
          重开
        </button>
        <button
          className="at-btn at-btn-sm at-btn-primary"
          onClick={() => void finish()}
          disabled={rounds === 0}
        >
          结算
        </button>
      </div>
    </aside>
  )

  return (
    <div className="at-stage focus-stage">
      <header className="focus-top">
        <Link href="/ai-talk" className="at-back" aria-label="返回">
          ‹
        </Link>
        <button className="focus-drawer-btn" onClick={() => setDrawerOpen(!drawerOpen)} aria-label="目标面板">
          <span className="focus-drawer-ring">{pct}%</span>
          目标
        </button>
        <span className="at-grow focus-top-mid">
          <b>{topic.name}</b>
          <small>
            {persona.name} · {level.name}
          </small>
        </span>
        <button
          className="at-chip at-chip-primary"
          onClick={() => setAutoSpeak(!autoSpeak)}
          aria-pressed={autoSpeak}
        >
          {autoSpeak ? "🔊" : "🔇"}
        </button>
      </header>

      <div className="focus-body">
        {sidebar}

        <main className="focus-main">
          <div className="focus-thread" ref={listRef}>
            {messages.length === 0 ? (
              <div className="focus-welcome">
                <h2>
                  {topic.icon} {topic.name}
                </h2>
                <p>{topic.brief}</p>
                <div className="focus-welcome-list">
                  {topic.keyPhrases.map((p) => (
                    <div key={p.en}>
                      <b>{p.en}</b>
                      <span>{p.zh}</span>
                    </div>
                  ))}
                </div>
                <div className="at-row" style={{ gap: 8, marginTop: 14, flexWrap: "wrap" }}>
                  <button
                    className="at-btn at-btn-primary"
                    onClick={() => void start()}
                    disabled={status === "thinking"}
                  >
                    {status === "thinking" ? "连接中…" : "开始对话"}
                  </button>
                  {saved && (
                    <button className="at-btn at-btn-ghost" onClick={resumeSaved}>
                      继续上次（{saved.rounds} 轮）
                    </button>
                  )}
                </div>
              </div>
            ) : (
              messages.map((m) =>
                m.role === "user" ? (
                  <div className="focus-row focus-row-user" key={m.id}>
                    <div className="focus-bubble focus-bubble-user">{m.text}</div>
                  </div>
                ) : (
                  <div className="focus-row" key={m.id}>
                    <span className="at-avatar at-avatar-sm">{persona.avatar}</span>
                    <div className="focus-bubble focus-bubble-ai">
                      <div>{m.text}</div>
                      <div className="focus-bubble-tools">
                        <button onClick={() => speak(m.text)}>🔊</button>
                        <button onClick={() => speak(m.text, { slow: true })}>🐢</button>
                      </div>
                      {m.translation && <div className="focus-trans">{m.translation}</div>}
                      {m.correction && (
                        <div className="focus-fix">
                          更自然：{m.correction.fixed}
                          {m.correction.note && <span> · {m.correction.note}</span>}
                        </div>
                      )}
                      {m.tip && <div className="focus-tip">{m.tip}</div>}
                    </div>
                  </div>
                ),
              )
            )}

            {status === "thinking" && (
              <div className="focus-row">
                <span className="at-avatar at-avatar-sm">{persona.avatar}</span>
                <div className="at-thinking">
                  <i />
                  <i />
                  <i />
                </div>
              </div>
            )}

            {status === "error" && error && (
              <div className="focus-err">
                {error}
                <button className="at-btn at-btn-sm at-btn-primary" onClick={() => void retry()}>
                  重试
                </button>
              </div>
            )}
          </div>

          <div className="focus-dock">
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
            <div className="focus-composer">
              <textarea
                ref={taRef}
                rows={1}
                value={draft}
                placeholder={messages.length === 0 ? "先点「开始对话」" : "用英语回答…（Enter 发送）"}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault()
                    submit()
                  }
                }}
              />
              <button className="focus-send" onClick={submit} disabled={!draft.trim() || status === "thinking"}>
                ↑
              </button>
            </div>
            {speaking && (
              <button className="focus-stop" onClick={stopSpeak}>
                停止朗读
              </button>
            )}
          </div>
        </main>
      </div>

      {drawerOpen && <div className="focus-mask" onClick={() => setDrawerOpen(false)} />}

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
