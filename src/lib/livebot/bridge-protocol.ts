import type { IncomingLiveEvent } from "./engine"
import {
  DEFAULT_GIFT_TEMPLATES,
  DEFAULT_LIKE_TEMPLATES,
  WARMUP_PRESETS,
  WELCOME_PRESETS,
  type CarouselOrderMode,
  type LivePersona,
  type LiveStage,
  type WarmupPresetId,
  type WelcomePresetId,
} from "./presets"
import type { RadarSession } from "./lead-radar"

export const WEB_SOURCE = "MIAOXUESHE_LIVEBOT_WEB" as const
export const EXT_SOURCE = "MIAOXUESHE_LIVEBOT_EXT" as const
export const LATEST_BRIDGE_VERSION = "1.3.1"
export const EXTENSION_DOWNLOAD_PATH = "/downloads/miaoxueshe-livebot-bridge.zip"

export interface RoomBridgeStatus {
  extensionReady: boolean
  version?: string
  roomTabOpen: boolean
  roomId: string
  loginState: "logged_in" | "guest" | "unknown"
  streamerName: string
  canSend: boolean
  chatListFound: boolean
}

export interface LivebotControlSettings {
  welcomePreset: WelcomePresetId
  welcomeCustomText: string
  welcomeCooldownSec: number
  warmupEnabled: boolean
  warmupIntervalSec: number
  warmupPreset: WarmupPresetId
  warmupCustomText: string
  warmupMode: CarouselOrderMode
  pauseWarmupWhenActive: boolean
  aiEnabled: boolean
  keywordEnabled: boolean
  customKeywordsText: string
  giftEnabled: boolean
  giftCustomText: string
  likeEnabled: boolean
  likeCustomText: string
  maxPerMinute: number
  globalMinIntervalSec: number
}

export const DEFAULT_CONTROL_SETTINGS: LivebotControlSettings = {
  welcomePreset: "minimal",
  welcomeCustomText: WELCOME_PRESETS.minimal.lines.join("\n"),
  welcomeCooldownSec: 60,
  warmupEnabled: true,
  warmupIntervalSec: 90,
  warmupPreset: "real_short",
  warmupCustomText: WARMUP_PRESETS.real_short.lines.join("\n"),
  warmupMode: "random",
  pauseWarmupWhenActive: true,
  aiEnabled: true,
  keywordEnabled: true,
  customKeywordsText: "",
  giftEnabled: true,
  giftCustomText: DEFAULT_GIFT_TEMPLATES.join("\n"),
  likeEnabled: false,
  likeCustomText: DEFAULT_LIKE_TEMPLATES.join("\n"),
  maxPerMinute: 4,
  globalMinIntervalSec: 10,
}

export interface StoredLivebotPrefs {
  lastRoomInput: string
  stage: LiveStage
  persona: LivePersona
  hasConfirmedFormalSend: boolean
  blacklistUsers?: string[]
  welcomeOverride?: boolean
  settings?: LivebotControlSettings
}

const PREFS_KEY = "typenow_livebot_prefs_v1"
const SESSIONS_KEY = "typenow_livebot_sessions_v1"
const VALID_PERSONAS = new Set<LivePersona>(["mom", "teacher", "buddy", "story", "leader"])
const VALID_WELCOME_PRESETS = new Set<WelcomePresetId>(["minimal", "friendly", "curious", "custom"])
const VALID_WARMUP_PRESETS = new Set<WarmupPresetId>(["real_short", "cold_question", "convert_guide", "custom"])

function clampInt(raw: unknown, fallback: number, min: number, max: number): number {
  const n = typeof raw === "number" ? raw : Number(raw)
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, Math.round(n)))
}

