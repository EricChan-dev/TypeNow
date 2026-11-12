"use client"

/**
 * 【视频跟练】进度（本地）。
 *
 * ── 为什么是 localStorage，而不是落库 ─────────────────────────────────────
 *
 * 文本课的进度挂在 `practice_sessions`（单位是**句序下标**），视频课的进度
 * 单位是「这一集的哪一句」，而且要支持「同一集里跳着看」。把它塞进
 * `practice_sessions` 会让那边的恢复逻辑（`decideResume`）要额外判别两种语义，
 * 现有视频量只有两位数、用户也几乎都是单人单机在练，本地存更便宜。
 *
 * 结构照抄 typlingo 的 `typlingo_video_progress`（逆向确认过的形状）：
 *
 *   { "<courseId>": { lessonId, index, done: { "<sentenceId>": true }, updatedAt } }
 *
 *   · `index`   —— 上次停在**第几句**（`sentences` 数组下标，不是时间戳：
 *                  时间戳落在半句中间时恢复出来是残句，这是文本课踩过的坑）；
 *   · `done`    —— 这一集里已经**答对过**的句子 id，用来算「本集完成度」和
 *                  列表页的进度条；用对象而不是数组，是因为要按 id 判存在；
 *   · `lessonId` —— 上次练的是哪一集，列表页的「继续跟练」直接读它。
 *
 * 一个课可以有多集，但**只记最后练的那一集**：列表页的进度条是「按集数算
 * 已完成的集」，多集进度需要按集存一份 done，那是「学习记录」而不是「续看」，
 * 等视频课真有用户练到第二集再说（后一版会按 `lessonId` 分层）。
 *
 * ── 为什么要 external store 而不是 useState ──────────────────────────────
 *
 * 读它的人有两处且不在同一棵树里（列表页的卡片进度条、练习页的续看位置），
 * 而 localStorage 只在客户端可读、首帧必须与 SSR 一致。于是照
 * `src/lib/practice-settings.ts` 的办法做：模块级快照 + `useSyncExternalStore`，
 * 首帧给常量空对象，水合后再读真值。
 *
 * 快照必须是**同一个引用**直到真的写入 —— `useSyncExternalStore` 拿 `Object.is`
 * 比对，每次现造一个新对象会让 React 判定「一直变了」而无限重渲染。
 */

export interface VideoLessonProgress {
  /** 上次练到的集（lessonId） */
  lessonId: string
  /** 上次停在第几句（0 基下标） */
  index: number
  /** 本集已答对的句子：sentenceId → true */
  done: Record<string, true>
  /** 写入时间戳（ms），列表页「继续跟练」不排序，仅用于排错 */
  updatedAt: number
}

export type VideoProgressMap = Record<string, VideoLessonProgress>

export const VIDEO_PROGRESS_STORAGE_KEY = "tn_video_progress"

const EMPTY: VideoProgressMap = Object.freeze({}) as VideoProgressMap

let snapshot: VideoProgressMap = EMPTY
let loaded = false
const listeners = new Set<() => void>()

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

/** 运行期校验：本地存的东西随时可能是旧版本/手改过的，不能直接断言成目标类型。 */
function normalize(raw: unknown): VideoProgressMap {
  if (!isRecord(raw)) return EMPTY
  const out: VideoProgressMap = {}
  for (const [courseId, value] of Object.entries(raw)) {
    if (!isRecord(value)) continue
    const lessonId = typeof value.lessonId === "string" ? value.lessonId : ""
    if (!lessonId) continue
    const index = Number(value.index)
    const updatedAt = Number(value.updatedAt)
    const doneRaw = isRecord(value.done) ? value.done : {}
    const done: Record<string, true> = {}
    for (const [sid, flag] of Object.entries(doneRaw)) {
      if (flag) done[sid] = true
    }
    out[courseId] = {
      lessonId,
      index: Number.isFinite(index) && index >= 0 ? Math.floor(index) : 0,
      done,
      updatedAt: Number.isFinite(updatedAt) ? updatedAt : 0,
    }
  }
  return out
}

