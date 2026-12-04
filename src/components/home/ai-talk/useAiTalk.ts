"use client"

/**
 * AI 口语对练 —— 客户端共享引擎。
 *
 * 五个方案（聊天室 / 剧场 / 语音 / 闯关 / 专注）共用这一份状态机，只在渲染上分叉。
 * 这样做的好处：换方案的交互与布局时可以完全不一样，但「一轮对话」的语义只有一处，
 * 不会出现「A 方案会记目标、B 方案忘了记」这种分叉 bug。
 *
 * 几个刻意的设计：
 *  · 目标（goals）由客户端持有并回传给服务端，服务端只做回填 —— 目标是会话状态，
 *    不该每次都从模型重新推导，否则进度条会来回跳。
 *  · 每次请求带一个自增序号，回来时序号过期就丢弃 —— 用户连点两下「发送」时，
 *    先到的旧响应不能覆盖新对话。
 *  · 朗读用原生 Audio + /api/youdao/tts 的 GET（带 spd），不复用全局 speak：
 *    全局 speak 的语速来自用户设置，而这里的语速是「助教人设」的一部分（小美慢、
 *    苏珊正常）。两者含义不同，混用会让「换助教会改变语速」这个卖点消失。
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import {
  DEFAULT_LEVEL_ID,
  DEFAULT_PERSONA_ID,
  DEFAULT_PURPOSE_ID,
  DEFAULT_TOPIC_ID,
  getLevel,
  getPersona,
  getPurpose,
  getTopic,
  synthesizeTopic,
  normalizeConfig,
} from "@/lib/ai-talk/catalog"
import { buildLocalSummary, buildLocalTurn } from "@/lib/ai-talk/local-fallback"
import type {
  TalkConfig,
  TalkGoalState,
  TalkMessage,
  TalkSummary,
  TalkTurnResult,
} from "@/lib/ai-talk/types"

const CONFIG_KEY = "typenow:ai-talk:config"
const SESSION_KEY = (variant: string) => `typenow:ai-talk:session:${variant}`
const AUTO_SPEAK_KEY = "typenow:ai-talk:auto-speak"

/** 送给服务端的历史条数（10 轮上下），与服务端 MAX_HISTORY 对齐 */
const CLIENT_HISTORY = 20

export type TalkStatus = "idle" | "thinking" | "error"
export type SummaryStatus = "idle" | "loading" | "ready" | "offline"

export interface SavedSnapshot {
  config: TalkConfig
  messages: TalkMessage[]
  goals: TalkGoalState[]
  rounds: number
  conversationId?: string
  updatedAt: number
}

function newId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID()
  return `m${Date.now()}${Math.random().toString(16).slice(2, 8)}`
}

function readJson<T>(key: string): T | null {
  if (typeof window === "undefined") return null
  try {
    const raw = window.localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : null
  } catch {
    return null
  }
}

function writeJson(key: string, value: unknown): void {
  if (typeof window === "undefined") return
  try {
    window.localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // 隐私模式 / 配额满：存不下就算了，不能因为持久化失败把对话弄崩
  }
}

export interface UseAiTalkOptions {
  /** 方案名，作为 localStorage 的命名空间，各方案进度互不覆盖 */
  variant: string
  /** 从 URL 带入的初始配置（?persona=...&topic=...） */
  initialConfig?: Partial<TalkConfig>
}

