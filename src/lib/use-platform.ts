"use client"

/**
 * 平台信息的 React 版本。
 *
 * 为什么需要这一层：`detectPlatform()` 读 `navigator`，只能在浏览器里算。
 * 直接在组件渲染期调用，服务端会按 `other` 渲染、客户端按真实平台渲染，
 * 文本节点一不一致就是 hydration 报错（Mac 用户会看到控制台红字）。
 *
 * `useSyncExternalStore` 的 `getServerSnapshot` 让首帧/水合统一用「Ctrl」这一侧，
 * 水合完成后再切到真实平台 —— 宁可 Mac 用户看到一瞬 Ctrl，也不要报错。
 * 这个订阅源永远不会变，所以 subscribe 是空实现。
 */

import { useSyncExternalStore } from "react"

import { detectPlatform, modifierKeyLabel } from "./platform"

const subscribe = () => () => {}

/** 当前是否是 Mac / iPad（硬件键盘主修饰键为 Command）。 */
export function useIsMacPlatform(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => detectPlatform() === "mac",
    () => false,
  )
}

/** 界面文案里的主修饰键：`⌘` 或 `Ctrl`。 */
export function useModifierKeyLabel(): string {
  return useSyncExternalStore(subscribe, modifierKeyLabel, () => "Ctrl")
}
