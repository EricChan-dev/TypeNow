"use client"

/**
 * 口语对练的偏好（选谁、怎么说）。
 *
 * 为什么是一个 13 行的外部 store，而不是在组件里 useState + useEffect 读 localStorage：
 *   · 读 localStorage 只能在挂载后做，写进 effect 就是「渲染 → 再渲染」一帧闪烁，
 *     而且 React 的 set-state-in-effect 规则会直接报错；
 *   · 用 useSyncExternalStore 可以给服务端一个固定快照、给客户端一个真实快照，
 *     首帧不会 hydration mismatch；
 *   · 偏好将来可能被首页卡片、对话页、设置面板同时读，放模块里比塞进 props 干净。
 *
 * 约定：getSnapshot 必须返回稳定引用，所以缓存住了整个对象，只在写入时换新对象。
 */

import type { TalkConfig } from "@/lib/ai-talk/types"

const STORAGE_KEY = "ai-talk:prefs:v1"

export type TalkPrefs = Pick<
  TalkConfig,
  "personaId" | "levelId" | "replyLength" | "focus" | "offTopic" | "useCourse" | "useMistakes" | "inputMode" | "speed"
>

export const DEFAULT_PREFS: TalkPrefs = {
  personaId: "mia",
  levelId: "a2",
  speed: 1,
  replyLength: "short",
  focus: "fluency",
  offTopic: "pull",
  useCourse: true,
  useMistakes: false,
  inputMode: "voice",
}

let cache: TalkPrefs | null = null
const listeners = new Set<() => void>()

function read(): TalkPrefs {
  if (typeof window === "undefined") return DEFAULT_PREFS
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return DEFAULT_PREFS
    return { ...DEFAULT_PREFS, ...(JSON.parse(raw) as Partial<TalkPrefs>) }
  } catch {
    return DEFAULT_PREFS
  }
}

export function subscribePrefs(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function getPrefs(): TalkPrefs {
  if (!cache) cache = read()
  return cache
}

/** 服务端快照：永远默认值，保证首帧可预测 */
export function getServerPrefs(): TalkPrefs {
  return DEFAULT_PREFS
}

export function updatePrefs(patch: Partial<TalkPrefs>): void {
  cache = { ...getPrefs(), ...patch }
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(cache))
  } catch {
    // 存不下就算了，本次会话内仍然生效
  }
  listeners.forEach((fn) => fn())
}

/** 偏好拼成对话页的 query：链接和「开始说」按钮共用一份逻辑 */
export function prefsToQuery(prefs: TalkPrefs, topicId?: string): string {
  const q = new URLSearchParams()
  q.set("p", prefs.personaId)
  if (topicId) q.set("t", topicId)
  q.set("lv", prefs.levelId)
  q.set("spd", String(prefs.speed ?? 1))
  q.set("len", prefs.replyLength)
  q.set("focus", prefs.focus)
  q.set("ot", prefs.offTopic)
  q.set("course", prefs.useCourse ? "1" : "0")
  q.set("mistakes", prefs.useMistakes ? "1" : "0")
  q.set("input", prefs.inputMode)
  return q.toString()
}
