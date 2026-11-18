"use client"

import { useEffect, useState } from "react"
import { Download, X } from "lucide-react"

/**
 * 首页顶部的「添加到桌面」入口（2026-11-19 用户要求）。
 *
 * 原来这个功能只藏在头像菜单（▾ → 账户菜单 → 安装到桌面）里，用户根本找不到。
 * 用户的原话：「添加到桌面的功能 home 页顶部加上」。所以这里做一条顶部提示条：
 * 一眼能看到，点「添加」直接拉起既有的 `<AddToDesktopModal />`。
 *
 * 三种情况下不显示（否则就是骚扰）：
 *   1. 已经以独立窗口/主屏快捷方式运行 —— `display-mode: standalone`（Android/桌面）
 *      或 iOS 的 `navigator.standalone`，装了还提示「添加到桌面」等于没装成功；
 *   2. 用户点过「不再提示」—— 记在 localStorage，永久不再出现；
 *   3. 服务端首帧（`mounted === false`）—— 这两个判断都只能读浏览器 API，
 *      直接渲染会造成水合时「有 → 无」闪一下。
 *
 * 组件本身不判断「能不能一键安装」：iOS Safari 没有 beforeinstallprompt，全行业
 * 都只能给图文指引。这个判断在 AddToDesktopModal 里做，这里只负责把入口露出来。
 */

const DISMISS_KEY = "typenow:install-banner-dismissed"

function isStandalone(): boolean {
  if (typeof window === "undefined") return false
  return (
    window.matchMedia?.("(display-mode: standalone)").matches ||
    (navigator as { standalone?: boolean }).standalone === true
  )
}

export function InstallAppBanner({ onInstall }: { onInstall: () => void }) {
  const [mounted, setMounted] = useState(false)
  const [hidden, setHidden] = useState(false)

  useEffect(() => {
    setMounted(true)
    if (isStandalone()) {
      setHidden(true)
      return
    }
    try {
      if (localStorage.getItem(DISMISS_KEY) === "1") setHidden(true)
    } catch {
      /* 隐私模式下 localStorage 可能抛错，当作没关过 */
    }
  }, [])

  if (!mounted || hidden) return null

  return (
    <div className="ha-install-banner">
      {/* 站内 icon 直接用 lucide，比自己画一个更省 */}
      <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="min-w-0 flex-1 leading-snug">
        添加到桌面，下次点开就是全屏
      </span>
      <button
        type="button"
        onClick={onInstall}
        className="shrink-0 rounded-full bg-foreground px-3 py-1 font-semibold text-background"
      >
        添加
      </button>
      <button
        type="button"
        aria-label="不再提示"
        onClick={() => {
          setHidden(true)
          try {
            localStorage.setItem(DISMISS_KEY, "1")
          } catch {
            /* 存不下就只关掉本次 */
          }
        }}
        className="shrink-0 opacity-50 transition-opacity hover:opacity-90"
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  )
}
