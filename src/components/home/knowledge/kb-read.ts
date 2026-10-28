"use client"

/**
 * 知识库「已读」登记（2026-11，知识库表现形式改版·方案A）。
 *
 * 为什么放 localStorage 而不是数据库：这是表现层的轻量状态（已读勾选），
 * 单用户本地足矣 —— 一旦进库就要跟着用户表/迁移走，而方案B的正式学习
 * 进度（单元解锁/打卡）才是该进库的东西。到时再把这里的本地数据当作
 * 初始值迁移过去也来得及。
 *
 * 同步方式：写入后派发 CustomEvent（本页组件间同步）+ 监听原生 storage
 * 事件（跨标签页同步）。React 订阅用 useSyncExternalStore 不划算 —— 组件
 * 里用 useState + effect 重读即可，状态量很小。
 */

const STORAGE_KEY = "typenow_kb_read_v1"
const CHANGE_EVENT = "typenow_kb_read_changed"

export function kbReadKey(channel: string, slug: string): string {
  return `${channel}/${slug}`
}

function readAll(): Set<string> {
  if (typeof window === "undefined") return new Set()
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    const arr: unknown = raw ? JSON.parse(raw) : []
    return new Set(Array.isArray(arr) ? arr.filter((x): x is string => typeof x === "string") : [])
  } catch {
    // JSON 坏了当空集处理：勾选会重新打上，不值得为此报错
    return new Set()
  }
}

export function isKbRead(channel: string, slug: string): boolean {
  return readAll().has(kbReadKey(channel, slug))
}

/** 打上已读并广播；幂等（重复读同一篇不会反复触发事件）。 */
export function markKbRead(channel: string, slug: string): void {
  if (typeof window === "undefined") return
  const set = readAll()
  const key = kbReadKey(channel, slug)
  if (set.has(key)) return
  set.add(key)
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify([...set]))
  } catch {
    // 隐私模式配额满等场景：静默失败，已读态丢失不影响阅读
    return
  }
  window.dispatchEvent(new CustomEvent(CHANGE_EVENT))
}

/** 全量已读 key（"channel/slug"）——列表页一次拿全，避免逐条 isKbRead 重复解析。 */
export function getKbReadKeys(): string[] {
  return [...readAll()]
}

/** 组件订阅已读变化的统一入口（本页 + 跨标签页）。返回解绑函数。 */
export function onKbReadChange(handler: () => void): () => void {
  if (typeof window === "undefined") return () => {}
  const onStorage = (e: StorageEvent) => {
    if (e.key === STORAGE_KEY || e.key === null) handler()
  }
  window.addEventListener(CHANGE_EVENT, handler)
  window.addEventListener("storage", onStorage)
  return () => {
    window.removeEventListener(CHANGE_EVENT, handler)
    window.removeEventListener("storage", onStorage)
  }
}
