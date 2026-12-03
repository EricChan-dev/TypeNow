"use client"

/**
 * 方案六 · 语音对练。
 *
 * 和「聊天室」的根本区别不是有没有麦克风按钮，而是**一轮谁发起**：
 *   · 聊天室：用户发起每一轮（打字 → 发送）。
 *   · 语音对练：AI 说完自动把话筒递给你（AI 说完 → 自动开听 → 你说完自动发出去）。
 * 所以这一页刻意把输入框缩到最下面，主视觉是一个「话筒环」——
 * 用户不需要判断「什么时候轮到我」，环在呼吸就说明该你说了。
 *
 * 语音识别默认走有道（见 useSpeechInput 的说明）。旧版依赖浏览器自带的 Web Speech，
 * 国内 Chrome 上它连的是 Google 的识别服务，基本必失败；现在换成录音上传，
 * 只有「连 MediaRecorder 都没有」的极老环境才会退化成纯打字版 —— 见 unsupported 分支。
 */

import Link from "next/link"
import { useCallback, useEffect, useRef, useState } from "react"
import { useAiTalk } from "@/components/home/ai-talk/useAiTalk"
import { TalkSetupSheet } from "@/components/home/ai-talk/TalkSetupSheet"
import { TalkSummarySheet } from "@/components/home/ai-talk/TalkSummarySheet"
import {
  createSpeechInput,
  isSpeechInputSupported,
  speechErrorText,
  type SpeechInputController,
} from "@/components/home/ai-talk/useSpeechInput"
import type { TalkConfig } from "@/lib/ai-talk/types"

type MicPhase = "idle" | "listening" | "hearing" | "recognizing" | "unsupported"

