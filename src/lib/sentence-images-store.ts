"use client"

import { useSyncExternalStore } from "react"

/**
 * 句图目录清单的客户端缓存（模块级 store）。
 *
 * 为什么用 `useSyncExternalStore` 而不是 `useState + useEffect`：
 * 仓库既有约定（见 `lib/sfx.ts`、`lib/desktop-only.ts`）—— 跨组件共享的
 * 只读快照走订阅式模块，避免 Context 与「每个组件各 fetch 一次」。
 * 另外这个快照必须对 SSR 稳定（`getServerSnapshot` 返回同一个空集合），
 * 否则首次水合会不一致。
 *
 * 生命周期：首次 `subscribe` 时拉一次 `/api/sentence-images`，之后整个页面
 * 会话共用；拉取失败就保持空集合（等于「没有图」），不重试、不报错 ——
 * 缺图不该影响练习。
 */

const EMPTY: ReadonlySet<string> = new Set()

let names: ReadonlySet<string> = EMPTY
let started = false
const listeners = new Set<() => void>()

function emit() {
  for (const l of listeners) l()
}

async function load() {
  if (started) return
  started = true
  try {
    const res = await fetch("/api/sentence-images", { cache: "no-store" })
    if (!res.ok) return
    const json = (await res.json()) as { names?: unknown }
    if (!Array.isArray(json.names)) return
    names = new Set(json.names.filter((n): n is string => typeof n === "string"))
    emit()
  } catch {
    // 静默：没有图不是错误。
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  void load()
  return () => {
    listeners.delete(listener)
  }
}

function getSnapshot(): ReadonlySet<string> {
  return names
}

function getServerSnapshot(): ReadonlySet<string> {
  return EMPTY
}

/** 当前目录里有哪文件名。首次订阅会触发一次拉取。 */
export function useSentenceImageIndex(): ReadonlySet<string> {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)
}
