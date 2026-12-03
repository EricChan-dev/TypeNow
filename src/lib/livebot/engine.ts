import { COLD_START_EXTRA_BANNED, cleanViewerName, sanitizeLiveReply } from "./safety"
import {
  CAROUSEL_POOLS,
  KEYWORD_GROUPS,
  STAGE_CONFIGS,
  type LivePersona,
  type LiveStage,
} from "./presets"

export interface IncomingLiveEvent {
  type: "enter" | "like" | "gift" | "chat" | "self" | "fatal"
  user: string
  text?: string
  gift?: { name: string; count: number }
  ts: number
}

export type DecisionResult =
  | { action: "send"; text: string; source: string; rewritten?: boolean }
  | { action: "preview"; text: string; source: string; rewritten?: boolean }
  | { action: "delegate_ai"; user: string; message: string }
  | { action: "blocked"; reason: string; hitWord?: string }
  | { action: "skip"; reason: string }

export interface EngineOptions {
  stage: LiveStage
  persona: LivePersona
  previewOnly: boolean
  blacklistUsers?: string[]
  extraBannedWords?: string[]
  welcomeOverride?: boolean
  now?: () => number
  rng?: () => number
}

const WELCOME_EMOJIS = ["👋", "😊", "🌟", "✨"]
const GIFT_EMOJIS = ["🎁", "💖", "🎉", "🌸"]

export class LivebotEngine {
  private opts: Required<Omit<EngineOptions, "welcomeOverride">> & { welcomeOverride?: boolean }
  private seenFingerprints = new Map<string, number>()
  private recentSentTexts = new Map<string, number>()
  private lastGlobalAt: number | null = null
  private lastAiDelegatedAt: number | null = null
  private minuteWindowStart: number | null = null
  private minuteCount = 0
  private lastByKey = new Map<string, number>()
  private carouselCursor = 0

  constructor(options: EngineOptions) {
    this.opts = {
      stage: options.stage,
      persona: options.persona,
      previewOnly: options.previewOnly,
      blacklistUsers: options.blacklistUsers ?? [],
      extraBannedWords: options.extraBannedWords ?? [],
      welcomeOverride: options.welcomeOverride,
      now: options.now ?? Date.now,
      rng: options.rng ?? Math.random,
    }
  }

  updateOptions(patch: Partial<EngineOptions>): void {
    if (patch.stage !== undefined) this.opts.stage = patch.stage
    if (patch.persona !== undefined) this.opts.persona = patch.persona
    if (patch.previewOnly !== undefined) this.opts.previewOnly = patch.previewOnly
    if (patch.blacklistUsers !== undefined) this.opts.blacklistUsers = patch.blacklistUsers
    if (patch.extraBannedWords !== undefined) this.opts.extraBannedWords = patch.extraBannedWords
    if ("welcomeOverride" in patch) this.opts.welcomeOverride = patch.welcomeOverride
    if (patch.now !== undefined) this.opts.now = patch.now
    if (patch.rng !== undefined) this.opts.rng = patch.rng
  }

  recordSentText(text: string, ts = this.opts.now()): void {
    const clean = text.trim()
    if (!clean) return
    this.recentSentTexts.set(clean, ts)
    for (const [k, t] of this.recentSentTexts) {
      if (ts - t > 15_000) this.recentSentTexts.delete(k)
    }
  }

  public isSelfEcho(text: string | undefined, now = this.opts.now()): boolean {
    const clean = String(text ?? "").trim()
    if (!clean) return false
    const sentAt = this.recentSentTexts.get(clean)
    return sentAt != null && now - sentAt <= 15_000
  }

  private checkDedupe(ev: IncomingLiveEvent, now: number): boolean {
    const giftPart = ev.gift ? `${ev.gift.name}x${ev.gift.count}` : ""
    const key = `${ev.type}|${ev.user}|${ev.text ?? ""}|${giftPart}`
    const prev = this.seenFingerprints.get(key)
    if (prev != null && now - prev < 5_000) return false
    this.seenFingerprints.set(key, now)
    if (this.seenFingerprints.size > 400) {
      const firstKey = this.seenFingerprints.keys().next().value
      if (firstKey) this.seenFingerprints.delete(firstKey)
    }
    return true
  }

  private canPassRateGate(key: string, cooldownMs: number, now: number): { ok: boolean; reason?: string } {
    const cfg = STAGE_CONFIGS[this.opts.stage]
    if (this.minuteWindowStart === null || now - this.minuteWindowStart >= 60_000) {
      this.minuteWindowStart = now
      this.minuteCount = 0
    }
    if (this.minuteCount >= cfg.maxPerMinute) return { ok: false, reason: "minute_cap" }
    if (this.lastGlobalAt !== null && now - this.lastGlobalAt < cfg.globalMinIntervalMs) {
      return { ok: false, reason: "global_interval" }
    }
    const prev = this.lastByKey.get(key)
    if (prev != null && now - prev < cooldownMs) return { ok: false, reason: "cooldown" }
    return { ok: true }
  }

  private commitRateGate(key: string, now: number): void {
    this.lastByKey.set(key, now)
    this.lastGlobalAt = now
    this.minuteCount += 1
  }

  private pick<T>(arr: T[]): T {
    return arr[Math.floor(this.opts.rng() * arr.length) % arr.length]!
  }