/** 客户端首读：只在第一次真正读盘，之后走快照。 */
export function loadVideoProgress(): VideoProgressMap {
  if (loaded) return snapshot
  loaded = true
  if (typeof window === "undefined") return snapshot
  try {
    const text = window.localStorage.getItem(VIDEO_PROGRESS_STORAGE_KEY)
    snapshot = text ? normalize(JSON.parse(text) as unknown) : EMPTY
  } catch {
    // 隐私模式 / 配额满 / 存量 JSON 损坏：一律当空，不让它把页面搞崩
    snapshot = EMPTY
  }
  return snapshot
}

export function getVideoProgressSnapshot(): VideoProgressMap {
  return loadVideoProgress()
}

/** SSR / 水合首帧的快照：必须是常量，否则会与服务端渲染结果不一致。 */
export function getVideoProgressServerSnapshot(): VideoProgressMap {
  return EMPTY
}

export function subscribeVideoProgress(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** 写盘 + 换快照 + 通知。所有写入口都必须走它，否则页面不会重渲染。 */
export function writeVideoProgress(next: VideoProgressMap): void {
  snapshot = next
  loaded = true
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(VIDEO_PROGRESS_STORAGE_KEY, JSON.stringify(next))
    } catch {
      // 配额满（视频课量大时不至于，但别的模块可能把 5MB 用光）：
      // 内存里的快照仍然生效，本次会话的进度不会丢，只是刷新后回到旧值
    }
  }
  for (const listener of listeners) listener()
}

/** 一门课的进度（没练过返回 null）。 */
export function readCourseProgress(
  map: VideoProgressMap,
  courseId: string,
): VideoLessonProgress | null {
  return map[courseId] ?? null
}

/**
 * 本集完成比例（0–1）。
 * `done` 里可能残留**别的集**的句子 id（换集练习时没清），所以不能直接
 * `Object.keys(done).length / total` —— 这里由调用方传当前集的句子 id 总数，
 * 并且只数属于当前集的（见 `countDoneInLesson`）。
 */
export function courseProgressRatio(lessonCount: number, doneLessons: number): number {
  if (lessonCount <= 0) return 0
  return Math.min(1, Math.max(0, doneLessons / lessonCount))
}

/** 只数属于当前集、且在这集句子清单里的已完成 id —— 换集后旧 id 不参与计算。 */
export function countDoneInLesson(
  progress: VideoLessonProgress | null,
  lessonId: string,
  sentenceIds: readonly string[],
): number {
  if (!progress || progress.lessonId !== lessonId) return 0
  let n = 0
  for (const id of sentenceIds) {
    if (progress.done[id]) n += 1
  }
  return n
}

/**
 * 记录「练到哪」+「答对了哪句」。
 *
 * 每次答对都写一次盘：`done` 是**唯一**的完成度依据，丢了就等于白练，
 * 而 localStorage 写入是同步的、几十字节，不值得为它做防抖。
 */
export function recordLessonProgress(params: {
  courseId: string
  lessonId: string
  index: number
  sentenceId?: string
}): void {
  const { courseId, lessonId, index, sentenceId } = params
  const prev = loadVideoProgress()
  const current = prev[courseId]
  // 换集时丢掉上一集的 done：它属于另一集，混在一起会让两集的完成度互相污染。
  const sameLesson = current?.lessonId === lessonId
  const done: Record<string, true> = sameLesson ? { ...current.done } : {}
  if (sentenceId) done[sentenceId] = true
  writeVideoProgress({
    ...prev,
    [courseId]: {
      lessonId,
      index: Number.isFinite(index) && index >= 0 ? Math.floor(index) : 0,
      done,
      updatedAt: Date.now(),
    },
  })
}

/** 列表页「继续跟练」：最近练过的那门课（没有就 null）。 */
export function lastPracticedCourseId(map: VideoProgressMap): string | null {
  let bestId: string | null = null
  let bestAt = -1
  for (const [courseId, p] of Object.entries(map)) {
    if (p.updatedAt > bestAt) {
      bestAt = p.updatedAt
      bestId = courseId
    }
  }
  return bestId
}
