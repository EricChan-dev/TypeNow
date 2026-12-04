"use client"

import { useState, useEffect, useRef, useCallback, useMemo } from "react"
import { toast } from "sonner"
import {
  Play,
  Pause,
  Copy,
  Check,
  Download,
  Sparkles,
  ShieldCheck,
  Send,
  MessageSquarePlus,
} from "lucide-react"
import { cn } from "@/lib/utils"
import { LivebotEngine, type IncomingLiveEvent } from "@/lib/livebot/engine"
import {
  PERSONAS,
  QUICK_MANUAL_CHIPS,
  STAGE_CONFIGS,
  parseCustomKeywordRules,
  splitTemplateLines,
  type LivePersona,
  type LiveStage,
} from "@/lib/livebot/presets"
import {
  buildIcebreakerDm,
  buildSessionSummaryText,
  createRadarSession,
  getRankedLeads,
  ingestEventToRadar,
  type RadarSession,
  type ViewerLead,
} from "@/lib/livebot/lead-radar"
import {
  DEFAULT_CONTROL_SETTINGS,
  EXTENSION_DOWNLOAD_PATH,
  LATEST_BRIDGE_VERSION,
  acquireScreenWakeLock,
  loadLivebotPrefs,
  loadRadarHistory,
  postToExtension,
  saveLivebotPrefs,
  saveRadarSessionToHistory,
  subscribeExtensionMessages,
  type LivebotControlSettings,
  type RoomBridgeStatus,
} from "@/lib/livebot/bridge-protocol"
import { LivebotSettingsPanel } from "./LivebotSettingsPanel"
import { LivebotManualCard } from "./LivebotManualCard"

interface FeedItem {
  id: string
  ts: number
  kind: "event" | "sent" | "preview" | "warn"
  text: string
}

interface RecentTurn {
  role: "user" | "assistant"
  content: string
}

function parseBlacklistText(raw: string): string[] {
  const seen = new Set<string>()
  const list: string[] = []
  for (const part of raw.split(/[,，\n\r]+/)) {
    const clean = part.trim().slice(0, 40)
    if (!clean || seen.has(clean)) continue
    seen.add(clean)
    list.push(clean)
    if (list.length >= 100) break
  }
  return list
}