export function VoiceClient({ initialConfig }: { initialConfig: Partial<TalkConfig> }) {
  const engine = useAiTalk({ variant: "voice", initialConfig })
  const {
    persona,
    topic,
    level,
    config,
    messages,
    goals,
    rounds,
    status,
    error,
    summary,
    summaryStatus,
    speaking,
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

  const [setupOpen, setSetupOpen] = useState(false)
  const [summaryOpen, setSummaryOpen] = useState(false)
  const [micPhase, setMicPhase] = useState<MicPhase>("idle")
  const [interim, setInterim] = useState("")
  const [voiceError, setVoiceError] = useState<string | null>(null)
  const [autoListen, setAutoListen] = useState(true)
  const [draft, setDraft] = useState("")
  const [supported, setSupported] = useState(true)

  const micRef = useRef<SpeechInputController | null>(null)
  /** 已处理过的最后一条 AI 消息 id：用来判断「这条是不是刚说完、该轮到我」 */
  const handledRef = useRef<string | null>(null)
  const taRef = useRef<HTMLTextAreaElement>(null)
  /** 共享 AudioContext：在开始录音/静音监测前主动 resume，避免 iOS Safari 挂起 */
  const audioCtxRef = useRef<AudioContext | null>(null)
  /** 标记当前这次开录是否由「助教说完自动接话」触发，以便在 iOS 无手势拦截时优雅降级 */
  const autoListenAttemptRef = useRef(false)

  const resumeAudioContext = useCallback(() => {
    if (typeof window === "undefined") return
    try {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      if (!Ctx) return
      if (!audioCtxRef.current || audioCtxRef.current.state === "closed") {
        audioCtxRef.current = new Ctx()
      }
      if (audioCtxRef.current.state === "suspended") {
        void audioCtxRef.current.resume().catch(() => {})
      }
    } catch {
      // 忽略不支持 AudioContext 的环境
    }
  }, [])

  useEffect(() => {
    return () => {
      if (audioCtxRef.current && audioCtxRef.current.state !== "closed") {
        void audioCtxRef.current.close().catch(() => {})
      }
      audioCtxRef.current = null
    }
  }, [])

  const lastAi = [...messages].reverse().find((m) => m.role === "assistant")
  const lastUser = [...messages].reverse().find((m) => m.role === "user")
  const started = messages.length > 0

  // 语音对练默认朗读：不朗读就不成立（用户是靠听的）
  useEffect(() => {
    setAutoSpeak(true)
  }, [setAutoSpeak])

  useEffect(() => {
    setSupported(isSpeechInputSupported())
  }, [])

  useEffect(() => {
    if (summaryStatus === "ready" || summaryStatus === "offline") setSummaryOpen(true)
  }, [summaryStatus])

  const submitVoice = useCallback(
    (text: string) => {
      const clean = text.trim()
      if (!clean) return
      setInterim("")
      setMicPhase("idle")
      stopSpeak()
      void send(clean)
    },
    [send, stopSpeak],
  )

  // 建一次控制器，跨渲染复用（识别会话不能被重渲染打断）
  useEffect(() => {
    micRef.current = createSpeechInput({
      onFinal: (text) => {
        setInterim("")
        setMicPhase("idle")
        submitVoice(text)
      },
      onInterim: (text) => {
        setInterim(text)
        // 有道版在识别阶段会发占位文案「正在识别…」，此时不要切成 hearing
        setMicPhase((prev) => (prev === "recognizing" ? prev : text ? "hearing" : "listening"))
      },
      onStatus: (status) => {
        // "recognizing"：录音结束、等有道返回。界面必须给出这个中间态，
        // 否则用户会以为「点了没反应」，在这 1 秒里又点一次麦。
        setMicPhase(status === "recognizing" ? "recognizing" : "listening")
      },
      onEnd: () => {
        // recognizing 也要收尾：识别失败/超时后 onEnd 会紧跟着来，
        // 若不归位，界面会永远停在「正在识别…」。
        setMicPhase((p) => (p === "hearing" || p === "listening" || p === "recognizing" ? "idle" : p))
      },
      onError: (code) => {
        const wasAuto = autoListenAttemptRef.current
        autoListenAttemptRef.current = false
        if (
          wasAuto &&
          (code === "not-allowed" || code === "service-not-allowed" || code === "audio-capture")
        ) {
          // iOS Safari 等环境在无用户手势的异步回调里不允许自动开启麦克风：优雅降级，提示点击说话
          setVoiceError("请轻点话筒开始说话")
        } else {
          setVoiceError(
            code === "no-speech" ? "没听到你说话，点一下话筒再来一次" : speechErrorText(code),
          )
        }
        setMicPhase("idle")
        setInterim("")
      },
    })
    return () => micRef.current?.abort?.()
  }, [submitVoice])

  const beginListening = useCallback(
    (isAuto = false) => {
      if (!micRef.current) return
      autoListenAttemptRef.current = isAuto
      resumeAudioContext()
      setVoiceError(null)
      setMicPhase("listening")
      try {
        micRef.current.start()
      } catch {
        autoListenAttemptRef.current = false
        setMicPhase("idle")
        setVoiceError(isAuto ? "请轻点话筒开始说话" : "麦克风启动失败，请再点一次话筒")
      }
    },
    [resumeAudioContext],
  )

  const stopListening = useCallback(() => {
    autoListenAttemptRef.current = false
    micRef.current?.stop()
    setMicPhase("idle")
  }, [])

  /**
   * 自动接力：AI 说完 + 用户还开着自动接话 → 自动开听。
   * 只在「最新一条是 AI 的」时候开，避免用户刚说完、AI 还在思考时抢麦。
   */
  useEffect(() => {
    if (!autoListen || !supported) return
    if (status !== "idle" || speaking || !lastAi) return
    if (handledRef.current === lastAi.id) return
    handledRef.current = lastAi.id
    // 给一点余量，让 TTS 的尾音过去，否则麦克风会把自己的播放收进去
    const t = setTimeout(() => beginListening(true), 420)
    return () => clearTimeout(t)
  }, [autoListen, supported, status, speaking, lastAi, beginListening])

  function restart() {
    setSummaryOpen(false)
    handledRef.current = null
    reset()
    void start({ fresh: true })
  }

  const phase: "empty" | "thinking" | "speaking" | "listening" | "ready" =
    !started
      ? "empty"
      : status === "thinking"
        ? "thinking"
        : speaking
          ? "speaking"
          : micPhase === "listening" || micPhase === "hearing" || micPhase === "recognizing"
            ? "listening"
            : "ready"

  const ringLabel =
    phase === "empty"
      ? "开始对练"
      : phase === "thinking"
        ? "助教在想…"
        : phase === "speaking"
          ? "助教在说…"
          : micPhase === "recognizing"
            ? "正在识别…"
            : phase === "listening"
              ? "在听你说"
              : "点一下，接着说"

  return (
    <div className="at-stage voice-stage" data-phase={phase}>
      <header className="at-topbar">
        <Link href="/ai-talk" className="at-back" aria-label="返回方案选择">
          ‹
        </Link>
        <span className="at-avatar">{persona.avatar}</span>
        <span className="at-topbar-title at-grow">
          {persona.name}
          <small>
            {persona.voiceLabel} · {topic.name}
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

      <div className="voice-body">
        {/* ── 上一句：用户说的话（小字，往上淡出） ── */}
        <div className="voice-ear">
          {lastUser ? (
            <p className="voice-you">
              <span>你说</span>
              {lastUser.text}
            </p>
          ) : (
            <p className="voice-you voice-you-hint">
              <span>你演</span>
              跟着助教说，说错也没关系，说完整句就算过关
            </p>
          )}
        </div>

        {/* ── 话筒环 ── */}
        <div className="voice-core">
          <button
            type="button"
            className="voice-ring"
            aria-label={ringLabel}
            onClick={() => {
              unlockAudio()
              resumeAudioContext()
              if (!started) {
                void start()
                return
              }
              if (phase === "listening") {
                stopListening()
                return
              }
              if (phase === "speaking") {
                stopSpeak()
                return
              }
              if (phase === "empty" || phase === "ready") beginListening(false)
            }}
          >
            <span className="voice-ring-wave" aria-hidden />
            <span className="voice-ring-icon" aria-hidden>
              {phase === "thinking" ? "…" : phase === "speaking" ? "🔊" : "🎙"}
            </span>
            <span className="voice-ring-label">{ringLabel}</span>
          </button>

          {!supported && (
            <p className="voice-unsupported">
              这个浏览器不支持录音，先用下面的输入框说吧（新版 Chrome / Edge / Safari 都可以）
            </p>
          )}
          {voiceError && <p className="voice-warn">{voiceError}</p>}
        </div>

        {/* ── AI 这一句：字幕 + 译文 + 提示 ── */}
        <div className="voice-line">
          {interim ? (
            <p className="voice-interim">
              {interim}
              <span className="voice-caret" aria-hidden />
            </p>
          ) : lastAi ? (
            <>
              <p className="voice-ai-en">
                {lastAi.text}
                <button
                  type="button"
                  className="voice-mini"
                  onClick={() => speak(lastAi.text)}
                  aria-label="再听一遍"
                >
                  🔉
                </button>
                <button
                  type="button"
                  className="voice-mini"
                  onClick={() => speak(lastAi.text, { slow: true })}
                  aria-label="慢速再听一遍"
                >
                  🐢
                </button>
              </p>
              {lastAi.translation && <p className="voice-ai-zh">{lastAi.translation}</p>}
              {lastAi.tip && <p className="voice-tip">{lastAi.tip}</p>}
            </>
          ) : (
            <p className="voice-ai-en voice-ai-idle">
              {topic.icon} {topic.sceneEn}
            </p>
          )}
        </div>

        {/* ── 目标进度 ── */}
        <div className="voice-goals">
          {goals.map((g) => (
            <span key={g.id} className={`voice-goal${g.done ? " is-done" : ""}`}>
              {g.done ? "✓" : "○"} {g.label}
            </span>
          ))}
        </div>
      </div>

      {/* ── 底栏：自动接话开关 + 打字兜底 ── */}
      <div className="at-dock voice-dock">
        <div className="voice-dock-row">
          <label className="voice-switch">
            <input
              type="checkbox"
              checked={autoListen}
              onChange={(e) => {
                setAutoListen(e.target.checked)
                if (!e.target.checked) stopListening()
              }}
            />
            助教说完自动听我说
          </label>
          {saved && !started && (
            <button type="button" className="at-btn at-btn-sm at-btn-ghost" onClick={resumeSaved}>
              继续上次
            </button>
          )}
          {error && (
            <button type="button" className="at-btn at-btn-sm at-btn-ghost" onClick={() => void retry()}>
              重试
            </button>
          )}
          {saved && !started && (
            <button type="button" className="at-btn at-btn-sm at-btn-ghost" onClick={discardSaved}>
              不用了
            </button>
          )}
        </div>
        <div className="at-composer">
          <textarea
            ref={taRef}
            value={draft}
            placeholder="不方便说话？在这里打字…"
            rows={1}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault()
                const text = draft.trim()
                if (!text) return
                setDraft("")
                submitVoice(text)
              }
            }}
          />
          <button
            type="button"
            className="at-send"
            aria-label="发送"
            disabled={!draft.trim() || status === "thinking"}
            onClick={() => {
              const text = draft.trim()
              if (!text) return
              setDraft("")
              submitVoice(text)
            }}
          >
            ↑
          </button>
        </div>
      </div>

      <TalkSetupSheet
        open={setupOpen}
        config={config}
        onClose={() => setSetupOpen(false)}
        onApply={(next) => {
          setSetupOpen(false)
          engine.updateConfig(next)
        }}
        inProgress={started}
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
