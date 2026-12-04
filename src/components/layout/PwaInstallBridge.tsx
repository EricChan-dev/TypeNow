"use client"

import { useEffect } from "react"
import { toast } from "sonner"

export type InstallPromptEvent = Event & {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>
}

declare global {
  interface Window {
    __deferredInstallPrompt?: InstallPromptEvent | null
  }
}

const STANDALONE_QUERIES = [
  "(display-mode: standalone)",
  "(display-mode: minimal-ui)",
  "(display-mode: window-controls-overlay)",
] as const

export function isRunningStandalone(): boolean {
  if (typeof window === "undefined") return false
  if ((navigator as { standalone?: boolean }).standalone === true) return true
  if (typeof window.matchMedia !== "function") return false
  return STANDALONE_QUERIES.some((q) => {
    try {
      return window.matchMedia(q).matches
    } catch {
      return false
    }
  })
}

export function getDeferredInstallPrompt(): InstallPromptEvent | null {
  if (typeof window === "undefined") return null
  return window.__deferredInstallPrompt ?? null
}

/**
 * 尝试全自动一键保存到桌面：
 * - 已在桌面独立窗口打开 → 直接 toast 提示，返回 "already"
 * - 浏览器已就绪原生安装事件（PC Chrome/Edge、Android Chrome/Edge 等）→ 直接唤起系统安装框，不弹教程
 * - 不支持或尚未就绪 → 返回 "unsupported"，交由调用方打开精细图文引导弹窗
 */
export async function tryAutoDesktopInstall(): Promise<
  "already" | "installed" | "dismissed" | "unsupported"
> {
  if (isRunningStandalone()) {
    toast.success("你现在正是从桌面图标打开的，已经保存过了")
    return "already"
  }

  const promptEvent = getDeferredInstallPrompt()
  if (!promptEvent) return "unsupported"

  try {
    await promptEvent.prompt()
    const choice = await promptEvent.userChoice
    if (choice.outcome === "accepted") {
      window.__deferredInstallPrompt = null
      toast.success("正在保存到桌面，稍后可在桌面直接打开「喵学未来」")
      return "installed"
    }
    return "dismissed"
  } catch {
    return "unsupported"
  }
}

/**
 * 全局挂在 RootLayout：第一时间接住浏览器的 beforeinstallprompt，
 * 并注册极简 /sw.js 以提高 Android / Chromium 端原生安装触发率。
 */
export function PwaInstallBridge() {
  useEffect(() => {
    const onBeforeInstall = (e: Event) => {
      e.preventDefault()
      window.__deferredInstallPrompt = e as InstallPromptEvent
    }
    const onInstalled = () => {
      window.__deferredInstallPrompt = null
      toast.success("已成功保存到桌面！")
    }

    window.addEventListener("beforeinstallprompt", onBeforeInstall)
    window.addEventListener("appinstalled", onInstalled)

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {
        // 注册失败不阻断任何功能
      })
    }

    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall)
      window.removeEventListener("appinstalled", onInstalled)
    }
  }, [])

  return null
}
