"use client"

/**
 * 侧边栏底部的主题切换开关。
 *
 * ── 为什么用「挂载后再渲染」而不是直接读 localStorage ──────────────────
 * 这个组件在服务端也会被渲染一次（SSR），那会儿没有 localStorage，
 * 只能按默认浅色输出。若客户端首次渲染按真实值输出，两边 HTML 对不上，
 * React 会报 hydration 不匹配；若先输出浅色再在 effect 里纠正，
 * 深色用户会看到开关**先弹到浅色位置再跳回深色**。
 *
 * 所以这里让服务端与客户端首帧都**不渲染开关**（只渲染占位行，
 * 高度写死保证不跳版），挂载后一次性按真实值渲染 —— 没有错位、没有
 * 视觉抽搐。代价是开关比其它 UI 晚一帧出现，肉眼不可见。
 *
 * ── 为什么还要监听 storage ─────────────────────────────────────────────
 * 同一浏览器多标签页时，一个标签切了主题，另一个标签应当跟上；
 * `storage` 事件只在**其它**标签触发，正好用来做这个同步。
 */

import { useEffect, useState } from "react"
import { Moon, Sun } from "lucide-react"
import { cn } from "@/lib/utils"
import {
  applySiteTheme,
  loadSiteTheme,
  saveSiteTheme,
  type SiteTheme,
} from "@/lib/site-theme"

export function ThemeSwitch({
  collapsed,
  className,
}: {
  collapsed: boolean
  className?: string
}) {
  const [mounted, setMounted] = useState(false)
  const [theme, setTheme] = useState<SiteTheme>("light")

  useEffect(() => {
    // 首帧之后才读真实值：SSR 与客户端首次输出保持一致（都是空占位）
    setTheme(loadSiteTheme())
    setMounted(true)

    function onStorage(e: StorageEvent) {
      // key 为 null 表示整个 localStorage 被清空，也要回落默认
      if (e.key === null || e.key === "site_theme") {
        const next = loadSiteTheme()
        setTheme(next)
        applySiteTheme(next)
      }
    }
    window.addEventListener("storage", onStorage)
    return () => window.removeEventListener("storage", onStorage)
  }, [])

  function toggle() {
    const next: SiteTheme = theme === "dark" ? "light" : "dark"
    setTheme(next)
    applySiteTheme(next)
    saveSiteTheme(next)
  }

  const isDark = theme === "dark"

  return (
    <div className={cn("ref-theme-switch", collapsed && "is-collapsed", className)}>
      <span className="ref-theme-switch-text">
        <Sun className="ref-theme-switch-icon" aria-hidden="true" />
        <span className="ref-theme-switch-label">深色模式</span>
      </span>
      {mounted && (
        <button
          type="button"
          id="siteThemeSwitch"
          className="ref-theme-switch-btn"
          role="switch"
          aria-checked={isDark}
          aria-label="深色模式"
          data-on={isDark}
          onClick={toggle}
        >
          <span className="ref-theme-switch-thumb" />
        </button>
      )}
    </div>
  )
}
