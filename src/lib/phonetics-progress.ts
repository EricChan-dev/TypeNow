/**
 * 音标练习进度（本地）。
 *
 * 为什么先落 localStorage 而不是数据库：
 *   · 第一期音标模块是纯静态页面，没有 lesson_id，硬塞进 `practice_sessions`
 *     会产生 `(user_id, lesson_id, mode)` 唯一键的孤儿行，污染「上次练到哪」的恢复逻辑；
 *   · 练习能否做完，取决于「打开就能练」，多一次写库就多一个失败点；
 *   · 掌握度是派生值（正确率 × 遗忘衰减），真正要长期保存的只有「答过几题、对几题、什么时候」，
 *     这三样加起来不到 40 字节，本地够用。
 *
 * 后续接 `pronunciation_scores`（`sentence_id` 写 `ipa:<音标>`）时，
 * 只需在本模块的 `recordAnswer` 里加一次异步上报，读写接口不用改。
 */

export interface PhonemeProgress {
  /** 打开详情页的次数 */
  seen: number
  /** 做过的题数 */
  drills: number
  /** 答对题数 */
  correct: number
  /** 最近一次练习时间戳（ms） */
  lastAt: number
}

export type PhoneticsProgressMap = Record<string, PhonemeProgress>

const STORAGE_KEY = "typenow:phonetics:progress:v1"

/** 服务端与首次 hydration 用的空快照，必须是同一个对象引用 */
const EMPTY_SNAPSHOT: PhoneticsProgressMap = {}

function emptyOf(prev?: PhonemeProgress): PhonemeProgress {
  return prev ?? { seen: 0, drills: 0, correct: 0, lastAt: 0 }
}

function isBrowser() {
  return typeof window !== "undefined" && typeof window.localStorage !== "undefined"
}

function parseRaw(raw: string | null): PhoneticsProgressMap {
  if (!raw) return {}
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== "object") return {}
    return parsed as PhoneticsProgressMap
  } catch {
    // 本地存储被禁用或数据被改坏时，宁可从零开始，也不要让音标页白屏
    return {}
  }
}

const listeners = new Set<() => void>()

function emit() {
  for (const listener of listeners) listener()
}

/** 给 useSyncExternalStore 订阅用：进度变了通知 React 重新读快照 */
export function subscribeProgress(callback: () => void): () => void {
  listeners.add(callback)
  return () => {
    listeners.delete(callback)
  }
}

let snapshotRaw: string | null = null
let snapshot: PhoneticsProgressMap = EMPTY_SNAPSHOT

/**
 * 快照必须保持引用稳定 —— useSyncExternalStore 每次渲染都会比对引用，
 * 每次 new 一个对象会让它判定「一直在变」从而无限重渲染。
 * 所以按 localStorage 里的原始字符串缓存，只有内容真的变了才换新对象。
 */
export function getProgressSnapshot(): PhoneticsProgressMap {
  if (!isBrowser()) return EMPTY_SNAPSHOT
  let raw: string | null = null
  try {
    raw = window.localStorage.getItem(STORAGE_KEY)
  } catch {
    return EMPTY_SNAPSHOT
  }
  if (raw !== snapshotRaw) {
    snapshotRaw = raw
    snapshot = parseRaw(raw)
  }
  return snapshot
}

export function getServerProgressSnapshot(): PhoneticsProgressMap {
  return EMPTY_SNAPSHOT
}

export function loadProgress(): PhoneticsProgressMap {
  return getProgressSnapshot()
}

function save(map: PhoneticsProgressMap) {
  if (!isBrowser()) return
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(map))
  } catch {
    // 隐私模式下 setItem 会抛 QuotaExceededError，静默失败即可
  }
  emit()
}

/** 记一次「看过详情」。调用方负责先 load 再 save，避免并发覆盖。 */
export function recordView(map: PhoneticsProgressMap, ipa: string): PhoneticsProgressMap {
  const prev = emptyOf(map[ipa])
  const next = { ...map, [ipa]: { ...prev, seen: prev.seen + 1, lastAt: Date.now() } }
  save(next)
  return next
}

/** 记一次答题。 */
export function recordAnswer(
  map: PhoneticsProgressMap,
  ipa: string,
  correct: boolean
): PhoneticsProgressMap {
  const prev = emptyOf(map[ipa])
  const next = {
    ...map,
    [ipa]: {
      ...prev,
      drills: prev.drills + 1,
      correct: prev.correct + (correct ? 1 : 0),
      lastAt: Date.now(),
    },
  }
  save(next)
  return next
}

export function resetProgress(): PhoneticsProgressMap {
  if (isBrowser()) {
    try {
      window.localStorage.removeItem(STORAGE_KEY)
    } catch {
      // ignore
    }
  }
  save({})
  return {}
}

/**
 * 掌握度 0-100：正确率 × 遗忘衰减。
 * 衰减按 7 天半减（exp(-Δdays/7)），和 `docs/phonetics-completion-plan-2026-11.md` 的公式一致。
 */
export function masteryOf(p: PhonemeProgress | undefined, now = Date.now()): number {
  if (!p || p.drills === 0) return 0
  const accuracy = p.correct / p.drills
  const days = p.lastAt ? (now - p.lastAt) / 86_400_000 : 30
  const decay = Math.exp(-Math.max(0, days) / 7)
  return Math.round(accuracy * decay * 100)
}

export interface ProgressSummary {
  /** 练过的音标数 */
  touched: number
  /** 至少练过 3 题、且掌握度 ≥ 60 的音标数 */
  mastered: number
  /** 总题数 */
  drills: number
  /** 总正确率 0-100 */
  accuracy: number
  /** 按掌握度升序排列、且练过但没掌握的，建议优先复习 */
  weak: { ipa: string; mastery: number }[]
}

export function summarize(map: PhoneticsProgressMap, ipas: string[], now = Date.now()): ProgressSummary {
  let drills = 0
  let correct = 0
  let touched = 0
  let mastered = 0
  const weak: { ipa: string; mastery: number }[] = []

  for (const ipa of ipas) {
    const p = map[ipa]
    if (!p || (p.drills === 0 && p.seen === 0)) continue
    touched += 1
    drills += p.drills
    correct += p.correct
    const m = masteryOf(p, now)
    if (p.drills >= 3 && m >= 60) mastered += 1
    else if (p.drills > 0) weak.push({ ipa, mastery: m })
  }

  weak.sort((a, b) => a.mastery - b.mastery)

  return {
    touched,
    mastered,
    drills,
    accuracy: drills === 0 ? 0 : Math.round((correct / drills) * 100),
    weak: weak.slice(0, 6),
  }
}
