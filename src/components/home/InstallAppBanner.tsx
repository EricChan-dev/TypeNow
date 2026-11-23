"use client"

import { useEffect, useState } from "react"
import { Download } from "lucide-react"

/**
 * 顶栏的「添加到桌面」入口（2026-11-19 用户要求）。
 *
 * 演进（都来自用户反馈）：
 *   1. 最初藏在头像菜单里 —— 用户：「添加到桌面的功能 home 页顶部加上」；
 *   2. 于是做成了一条通栏提示条 —— 用户又说：「已经在添加到桌面的应用里了，
 *      就隐藏这个入口；不行的话就做成一个按钮或入口，别一直显示那么大」。
 *
 * 现在是一个**图标按钮**，只占顶栏一个图标位（与「邀请码」同尺寸），
 * 点开拉起既有的 `<AddToDesktopModal />`。不再有标题文案、不再占一整行。
 *
 * 已在独立窗口/主屏快捷方式里运行时**完全不渲染** —— 装了还提示「添加到桌面」
 * 只会让人以为没装成功。判断覆盖三种真实情况：
 *   - `display-mode: standalone`（Android / 桌面 Chrome / Edge）
 *   - `navigator.standalone`（iOS Safari 的主屏快捷方式，不认 display-mode）
 *   - `display-mode: fullscreen / minimal-ui / window-controls-overlay`
 *     （个别安卓浏览器与桌面 PWA 窗口就报这几种）
 *
 * 另外服务端首帧（`mounted === false`）不渲染：这些判断只能读浏览器 API，
 * 直接渲染会在水合时「有 → 无」闪一下。
 */

/** 运行在独立窗口里的模式，任一命中即视为「已装到桌面」。 */
const STANDALONE_MODES = [
  "(display-mode: standalone)",
  "(display-mode: fullscreen)",
  "(display-mode: minimal-ui)",
  "(display-mode: window-controls-overlay)",
] as const

function isStandalone(): boolean {
  if (typeof window === "undefined") return false
  if ((navigator as { standalone?: boolean }).standalone === true) return true
  if (typeof window.matchMedia !== "function") return false
  return STANDALONE_MODES.some((q) => {
    try {
      return window.matchMedia(q).matches
    } catch {
      return false
    }
  })
}

export function InstallAppEntry({ onInstall }: { onInstall: () => void }) {
  const [mounted, setMounted] = useState(false)
  const [hidden, setHidden] = useState(false)

  useEffect(() => {
    setMounted(true)
    // 监听模式变化：从浏览器标签页装到桌面后，`display-mode` 会切换，
    // 但这个页面不会重载（部分浏览器会原地切换），入口应当在那一刻自己消失。
    if (typeof window.matchMedia !== "function") return
    const mql = window.matchMedia("(display-mode: standalone)")
    const sync = () => setHidden(isStandalone())
    sync()
    mql.addEventListener?.("change", sync)
    return () => mql.removeEventListener?.("change", sync)
  }, [])

  if (!mounted || hidden) return null

  return (
    <button
      type="button"
      className="ha-ico-btn"
      onClick={onInstall}
      aria-label="添加到桌面"
      title="添加到桌面，下次点开就是全屏"
    >
      <Download className="h-4 w-4" />
    </button>
  )
}
