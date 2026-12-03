"use client"

import { useEffect, useState } from "react"
import { createPortal } from "react-dom"
import { Download } from "lucide-react"
import { AddToDesktopModal } from "@/components/home/AddToDesktopModal"

/**
 * 顶栏的「保存桌面」文字按钮入口（支持登录后 /home 与未登录官网顶栏共用）。
 *
 * 已在独立窗口/主屏快捷方式里运行时自动隐藏，避免已安装用户重复看到提示。
 */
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

function useHideWhenInstalled() {
  const [mounted, setMounted] = useState(false)
  const [hidden, setHidden] = useState(false)

  useEffect(() => {
    setMounted(true)
    if (typeof window.matchMedia !== "function") return
    const mql = window.matchMedia("(display-mode: standalone)")
    const sync = () => setHidden(isStandalone())
    sync()
    mql.addEventListener?.("change", sync)
    return () => mql.removeEventListener?.("change", sync)
  }, [])

  return !mounted || hidden
}

/** 登录后 /home 顶栏使用的醒目文字按钮 */
export function InstallAppEntry({ onInstall }: { onInstall: () => void }) {
  const shouldHide = useHideWhenInstalled()
  if (shouldHide) return null

  return (
    <button
      type="button"
      className="ha-ico-btn"
      onClick={onInstall}
      aria-label="保存桌面"
      title="保存到电脑桌面或手机主屏幕，下次一点直达"
    >
      <Download className="h-3.5 w-3.5" />
      <span>保存桌面</span>
    </button>
  )
}

/** 官网落地页 / 公共导航栏自包含「保存桌面」文字按钮（内置引导弹窗） */
export function SaveToDesktopNavButton({ className }: { className?: string }) {
  const shouldHide = useHideWhenInstalled()
  const [open, setOpen] = useState(false)

  if (shouldHide) return null

  return (
    <>
      <button
        type="button"
        className={className}
        onClick={() => setOpen(true)}
        aria-label="保存桌面"
        title="保存到电脑桌面或手机主屏幕，下次一点直达"
      >
        <Download className="h-3.5 w-3.5" aria-hidden />
        <span>保存桌面</span>
      </button>
      {open &&
        typeof document !== "undefined" &&
        createPortal(
          <AddToDesktopModal open={open} onClose={() => setOpen(false)} />,
          document.body,
        )}
    </>
  )
}