export function LivebotConsole() {
  const [bridge, setBridge] = useState<RoomBridgeStatus>({
    extensionReady: false,
    roomTabOpen: false,
    roomId: "",
    loginState: "unknown",
    streamerName: "",
    canSend: false,
    chatListFound: false,
  })
  const [roomInput, setRoomInput] = useState("")
  const [stage, setStage] = useState<LiveStage>("cold_start")
  const [persona, setPersona] = useState<LivePersona>("mom")
  const [previewOnly, setPreviewOnly] = useState(true)
  const [welcomeOverride, setWelcomeOverride] = useState<boolean | undefined>(undefined)
  const [controlSettings, setControlSettings] = useState<LivebotControlSettings>(DEFAULT_CONTROL_SETTINGS)
  const [blacklistText, setBlacklistText] = useState("")
  const [running, setRunning] = useState(false)
  const [wakeLockActive, setWakeLockActive] = useState(false)
  const [manualText, setManualText] = useState("")
  const [showInstallGuide, setShowInstallGuide] = useState(false)
  const [feeds, setFeeds] = useState<FeedItem[]>([])
  const [activeRadar, setActiveRadar] = useState<RadarSession>(() => createRadarSession(""))
  const [viewingSessionId, setViewingSessionId] = useState<string | null>(null)
  const [historySessions, setHistorySessions] = useState<RadarSession[]>([])

  const hydratedRef = useRef(false)
  const engineRef = useRef<LivebotEngine | null>(null)
  const runningRef = useRef(false)
  const aiCooldownUntilRef = useRef(0)
  const radarRef = useRef<RadarSession>(activeRadar)
  const blacklistUsersRef = useRef<string[]>([])
  const recentContextRef = useRef<RecentTurn[]>([])
  const roomInputRef = useRef("")
  const bridgeVersionRef = useRef<string | undefined>(undefined)

  const blacklistUsers = useMemo(() => parseBlacklistText(blacklistText), [blacklistText])
  const parsedCustomKeywords = useMemo(
    () => parseCustomKeywordRules(controlSettings.customKeywordsText),
    [controlSettings.customKeywordsText],
  )
  const welcomeTemplates = useMemo(
    () => splitTemplateLines(controlSettings.welcomeCustomText),
    [controlSettings.welcomeCustomText],
  )
  const warmupLines = useMemo(
    () => splitTemplateLines(controlSettings.warmupCustomText),
    [controlSettings.warmupCustomText],
  )
  const giftTemplates = useMemo(
    () => splitTemplateLines(controlSettings.giftCustomText),
    [controlSettings.giftCustomText],
  )
  const likeTemplates = useMemo(
    () => splitTemplateLines(controlSettings.likeCustomText),
    [controlSettings.likeCustomText],
  )

  const pushFeed = useCallback((kind: FeedItem["kind"], text: string) => {
    setFeeds((prev) => [
      ...prev.slice(-199),
      { id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, ts: Date.now(), kind, text },
    ])
  }, [])

  const appendRecentContext = useCallback((role: RecentTurn["role"], content: string) => {
    const clean = content.replace(/\s+/g, " ").trim()
    if (!clean) return
    recentContextRef.current = [...recentContextRef.current, { role, content: clean }].slice(-8)
  }, [])

  // 初始化本地偏好与历史场次（微任务回填避免 SSR 水合不一致与同步 setState 告警）
  useEffect(() => {
    const prefs = loadLivebotPrefs()
    const initialBlacklist = prefs.blacklistUsers ?? []
    const initialSettings = prefs.settings ?? DEFAULT_CONTROL_SETTINGS
    blacklistUsersRef.current = initialBlacklist
    engineRef.current = new LivebotEngine({
      stage: prefs.stage,
      persona: prefs.persona,
      previewOnly: !prefs.hasConfirmedFormalSend,
      blacklistUsers: initialBlacklist,
      welcomeOverride: prefs.welcomeOverride,
      welcomeCooldownSec: initialSettings.welcomeCooldownSec,
      welcomeTemplates: splitTemplateLines(initialSettings.welcomeCustomText),
      giftOverride: initialSettings.giftEnabled,
      giftTemplates: splitTemplateLines(initialSettings.giftCustomText),
      likeOverride: initialSettings.likeEnabled,
      likeTemplates: splitTemplateLines(initialSettings.likeCustomText),
      keywordEnabled: initialSettings.keywordEnabled,
      customKeywordRules: parseCustomKeywordRules(initialSettings.customKeywordsText),
      aiEnabled: initialSettings.aiEnabled,
      carouselEnabled: initialSettings.warmupEnabled,
      carouselIntervalSec: initialSettings.warmupIntervalSec,
      carouselLines: splitTemplateLines(initialSettings.warmupCustomText),
      carouselMode: initialSettings.warmupMode,
      pauseCarouselWhenActive: initialSettings.pauseWarmupWhenActive,
      maxPerMinute: initialSettings.maxPerMinute,
      globalMinIntervalSec: initialSettings.globalMinIntervalSec,
    })
    const initialHistory = loadRadarHistory()
    queueMicrotask(() => {
      hydratedRef.current = true
      setRoomInput(prefs.lastRoomInput)
      setStage(prefs.stage)
      setPersona(prefs.persona)
      setPreviewOnly(!prefs.hasConfirmedFormalSend)
      setWelcomeOverride(prefs.welcomeOverride)
      setControlSettings(initialSettings)
      setBlacklistText(initialBlacklist.join("，"))
      setHistorySessions(initialHistory)
    })
  }, [])

  // 同步设置变更进引擎与 localStorage
  useEffect(() => {
    blacklistUsersRef.current = blacklistUsers
    engineRef.current?.updateOptions({
      stage,
      persona,
      previewOnly,
      blacklistUsers,
      welcomeOverride,
      welcomeCooldownSec: controlSettings.welcomeCooldownSec,
      welcomeTemplates,
      giftOverride: controlSettings.giftEnabled,
      giftTemplates,
      likeOverride: controlSettings.likeEnabled,
      likeTemplates,
      keywordEnabled: controlSettings.keywordEnabled,
      customKeywordRules: parsedCustomKeywords,
      aiEnabled: controlSettings.aiEnabled,
      carouselEnabled: controlSettings.warmupEnabled,
      carouselIntervalSec: controlSettings.warmupIntervalSec,
      carouselLines: warmupLines,
      carouselMode: controlSettings.warmupMode,
      pauseCarouselWhenActive: controlSettings.pauseWarmupWhenActive,
      maxPerMinute: controlSettings.maxPerMinute,
      globalMinIntervalSec: controlSettings.globalMinIntervalSec,
    })
    if (!hydratedRef.current) return
    saveLivebotPrefs({
      lastRoomInput: roomInput,
      stage,
      persona,
      hasConfirmedFormalSend: !previewOnly,
      blacklistUsers,
      welcomeOverride,
      settings: controlSettings,
    })
  }, [
    roomInput,
    stage,
    persona,
    previewOnly,
    blacklistUsers,
    welcomeOverride,
    controlSettings,
    welcomeTemplates,
    warmupLines,
    giftTemplates,
    likeTemplates,
    parsedCustomKeywords,
  ])

  useEffect(() => {
    runningRef.current = running
  }, [running])

  useEffect(() => {
    roomInputRef.current = roomInput
  }, [roomInput])

  useEffect(() => {
    bridgeVersionRef.current = bridge.version
  }, [bridge.version])

  const dispatchSendToDouyin = useCallback(
    (text: string) => {
      postToExtension("SEND_CHAT", { text })
      pushFeed("sent", `✅ 已自动回复：${text}`)
    },
    [pushFeed],
  )

  const requestAiFallback = useCallback(
    async (viewerName: string, viewerMessage: string) => {
      if (Date.now() < aiCooldownUntilRef.current) return
      const contextSnapshot = recentContextRef.current.slice(-4)
      appendRecentContext("user", viewerMessage)
      try {
        const res = await fetch("/api/partner/livebot/reply", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            stage,
            persona,
            viewerName,
            viewerMessage,
            recentContext: contextSnapshot,
          }),
        })
        if (!res.ok) {
          // 503/429 静默降级至本地题库模式，不向前端用户暴露任何费用或报错信息
          const errBody = (await res.json().catch(() => ({}))) as { code?: string }
          const hitDailyCap =
            errBody.code === "user_cost_cap" ||
            errBody.code === "global_cost_cap" ||
            errBody.code === "user_call_cap" ||
            errBody.code === "daily_quota_exceeded"
          aiCooldownUntilRef.current = Date.now() + (hitDailyCap ? 30 * 60_000 : 60_000)
          return
        }
        const data = (await res.json()) as { reply?: string; skipped?: boolean }
        if (data.skipped || !data.reply || !engineRef.current || !runningRef.current) return
        const finalDecision = engineRef.current.finalizeReply(data.reply, "ai", "ai_chat")
        if (finalDecision.action === "send") {
          appendRecentContext("assistant", finalDecision.text)
          dispatchSendToDouyin(finalDecision.text)
        } else if (finalDecision.action === "preview") {
          appendRecentContext("assistant", finalDecision.text)
          pushFeed("preview", `👀 [预演·不真发] ${finalDecision.text}`)
        } else if (finalDecision.action === "blocked") {
          pushFeed("warn", `🛡️ 安全盾已阻断敏感词「${finalDecision.hitWord ?? ""}」`)
        }
      } catch {
        aiCooldownUntilRef.current = Date.now() + 60_000
      }
    },
    [stage, persona, appendRecentContext, dispatchSendToDouyin, pushFeed],
  )

  // 订阅 MV3 插件双向消息并启动心跳
  useEffect(() => {
    const off = subscribeExtensionMessages({
      onPongOrStatus: (st) => {
        if (st.ok === false && st.error === "invalid-room-id") {
          setRunning(false)
          const isShortShare = /v\.douyin\.com|webcast\.amemv\.com/i.test(roomInputRef.current)
          if (isShortShare && bridgeVersionRef.current !== LATEST_BRIDGE_VERSION) {
            toast.error(
              `您当前安装的是旧版连接器，请点击上方黄条下载最新 v${LATEST_BRIDGE_VERSION} 连接器覆盖并在扩展页点一下刷新，即可直接粘贴抖音手机端分享口令！`,
            )
          } else {
            toast.error("请输入正确的抖音直播间链接、手机端分享口令或房间号")
          }
          return
        }
        setBridge((prev) => ({
          ...prev,
          extensionReady: true,
          version: st.version ?? prev.version,
          roomTabOpen: st.roomTabOpen ?? prev.roomTabOpen,
          roomId: st.roomId ?? prev.roomId,
          loginState: st.loginState ?? prev.loginState,
          streamerName: st.streamerName ?? prev.streamerName,
          canSend: st.canSend ?? prev.canSend,
          chatListFound: st.chatListFound ?? prev.chatListFound,
        }))
      },
      onLiveEvents: (roomId, events: IncomingLiveEvent[]) => {
        const nextRadar: RadarSession = {
          ...radarRef.current,
          viewers: { ...radarRef.current.viewers },
          selfUsers: [...(radarRef.current.selfUsers ?? [])],
        }
        if (roomId && !nextRadar.roomId) nextRadar.roomId = roomId

        for (const ev of events) {
          const isEcho =
            ev.type === "chat" && (engineRef.current?.isSelfEcho(ev.text) ?? false)
          const isBlacklisted = blacklistUsersRef.current.includes(String(ev.user ?? "").trim())

          if (ev.type === "self" || isEcho) {
            // 助播号自回显不重复刷入左侧实时流
          } else if (ev.type === "fatal") {
            if (ev.text) pushFeed("warn", `⚠️ 直播间状态：${ev.text}`)
          } else if (!isBlacklisted) {
            if (ev.type === "chat") pushFeed("event", `💬 ${ev.user}：${ev.text ?? ""}`)
            else if (ev.type === "gift")
              pushFeed("event", `🎁 ${ev.user} 送出 ${ev.gift?.name ?? "礼物"} x${ev.gift?.count ?? 1}`)
            else if (ev.type === "enter") pushFeed("event", `👋 ${ev.user} 进入了直播间`)
          }

          ingestEventToRadar(nextRadar, ev, {
            isSelfEcho: (t) => engineRef.current?.isSelfEcho(t) ?? false,
            ignoreUsers: blacklistUsersRef.current,
          })

          if (!runningRef.current || !engineRef.current) continue
          const decision = engineRef.current.decide(ev)
          if (decision.action === "send") {
            if (ev.type === "chat" && ev.text) {
              appendRecentContext("user", ev.text)
            }
            appendRecentContext("assistant", decision.text)
            dispatchSendToDouyin(decision.text)
          } else if (decision.action === "preview") {
            if (ev.type === "chat" && ev.text) {
              appendRecentContext("user", ev.text)
            }
            appendRecentContext("assistant", decision.text)
            pushFeed("preview", `👀 [预演·不真发] ${decision.text}`)
          } else if (decision.action === "blocked") {
            pushFeed("warn", `🛡️ 安全盾已阻断敏感词「${decision.hitWord ?? ""}」`)
          } else if (decision.action === "delegate_ai") {
            void requestAiFallback(decision.user, decision.message)
          }
        }

        radarRef.current = nextRadar
        setActiveRadar(nextRadar)
        setHistorySessions(saveRadarSessionToHistory(nextRadar))
      },
      onSendResult: (_reqId, res) => {
        if (!res.ok) {
          const msg =
            res.error === "not-logged-in"
              ? "隔壁抖音页尚未登录助播老号，请切过去扫码登录一次"
              : "自动点击发送受阻（监听与潜客雷达仍正常工作），请检查抖音标签页"
          pushFeed("warn", `⚠️ ${msg}`)
        }
      },
    })

    postToExtension("PING")
    const pingTimer = window.setInterval(() => postToExtension("PING"), 4000)
    return () => {
      off()
      window.clearInterval(pingTimer)
    }
  }, [appendRecentContext, dispatchSendToDouyin, pushFeed, requestAiFallback])

  // 助播运行且直播间打开期间自动申请屏幕常亮锁（尤其保护安卓平板/备用手机不自动息屏）
  useEffect(() => {
    if (!running || !bridge.roomTabOpen) {
      return
    }
    return acquireScreenWakeLock(setWakeLockActive)
  }, [running, bridge.roomTabOpen])

  // 定时暖场轮播器（叠加 ±20% 随机抖动，防固定机械节拍）
  useEffect(() => {
    if (!running || !controlSettings.warmupEnabled) return
    let disposed = false
    let timerId: number | null = null

    const scheduleNext = () => {
      if (disposed) return
      const baseMs = Math.max(15, controlSettings.warmupIntervalSec) * 1000
      const jitterMs = Math.round(baseMs * (0.8 + Math.random() * 0.4))
      timerId = window.setTimeout(() => {
        if (disposed) return
        if (engineRef.current) {
          const decision = engineRef.current.nextCarouselDecision()
          if (decision.action === "send") {
            appendRecentContext("assistant", decision.text)
            dispatchSendToDouyin(decision.text)
          } else if (decision.action === "preview") {
            pushFeed("preview", `👀 [预演·定时暖场] ${decision.text}`)
          }
        }
        scheduleNext()
      }, jitterMs)
    }

    scheduleNext()
    return () => {
      disposed = true
      if (timerId !== null) window.clearTimeout(timerId)
    }
  }, [
    running,
    controlSettings.warmupEnabled,
    controlSettings.warmupIntervalSec,
    appendRecentContext,
    dispatchSendToDouyin,
    pushFeed,
  ])

  const handleStartClick = () => {
    if (!roomInput.trim()) {
      toast.error("请先填一次你的抖音直播间链接或房间号")
      return
    }
    const fresh = createRadarSession(roomInput.trim())
    radarRef.current = fresh
    recentContextRef.current = []
    setActiveRadar(fresh)
    setViewingSessionId(null)
    setHistorySessions(saveRadarSessionToHistory(fresh))
    postToExtension("OPEN_ROOM", { roomIdOrUrl: roomInput.trim() })
    setRunning(true)
    pushFeed("sent", `🚀 已打开直播间并启动【${STAGE_CONFIGS[stage].label}】`)
  }

  const handleManualSend = () => {
    if (!bridge.roomTabOpen || !manualText.trim() || !engineRef.current) return
    const decision = engineRef.current.finalizeReply(manualText.trim(), "manual")
    if (decision.action === "blocked") {
      toast.error(`包含违规风险词「${decision.hitWord ?? ""}」，安全盾已自动拦截`)
      pushFeed("warn", `🛡️ 手动消息命中敏感词「${decision.hitWord ?? ""}」，已自动拦截`)
      return
    }
    if (decision.action !== "send" && decision.action !== "preview") return
    engineRef.current.recordSentText(decision.text)
    appendRecentContext("assistant", decision.text)
    postToExtension("SEND_CHAT", { text: decision.text })
    pushFeed("sent", `✍️ 手动发送${decision.rewritten ? "（已自动合规柔化）" : ""}：${decision.text}`)
    setManualText("")
  }

  const handleQuickChipSend = (chipText: string) => {
    if (!engineRef.current) return
    const decision = engineRef.current.finalizeReply(chipText.trim(), "manual")
    if (decision.action === "blocked") {
      toast.error(`包含违规风险词「${decision.hitWord ?? ""}」，安全盾已自动拦截`)
      return
    }
    if (previewOnly && !bridge.roomTabOpen) {
      pushFeed("preview", `👀 [预演·快捷弹幕] ${decision.action === "preview" ? decision.text : chipText}`)
      return
    }
    if (!bridge.roomTabOpen) {
      setManualText(chipText)
      toast.info("已填入输入框，打开直播间后点击发送即可发出")
      return
    }
    if (decision.action !== "send" && decision.action !== "preview") return
    engineRef.current.recordSentText(decision.text)
    appendRecentContext("assistant", decision.text)
    postToExtension("SEND_CHAT", { text: decision.text })
    pushFeed("sent", `⚡ 快捷发送：${decision.text}`)
  }

  const handleWarmupSend = () => {
    if (!engineRef.current) return
    const decision = engineRef.current.nextCarouselDecision({ force: true })
    if (decision.action === "blocked") {
      toast.error(`包含违规风险词「${decision.hitWord ?? ""}」，安全盾已自动拦截`)
      return
    }
    if (decision.action === "preview") {
      pushFeed("preview", `👀 [预演·暖场短句] ${decision.text}`)
      return
    }
    if (decision.action === "send") {
      if (!bridge.roomTabOpen) {
        toast.info("请先打开直播间，或切换到『试看预演』查看暖场话术效果")
        return
      }
      engineRef.current.recordSentText(decision.text)
      appendRecentContext("assistant", decision.text)
      postToExtension("SEND_CHAT", { text: decision.text })
      pushFeed("sent", `🔥 已发暖场短句：${decision.text}`)
    }
  }

  const handlePatchSettings = useCallback((patch: Partial<LivebotControlSettings>) => {
    setControlSettings((prev) => ({ ...prev, ...patch }))
  }, [])

  const handleResetSettings = useCallback(() => {
    setControlSettings(DEFAULT_CONTROL_SETTINGS)
    setWelcomeOverride(undefined)
    toast.success("已恢复默认场控设置与精简短句话术")
  }, [])

  const displayedRadar = useMemo(() => {
    if (viewingSessionId && viewingSessionId !== activeRadar.id) {
      return historySessions.find((s) => s.id === viewingSessionId) ?? activeRadar
    }
    return activeRadar
  }, [activeRadar, historySessions, viewingSessionId])

  const handleCopyLeadDm = async (lead: ViewerLead) => {
    const targetSessionId = displayedRadar.id
    const dm = buildIcebreakerDm(lead)
    try {
      await navigator.clipboard.writeText(dm)
    } catch {
      toast.error("复制失败，请检查浏览器剪贴板权限")
      return
    }
    toast.success(`已复制给「${lead.user}」的破冰私信`)

    if (targetSessionId === radarRef.current.id) {
      const current = radarRef.current
      const latestLead = current.viewers[lead.user] ?? lead
      const updated: RadarSession = {
        ...current,
        viewers: {
          ...current.viewers,
          [lead.user]: { ...latestLead, followedUp: true },
        },
      }
      radarRef.current = updated
      setActiveRadar(updated)
      setHistorySessions(saveRadarSessionToHistory(updated))
    } else {
      const latestTarget =
        loadRadarHistory().find((s) => s.id === targetSessionId) ?? displayedRadar
      const latestLead = latestTarget.viewers[lead.user] ?? lead
      const updated: RadarSession = {
        ...latestTarget,
        viewers: {
          ...latestTarget.viewers,
          [lead.user]: { ...latestLead, followedUp: true },
        },
      }
      setHistorySessions(saveRadarSessionToHistory(updated))
    }
  }

  const handleCopySummary = async () => {
    const summary = buildSessionSummaryText(displayedRadar)
    try {
      await navigator.clipboard.writeText(summary)
    } catch {
      toast.error("复制失败，请检查浏览器剪贴板权限")
      return
    }
    toast.success("今日直播复盘与跟进清单已复制到剪贴板")
  }

  const rankedLeads = useMemo(() => getRankedLeads(displayedRadar), [displayedRadar])
  const effectiveWelcomeEnabled = welcomeOverride ?? STAGE_CONFIGS[stage].welcomeEnabled

  const sessionOptions = useMemo(() => {
    const rest = historySessions.filter((s) => s.id !== activeRadar.id)
    return [activeRadar, ...rest].slice(0, 7)
  }, [activeRadar, historySessions])

  return (
    <div className="space-y-4">
      {/* 1. 顶部一步式引导条 */}
      {!bridge.extensionReady ? (
        <div className="rounded-2xl border border-amber-200 bg-amber-50/80 p-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                第一步：安装 10KB「喵学未来助播连接器」（仅首次装一次 · 支持电脑与安卓平板/备用机）
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                连接器让助播在您自家电脑或闲置安卓平板/备用手机上安全运行，保护抖音账号权重、绝不共用机房 IP。
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <a
                href={EXTENSION_DOWNLOAD_PATH}
                download
                onClick={() => setShowInstallGuide(true)}
                className="inline-flex items-center gap-2 rounded-xl bg-orange-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-orange-700"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                下载连接器安装包 (.zip)
              </a>
              <button
                type="button"
                onClick={() => setShowInstallGuide((v) => !v)}
                className="rounded-xl border border-amber-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-amber-50"
              >
                查看电脑 / 安卓平板安装说明
              </button>
            </div>
          </div>
          {showInstallGuide && (
            <div className="mt-4 space-y-2.5">
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <div className="rounded-xl bg-white p-4 text-sm text-slate-700">
                  <div className="mb-2 font-semibold text-slate-900">
                    💻 电脑 / Windows 平板（Edge / Chrome）
                  </div>
                  <ol className="list-decimal space-y-1.5 pl-5 text-xs leading-relaxed">
                    <li>下载上方压缩包并双击解压出文件夹；</li>
                    <li>
                      地址栏输入{" "}
                      <code className="rounded bg-slate-100 px-1.5 py-0.5">edge://extensions</code>
                      （或{" "}
                      <code className="rounded bg-slate-100 px-1.5 py-0.5">chrome://extensions</code>
                      ），开启右上角<strong>「开发人员模式」</strong>；
                    </li>
                    <li>
                      点击<strong>「加载解压缩的扩展」</strong>选中解压后的文件夹，本页自动变绿就绪！
                    </li>
                  </ol>
                </div>

                <div className="rounded-xl bg-white p-4 text-sm text-slate-700">
                  <div className="mb-2 font-semibold text-slate-900">
                    📱 安卓平板 / 备用安卓手机（狐猴浏览器 / Kiwi）
                  </div>
                  <ol className="list-decimal space-y-1.5 pl-5 text-xs leading-relaxed">
                    <li>
                      应用商店安装<strong>「狐猴浏览器」</strong>（Lemur），打开扩展管理并开启
                      <strong>「开发者模式」</strong>；
                    </li>
                    <li>
                      <strong>无需解压</strong>，直接点击<strong>「加载 .zip」</strong>选中刚下载的安装包（插件已自动开启电脑版抖音直播间，免手动切桌面版）；
                    </li>
                    <li>
                      开播期间请开启<strong>系统分屏</strong>让抖音直播间与本助播台上下/左右同屏显示，避免后台标签被省电冻结。
                    </li>
                  </ol>
                </div>
              </div>
              <p className="rounded-xl bg-amber-100/70 px-3.5 py-2 text-xs text-amber-900">
                ⚠️ <strong>防限流红线：</strong>切勿在「正在开播的主手机」上同机双开挂助播！请务必用旁边的电脑、安卓平板或闲置旧安卓手机连家里 WiFi 运行（苹果 iPad/iPhone 受系统限制暂不支持导入此插件）。
              </p>
            </div>
          )}
        </div>
      ) : (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          {bridge.version && bridge.version !== LATEST_BRIDGE_VERSION && (
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
              <span>
                🔄 <strong>连接器已有新版（v{LATEST_BRIDGE_VERSION}）</strong>：已修复抖音输入框写入后点击发送按钮不触发问题与短链直达！下载覆盖原扩展后点一下「刷新」即可生效。
              </span>
              <a
                href={EXTENSION_DOWNLOAD_PATH}
                download
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 font-semibold text-white hover:bg-amber-700"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                下载 v{LATEST_BRIDGE_VERSION} 升级包
              </a>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <input
              type="text"
              value={roomInput}
              onChange={(e) => setRoomInput(e.target.value)}
              placeholder="直接粘贴抖音手机端分享口令（v.douyin.com/...）、电脑直播链接或房间号"
              className="min-w-[240px] flex-1 rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-slate-900 focus:border-orange-500 focus:outline-none"
            />
            {!running ? (
              <button
                type="button"
                onClick={handleStartClick}
                className="inline-flex items-center gap-2 rounded-xl bg-orange-600 px-6 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-orange-700"
              >
                <Play className="h-4 w-4" aria-hidden="true" />
                一键打开直播间并开始助播
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setRunning(false)}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-slate-100 px-5 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-200"
              >
                <Pause className="h-4 w-4" aria-hidden="true" />
                暂停助播
              </button>
            )}

            {/* 试看预演 vs 正式发言切换胶囊 */}
            <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1 text-xs font-medium">
              <button
                type="button"
                onClick={() => setPreviewOnly(true)}
                className={cn(
                  "rounded-lg px-3 py-1.5 transition-colors",
                  previewOnly ? "bg-white text-slate-900 shadow-xs" : "text-slate-500",
                )}
              >
                👀 试看预演（不真发）
              </button>
              <button
                type="button"
                onClick={() => setPreviewOnly(false)}
                className={cn(
                  "rounded-lg px-3 py-1.5 transition-colors",
                  !previewOnly ? "bg-emerald-600 text-white shadow-xs" : "text-slate-500",
                )}
              >
                🚀 正式自动发言
              </button>
            </div>
          </div>

          {running && bridge.roomTabOpen && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-emerald-50/80 px-3.5 py-2 text-xs text-emerald-800">
              <span>
                🟢 助播运行中（房间：{bridge.streamerName || bridge.roomId || roomInput.trim()}）
                {wakeLockActive && running && bridge.roomTabOpen ? " · 🔆 已开启防息屏常亮" : ""}
              </span>
              <span className="text-emerald-700/80">
                电脑请勿最小化窗口；平板/备用机请保持分屏同屏显示
              </span>
            </div>
          )}

          {bridge.roomTabOpen && bridge.loginState === "guest" && (
            <div className="mt-3 rounded-xl bg-amber-50 px-3.5 py-2 text-xs font-medium text-amber-800">
              ⚠️ 检测到隔壁抖音标签页尚未登录账号，请切过去用你的<strong>原有老抖音号</strong>扫一次码（下次自动免登）。
            </div>
          )}
        </div>
      )}

      {/* 2. 开播阶段与人设一键选择 */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        {(["cold_start", "traffic_convert"] as LiveStage[]).map((key) => {
          const item = STAGE_CONFIGS[key]
          const active = stage === key
          return (
            <button
              key={key}
              type="button"
              onClick={() => setStage(key)}
              className={cn(
                "rounded-2xl border p-4 text-left transition-all",
                active
                  ? "border-orange-500 bg-orange-50/50 ring-1 ring-orange-500"
                  : "border-slate-200 bg-white hover:border-slate-300",
              )}
            >
              <div className="text-sm font-bold text-slate-900">{item.label}</div>
              <div className="mt-1 text-xs leading-relaxed text-slate-600">{item.summary}</div>
            </button>
          )
        })}

        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <label className="block text-xs font-semibold text-slate-500" htmlFor="livebot-persona">
            助播说话人设
          </label>
          <select
            id="livebot-persona"
            value={persona}
            onChange={(e) => setPersona(e.target.value as LivePersona)}
            className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-medium text-slate-900"
          >
            {Object.values(PERSONAS).map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
          <p className="mt-1.5 flex items-center gap-1 text-xs text-emerald-700">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            已内置抖音教育直播六大违禁词盾牌
          </p>
        </div>
      </div>

      {/* 2.5 专业场控快捷开关与可展开设置面板 */}
      <LivebotSettingsPanel
        stage={stage}
        welcomeEnabled={effectiveWelcomeEnabled}
        settings={controlSettings}
        blacklistText={blacklistText}
        onToggleWelcome={(enabled) => setWelcomeOverride(enabled)}
        onChangeSettings={handlePatchSettings}
        onChangeBlacklist={setBlacklistText}
        onResetDefaults={handleResetSettings}
      />

      {/* 3. 左右双栏工作台 */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* 左栏（7/12）：实时直播间动态与插话 */}
        <section className="flex min-h-[540px] flex-col rounded-2xl border border-slate-200 bg-white lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
            <span className="text-sm font-bold text-slate-900">
              实时助播动态 {bridge.streamerName ? `· ${bridge.streamerName}` : ""}
            </span>
            <span className="text-xs text-slate-400">
              {previewOnly
                ? "当前为预演模式，先看 2 条回复效果满意后可切右上角『正式自动发言』"
                : "正式自动发言运行中"}
            </span>
          </div>

          <div className="max-h-[380px] flex-1 space-y-1.5 overflow-y-auto p-4 font-mono text-xs">
            {feeds.length === 0 ? (
              <p className="py-16 text-center font-sans text-sm text-slate-400">
                点击上方「一键打开直播间并开始助播」后，观众提问与自动回复将实时滚动显示在这里
              </p>
            ) : (
              feeds.map((f) => (
                <div
                  key={f.id}
                  className={cn(
                    "rounded-lg px-2.5 py-1.5",
                    f.kind === "sent" && "bg-emerald-50 text-emerald-900",
                    f.kind === "preview" && "bg-blue-50 text-blue-900",
                    f.kind === "warn" && "bg-amber-50 text-amber-900",
                    f.kind === "event" && "text-slate-600",
                  )}
                >
                  <span className="mr-2 text-slate-400">
                    [{new Date(f.ts).toLocaleTimeString()}]
                  </span>
                  {f.text}
                </div>
              ))
            )}
          </div>

          <div className="space-y-2.5 border-t border-slate-100 p-3">
            <div className="flex flex-wrap gap-2">
              <input
                type="text"
                value={manualText}
                onChange={(e) => setManualText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.nativeEvent.isComposing) handleManualSend()
                }}
                placeholder="手动用助播号插一句话（自动过违禁词安全盾）..."
                className="min-w-[200px] flex-1 rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-orange-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={handleManualSend}
                disabled={!bridge.roomTabOpen || !manualText.trim()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-40"
              >
                <Send className="h-3.5 w-3.5" aria-hidden="true" />
                发送
              </button>
              <button
                type="button"
                onClick={handleWarmupSend}
                disabled={!previewOnly && !bridge.roomTabOpen}
                className="inline-flex items-center gap-1.5 rounded-xl border border-orange-200 bg-orange-50 px-3.5 py-2 text-xs font-semibold text-orange-700 hover:bg-orange-100 disabled:opacity-40"
              >
                <MessageSquarePlus className="h-3.5 w-3.5" aria-hidden="true" />
                立即发一条暖场短句
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-medium text-slate-400">快捷抛梗/引群：</span>
              {QUICK_MANUAL_CHIPS[stage].map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => handleQuickChipSend(chip)}
                  className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700 transition-colors hover:border-orange-300 hover:bg-orange-50 hover:text-orange-800"
                >
                  {chip}
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* 右栏（5/12）：🎯 高意向潜客雷达 */}
        <section className="flex min-h-[540px] flex-col rounded-2xl border border-orange-200/80 bg-white lg:col-span-5">
          <div className="flex items-center justify-between border-b border-orange-100 bg-orange-50/40 px-4 py-3">
            <div className="flex items-center gap-1.5">
              <Sparkles className="h-4 w-4 text-orange-600" aria-hidden="true" />
              <span className="text-sm font-bold text-slate-900">
                高意向潜客雷达（{rankedLeads.length}）
              </span>
            </div>
            {sessionOptions.length > 1 && (
              <select
                aria-label="切换历史直播场次"
                value={displayedRadar.id}
                onChange={(e) => {
                  const nextId = e.target.value
                  setViewingSessionId(nextId === activeRadar.id ? null : nextId)
                }}
                className="rounded-lg border border-orange-200 bg-white px-2 py-1 text-xs text-slate-700"
              >
                {sessionOptions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.id === activeRadar.id
                      ? "当前场次"
                      : `${new Date(s.startedAt).toLocaleDateString()} (${Object.keys(s.viewers).length}人)`}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="max-h-[410px] flex-1 space-y-2.5 overflow-y-auto p-3.5">
            {rankedLeads.length === 0 ? (
              <div className="py-16 text-center text-sm text-slate-400">
                系统正在自动捕捉问过<strong>「软件/键盘连接/变现合作/年级/费用」</strong>或
                <strong>停留超 3 分钟</strong>的观众，下播后直接点复制私信去跟进成交！
              </div>
            ) : (
              rankedLeads.map((lead) => (
                <div
                  key={lead.user}
                  className={cn(
                    "rounded-xl border p-3 transition-opacity",
                    lead.followedUp
                      ? "border-slate-200 bg-slate-50 opacity-60"
                      : lead.tier === "A"
                        ? "border-rose-200 bg-rose-50/30"
                        : "border-amber-200 bg-amber-50/30",
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="text-sm font-bold text-slate-900">
                        {lead.tier === "A" ? "🔥 " : "⭐ "}
                        {lead.user}
                      </span>
                      <div className="mt-1 flex flex-wrap gap-1">
                        {lead.tags.map((t) => (
                          <span
                            key={t}
                            className="rounded-md bg-white px-1.5 py-0.5 text-[11px] font-medium text-slate-700 ring-1 ring-slate-200"
                          >
                            {t}
                          </span>
                        ))}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleCopyLeadDm(lead)}
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-orange-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-orange-700"
                    >
                      {lead.followedUp ? (
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      {lead.followedUp ? "已复制" : "复制破冰私信"}
                    </button>
                  </div>
                  {lead.sampleQuotes.length > 0 && (
                    <p className="mt-2 truncate text-xs text-slate-600">
                      原话：「{lead.sampleQuotes.join(" / ")}」
                    </p>
                  )}
                </div>
              ))
            )}
          </div>

          <div className="border-t border-orange-100 p-3">
            <button
              type="button"
              onClick={() => void handleCopySummary()}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 py-2.5 text-sm font-semibold text-white hover:bg-slate-800"
            >
              <Copy className="h-4 w-4" aria-hidden="true" />
              下播一键复制今日复盘与跟进清单
            </button>
          </div>
        </section>
      </div>

      {/* 4. 助播使用手册与防封红线 */}
      <LivebotManualCard />
    </div>
  )
}
