import { COLD_START_EXTRA_BANNED, cleanViewerName, sanitizeLiveReply } from "./safety"
import {
  CAROUSEL_POOLS,
  DEFAULT_GIFT_TEMPLATES,
  DEFAULT_LIKE_TEMPLATES,
  KEYWORD_GROUPS,
  STAGE_CONFIGS,
  WELCOME_PRESETS,
  type CarouselOrderMode,
  type CustomKeywordRule,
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
  welcomeCooldownSec?: number
  welcomeTemplates?: string[]
  giftOverride?: boolean
  giftTemplates?: string[]
  likeOverride?: boolean
  likeTemplates?: string[]
  keywordEnabled?: boolean
  customKeywordRules?: CustomKeywordRule[]
  aiEnabled?: boolean
  carouselEnabled?: boolean
  carouselIntervalSec?: number
  carouselLines?: string[]
  carouselMode?: CarouselOrderMode
  pauseCarouselWhenActive?: boolean
  maxPerMinute?: number
  globalMinIntervalSec?: number
  now?: () => number
  rng?: () => number
}

function renderTemplate(template: string, vars: { name?: string; gift?: string }): string {
  return template
    .replace(/\{昵称\}|\{name\}/gi, vars.name ?? "家人")
    .replace(/\{礼物\}|\{gift\}/gi, vars.gift ?? "小礼物")
    .trim()
}

export class LivebotEngine {
  private opts: {
    stage: LiveStage
    persona: LivePersona
    previewOnly: boolean
    blacklistUsers: string[]
    extraBannedWords: string[]
    welcomeOverride?: boolean
    welcomeCooldownSec?: number
    welcomeTemplates?: string[]
    giftOverride?: boolean
    giftTemplates?: string[]
    likeOverride?: boolean
    likeTemplates?: string[]
    keywordEnabled: boolean
    customKeywordRules: CustomKeywordRule[]
    aiEnabled: boolean
    carouselEnabled: boolean
    carouselIntervalSec?: number
    carouselLines?: string[]
    carouselMode: CarouselOrderMode
    pauseCarouselWhenActive: boolean
    maxPerMinute?: number
    globalMinIntervalSec?: number
    now: () => number
    rng: () => number
  }
  private seenFingerprints = new Map<string, number>()
  private recentSentTexts = new Map<string, number>()
  private lastGlobalAt: number | null = null
  private lastAiDelegatedAt: number | null = null
  private lastViewerChatAt: number | null = null
  private minuteWindowStart: number | null = null
  private minuteCount = 0
  private lastByKey = new Map<string, number>()
  private lastPickedByBucket = new Map<string, string>()
  private carouselCursor = 0