  finalizeReply(rawText: string, source: string, keyForGate?: string, cooldownMs?: number): DecisionResult {
    if (keyForGate === "ai_chat") {
      this.lastAiDelegatedAt = null
    }
    const extraBanned =
      this.opts.stage === "cold_start" && source === "ai"
        ? [...COLD_START_EXTRA_BANNED, ...this.opts.extraBannedWords]
        : this.opts.extraBannedWords
    const checked = sanitizeLiveReply(rawText, extraBanned)
    if (checked.blocked) {
      return { action: "blocked", reason: "banned_word", hitWord: checked.hitWord }
    }
    const now = this.opts.now()
    if (keyForGate) {
      const gate = this.canPassRateGate(
        keyForGate,
        cooldownMs ?? (keyForGate === "ai_chat" ? 15_000 : 0),
        now,
      )
      if (!gate.ok) {
        return { action: "skip", reason: gate.reason ?? "cooldown" }
      }
      this.commitRateGate(keyForGate, now)
    }
    if (this.opts.previewOnly) {
      return { action: "preview", text: checked.text, source, rewritten: checked.rewritten }
    }
    this.recordSentText(checked.text, now)
    return { action: "send", text: checked.text, source, rewritten: checked.rewritten }
  }

  nextCarouselDecision(): DecisionResult {
    const now = this.opts.now()
    const cfg = STAGE_CONFIGS[this.opts.stage]
    if (this.lastGlobalAt !== null && now - this.lastGlobalAt < 45_000) {
      return { action: "skip", reason: "room_active" }
    }
    const gate = this.canPassRateGate("carousel", cfg.carouselIntervalMs, now)
    if (!gate.ok) return { action: "skip", reason: gate.reason ?? "cooldown" }
    const pool = CAROUSEL_POOLS[this.opts.stage]
    const line = pool[this.carouselCursor % pool.length]!
    this.carouselCursor += 1
    return this.finalizeReply(line, "carousel", "carousel", cfg.carouselIntervalMs)
  }

  decide(ev: IncomingLiveEvent): DecisionResult {
    const now = this.opts.now()
    if (ev.type === "self") return { action: "skip", reason: "self" }
    if (ev.type === "fatal") return { action: "skip", reason: "fatal" }
    if (this.isSelfEcho(ev.text, now)) return { action: "skip", reason: "self_echo" }
    if (this.opts.blacklistUsers.includes(ev.user)) return { action: "skip", reason: "blacklist" }
    if (!this.checkDedupe(ev, now)) return { action: "skip", reason: "duplicate" }

    const cfg = STAGE_CONFIGS[this.opts.stage]
    const name = cleanViewerName(ev.user)

    if (ev.type === "chat") {
      const content = String(ev.text ?? "").trim()
      if (!content) return { action: "skip", reason: "empty_chat" }

      for (const group of KEYWORD_GROUPS) {
        if (group.pattern.test(content)) {
          const gate = this.canPassRateGate(`kw:${group.id}`, 12_000, now)
          if (!gate.ok) return { action: "skip", reason: gate.reason ?? "cooldown" }
          const pool = this.opts.stage === "cold_start" ? group.coldStartReplies : group.convertReplies
          return this.finalizeReply(`@${name} ${this.pick(pool)}`, `keyword:${group.id}`, `kw:${group.id}`, 12_000)
        }
      }

      const aiGate = this.canPassRateGate("ai_chat", 15_000, now)
      if (!aiGate.ok) return { action: "skip", reason: aiGate.reason ?? "cooldown" }
      if (this.lastAiDelegatedAt !== null && now - this.lastAiDelegatedAt < 8_000) {
        return { action: "skip", reason: "ai_inflight" }
      }
      this.lastAiDelegatedAt = now
      return { action: "delegate_ai", user: name, message: content }
    }

    if (ev.type === "gift") {
      if (!cfg.giftEnabled) return { action: "skip", reason: "gift_disabled" }
      const gate = this.canPassRateGate("gift", cfg.giftCooldownMs, now)
      if (!gate.ok) return { action: "skip", reason: gate.reason ?? "cooldown" }
      const giftName = ev.gift?.name || "小礼物"
      return this.finalizeReply(
        `感谢 ${name} 送出的${giftName}${this.pick(GIFT_EMOJIS)}`,
        "gift",
        "gift",
        cfg.giftCooldownMs,
      )
    }

    if (ev.type === "enter") {
      const enabled = this.opts.welcomeOverride ?? cfg.welcomeEnabled
      if (!enabled) return { action: "skip", reason: "welcome_disabled" }
      const gate = this.canPassRateGate("welcome", cfg.welcomeCooldownMs, now)
      if (!gate.ok) return { action: "skip", reason: gate.reason ?? "cooldown" }
      return this.finalizeReply(
        `欢迎 ${name}～一起用连词成句轻松练英语${this.pick(WELCOME_EMOJIS)}`,
        "welcome",
        "welcome",
        cfg.welcomeCooldownMs,
      )
    }

    if (ev.type === "like") {
      if (!cfg.likeEnabled) return { action: "skip", reason: "like_disabled" }
      const gate = this.canPassRateGate("like", cfg.likeCooldownMs, now)
      if (!gate.ok) return { action: "skip", reason: gate.reason ?? "cooldown" }
      return this.finalizeReply(`谢谢 ${name} 点赞支持❤️`, "like", "like", cfg.likeCooldownMs)
    }

    return { action: "skip", reason: "unhandled" }
  }
}
