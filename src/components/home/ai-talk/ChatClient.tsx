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
    unlockAudio,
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
  // 点击说话：停止后不能立刻发，识别引擎可能还会补一个 final；先攒着，等一小段时间再发。
  const holdingRef = useRef(false)
  const releaseRequestedRef = useRef(false)
  const releaseAtRef = useRef(0)
  const pendingFinalRef = useRef("")
  const interimRef = useRef("")
  const voiceTimerRef = useRef<number | null>(null)
  /**
   * 有道版：「录音已停、正在上传识别」。上传要 0.5–1.5 秒，这段期间不能把
   * 「还没拿到文字」误判成「没听到声音」—— flush 见到它为 true 就继续等。
   */
  const recognizingRef = useRef(false)
  // 键盘监听只注册一次，通过 ref 调最新一版回调，避免每次 render 重建监听。
  const startHoldRef = useRef<() => void>(() => {})
  const stopHoldRef = useRef<(send: boolean) => void>(() => {})
  const scheduleFlushRef = useRef<(delay?: number) => void>(() => {})
  // 能力用 useSyncExternalStore 读：服务端 false、客户端真实值，不 flash 也不用在 effect 里 setState
  const voiceReady = useSpeechInputSupported()
  const autoStarted = useRef(false)
  const [setupOpen, setSetupOpen] = useState(false)
  const [summaryOpen, setSummaryOpen] = useState(false)
  const [goalsOpen, setGoalsOpen] = useState(false)
  const [showTrans, setShowTrans] = useState(true)
  const [talkQuota, setTalkQuota] = useState<{ used: number; limit: number } | null>(null)
  // 英文默认直接显示（「提示」默认打开）：先让你看懂这句在说什么，再决定要不要练听力。
  // 存的是被**手动藏起来**的句子，不是被揭开的——默认态不需要初始化，新消息天然可见。
  const [concealedIds, setConcealedIds] = useState<Set<string>>(() => new Set())
  // 打字动画：新到的一句先在左侧头像下面逐字吐出来，吐完才落进右侧记录
  const [typing, setTyping] = useState<{ id: string; shown: number } | null>(null)
  const typedIdsRef = useRef<Set<string>>(new Set())
  const listRef = useRef<HTMLDivElement>(null)
  const taRef = useRef<HTMLTextAreaElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const [dockKbOffset, setDockKbOffset] = useState(0)

  // 打字模式下监听 visualViewport 偏移：移动端软键盘弹起时抬起底部输入区，避免被键盘遮挡
  useEffect(() => {
    if (typeof window === "undefined") return
    const measure = () => {
      if (inputMode !== "text") {
        setDockKbOffset(0)
        return
      }
      const vv = window.visualViewport
      if (!vv) {
        setDockKbOffset(0)
        return
      }
      const raw = Math.max(0, Math.round(window.innerHeight - (vv.offsetTop + vv.height)))
      if (raw < 80) {
        setDockKbOffset(0)
        return
      }
      const shellEl = stageRef.current?.closest(".home-ref-shell") as HTMLElement | null
      const rawZoom = shellEl ? Number.parseFloat(window.getComputedStyle(shellEl).zoom || "1") : 1
      const zoom = Number.isFinite(rawZoom) && rawZoom > 0.2 ? rawZoom : 1
      setDockKbOffset(Math.round(raw / zoom))
    }
    const vv = window.visualViewport
    vv?.addEventListener("resize", measure)
    vv?.addEventListener("scroll", measure)
    window.addEventListener("resize", measure)
    measure()
    return () => {
      vv?.removeEventListener("resize", measure)
      vv?.removeEventListener("scroll", measure)
      window.removeEventListener("resize", measure)
    }
  }, [inputMode])

  // 新消息进来时滚到底（用 rAF 等布局完成，否则最后一条会差半行）
  useEffect(() => {
    const el = listRef.current
    if (!el) return
    const id = requestAnimationFrame(() => {
      el.scrollTop = el.scrollHeight
    })
    return () => cancelAnimationFrame(id)
  }, [messages.length, status, typing?.id])

  /*
    打字机：只给「刚到的那一句」打字，历史消息一律直接显示 ——
    否则回看记录时整屏的字会重新跳一遍，像页面在抽搐。
  */
  useEffect(() => {
    if (messages.length === 0) {
      // 重开一局：清掉已打过的 id，下一句照样有动画
      typedIdsRef.current = new Set()
      setTyping(null)
      return
    }
    const lastAi = [...messages].reverse().find((m) => m.role === "assistant")
    if (!lastAi || typedIdsRef.current.has(lastAi.id)) return
    typedIdsRef.current.add(lastAi.id)
    setTyping({ id: lastAi.id, shown: 0 })
  }, [messages])

  useEffect(() => {
    if (!typing) return
    const msg = messages.find((m) => m.id === typing.id)
    if (!msg) {
      setTyping(null)
      return
    }
    const total = msg.text.length
    if (typing.shown >= total) {
      // 最后一个字落地后停 200ms 再收：直接抹掉会让人以为句子被吞了
      const done = window.setTimeout(() => setTyping(null), 200)
      return () => window.clearTimeout(done)
    }
    // 长句一次多吐几个字：整句控制在 1.2–2.4 秒，太慢会像卡住
    const step = Math.max(1, Math.ceil(total / 70))
    const id = window.setTimeout(() => {
      setTyping((prev) =>
        prev && prev.id === typing.id
          ? { id: prev.id, shown: Math.min(total, prev.shown + step) }
          : prev,
      )
    }, 26)
    return () => window.clearTimeout(id)
  }, [typing, messages])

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
        recognizingRef.current = false
        setInterim("")
        interimRef.current = ""
        const text = t.trim()
        if (!text) return
        pendingFinalRef.current = `${pendingFinalRef.current} ${text}`.trim()
        // 点击停止前先不发；否则连续识别会把一句话拆成好几条消息。
        if (releaseRequestedRef.current) scheduleFlushRef.current(160)
      },
      onStatus: (next) => {
        if (next === "recognizing") {
          // 录音结束、等有道返回。若用户是按一下开始后就没再点（说完自动停），
          // 这里要替他完成「停止并发送」—— 否则文字会被攒在 pendingFinal 里发不出去。
          recognizingRef.current = true
          setInterim("正在识别…")
          if (holdingRef.current) {
            holdingRef.current = false
            setListening(false)
            releaseRequestedRef.current = true
            releaseAtRef.current = Date.now()
            scheduleFlushRef.current(300)
          }
          return
        }
        recognizingRef.current = false
      },
      onEnd: () => {
        setListening(false)
        setInterim("")
        // 有些浏览器 stop() 之后才吐 final，给一个很短的缓冲再 flush。
        if (releaseRequestedRef.current) scheduleFlushRef.current(120)
      },
      onError: (code) => {
        recognizingRef.current = false
        // 识别中没听到声音不算失败，识别器会自动续上，别把监听状态打断。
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
      // 卸载时用 abort：录到一半的内容不该被上传（既没意义也计费）
      if (ctrl.abort) ctrl.abort()
      else ctrl.stop()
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
      if (!text || interimRef.current === "正在识别…") {
        const elapsed = Date.now() - releaseAtRef.current
        // 有道在上传+识别（recognizingRef）：等到 12 秒，超过才算超时。
        // Web Speech 是流式返回，只给 1.2 秒的缓冲就足够。
        const budget = recognizingRef.current ? 12_000 : 1_200
        if (elapsed < budget) {
          scheduleVoiceFlush(recognizingRef.current ? 300 : 240)
          return
        }
        releaseRequestedRef.current = false
        setVoiceErr("没听到声音，再点一次按钮或空格重新说")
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

  /** 点一下开始听；再点一下停止并发送。 */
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
    unlockAudio()
    stopSpeakRef.current()
    speechRef.current?.start()
    setListening(true)
  }

  /** 放弃这次监听/等待中的发送（切打字、取消时用）。 */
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
    recognizingRef.current = false
    if (speechRef.current?.abort) speechRef.current.abort()
    else speechRef.current?.stop()
  }

  /** 再点一次：停止识别，等 final 到了再自动发出去。 */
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

  // 键盘空格：按一下开始、再按一下停止并发送。焦点在输入框/其它按钮上时不抢。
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
      if (holdingRef.current) stopHoldRef.current(true)
      else startHoldRef.current()
    }
    const onBlur = () => {
      if (holdingRef.current) stopHoldRef.current(true)
    }
    window.addEventListener("keydown", onKeyDown)
    window.addEventListener("blur", onBlur)
    return () => {
      window.removeEventListener("keydown", onKeyDown)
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
  /*
    正在打字的那一句只出现在左侧（头像下面），打完才落进右侧记录 ——
    这样「她说完这句了」有一个明确的落地动作，而不是一直悬在上面的字幕里。
  */
  const typingMessage = typing ? (messages.find((m) => m.id === typing.id) ?? null) : null
  const typedText = typingMessage ? typingMessage.text.slice(0, typing?.shown ?? 0) : ""
  // 历史里保留 AI 的每一句：之前把最后一句抠掉放到字幕里，导致助教说的话
  // 要等用户再发一句才出现在对话框里（这就是「不及时」的原因）
  const historyMessages = typingMessage
    ? messages.filter((m) => m.id !== typingMessage.id)
    : messages
  const suggestions = last?.suggestions ?? []
  const doneCount = goals.filter((g) => g.done).length
  // 默认显示英文，所以这里是「被手动藏起来了吗」
  const lastConcealed = Boolean(last && concealedIds.has(last.id))

  function showMessage(id: string) {
    setConcealedIds((prev) => {
      if (!prev.has(id)) return prev
      const next = new Set(prev)
      next.delete(id)
      return next
    })
  }

  function hideMessage(id: string) {
    setConcealedIds((prev) => {
      if (prev.has(id)) return prev
      const next = new Set(prev)
      next.add(id)
      return next
    })
  }

  function submit() {
    const text = draft.trim()
    if (!text || status === "thinking" || quotaExhausted) return
    setDraft("")
    unlockAudio()
    stopSpeak()
    void send(text)
  }

  function restart() {
    setSummaryOpen(false)
    setConcealedIds(new Set())
    setTyping(null)
    typedIdsRef.current = new Set()
    reset()
    void start({ fresh: true })
  }

  return (
    // is-live：已经开口说话。手机端据此把字幕压成顶部一条，把剩余高度全给记录
    // （见 chat.css「对话进行中」那段），否则大半个屏幕被头像和工具条占着。
    <div ref={stageRef} className={cn("at-stage chat-stage", messages.length > 0 && "is-live")}>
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
          className="chat-finish-btn"
          onClick={() => {
            setSummaryOpen(true)
            void finish()
          }}
          aria-label="结束并看结算"
          disabled={rounds === 0 || summaryStatus === "loading"}
        >
          {summaryStatus === "loading" ? "结算中…" : "✓ 结算"}
        </button>
      </header>

      {/* ── 舞台：助教在左，文字在头像下面一个字一个字冒出来 ── */}
      {messages.length > 0 && (
        <section className="chat-hero" aria-live="polite">
          <PersonaAvatar
            persona={persona}
            size="lg"
            speaking={speaking}
            typing={Boolean(typingMessage)}
            className="chat-hero-face"
          />
          <p
            className={cn("chat-hero-line", last && lastConcealed && "is-masked")}
            aria-label={last && lastConcealed ? "英文已隐藏，点显示英文" : undefined}
          >
            {typingMessage ? (
              <>
                {typedText}
                <span className="chat-caret" aria-hidden />
              </>
            ) : last ? (
              lastConcealed ? (
                maskEnglishForListening(last.text)
              ) : (
                last.text
              )
            ) : (
              "…"
            )}
          </p>
          {showTrans && typingMessage?.translation && (
            <p className="chat-hero-zh">{typingMessage.translation}</p>
          )}
          {showTrans && !typingMessage && last?.translation && (
            <p className="chat-hero-zh">{last.translation}</p>
          )}
          <div className="chat-hero-tools">
            <button className="chat-tool" onClick={() => last && speak(last.text)}>
              再听一遍
            </button>
            <button className="chat-tool" onClick={() => last && speak(last.text, { slow: true })}>
              慢速
            </button>
            {last && (
              <button
                className="chat-tool"
                onClick={() => (lastConcealed ? showMessage(last.id) : hideMessage(last.id))}
              >
                {lastConcealed ? "显示英文" : "隐藏英文"}
              </button>
            )}
            {last?.translation && (
              <button className="chat-tool" onClick={() => setShowTrans(!showTrans)}>
                {showTrans ? "隐藏中文" : "看中文"}
              </button>
            )}
          </div>
          <p className="chat-hero-meta">
            {topic.icon} {topic.name} · 第 {rounds + 1} 轮
          </p>
        </section>
      )}

      {/* ── 会话区 ── */}
      <div
        className={cn("at-stage-body chat-body", historyMessages.length === 0 && "is-empty")}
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
                onClick={() => {
                  unlockAudio()
                  void start()
                }}
                disabled={status === "thinking"}
              >
                {status === "thinking" ? "正在进入场景…" : "跟助教打个招呼"}
              </button>
              <div className="at-muted at-tiny at-center" style={{ marginTop: 8 }}>
                AI 会先说第一句，你只要接话就行
              </div>
            </div>
          ) : (
            <>
              <div className="chat-status">
                <button
                  type="button"
                  className="at-chip"
                  onClick={() => setGoalsOpen((v) => !v)}
                  aria-expanded={goalsOpen}
                  title="查看本局对话目标"
                >
                  {rounds} 轮 · 目标 {doneCount}/{goals.length} {goalsOpen ? "▴" : "▾"}
                </button>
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
              {goalsOpen && goals.length > 0 && (
                <ul className="chat-goals-card" aria-label="本局目标">
                  {goals.map((g) => (
                    <li key={g.id} className={g.done ? "is-done" : undefined}>
                      <span aria-hidden>{g.done ? "✓" : "○"}</span>
                      <span>{g.label}</span>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}

          {/* 只有开场白时右栏还是空的：给一个轻提示，别让一半屏幕空着 */}
          {historyMessages.length === 0 && messages.length > 0 && (
            <div className="chat-history-empty">
              <div className="chat-history-empty-icon">💬</div>
              <b>对话记录会出现在这里</b>
              <span>先听{persona.name}说，再点击说话或打字回复</span>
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
          {historyMessages.map((m) => {
            if (m.role === "user") {
              return (
                <div className="at-msg at-msg-user" key={m.id}>
                  <div className="at-bubble at-bubble-user">{m.text}</div>
                </div>
              )
            }
            // 默认显示英文，只有用户手动藏起来的句子才遮
            const revealed = !concealedIds.has(m.id)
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
                        onClick={() => (revealed ? hideMessage(m.id) : showMessage(m.id))}
                        aria-label={revealed ? "隐藏英文" : "显示英文"}
                      >
                        {revealed ? "🙈" : "👁"}
                      </button>
                      {!revealed && (
                        <button
                          className="chat-mini chat-mini-hint"
                          onClick={() => showMessage(m.id)}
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

          {/* 目标全部达成或 AI 判定自然收尾时，主动弹出结算引导，实现每局闭环 */}
          {rounds > 0 &&
            status === "idle" &&
            !summaryOpen &&
            ((goals.length > 0 && doneCount === goals.length) || last?.phase === "end") && (
              <div className="at-card at-card-pad chat-wrapup-card">
                <div>
                  <b>本局目标已达成</b>
                  <p className="at-muted at-tiny" style={{ margin: "2px 0 0" }}>
                    你已经聊了 {rounds} 轮，可以查看评分报告并收藏本局好表达，也可以继续聊。
                  </p>
                </div>
                <button
                  type="button"
                  className="at-btn at-btn-sm at-btn-primary"
                  onClick={() => {
                    setSummaryOpen(true)
                    void finish()
                  }}
                >
                  查看结算报告
                </button>
              </div>
            )}

          {status === "error" && error && (
            <div className="at-card at-card-pad chat-error">
              <div style={{ fontSize: 13.5 }}>{error}</div>
              {quotaExhausted ? (
                <Link
                  href="/home/membership"
                  className="at-btn at-btn-sm at-btn-primary"
                  style={{ marginTop: 8, display: "inline-flex", textDecoration: "none" }}
                >
                  升级会员，每天最多 30–50 局 →
                </Link>
              ) : (
                <button className="at-btn at-btn-sm at-btn-primary" style={{ marginTop: 8 }} onClick={() => void retry()}>
                  重试
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* ── 底部输入 ── */}
      <div
        className="at-dock"
        style={
          dockKbOffset > 0
            ? { transform: `translateY(-${dockKbOffset}px)`, position: "relative", zIndex: 30 }
            : undefined
        }
      >
        {suggestions.length > 0 && messages.length > 0 && (
          <div className="at-suggest-row">
            {suggestions.map((s) => (
              <div key={s} className="chat-suggest-item">
                <button
                  type="button"
                  className="at-suggest"
                  onClick={() => {
                    // 直接发出去：提示句就是「我接下来想说的话」，
                    // 再填进输入框让用户按一次回车纯属多余一步
                    if (status === "thinking" || quotaExhausted) return
                    unlockAudio()
                    stopSpeak()
                    void send(s)
                  }}
                >
                  {s}
                </button>
                <button
                  type="button"
                  className="chat-suggest-play"
                  onClick={() => {
                    unlockAudio()
                    speak(s)
                  }}
                  aria-label={`先听示范：${s}`}
                  title="先听一遍示范，再自己开口说"
                >
                  🔊
                </button>
              </div>
            ))}
          </div>
        )}
        {mode === "voice" ? (
          <div className="chat-voice">
            {interim && <p className="chat-voice-interim">“{interim}”</p>}
            {listening && !interim && <p className="chat-voice-interim is-waiting">正在听，请说…</p>}
            {voiceErr && <p className="chat-voice-err">{voiceErr}</p>}
            <button
              ref={micBtnRef}
              type="button"
              className={cn("chat-mic", listening && "is-listening")}
              disabled={status === "thinking" || !voiceReady || quotaExhausted}
              aria-pressed={listening}
              aria-label={listening ? "点击停止说话并发送" : "点击开始说话"}
              title={listening ? "点击停止并发送" : "点击开始说话；也可以按空格"}
              onClick={() => {
                if (holdingRef.current) stopHoldTalk(true)
                else startHoldTalk()
              }}
              onContextMenu={(e) => e.preventDefault()}
            >
              <span className="chat-mic-dot" aria-hidden />
              {listening ? "点击停止" : "点击说话"}
            </button>
            <p className="chat-voice-hint">
              {listening
                ? "正在听，说完再点一次结束并发送"
                : "点击按钮或空格开始，说错了也没关系"}
            </p>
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
            setConcealedIds(new Set())
            setTyping(null)
            typedIdsRef.current = new Set()
            reset()
          }
        }}
      />

      <TalkSummarySheet
        open={summaryOpen}
        summary={summary}
        offline={summaryStatus === "offline"}
        rounds={rounds}
        onSpeak={speak}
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