  constructor(options: EngineOptions) {
    this.opts = {
      stage: options.stage,
      persona: options.persona,
      previewOnly: options.previewOnly,
      blacklistUsers: options.blacklistUsers ?? [],
      extraBannedWords: options.extraBannedWords ?? [],
      welcomeOverride: options.welcomeOverride,
      welcomeCooldownSec: options.welcomeCooldownSec,
      welcomeTemplates: options.welcomeTemplates,
      giftOverride: options.giftOverride,
      giftTemplates: options.giftTemplates,
      likeOverride: options.likeOverride,
      likeTemplates: options.likeTemplates,
      keywordEnabled: options.keywordEnabled ?? true,
      customKeywordRules: options.customKeywordRules ?? [],
      aiEnabled: options.aiEnabled ?? true,
      carouselEnabled: options.carouselEnabled ?? true,
      carouselIntervalSec: options.carouselIntervalSec,
      carouselLines: options.carouselLines,
      carouselMode: options.carouselMode ?? "sequential",
      pauseCarouselWhenActive: options.pauseCarouselWhenActive ?? true,
      maxPerMinute: options.maxPerMinute,
      globalMinIntervalSec: options.globalMinIntervalSec,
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
    if ("welcomeCooldownSec" in patch) this.opts.welcomeCooldownSec = patch.welcomeCooldownSec
    if ("welcomeTemplates" in patch) this.opts.welcomeTemplates = patch.welcomeTemplates
    if ("giftOverride" in patch) this.opts.giftOverride = patch.giftOverride
    if ("giftTemplates" in patch) this.opts.giftTemplates = patch.giftTemplates
    if ("likeOverride" in patch) this.opts.likeOverride = patch.likeOverride
    if ("likeTemplates" in patch) this.opts.likeTemplates = patch.likeTemplates
    if (patch.keywordEnabled !== undefined) this.opts.keywordEnabled = patch.keywordEnabled
    if (patch.customKeywordRules !== undefined) this.opts.customKeywordRules = patch.customKeywordRules
    if (patch.aiEnabled !== undefined) this.opts.aiEnabled = patch.aiEnabled
    if (patch.carouselEnabled !== undefined) this.opts.carouselEnabled = patch.carouselEnabled
    if ("carouselIntervalSec" in patch) this.opts.carouselIntervalSec = patch.carouselIntervalSec
    if ("carouselLines" in patch) this.opts.carouselLines = patch.carouselLines
    if (patch.carouselMode !== undefined) this.opts.carouselMode = patch.carouselMode
    if (patch.pauseCarouselWhenActive !== undefined) {
      this.opts.pauseCarouselWhenActive = patch.pauseCarouselWhenActive
    }
    if ("maxPerMinute" in patch) this.opts.maxPerMinute = patch.maxPerMinute
    if ("globalMinIntervalSec" in patch) this.opts.globalMinIntervalSec = patch.globalMinIntervalSec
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

  private effectiveMaxPerMinute(): number {
    const cfg = STAGE_CONFIGS[this.opts.stage]
    if (typeof this.opts.maxPerMinute === "number" && Number.isFinite(this.opts.maxPerMinute)) {
      return Math.min(12, Math.max(1, Math.round(this.opts.maxPerMinute)))
    }
    return cfg.maxPerMinute
  }

  private effectiveGlobalMinIntervalMs(): number {
    const cfg = STAGE_CONFIGS[this.opts.stage]
    if (
      typeof this.opts.globalMinIntervalSec === "number" &&
      Number.isFinite(this.opts.globalMinIntervalSec)
    ) {
      return Math.min(60, Math.max(4, Math.round(this.opts.globalMinIntervalSec))) * 1000
    }
    return cfg.globalMinIntervalMs
  }

  private effectiveCarouselIntervalMs(): number {
    const cfg = STAGE_CONFIGS[this.opts.stage]
    if (
      typeof this.opts.carouselIntervalSec === "number" &&
      Number.isFinite(this.opts.carouselIntervalSec)
    ) {
      return Math.min(600, Math.max(15, Math.round(this.opts.carouselIntervalSec))) * 1000
    }
    return cfg.carouselIntervalMs
  }

  private canPassRateGate(key: string, cooldownMs: number, now: number): { ok: boolean; reason?: string } {
    if (this.minuteWindowStart === null || now - this.minuteWindowStart >= 60_000) {
      this.minuteWindowStart = now
      this.minuteCount = 0
    }
    if (this.minuteCount >= this.effectiveMaxPerMinute()) return { ok: false, reason: "minute_cap" }
    if (this.lastGlobalAt !== null && now - this.lastGlobalAt < this.effectiveGlobalMinIntervalMs()) {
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

  /**
   * 防连重多样化抽样：同一分类候选池多于 1 条时，自动避开上一次刚抽中的句子，杜绝复读机感。
   */
  private pickDistinct(bucket: string, arr: string[]): string {
    if (arr.length <= 1) {
      const single = arr[0] ?? ""
      if (single) this.lastPickedByBucket.set(bucket, single)
      return single
    }
    const last = this.lastPickedByBucket.get(bucket)
    const filtered = last !== undefined ? arr.filter((item) => item !== last) : arr
    const candidates = filtered.length > 0 ? filtered : arr
    const chosen = this.pick(candidates)
    this.lastPickedByBucket.set(bucket, chosen)
    return chosen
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

  nextCarouselDecision(opts?: { force?: boolean }): DecisionResult {
    const now = this.opts.now()
    if (!opts?.force && !this.opts.carouselEnabled) {
      return { action: "skip", reason: "carousel_disabled" }
    }
    if (
      !opts?.force &&
      this.opts.pauseCarouselWhenActive &&
      ((this.lastGlobalAt !== null && now - this.lastGlobalAt < 45_000) ||
        (this.lastViewerChatAt !== null && now - this.lastViewerChatAt < 30_000))
    ) {
      return { action: "skip", reason: "room_active" }
    }
    const intervalMs = this.effectiveCarouselIntervalMs()
    if (!opts?.force) {
      const gate = this.canPassRateGate("carousel", intervalMs, now)
      if (!gate.ok) return { action: "skip", reason: gate.reason ?? "cooldown" }
    }
    const customPool = (this.opts.carouselLines ?? []).filter((s) => s.trim().length > 0)
    const pool = customPool.length > 0 ? customPool : CAROUSEL_POOLS[this.opts.stage]
    if (!pool.length) return { action: "skip", reason: "empty_carousel" }
    const line =
      this.opts.carouselMode === "random"
        ? this.pickDistinct("carousel", pool)
        : pool[this.carouselCursor % pool.length]!
    this.carouselCursor += 1
    return this.finalizeReply(
      line,
      opts?.force ? "manual" : "carousel",
      opts?.force ? undefined : "carousel",
      intervalMs,
    )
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
      this.lastViewerChatAt = now

      if (this.opts.keywordEnabled) {
        const lowerContent = content.toLowerCase()
        for (let i = 0; i < this.opts.customKeywordRules.length; i++) {
          const rule = this.opts.customKeywordRules[i]!
          if (rule.keywords.some((kw) => lowerContent.includes(kw.toLowerCase()))) {
            const key = `custom_kw:${i}`
            const gate = this.canPassRateGate(key, 12_000, now)
            if (!gate.ok) return { action: "skip", reason: gate.reason ?? "cooldown" }
            const rendered = renderTemplate(rule.reply, { name })
            return this.finalizeReply(`@${name} ${rendered}`, key, key, 12_000)
          }
        }

        for (const group of KEYWORD_GROUPS) {
          if (group.pattern.test(content)) {
            const gate = this.canPassRateGate(`kw:${group.id}`, 12_000, now)
            if (!gate.ok) return { action: "skip", reason: gate.reason ?? "cooldown" }
            const pool = this.opts.stage === "cold_start" ? group.coldStartReplies : group.convertReplies
            const picked = this.pickDistinct(`kw:${this.opts.stage}:${group.id}`, pool)
            return this.finalizeReply(`@${name} ${picked}`, `keyword:${group.id}`, `kw:${group.id}`, 12_000)
          }
        }
      }

      if (!this.opts.aiEnabled) {
        return { action: "skip", reason: "ai_disabled" }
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
      const enabled = this.opts.giftOverride ?? cfg.giftEnabled
      if (!enabled) return { action: "skip", reason: "gift_disabled" }
      const gate = this.canPassRateGate("gift", cfg.giftCooldownMs, now)
      if (!gate.ok) return { action: "skip", reason: gate.reason ?? "cooldown" }
      const giftName = ev.gift?.name || "小礼物"
      const pool =
        this.opts.giftTemplates && this.opts.giftTemplates.length > 0
          ? this.opts.giftTemplates
          : DEFAULT_GIFT_TEMPLATES
      return this.finalizeReply(
        renderTemplate(this.pickDistinct("gift", pool), { name, gift: giftName }),
        "gift",
        "gift",
        cfg.giftCooldownMs,
      )
    }

    if (ev.type === "enter") {
      const enabled = this.opts.welcomeOverride ?? cfg.welcomeEnabled
      if (!enabled) return { action: "skip", reason: "welcome_disabled" }
      const cooldownMs =
        typeof this.opts.welcomeCooldownSec === "number" && Number.isFinite(this.opts.welcomeCooldownSec)
          ? Math.min(300, Math.max(10, Math.round(this.opts.welcomeCooldownSec))) * 1000
          : cfg.welcomeCooldownMs
      const gate = this.canPassRateGate("welcome", cooldownMs, now)
      if (!gate.ok) return { action: "skip", reason: gate.reason ?? "cooldown" }
      const pool =
        this.opts.welcomeTemplates && this.opts.welcomeTemplates.length > 0
          ? this.opts.welcomeTemplates
          : WELCOME_PRESETS.minimal.lines
      return this.finalizeReply(
        renderTemplate(this.pickDistinct("welcome", pool), { name }),
        "welcome",
        "welcome",
        cooldownMs,
      )
    }

    if (ev.type === "like") {
      const enabled = this.opts.likeOverride ?? cfg.likeEnabled
      if (!enabled) return { action: "skip", reason: "like_disabled" }
      const gate = this.canPassRateGate("like", cfg.likeCooldownMs, now)
      if (!gate.ok) return { action: "skip", reason: gate.reason ?? "cooldown" }
      const pool =
        this.opts.likeTemplates && this.opts.likeTemplates.length > 0
          ? this.opts.likeTemplates
          : DEFAULT_LIKE_TEMPLATES
      return this.finalizeReply(
        renderTemplate(this.pickDistinct("like", pool), { name }),
        "like",
        "like",
        cfg.likeCooldownMs,
      )
    }

    return { action: "skip", reason: "unhandled" }
  }
}
