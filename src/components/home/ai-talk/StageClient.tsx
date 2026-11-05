"use client"

/**
 * 方案二 · 情景剧场。
 *
 * 和聊天室最大的差别：**一屏只有一句台词**。历史对话压成上方三条淡字幕，
 * 当前这句是唯一的主角，配着场景底色和自动朗读。
 *
 * 为什么这么设计：聊天室的滚动流会让人习惯「先读再说」，
 * 而真实对话里你听到的只有最后一句。把字幕放大、历史压暗，
 * 逼着耳朵先于眼睛工作——这是跟读/听力练习的关键。
 */

import Link from "next/link"
import { useEffect, useRef, useState } from "react"
import { useAiTalk } from "@/components/home/ai-talk/useAiTalk"
import { TalkSetupSheet } from "@/components/home/ai-talk/TalkSetupSheet"
import { TalkSummarySheet } from "@/components/home/ai-talk/TalkSummarySheet"
import type { TalkConfig } from "@/lib/ai-talk/types"

const ACTS = ["开场", "交涉", "收尾"] as const

export function StageClient({ initialConfig }: { initialConfig: Partial<TalkConfig> }) {
  const engine = useAiTalk({ variant: "stage", initialConfig })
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
    start,
    send,
    retry,
    finish,
    reset,
    saved,
    resumeSaved,
    discardSaved,
  } = engine

  const [draft, setDraft] = useState("")
  const [setupOpen, setSetupOpen] = useState(false)
  const [summaryOpen, setSummaryOpen] = useState(false)
  const taRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    if (summaryStatus === "ready" || summaryStatus === "offline") setSummaryOpen(true)
  }, [summaryStatus])

  const assistants = messages.filter((m) => m.role === "assistant")
  const current = assistants[assistants.length - 1]
  const history = assistants.slice(-3, -1)
  const lastUser = [...messages].reverse().find((m) => m.role === "user")
  const act = current?.phase === "middle" ? 1 : current?.phase === "end" ? 2 : 0
  const goalTotal = goals.length || topic.goals.length
  const doneCount = goals.filter((g) => g.done).length

  function submit() {
    const text = draft.trim()
    if (!text || status === "thinking") return
    setDraft("")
    stopSpeak()
    void send(text)
  }

  return (
    <div className={`at-stage stage-stage stage-topic-${topic.id}`}>
      {/* 场景底：主题色块 + 一个巨大的 emoji 当“布景” */}
      <div className="stage-scenery" aria-hidden>
        <span className="stage-prop">{topic.icon}</span>
        <span className="stage-glow" />
      </div>

      <header className="stage-top">
        <Link href="/ai-talk" className="at-back stage-back" aria-label="返回">
          ‹
        </Link>
        <div className="at-grow">
          <div className="stage-title">{topic.name}</div>
          <div className="stage-sub">
            {persona.name} · {persona.voiceLabel} · {level.name}
          </div>
        </div>
        <button className="stage-icon" onClick={() => setSetupOpen(true)} aria-label="换场景">
          ⚙
        </button>
        <button
          className="stage-icon"
          onClick={() => void finish()}
          disabled={rounds === 0}
          aria-label="结束结算"
          style={{ opacity: rounds === 0 ? 0.35 : 1 }}
        >
          ✓
        </button>
      </header>

      {/* 幕次 + 目标进度 */}
      <div className="stage-acts">
        {ACTS.map((label, i) => (
          <div className="stage-act" data-active={act === i} data-past={act > i} key={label}>
            <i />
            {label}
          </div>
        ))}
        <span className="at-grow" />
        <span className="stage-goals">
          目标 {doneCount}/{goalTotal}
        </span>
      </div>

      {/* 台词区 */}
      <div className="stage-lines">
        {history.map((m) => (
          <p className="stage-line-ghost" key={m.id}>
            {m.text}
          </p>
        ))}

        {current ? (
          <div className="stage-line-box">
            <button className="stage-line" onClick={() => speak(current.text)} title="点一下重听">
              {current.text}
            </button>
            {current.translation && <p className="stage-trans">{current.translation}</p>}
            {current.correction && (
              <p className="stage-fix">
                更自然：{current.correction.fixed}
                {current.correction.note && <span> · {current.correction.note}</span>}
              </p>
            )}
            <div className="stage-line-tools">
              <button className="stage-tool" onClick={() => speak(current.text)}>
                {speaking ? "◼ 停止" : "🔊 重听"}
              </button>
              <button className="stage-tool" onClick={() => speak(current.text, { slow: true })}>
                🐢 慢速
              </button>
            </div>
          </div>
        ) : (
          <div className="stage-intro">
            <div className="stage-intro-icon">{topic.icon}</div>
            <div className="stage-intro-title">{topic.name}</div>
            <p className="stage-intro-brief">{topic.brief}</p>
            <div className="stage-intro-phrases">
              {topic.keyPhrases.map((p) => (
                <div key={p.en}>
                  <b>{p.en}</b>
                  <span>{p.zh}</span>
                </div>
              ))}
            </div>
            <div className="at-row" style={{ gap: 5, flexWrap: "wrap", marginTop: 10 }}>
              <span className="stage-chip">{level.name}</span>
              <span className="stage-chip">
                {purpose.icon} {purpose.name}
              </span>
            </div>
            <button
              className="at-btn at-btn-primary at-btn-block"
              style={{ marginTop: 14 }}
              onClick={() => void start()}
              disabled={status === "thinking"}
            >
              {status === "thinking" ? "正在布景…" : "开幕"}
            </button>
            {saved && (
              <button className="at-btn at-btn-ghost at-btn-block" style={{ marginTop: 8 }} onClick={resumeSaved}>
                接着上次演（{saved.rounds} 轮）
              </button>
            )}
          </div>
        )}

        {status === "thinking" && (
          <div className="stage-thinking">
            <i />
            <i />
            <i />
            <span>{persona.name} 在想怎么接…</span>
          </div>
        )}

        {status === "error" && error && (
          <div className="stage-error">
            {error}
            <button className="at-btn at-btn-sm at-btn-primary" onClick={() => void retry()}>
              重试
            </button>
          </div>
        )}
      </div>

      {/* 你的台词（上一条） */}
      {lastUser && (
        <div className="stage-you">
          <span>你</span>
          <p>{lastUser.text}</p>
        </div>
      )}

      {/* 底部：建议 + 输入 */}
      <div className="stage-dock">
        {current?.suggestions?.length ? (
          <div className="stage-suggests">
            {current.suggestions.map((s) => (
              <button
                key={s}
                className="stage-suggest"
                onClick={() => {
                  setDraft(s)
                  taRef.current?.focus()
                }}
              >
                {s}
              </button>
            ))}
          </div>
        ) : null}
        <div className="stage-input">
          <textarea
            ref={taRef}
            rows={1}
            value={draft}
            placeholder={current ? "接一句…" : "先点「开幕」"}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault()
                submit()
              }
            }}
          />
          <button className="stage-send" onClick={submit} disabled={!draft.trim() || status === "thinking"}>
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
