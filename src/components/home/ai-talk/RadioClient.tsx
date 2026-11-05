"use client"

/**
 * 方案四 · 播客电台。
 *
 * 只有一条字幕，一个大波形，其余全暗下去。
 *
 * 这套是给「怕看字」和「通勤练听力」的人准备的：
 * 眼睛只需要盯住当前这一句，耳朵负责大部分工作。
 * 逐词高亮不是装饰——它让「听到这个词」和「看到这个词」对上，
 * 是听力训练里最便宜也最有效的对齐手段。
 *
 * 高亮按估算时长推进（词数 × 340ms），不和音频做精确同步：
 * 有道 TTS 返回的是即时音频，没有词级时间戳，硬做同步反而会漂。
 */

import Link from "next/link"
import { useEffect, useMemo, useRef, useState } from "react"
import { useAiTalk } from "@/components/home/ai-talk/useAiTalk"
import { TalkSetupSheet } from "@/components/home/ai-talk/TalkSetupSheet"
import { TalkSummarySheet } from "@/components/home/ai-talk/TalkSummarySheet"
import type { TalkConfig } from "@/lib/ai-talk/types"

const WORD_MS = 340

export function RadioClient({ initialConfig }: { initialConfig: Partial<TalkConfig> }) {
  const engine = useAiTalk({ variant: "radio", initialConfig })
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
  } = engine

  const [draft, setDraft] = useState("")
  const [setupOpen, setSetupOpen] = useState(false)
  const [summaryOpen, setSummaryOpen] = useState(false)
  const [wordIdx, setWordIdx] = useState(-1)
  const [playlistOpen, setPlaylistOpen] = useState(false)
  const taRef = useRef<HTMLTextAreaElement>(null)

  const assistants = messages.filter((m) => m.role === "assistant")
  const current = assistants[assistants.length - 1]
  const words = useMemo(() => (current ? current.text.split(/(\s+)/).filter((w) => w.trim()) : []), [current])
  const doneCount = goals.filter((g) => g.done).length
  const lastUser = [...messages].reverse().find((m) => m.role === "user")

  // 逐词高亮：只在真正播放时推进
  useEffect(() => {
    if (!speaking || !current) {
      setWordIdx(-1)
      return
    }
    let i = 0
    setWordIdx(0)
    const timer = setInterval(() => {
      i += 1
      if (i >= words.length) {
        clearInterval(timer)
        return
      }
      setWordIdx(i)
    }, WORD_MS)
    return () => clearInterval(timer)
  }, [speaking, current, words.length])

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

  return (
    <div className="at-stage radio-stage">
      <header className="at-topbar radio-top">
        <Link href="/ai-talk" className="at-back radio-back" aria-label="返回">
          ‹
        </Link>
        <div className="at-grow">
          <div className="radio-name">{persona.name} 的电台</div>
          <div className="radio-sub">
            {topic.icon} {topic.name} · {level.name} · {purpose.name}
          </div>
        </div>
        <button className="radio-icon" onClick={() => setPlaylistOpen(!playlistOpen)} aria-label="播放列表">
          ☰
        </button>
        <button className="radio-icon" onClick={() => setSetupOpen(true)} aria-label="换频道">
          ⚙
        </button>
      </header>

      {playlistOpen && (
        <div className="radio-playlist">
          {assistants.length === 0 && <div className="at-empty">还没有台词</div>}
          {assistants.map((m, i) => (
            <button className="radio-pl-row" key={m.id} onClick={() => speak(m.text)}>
              <span className="radio-pl-no">{String(i + 1).padStart(2, "0")}</span>
              <span className="radio-pl-text">{m.text}</span>
              <span className="radio-pl-play">▶</span>
            </button>
          ))}
        </div>
      )}

      <div className="radio-body">
        {messages.length === 0 ? (
          <div className="radio-intro">
            <div className="radio-art" aria-hidden>
              <span>{topic.icon}</span>
              <i />
              <i />
              <i />
            </div>
            <div className="radio-intro-title">{topic.name} 电台</div>
            <p className="radio-intro-brief">{topic.brief}</p>
            <div className="radio-freq">
              <span>FM {100 + (topic.name.length % 8) * 3}.{(rounds + 7) % 10}</span>
              <span>·</span>
              <span>{persona.voiceLabel}</span>
            </div>
            <button
              className="at-btn at-btn-primary at-btn-block"
              style={{ marginTop: 16 }}
              onClick={() => void start()}
              disabled={status === "thinking"}
            >
              {status === "thinking" ? "调频中…" : "▶ 开始收听"}
            </button>
            {saved && (
              <button className="at-btn at-btn-ghost at-btn-block" style={{ marginTop: 8 }} onClick={resumeSaved}>
                接着上次的节目
              </button>
            )}
          </div>
        ) : (
          <>
            {/* 波形 */}
            <div className={`radio-wave${speaking ? " is-playing" : ""}`} aria-hidden>
              {Array.from({ length: 28 }).map((_, i) => (
                <i key={i} style={{ animationDelay: `${(i % 7) * 0.09}s` }} />
              ))}
            </div>

            {/* 字幕 */}
            <div className="radio-caption">
              {current ? (
                <p className="radio-line">
                  {words.map((w, i) => (
                    <span
                      key={`${w}-${i}`}
                      className="radio-word"
                      data-past={wordIdx > i}
                      data-on={wordIdx === i}
                      onClick={() => speak(current.text)}
                    >
                      {w}{" "}
                    </span>
                  ))}
                </p>
              ) : (
                <p className="radio-line">…</p>
              )}
              {current?.translation && <p className="radio-trans">{current.translation}</p>}
              {current?.correction && <p className="radio-fix">更自然：{current.correction.fixed}</p>}
            </div>

            {/* 播放控制 */}
            <div className="radio-controls">
              <button
                className="radio-ctrl"
                onClick={() => (speaking ? stopSpeak() : current && speak(current.text))}
                aria-label={speaking ? "暂停" : "播放"}
              >
                {speaking ? "❚❚" : "▶"}
              </button>
              <button className="radio-ctrl-sm" onClick={() => current && speak(current.text, { slow: true })}>
                0.7×
              </button>
              <button
                className="radio-ctrl-sm"
                onClick={() => current && speak(current.text)}
                title="正常语速重播"
              >
                1.0×
              </button>
              <span className="at-grow" />
              <span className="radio-count">
                {assistants.length} 句 · 目标 {doneCount}/{goals.length}
              </span>
            </div>

            {lastUser && (
              <div className="radio-you">
                <b>你</b>
                <span>{lastUser.text}</span>
              </div>
            )}
          </>
        )}

        {status === "thinking" && <div className="radio-loading">信号接入中…</div>}

        {status === "error" && error && (
          <div className="radio-err">
            {error}
            <button className="at-btn at-btn-sm at-btn-primary" onClick={() => void retry()}>
              重试
            </button>
          </div>
        )}
      </div>

      <div className="at-dock radio-dock">
        {messages.length > 0 &&
          (() => {
            const sugg = current?.suggestions ?? []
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
        <div className="radio-input">
          <textarea
            ref={taRef}
            rows={1}
            value={draft}
            placeholder={messages.length === 0 ? "先点「开始收听」" : "出声接一句（也可以打字）…"}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault()
                submit()
              }
            }}
          />
          <button className="radio-send" onClick={submit} disabled={!draft.trim() || status === "thinking"}>
            发送
          </button>
        </div>
        <div className="radio-foot">
          <button
            className="radio-foot-btn"
            onClick={() => {
              void finish()
            }}
            disabled={rounds === 0}
          >
            结束本期 · 看结算
          </button>
          <button className="radio-foot-btn" onClick={() => reset()} disabled={messages.length === 0}>
            重开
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