function sanitizeControlSettings(raw: unknown): LivebotControlSettings | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined
  const o = raw as Record<string, unknown>
  const d = DEFAULT_CONTROL_SETTINGS
  const welcomePreset: WelcomePresetId = VALID_WELCOME_PRESETS.has(o.welcomePreset as WelcomePresetId)
    ? (o.welcomePreset as WelcomePresetId)
    : d.welcomePreset
  const warmupPreset: WarmupPresetId = VALID_WARMUP_PRESETS.has(o.warmupPreset as WarmupPresetId)
    ? (o.warmupPreset as WarmupPresetId)
    : d.warmupPreset

  // 非 custom 预设始终同步代码库最新预设列表，确保老用户刷新后自动获得最新多样化默认话术
  const welcomeCustomText =
    welcomePreset === "custom"
      ? typeof o.welcomeCustomText === "string"
        ? o.welcomeCustomText.slice(0, 1200)
        : d.welcomeCustomText
      : WELCOME_PRESETS[welcomePreset].lines.join("\n")

  const warmupCustomText =
    warmupPreset === "custom"
      ? typeof o.warmupCustomText === "string"
        ? o.warmupCustomText.slice(0, 2000)
        : d.warmupCustomText
      : WARMUP_PRESETS[warmupPreset].lines.join("\n")

  return {
    welcomePreset,
    welcomeCustomText,
    welcomeCooldownSec: clampInt(o.welcomeCooldownSec, d.welcomeCooldownSec, 10, 300),
    warmupEnabled: typeof o.warmupEnabled === "boolean" ? o.warmupEnabled : d.warmupEnabled,
    warmupIntervalSec: clampInt(o.warmupIntervalSec, d.warmupIntervalSec, 15, 600),
    warmupPreset,
    warmupCustomText,
    warmupMode: o.warmupMode === "sequential" ? "sequential" : "random",
    pauseWarmupWhenActive:
      typeof o.pauseWarmupWhenActive === "boolean" ? o.pauseWarmupWhenActive : d.pauseWarmupWhenActive,
    aiEnabled: typeof o.aiEnabled === "boolean" ? o.aiEnabled : d.aiEnabled,
    keywordEnabled: typeof o.keywordEnabled === "boolean" ? o.keywordEnabled : d.keywordEnabled,
    customKeywordsText:
      typeof o.customKeywordsText === "string" ? o.customKeywordsText.slice(0, 2000) : d.customKeywordsText,
    giftEnabled: typeof o.giftEnabled === "boolean" ? o.giftEnabled : d.giftEnabled,
    giftCustomText:
      typeof o.giftCustomText === "string" ? o.giftCustomText.slice(0, 800) : d.giftCustomText,
    likeEnabled: typeof o.likeEnabled === "boolean" ? o.likeEnabled : d.likeEnabled,
    likeCustomText:
      typeof o.likeCustomText === "string" ? o.likeCustomText.slice(0, 800) : d.likeCustomText,
    maxPerMinute: clampInt(o.maxPerMinute, d.maxPerMinute, 1, 12),
    globalMinIntervalSec: clampInt(o.globalMinIntervalSec, d.globalMinIntervalSec, 4, 60),
  }
}

function defaultPrefs(): StoredLivebotPrefs {
  return {
    lastRoomInput: "",
    stage: "cold_start",
    persona: "mom",
    hasConfirmedFormalSend: false,
  }
}

function sanitizeBlacklistUsers(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const seen = new Set<string>()
  const result: string[] = []
  for (const item of raw) {
    if (typeof item !== "string") continue
    const clean = item.trim().slice(0, 40)
    if (!clean || seen.has(clean)) continue
    seen.add(clean)
    result.push(clean)
    if (result.length >= 100) break
  }
  return result
}

function isValidRadarSession(item: unknown): item is RadarSession {
  if (!item || typeof item !== "object" || Array.isArray(item)) return false
  const candidate = item as Partial<RadarSession>
  return (
    typeof candidate.id === "string" &&
    candidate.id.length > 0 &&
    typeof candidate.roomId === "string" &&
    typeof candidate.startedAt === "number" &&
    Number.isFinite(candidate.startedAt) &&
    typeof candidate.totalEvents === "number" &&
    candidate.viewers !== null &&
    typeof candidate.viewers === "object" &&
    !Array.isArray(candidate.viewers)
  )
}

export function loadLivebotPrefs(): StoredLivebotPrefs {
  if (typeof window === "undefined") {
    return defaultPrefs()
  }
  try {
    const raw = window.localStorage.getItem(PREFS_KEY)
    if (!raw) return defaultPrefs()
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return defaultPrefs()
    }
    const obj = parsed as Record<string, unknown>
    const persona = VALID_PERSONAS.has(obj.persona as LivePersona)
      ? (obj.persona as LivePersona)
      : "mom"
    const blacklistUsers = sanitizeBlacklistUsers(obj.blacklistUsers)
    const prefs: StoredLivebotPrefs = {
      lastRoomInput: typeof obj.lastRoomInput === "string" ? obj.lastRoomInput.slice(0, 200) : "",
      stage: obj.stage === "traffic_convert" ? "traffic_convert" : "cold_start",
      persona,
      hasConfirmedFormalSend: !!obj.hasConfirmedFormalSend,
    }
    if (blacklistUsers !== undefined) {
      prefs.blacklistUsers = blacklistUsers
    }
    if (typeof obj.welcomeOverride === "boolean") {
      prefs.welcomeOverride = obj.welcomeOverride
    }
    const settings = sanitizeControlSettings(obj.settings)
    if (settings !== undefined) {
      prefs.settings = settings
    }
    return prefs
  } catch {
    return defaultPrefs()
  }
}

export function saveLivebotPrefs(prefs: StoredLivebotPrefs): void {
  if (typeof window === "undefined") return
  try {
    window.localStorage.setItem(PREFS_KEY, JSON.stringify(prefs))
  } catch {
    // 隐私模式配额满时忽略，不阻断助播运行
  }
}

