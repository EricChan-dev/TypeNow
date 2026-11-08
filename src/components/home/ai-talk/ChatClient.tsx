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
import { cn } from "@/lib/utils"
import { PersonaAvatar } from "@/components/home/ai-talk/PersonaAvatar"
import {
  createSpeechInput,
  speechErrorText,
  useSpeechInputSupported,
  type SpeechInputController,
} from "@/components/home/ai-talk/useSpeechInput"
import { TalkSummarySheet } from "@/components/home/ai-talk/TalkSummarySheet"
import { maskEnglishForListening } from "@/lib/ai-talk/mask"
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
    quotaExhausted,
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
  // 语音是默认输入方式；浏览器没有识别引擎时下面会在挂载后自动切回打字
  const [inputMode, setInputMode] = useState<"voice" | "text">(initialConfig.inputMode ?? "voice")

  const [listening, setListening] = useState(false)
  const [interim, setInterim] = useState("")
  const [voiceErr, setVoiceErr] = useState("")
  const speechRef = useRef<SpeechInputController | null>(null)
  const micBtnRef = useRef<HTMLButtonElement>(null)
  // 按住说话：松开后不能立刻发，识别引擎可能还会补一个 final；先攒着，等一小段时间再发。
  const holdingRef = useRef(false)
  const releaseRequestedRef = useRef(false)
  const releaseAtRef = useRef(0)
  const pendingFinalRef = useRef("")
  const interimRef = useRef("")
  const voiceTimerRef = useRef<number | null>(null)
  // 键盘监听只注册一次，通过 ref 调最新一版回调，避免每次 render 重建监听。
  const startHoldRef = useRef<() => void>(() => {})
  const stopHoldRef = useRef<(send: boolean) => void>(() => {})
  const scheduleFlushRef = useRef<(delay?: number) => void>(() => {})
  // 能力用 useSyncExternalStore 读：服务端 false、客户端真实值，不 flash 也不用在 effect 里 setState
  const voiceReady = useSpeechInputSupported()
  const autoStarted = useRef(false)
  const [setupOpen, setSetupOpen] = useState(false)
  const [summaryOpen, setSummaryOpen] = useState(false)
  const [showTrans, setShowTrans] = useState(true)
  const [talkQuota, setTalkQuota] = useState<{ used: number; limit: number } | null>(null)
  // 「先听再看」：AI 的英文默认是星号，按句记录哪些已经被点开。
  // 不用 boolean 是因为历史消息需要各自独立揭开，不能点一句全亮。
  const [peekedIds, setPeekedIds] = useState<Set<string>>(() => new Set())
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

  // 每局第一条消息才会扣额度；rounds 变化后刷新一次，让顶栏数字跟上。
  useEffect(() => {
    let cancelled = false
    fetch("/api/ai-talk/limit")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || !data?.ok) return
        setTalkQuota({ used: Number(data.used ?? 0), limit: Number(data.limit ?? 0) })
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [rounds, status])

  // 能力检测放到挂载后：服务端算出来永远是 false，直接读会让首帧闪一下
  // 进来自动开场：家长点「开始说」之后不该再按一次按钮
  useEffect(() => {
    if (autoStarted.current) return
    if (saved) return
    if (messages.length > 0) return
    if (status !== "idle") return
    autoStarted.current = true
    // 放到下一个宏任务再开场：同步调用会在 effect 里直接 setState（级联渲染告警），
    // 也会和首帧的滚动定位抢布局。
    const timer = window.setTimeout(() => void start(), 0)
    return () => window.clearTimeout(timer)
  }, [saved, messages.length, status, start])

  // 控制器只建一次：send/stopSpeak 每次渲染都会换引用，用 ref 转一层
  const sendRef = useRef(send)
  const stopSpeakRef = useRef(stopSpeak)
  useEffect(() => {
    sendRef.current = send
    stopSpeakRef.current = stopSpeak
  })

  useEffect(() => {
    if (!voiceReady) return
    const ctrl = createSpeechInput({
      onInterim: (t) => {
        interimRef.current = t
        setInterim(t)
      },
      onFinal: (t) => {
        setInterim("")
        interimRef.current = ""
        const text = t.trim()
        if (!text) return
        pendingFinalRef.current = `${pendingFinalRef.current} ${text}`.trim()
        // 按住期间先不发；松手后才发，否则连续识别会把一句话拆成好几条消息。
        if (releaseRequestedRef.current) scheduleFlushRef.current(160)
      },
      onEnd: () => {
        setListening(false)
        setInterim("")
        // 有些浏览器 stop() 之后才吐 final，给一个很短的缓冲再 flush。
        if (releaseRequestedRef.current) scheduleFlushRef.current(120)
      },
      onError: (code) => {
        // 按住时没听到声音不算失败，识别器会自动续上，别把按住状态打断。
        if (code === "no-speech" && holdingRef.current) {
          const msg = speechErrorText(code)
          if (msg) setVoiceErr(msg)
          return
        }
        holdingRef.current = false
        releaseRequestedRef.current = false
        pendingFinalRef.current = ""
        interimRef.current = ""
        if (voiceTimerRef.current !== null) {
          window.clearTimeout(voiceTimerRef.current)
          voiceTimerRef.current = null
        }
        setListening(false)
        setInterim("")
        const msg = speechErrorText(code)
        if (msg) setVoiceErr(msg)
      },
    })
    speechRef.current = ctrl
    return () => {
      ctrl.stop()
      speechRef.current = null
    }
  }, [voiceReady])

  // 没有识别引擎时一律走打字，不管偏好里存的是什么
  const mode: "voice" | "text" = voiceReady && inputMode === "voice" ? "voice" : "text"

  function scheduleVoiceFlush(delay = 260) {
    if (voiceTimerRef.current !== null) window.clearTimeout(voiceTimerRef.current)
    voiceTimerRef.current = window.setTimeout(() => {
      voiceTimerRef.current = null
      if (!releaseRequestedRef.current) return
      const text = (pendingFinalRef.current || interimRef.current).trim()
      if (!text) {
        // 个别浏览器 stop 后 final 会晚到；等满 1.2 秒还没有再提示，避免把半句丢掉。
        if (Date.now() - releaseAtRef.current < 1200) {
          scheduleVoiceFlush(240)
          return
        }
        releaseRequestedRef.current = false
        setVoiceErr("没听到声音，按住空格或按钮再说一次")
        return
      }
      releaseRequestedRef.current = false
      pendingFinalRef.current = ""
      interimRef.current = ""
      setInterim("")
      setVoiceErr("")
      stopSpeakRef.current()
      void sendRef.current(text)
    }, delay)
  }

  /** 按下开始听；不发送，等松开。 */
  function startHoldTalk() {
    if (mode !== "voice" || !voiceReady) return
    if (status === "thinking" || setupOpen || summaryOpen || quotaExhausted) return
    if (holdingRef.current) return
    if (!speechRef.current) return
    holdingRef.current = true
    releaseRequestedRef.current = false
    pendingFinalRef.current = ""
    interimRef.current = ""
    setVoiceErr("")
    setInterim("")
    stopSpeakRef.current()
    speechRef.current?.start()
    setListening(true)
  }

  /** 放弃这次按住/等待中的发送（切打字、取消时用）。 */
  function cancelPendingVoice() {
    releaseRequestedRef.current = false
    pendingFinalRef.current = ""
    interimRef.current = ""
    if (voiceTimerRef.current !== null) {
      window.clearTimeout(voiceTimerRef.current)
      voiceTimerRef.current = null
    }
    setInterim("")
    setListening(false)
    speechRef.current?.stop()
  }

  /** 松开：停止识别，等 final 到了再自动发出去。 */
  function stopHoldTalk(send: boolean) {
    if (!holdingRef.current) {
      if (!send) cancelPendingVoice()
      return
    }
    holdingRef.current = false
    setListening(false)
    if (!send) {
      cancelPendingVoice()
      return
    }
    releaseRequestedRef.current = true
    releaseAtRef.current = Date.now()
    speechRef.current?.stop()
    scheduleVoiceFlush(320)
  }

  // 键盘按住空格说话：按住开始、松开发送。焦点在输入框/其它按钮上时不抢。
  useEffect(() => {
    if (mode !== "voice" || !voiceReady) return
    const isTypingTarget = (target: EventTarget | null) => {
      const el = target as HTMLElement | null
      if (!el) return false
      if (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT") return true
      if (el.isContentEditable) return true
      const interactive = el.closest("button, a, [contenteditable='true']")
      return Boolean(interactive && interactive !== micBtnRef.current)
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== "Space" || e.repeat) return
      if (isTypingTarget(e.target)) return
      if (status === "thinking" || setupOpen || summaryOpen) return
      e.preventDefault()
      startHoldRef.current()
    }
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code !== "Space" || !holdingRef.current) return
      // 不按 target 过滤：按住空格后再点输入框，keyup 会落在输入框上，
      // 这里必须仍然结束按住状态，否则会一直停在「松开发送」。
      e.preventDefault()
      stopHoldRef.current(true)
    }
    const onBlur = () => stopHoldRef.current(true)
    window.addEventListener("keydown", onKeyDown)
    window.addEventListener("keyup", onKeyUp)
    window.addEventListener("blur", onBlur)
    return () => {
      window.removeEventListener("keydown", onKeyDown)
      window.removeEventListener("keyup", onKeyUp)
      window.removeEventListener("blur", onBlur)
    }
  }, [mode, voiceReady, status, setupOpen, summaryOpen])

  useEffect(() => {
    startHoldRef.current = startHoldTalk
    stopHoldRef.current = stopHoldTalk
    scheduleFlushRef.current = scheduleVoiceFlush
  })

  useEffect(() => {
    return () => {
      if (voiceTimerRef.current !== null) window.clearTimeout(voiceTimerRef.current)
    }
  }, [])

  const last = [...messages].reverse().find((m) => m.role === "assistant")
  // 最后一句 AI 已经是大字幕，列表里不再重复；只有一句时干脆不显示列表
  const visibleMessages =
    messages.length > 0 && messages[messages.length - 1].role === "assistant"
      ? messages.slice(0, -1)
      : messages
  const suggestions = last?.suggestions ?? []
  const doneCount = goals.filter((g) => g.done).length
  const lastPeeked = Boolean(last && peekedIds.has(last.id))

  function peekMessage(id: string) {
    setPeekedIds((prev) => {
      if (prev.has(id)) return prev
      const next = new Set(prev)
      next.add(id)
      return next
    })
  }

  function concealMessage(id: string) {
    setPeekedIds((prev) => {
      if (!prev.has(id)) return prev
      const next = new Set(prev)
      next.delete(id)
      return next
    })
  }

  function submit() {
    const text = draft.trim()
    if (!text || status === "thinking" || quotaExhausted) return
    setDraft("")
    stopSpeak()
    void send(text)
  }

  function restart() {
    setSummaryOpen(false)
    setPeekedIds(new Set())
    reset()
    void start({ fresh: true })
  }

  return (
    <div className="at-stage chat-stage">
      {/* ── 顶栏 ── */}
      <header className="at-topbar">
        <Link href="/home/ai-talk" className="at-back" aria-label="返回口语对练">
          ‹
        </Link>
        <PersonaAvatar persona={persona} speaking={speaking} />
        <span className="at-topbar-title at-grow">
          {persona.name}
          <small>
            {topic.name}
            {talkQuota ? ` · 今日对话 ${talkQuota.used}/${talkQuota.limit}` : ""}
          </small>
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
          <p
            className={cn("chat-hero-line", last && !lastPeeked && "is-masked")}
            aria-label={last && !lastPeeked ? "英文已隐藏，点提示查看" : undefined}
          >
            {last ? (lastPeeked ? last.text : maskEnglishForListening(last.text)) : "…"}
          </p>
          {last && !lastPeeked && (
            <p className="chat-hero-mask-hint">先听一遍，点「提示」看英文</p>
          )}
          {last?.translation && showTrans && <p className="chat-hero-zh">{last.translation}</p>}
          <div className="chat-hero-tools">
            <button className="chat-tool" onClick={() => last && speak(last.text)}>
              再听一遍
            </button>
            <button className="chat-tool" onClick={() => last && speak(last.text, { slow: true })}>
              慢速
            </button>
            {last && !lastPeeked && (
              <button className="chat-tool chat-tool-primary" onClick={() => peekMessage(last.id)}>
                提示
              </button>
            )}
            {last && lastPeeked && (
              <button className="chat-tool" onClick={() => concealMessage(last.id)}>
                隐藏
              </button>
            )}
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
      <div
        className={cn("at-stage-body chat-body", visibleMessages.length === 0 && "is-empty")}
        ref={listRef}
      >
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

          {/* 只有开场白时右栏还是空的：给一个轻提示，别让一半屏幕空着 */}
          {visibleMessages.length === 0 && messages.length > 0 && (
            <div className="chat-history-empty">
              <div className="chat-history-empty-icon">💬</div>
              <b>对话记录会出现在这里</b>
              <span>先听小美说，再按住说话或打字回复</span>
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
          {visibleMessages.map((m) => {
            if (m.role === "user") {
              return (
                <div className="at-msg at-msg-user" key={m.id}>
                  <div className="at-bubble at-bubble-user">{m.text}</div>
                </div>
              )
            }
            const revealed = peekedIds.has(m.id)
            return (
              <div className="at-msg" key={m.id}>
                <PersonaAvatar persona={persona} size="sm" />
                <div className="at-col" style={{ maxWidth: "min(78%, 560px)" }}>
                  <div
                    className="at-bubble at-bubble-ai"
                    aria-label={revealed ? undefined : "英文已隐藏，点提示查看"}
                  >
                    <span className={cn(!revealed && "at-masked")}>
                      {revealed ? m.text : maskEnglishForListening(m.text)}
                    </span>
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
                      <button
                        className="chat-mini"
                        onClick={() => (revealed ? concealMessage(m.id) : peekMessage(m.id))}
                        aria-label={revealed ? "隐藏英文" : "显示英文"}
                      >
                        {revealed ? "🙈" : "👁"}
                      </button>
                      {!revealed && (
                        <button
                          className="chat-mini chat-mini-hint"
                          onClick={() => peekMessage(m.id)}
                        >
                          提示
                        </button>
                      )}
                    </div>
                    {m.translation && showTrans && <div className="at-trans">{m.translation}</div>}
                    {revealed && m.correction && (
                      <div className="at-note">
                        <strong>更自然：</strong>
                        {m.correction.fixed}
                        {m.correction.note && (
                          <div style={{ marginTop: 3, opacity: 0.85 }}>{m.correction.note}</div>
                        )}
                      </div>
                    )}
                    {revealed && m.tip && <div className="at-note at-note-tip">{m.tip}</div>}
                  </div>
                </div>
              </div>
            )
          })}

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
              {!quotaExhausted && (
                <button className="at-btn at-btn-sm at-btn-primary" style={{ marginTop: 8 }} onClick={() => void retry()}>
                  重试
                </button>
              )}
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
        {mode === "voice" ? (
          <div className="chat-voice">
            {interim && <p className="chat-voice-interim">“{interim}”</p>}
            {voiceErr && <p className="chat-voice-err">{voiceErr}</p>}
            <button
              ref={micBtnRef}
              type="button"
              className={cn("chat-mic", listening && "is-listening")}
              disabled={status === "thinking" || !voiceReady || quotaExhausted}
              aria-pressed={listening}
              aria-label="按住说话，松开自动发送"
              title="按住说话，松开自动发送；也可以按住空格"
              onPointerDown={(e) => {
                if (e.button !== 0) return
                e.preventDefault()
                try {
                  e.currentTarget.setPointerCapture(e.pointerId)
                } catch {
                  /* Safari 个别版本不支持捕获，按住仍然可用 */
                }
                startHoldTalk()
              }}
              onPointerUp={(e) => {
                e.preventDefault()
                stopHoldTalk(true)
              }}
              onPointerCancel={() => stopHoldTalk(false)}
              onContextMenu={(e) => e.preventDefault()}
            >
              <span className="chat-mic-dot" aria-hidden />
              {listening ? "松开发送" : "按住说话"}
            </button>
            <p className="chat-voice-hint">按住按钮或空格说话，松开自动发送</p>
            <button
              className="chat-mode"
              onClick={() => {
                cancelPendingVoice()
                setInputMode("text")
              }}
            >
              改用打字
            </button>
          </div>
        ) : (
          <>
            <div className="at-composer">
              <textarea
                ref={taRef}
                rows={1}
                value={draft}
                placeholder={
                  quotaExhausted
                    ? "今日 AI 口语对话次数已用完"
                    : messages.length === 0
                      ? "先点上面的按钮开始"
                      : "用英语回一句…"
                }
                disabled={quotaExhausted}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault()
                    submit()
                  }
                }}
              />
              <button className="at-send" onClick={submit} disabled={!draft.trim() || status === "thinking" || quotaExhausted} aria-label="发送">
                ↑
              </button>
            </div>
            {voiceReady && (
              <button className="chat-mode" onClick={() => setInputMode("voice")}>
                改成说话
              </button>
            )}
          </>
        )}
      </div>

      <TalkSetupSheet
        open={setupOpen}
        config={config}
        inProgress={messages.length > 0}
        onClose={() => setSetupOpen(false)}
        onApply={(next) => {
          engine.updateConfig(next)
          if (messages.length > 0) {
            setPeekedIds(new Set())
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
