"use client"

/**
 * 方案一 · 聊天室。
 *
 * 交互原型是微信/WhatsApp：消息一条条往下滚，输入框永远在底部。
 * 选它做「默认方案」的理由是零学习成本——用户不需要知道什么是「幕」或「关卡」，
 * 打开就能打字。另外两条腿是「每句可点朗读」和「三个建议句」：
 * 前者解决「不知道怎么说」，后者解决「不敢说」。
 */

import Link from "next/link"
import { useEffect, useRef, useState } from "react"
import { useAiTalk } from "@/components/home/ai-talk/useAiTalk"
import { TalkSetupSheet } from "@/components/home/ai-talk/TalkSetupSheet"
import { PersonaAvatar } from "@/components/home/ai-talk/PersonaAvatar"
import { TalkSummarySheet } from "@/components/home/ai-talk/TalkSummarySheet"
import type { TalkConfig } from "@/lib/ai-talk/types"

export function ChatClient({ initialConfig }: { initialConfig: Partial<TalkConfig> }) {
  const engine = useAiTalk({ variant: "chat", initialConfig })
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
    autoSpeak,
    setAutoSpeak,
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
  const [showTrans, setShowTrans] = useState(true)
  const listRef = useRef<HTMLDivElement>(null)
  const taRef = useRef<HTMLTextAreaElement>(null)

  // 新消息进来时滚到底（用 rAF 等布局完成，否则最后一条会差半行）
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

  const last = [...messages].reverse().find((m) => m.role === "assistant")
  const suggestions = last?.suggestions ?? []
  const doneCount = goals.filter((g) => g.done).length

  function submit() {
    const text = draft.trim()
    if (!text || status === "thinking") return
    setDraft("")
    stopSpeak()
    void send(text)
  }

  function restart() {
    setSummaryOpen(false)
    reset()
    void start({ fresh: true })
  }

  return (
    <div className="at-stage chat-stage">
      {/* ── 顶栏 ── */}
      <header className="at-topbar">
        <Link href="/ai-talk" className="at-back" aria-label="返回方案选择">
          ‹
        </Link>
        <PersonaAvatar persona={persona} speaking={speaking} />
        <span className="at-topbar-title at-grow">
          {persona.name}
          <small>{topic.name}</small>
        </span>
        <button className="at-back" onClick={() => setSetupOpen(true)} aria-label="换助教和场景">
          ⚙
        </button>
        <button
          className="at-back"
          onClick={() => {
            setSummaryOpen(false)
            void finish()
          }}
          aria-label="结束并看结算"
          disabled={rounds === 0}
          style={{ opacity: rounds === 0 ? 0.4 : 1 }}
        >
          ✓
        </button>
      </header>

      {/* ── 舞台：当前这一句放大，形象在中间 ── */}
      {messages.length > 0 && (
        <section className="chat-hero" aria-live="polite">
          <PersonaAvatar persona={persona} size="lg" speaking={speaking} className="chat-hero-face" />
          <p className="chat-hero-line">{last?.text ?? "…"}</p>
          {last?.translation && showTrans && <p className="chat-hero-zh">{last.translation}</p>}
          <div className="chat-hero-tools">
            <button className="chat-tool" onClick={() => last && speak(last.text)}>
              再听一遍
            </button>
            <button className="chat-tool" onClick={() => last && speak(last.text, { slow: true })}>
              慢速
            </button>
            {last?.translation && (
              <button className="chat-tool" onClick={() => setShowTrans(!showTrans)}>
                {showTrans ? "隐藏中文" : "看中文"}
              </button>
            )}
          </div>
          <p className="chat-hero-meta">
            {topic.icon} {topic.name} · 第 {Math.min(rounds + 1, 5)} / 5 轮
          </p>
        </section>
      )}

      {/* ── 会话区 ── */}
      <div className="at-stage-body chat-body" ref={listRef}>
        <div className="chat-inner">
          {/* 场景卡：还没开始时显示，开始后折叠成一行状态 */}
          {messages.length === 0 ? (
            <div className="at-scene">
              <div className="at-scene-icon">{topic.icon}</div>
              <div className="at-scene-title">{topic.name}</div>
              <div className="at-scene-brief">{topic.brief}</div>
              <div className="at-row" style={{ gap: 6, marginTop: 10, flexWrap: "wrap" }}>
                <span className="at-chip at-chip-primary">{level.name}</span>
                <span className="at-chip">
                  {purpose.icon} {purpose.name}
                </span>
                <span className="at-chip">
                  {persona.voiceLabel}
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
                {status === "thinking" ? "正在进入场景…" : "跟助教打个招呼"}
              </button>
              <div className="at-muted at-tiny at-center" style={{ marginTop: 8 }}>
                AI 会先说第一句，你只要接话就行
              </div>
            </div>
          ) : (
            <div className="chat-status">
              <span className="at-chip">
                {rounds} 轮 · 目标 {doneCount}/{goals.length}
              </span>
              <button
                className="at-chip at-chip-primary"
                onClick={() => setAutoSpeak(!autoSpeak)}
                aria-pressed={autoSpeak}
              >
                {autoSpeak ? "🔊 自动朗读" : "🔇 点句朗读"}
              </button>
              {speaking && (
                <button className="at-chip" onClick={stopSpeak}>
                  停止
                </button>
              )}
            </div>
          )}

          {/* 续聊提示 */}
          {saved && messages.length === 0 && (
            <div className="at-card at-card-pad chat-resume">
              <div style={{ fontSize: 13.5 }}>
                上次还有一段没聊完（{saved.rounds} 轮 · {saved.messages.length} 条）
              </div>
              <div className="at-row" style={{ gap: 8, marginTop: 8 }}>
                <button className="at-btn at-btn-sm at-btn-primary" onClick={resumeSaved}>
                  继续上次
                </button>
                <button className="at-btn at-btn-sm at-btn-ghost" onClick={discardSaved}>
                  不要了
                </button>
              </div>
            </div>
          )}

          {/* 消息流 */}
          {messages.map((m) =>
            m.role === "user" ? (
              <div className="at-msg at-msg-user" key={m.id}>
                <div className="at-bubble at-bubble-user">{m.text}</div>
              </div>
            ) : (
              <div className="at-msg" key={m.id}>
                <PersonaAvatar persona={persona} size="sm" />
                <div className="at-col" style={{ maxWidth: "min(78%, 560px)" }}>
                  <div className="at-bubble at-bubble-ai">
                    {m.text}
                    <div className="at-row" style={{ gap: 6, marginTop: 6 }}>
                      <button
                        className="chat-mini"
                        onClick={() => speak(m.text)}
                        aria-label="朗读这句"
                      >
                        🔊
                      </button>
                      <button
                        className="chat-mini"
                        onClick={() => speak(m.text, { slow: true })}
                        aria-label="慢速朗读"
                      >
                        🐢
                      </button>
                      {m.translation && (
                        <button
                          className="chat-mini"
                          onClick={() => setShowTrans(!showTrans)}
                          aria-label="切换翻译"
                        >
                          {showTrans ? "译" : "译̶"}
                        </button>
                      )}
                    </div>
                    {m.translation && showTrans && <div className="at-trans">{m.translation}</div>}
                    {m.correction && (
                      <div className="at-note">
                        <strong>更自然：</strong>
                        {m.correction.fixed}
                        {m.correction.note && (
                          <div style={{ marginTop: 3, opacity: 0.85 }}>{m.correction.note}</div>
                        )}
                      </div>
                    )}
                    {m.tip && <div className="at-note at-note-tip">{m.tip}</div>}
                  </div>
                </div>
              </div>
            ),
          )}

          {status === "thinking" && (
            <div className="at-msg">
              <PersonaAvatar persona={persona} size="sm" />
              <div className="at-thinking" aria-label="对方正在输入">
                <i />
                <i />
                <i />
              </div>
            </div>
          )}

          {status === "error" && error && (
            <div className="at-card at-card-pad chat-error">
              <div style={{ fontSize: 13.5 }}>{error}</div>
              <button className="at-btn at-btn-sm at-btn-primary" style={{ marginTop: 8 }} onClick={() => void retry()}>
                重试
              </button>
            </div>
          )}
        </div>
      </div>

      {/* ── 底部输入 ── */}
      <div className="at-dock">
        {suggestions.length > 0 && messages.length > 0 && (
          <div className="at-suggest-row">
            {suggestions.map((s) => (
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
        )}
        <div className="at-composer">
          <textarea
            ref={taRef}
            rows={1}
            value={draft}
            placeholder={messages.length === 0 ? "先点上面的按钮开始" : "用英语回一句…"}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault()
                submit()
              }
            }}
          />
          <button className="at-send" onClick={submit} disabled={!draft.trim() || status === "thinking"} aria-label="发送">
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
          if (messages.length > 0) {
            reset()
          }
        }}
      />

      <TalkSummarySheet
        open={summaryOpen}
        summary={summary}
        offline={summaryStatus === "offline"}
        rounds={rounds}
        onClose={() => setSummaryOpen(false)}
        onRestart={restart}
        onNewScene={() => {
          setSummaryOpen(false)
          setSetupOpen(true)
        }}
      />
    </div>
  )
}