export function loadRadarHistory(): RadarSession[] {
  if (typeof window === "undefined") return []
  try {
    const raw = window.localStorage.getItem(SESSIONS_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter(isValidRadarSession).slice(0, 7)
  } catch {
    return []
  }
}

export function saveRadarSessionToHistory(current: RadarSession): RadarSession[] {
  const existing = loadRadarHistory().filter((s) => s.id !== current.id)
  const next = [current, ...existing].slice(0, 7)
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(SESSIONS_KEY, JSON.stringify(next))
    } catch {
      // 忽略超额异常
    }
  }
  return next
}

export function postToExtension(
  type: "PING" | "OPEN_ROOM" | "SEND_CHAT",
  payload: Record<string, unknown> = {},
): string {
  const requestId = `req_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`
  if (typeof window !== "undefined") {
    window.postMessage({ source: WEB_SOURCE, type, requestId, payload }, window.location.origin)
  }
  return requestId
}

export interface BridgeCallbacks {
  onPongOrStatus: (status: Partial<RoomBridgeStatus> & { ok?: boolean; error?: string }) => void
  onLiveEvents: (roomId: string, events: IncomingLiveEvent[]) => void
  onSendResult: (requestId: string, result: { ok: boolean; error?: string }) => void
}

export function subscribeExtensionMessages(cb: BridgeCallbacks): () => void {
  if (typeof window === "undefined") return () => {}
  const handler = (event: MessageEvent) => {
    if (event.source !== window || event.origin !== window.location.origin) return
    const data = event.data as Record<string, unknown> | null | undefined
    if (!data || typeof data !== "object" || data.source !== EXT_SOURCE) return

    const rawPayload =
      data.payload && typeof data.payload === "object" && !Array.isArray(data.payload)
        ? (data.payload as Record<string, unknown>)
        : {}

    if (data.type === "PONG" || data.type === "ROOM_STATUS") {
      cb.onPongOrStatus(
        rawPayload as Partial<RoomBridgeStatus> & { ok?: boolean; error?: string },
      )
    } else if (data.type === "LIVE_EVENTS") {
      const roomId = typeof rawPayload.roomId === "string" ? rawPayload.roomId : ""
      const events = Array.isArray(rawPayload.events)
        ? (rawPayload.events as IncomingLiveEvent[])
        : []
      cb.onLiveEvents(roomId, events)
    } else if (data.type === "SEND_RESULT") {
      const requestId = typeof data.requestId === "string" ? data.requestId : ""
      cb.onSendResult(requestId, {
        ok: !!rawPayload.ok,
        error: typeof rawPayload.error === "string" ? rawPayload.error : undefined,
      })
    }
  }
  window.addEventListener("message", handler)
  return () => window.removeEventListener("message", handler)
}

export interface WakeLockSentinelLike {
  release: () => Promise<void>
  addEventListener?: (type: string, listener: () => void) => void
}

export interface WakeLockNavigatorLike {
  wakeLock?: {
    request: (type: "screen") => Promise<WakeLockSentinelLike>
  }
}

export interface WakeLockDocumentLike {
  visibilityState: DocumentVisibilityState
  addEventListener: (type: string, listener: () => void) => void
  removeEventListener: (type: string, listener: () => void) => void
}

/**
 * 为平板/备用手机/笔记本申请屏幕常亮锁（Wake Lock API），切回可见态自动续期，不支持时静默降级。
 */
export function acquireScreenWakeLock(
  onStatusChange?: (active: boolean) => void,
  nav: WakeLockNavigatorLike | undefined = typeof navigator !== "undefined"
    ? (navigator as unknown as WakeLockNavigatorLike)
    : undefined,
  doc: WakeLockDocumentLike | undefined = typeof document !== "undefined" ? document : undefined,
): () => void {
  if (!nav?.wakeLock || typeof nav.wakeLock.request !== "function" || !doc) {
    return () => {}
  }

  let disposed = false
  let currentSentinel: WakeLockSentinelLike | null = null

  const requestLock = async () => {
    if (disposed || currentSentinel || doc.visibilityState !== "visible" || !nav.wakeLock) return
    try {
      const sentinel = await nav.wakeLock.request("screen")
      if (disposed) {
        await sentinel.release().catch(() => {})
        return
      }
      currentSentinel = sentinel
      onStatusChange?.(true)
      sentinel.addEventListener?.("release", () => {
        if (currentSentinel === sentinel) {
          currentSentinel = null
          if (!disposed) onStatusChange?.(false)
        }
      })
    } catch {
      // 低电量模式或系统策略拒绝时静默降级
      if (!disposed) onStatusChange?.(false)
    }
  }

  const handleVisibilityChange = () => {
    if (!disposed && doc.visibilityState === "visible" && !currentSentinel) {
      void requestLock()
    }
  }

  void requestLock()
  doc.addEventListener("visibilitychange", handleVisibilityChange)

  return () => {
    disposed = true
    doc.removeEventListener("visibilitychange", handleVisibilityChange)
    const active = currentSentinel
    currentSentinel = null
    if (active) {
      void active.release().catch(() => {})
    }
    onStatusChange?.(false)
  }
}