export function useAiTalk({ variant, initialConfig }: UseAiTalkOptions) {
  const [config, setConfig] = useState<TalkConfig>(() => ({
    personaId: DEFAULT_PERSONA_ID,
    topicId: DEFAULT_TOPIC_ID,
    levelId: DEFAULT_LEVEL_ID,
    purposeId: DEFAULT_PURPOSE_ID,
    // 体验开关的默认值：短句 + 敢说 + 拉回话题，面向中小学生
    replyLength: "short",
    focus: "fluency",
    offTopic: "pull",
    useCourse: true,
    useMistakes: false,
    inputMode: "voice",
    speed: 1,
    ...(initialConfig ?? {}),
  }))
  const [messages, setMessages] = useState<TalkMessage[]>([])
  const [goals, setGoals] = useState<TalkGoalState[]>([])
  const [rounds, setRounds] = useState(0)
  const [status, setStatus] = useState<TalkStatus>("idle")
  const [error, setError] = useState<string | null>(null)
  const [quotaExhausted, setQuotaExhausted] = useState(false)
  const [conversationId, setConversationId] = useState<string>(() => newId())
  const [summary, setSummary] = useState<TalkSummary | null>(null)
  const [summaryStatus, setSummaryStatus] = useState<SummaryStatus>("idle")
  const [speaking, setSpeaking] = useState(false)
  // 默认开口：家长要的是「点进来就能听见老师说第一句」，
  // 而不是再点一次喇叭。关过的人会被下面的本地偏好覆盖回来。
  const [autoSpeak, setAutoSpeakState] = useState(true)
  const [saved, setSaved] = useState<SavedSnapshot | null>(null)
  const [hydrated, setHydrated] = useState(false)

  const seqRef = useRef(0)
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const audioUnlockedRef = useRef(false)
  const playTokenRef = useRef(0)
  const mountedRef = useRef(true)

  const persona = useMemo(() => getPersona(config.personaId), [config.personaId])
  // 自定义场景优先：它不进 catalog，模板在这里补齐
  const topic = useMemo(
    () => (config.customTopic ? synthesizeTopic(config.customTopic) : getTopic(config.topicId)),
    [config.topicId, config.customTopic],
  )
  const level = useMemo(() => getLevel(config.levelId), [config.levelId])
  const purpose = useMemo(() => getPurpose(config.purposeId), [config.purposeId])

  /* ── 首次挂载：读配置、读上次进度、读自动朗读开关 ── */
  useEffect(() => {
    const storedConfig = readJson<Partial<TalkConfig>>(CONFIG_KEY)
    const snapshot = readJson<SavedSnapshot>(SESSION_KEY(variant))
    const autoSpeakStored = readJson<boolean>(AUTO_SPEAK_KEY)
    setConfig((prev) => normalizeConfig({ ...prev, ...(storedConfig ?? {}), ...(initialConfig ?? {}) }))
    if (snapshot && Array.isArray(snapshot.messages) && snapshot.messages.length > 0) {
      setSaved(snapshot)
    }
    if (typeof autoSpeakStored === "boolean") setAutoSpeakState(autoSpeakStored)
    setHydrated(true)
    return () => {
      mountedRef.current = false
    }
    // initialConfig 只在首次挂载时生效（URL 参数不参与后续 diff）
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [variant])

  /* ── 配置变化即持久化（全局共享，切方案后仍保留选择） ── */
  useEffect(() => {
    if (!hydrated) return
    writeJson(CONFIG_KEY, config)
  }, [config, hydrated])

  /* ── 对话变化即持久化（每个方案一份） ── */
  useEffect(() => {
    if (!hydrated || messages.length === 0) return
    writeJson(SESSION_KEY(variant), { config, messages, goals, rounds, conversationId, updatedAt: Date.now() })
    // goals/rounds 与 messages 同步更新，三个都写进依赖会重复写三次
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages, hydrated, variant])

  const ensureAudio = useCallback(() => {
    if (typeof window === "undefined") return null
    if (!audioRef.current) {
      const a = new Audio()
      a.preload = "auto"
      audioRef.current = a
    }
    return audioRef.current
  }, [])

  /**
   * 同步预解锁单一 Audio 实例：iOS Safari / 微信禁止在 fetch 回调里首次播放音频，
   * 必须在用户点击「开始 / 发送 / 说话」的同步手势里先解锁该实例，后续复用它才能出声。
   */
  const unlockAudio = useCallback(() => {
    if (audioUnlockedRef.current) return
    const audio = ensureAudio()
    if (!audio) return
    // 1 帧极短静音 WAV（44 字节）
    const silentWav = "data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA"
    const prevSrc = audio.src
    if (!prevSrc) {
      audio.src = silentWav
    }
    audio.muted = true
    const p = audio.play()
    if (p && typeof p.then === "function") {
      p.then(() => {
        audio.pause()
        audio.muted = false
        if (audio.src === silentWav) audio.removeAttribute("src")
        audioUnlockedRef.current = true
      }).catch(() => {
        audio.muted = false
      })
    } else {
      audio.muted = false
      audioUnlockedRef.current = true
    }
  }, [ensureAudio])

  const stopSpeak = useCallback(() => {
    playTokenRef.current++
    if (audioRef.current) {
      audioRef.current.pause()
      audioRef.current.currentTime = 0
    }
    setSpeaking(false)
  }, [])

  const speak = useCallback(
    (text: string, opts?: { slow?: boolean }) => {
      if (typeof window === "undefined" || !text.trim()) return
      const audio = ensureAudio()
      if (!audio) return
      const token = ++playTokenRef.current
      audio.pause()
      // 有道 GET 的文本上限是 512 字符，超出会被服务端拒；这里截断而不是整段丢弃
      const clipped = text.slice(0, 500)
      // 助教人设决定基础语速；设置面板的倍率再乘上去，0.5–3 兜底
      const speed = Math.min(3, Math.max(0.5, config.speed ?? 1))
      const spd = opts?.slow ? 0.62 : Math.min(3, Math.max(0.5, persona.rate * speed))
      const url = `/api/youdao/tts?text=${encodeURIComponent(clipped)}&voice=${persona.voice}&spd=${spd}&vol=1`
      audio.muted = false
      audio.src = url
      audio.load()
      setSpeaking(true)
      audio.onended = () => {
        if (playTokenRef.current === token) {
          setSpeaking(false)
        }
      }
      audio.onerror = () => {
        if (playTokenRef.current === token) {
          setSpeaking(false)
        }
      }
      void audio.play().catch(() => {
        // 浏览器自动播放策略会拦「无用户手势」的播放：静默降级，不弹错
        if (playTokenRef.current === token) {
          setSpeaking(false)
        }
      })
    },
    [config.speed, ensureAudio, persona.rate, persona.voice],
  )

  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause()
        audioRef.current.removeAttribute("src")
      }
    }
  }, [])

  const setAutoSpeak = useCallback((next: boolean) => {
    setAutoSpeakState(next)
    writeJson(AUTO_SPEAK_KEY, next)
    if (!next) {
      playTokenRef.current++
      if (audioRef.current) {
        audioRef.current.pause()
      }
      setSpeaking(false)
    }
  }, [])

  /** 发一轮（userText 为空 = 只要开场白） */
  const runTurn = useCallback(
    async (userText: string, incoming: { messages: TalkMessage[]; goals: TalkGoalState[] }) => {
      const seq = ++seqRef.current
      setStatus("thinking")
      setError(null)
      const isOpening = userText.trim().length === 0

      // 目标：首次用主题自带的三个，之后沿用客户端状态
      const baseGoals =
        incoming.goals.length > 0
          ? incoming.goals
          : topic.goals.map((label, i) => ({ id: `g${i + 1}`, label, done: false }))

      const appendAssistant = (result: TalkTurnResult) => {
        if (!mountedRef.current || seq !== seqRef.current) return
        const msg: TalkMessage = {
          id: newId(),
          role: "assistant",
          text: result.reply,
          translation: result.translation,
          suggestions: result.suggestions,
          correction: result.correction,
          tip: result.tip,
          phase: result.phase,
          at: Date.now(),
        }
        setMessages((prev) => [...prev, msg])
        setGoals(result.goals.length > 0 ? result.goals : baseGoals)
        setStatus("idle")
        if (autoSpeak) speak(result.reply)
      }

      try {
        const res = await fetch("/api/ai-talk/turn", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            config,
            messages: incoming.messages.slice(-CLIENT_HISTORY),
            userText,
            goals: baseGoals,
            conversationId,
          }),
        })
        if (res.status === 429) {
          const data = (await res.json().catch(() => ({}))) as { message?: string }
          setQuotaExhausted(true)
          setStatus("error")
          setError(data.message || "今日 AI 口语对话次数已用完，明天 00:00 后恢复。")
          return
        }
        if (!res.ok) throw new Error(`http_${res.status}`)
        const data = (await res.json()) as { ok?: boolean; result?: TalkTurnResult }
        if (!data.ok || !data.result) throw new Error("bad_payload")
        setQuotaExhausted(false)
        appendAssistant(data.result)
      } catch {
        // 兜底：开场白用本地句子；用户发言则明确告诉用户没发出去（不能假装 AI 回答了）
        if (!mountedRef.current || seq !== seqRef.current) return
        if (isOpening) {
          const local = buildLocalTurn(config, baseGoals)
          setMessages((prev) => [...prev, { id: newId(), role: "assistant", text: local.reply, translation: local.translation, suggestions: local.suggestions, tip: local.tip, at: Date.now() }])
          setGoals(baseGoals)
          setStatus("idle")
          setError("网络不稳定，先用离线开场白开始。")
        } else {
          setStatus("error")
          setError("这句话没发出去，点重试再发一次。")
        }
      }
    },
    [autoSpeak, config, conversationId, speak, topic.goals],
  )

  /** 进入场景：清空上一次的结算态，按需生成开场白 */
  const start = useCallback(
    async (opts?: { fresh?: boolean }) => {
      setSummary(null)
      setSummaryStatus("idle")
      if (opts?.fresh) {
        setConversationId(newId())
        setMessages([])
        setGoals(topic.goals.map((label, i) => ({ id: `g${i + 1}`, label, done: false })))
        setRounds(0)
      }
      if (messages.length === 0) {
        await runTurn("", { messages: [], goals: [] })
      }
    },
    [messages.length, runTurn, topic.goals],
  )

  const send = useCallback(
    async (text: string) => {
      const trimmed = text.trim()
      if (!trimmed || status === "thinking") return
      const userMsg: TalkMessage = { id: newId(), role: "user", text: trimmed, at: Date.now() }
      const nextMessages = [...messages, userMsg]
      setMessages(nextMessages)
      setRounds((r) => r + 1)
      await runTurn(trimmed, { messages: messages, goals })
    },
    [messages, goals, runTurn, status],
  )

  const retry = useCallback(async () => {
    const lastUser = [...messages].reverse().find((m) => m.role === "user")
    if (!lastUser) return
    // 重试时把这条用户消息从历史里摘掉，避免模型看到两遍
    const history = messages.slice(0, messages.lastIndexOf(lastUser))
    setMessages(messages.filter((m) => m.id !== lastUser.id))
    setRounds((r) => Math.max(0, r - 1))
    await runTurn(lastUser.text, { messages: history, goals })
  }, [messages, goals, runTurn])

  const finish = useCallback(async () => {
    if (messages.length === 0) return
    setSummaryStatus("loading")
    try {
      const res = await fetch("/api/ai-talk/summary", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ config, messages }),
      })
      const data = (await res.json()) as { ok?: boolean; summary?: TalkSummary }
      if (!data.ok || !data.summary) throw new Error("bad_payload")
      setSummary(data.summary)
      setSummaryStatus("ready")
    } catch {
      setSummary(buildLocalSummary(messages, goals))
      setSummaryStatus("offline")
    }
  }, [config, messages, goals])

  const reset = useCallback(() => {
    setConversationId(newId())
    setQuotaExhausted(false)
    seqRef.current++
    stopSpeak()
    setMessages([])
    setGoals([])
    setRounds(0)
    setSummary(null)
    setSummaryStatus("idle")
    setStatus("idle")
    setError(null)
    try {
      window.localStorage.removeItem(SESSION_KEY(variant))
    } catch {
      // 忽略
    }
    setSaved(null)
  }, [stopSpeak, variant])

  const resumeSaved = useCallback(() => {
    if (!saved) return
    if (saved.conversationId) setConversationId(saved.conversationId)
    setConfig(normalizeConfig(saved.config))
    setMessages(saved.messages)
    setGoals(saved.goals)
    setRounds(saved.rounds)
    setSummary(null)
    setSummaryStatus("idle")
    setSaved(null)
  }, [saved])

  const discardSaved = useCallback(() => {
    try {
      window.localStorage.removeItem(SESSION_KEY(variant))
    } catch {
      // 忽略
    }
    setSaved(null)
  }, [variant])

  const updateConfig = useCallback((patch: Partial<TalkConfig>) => {
    setConfig((prev) => normalizeConfig({ ...prev, ...patch }))
  }, [])

  return {
    // 配置
    config,
    persona,
    topic,
    level,
    purpose,
    updateConfig,
    // 会话
    messages,
    goals,
    rounds,
    status,
    error,
    quotaExhausted,
    started: messages.length > 0,
    // 结算
    summary,
    summaryStatus,
    // 朗读
    speaking,
    autoSpeak,
    setAutoSpeak,
    speak,
    stopSpeak,
    unlockAudio,
    // 动作
    start,
    send,
    retry,
    finish,
    reset,
    // 续聊
    saved,
    resumeSaved,
    discardSaved,
    hydrated,
  }
}

export type AiTalkEngine = ReturnType<typeof useAiTalk>
