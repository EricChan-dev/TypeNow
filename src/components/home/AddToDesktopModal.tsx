"use client"

import { useEffect, useState } from "react"
import {
  X,
  MonitorSmartphone,
  Check,
  Copy,
  Download,
  ArrowUpRight,
  ArrowDown,
  ChevronDown,
  Info,
  FileDown,
} from "lucide-react"
import { toast } from "sonner"
import {
  detectDesktopInstallEnv,
  getDesktopInstallGuide,
  type DesktopInstallEnv,
} from "@/lib/add-to-desktop"
import {
  getDeferredInstallPrompt,
  isRunningStandalone,
  tryAutoDesktopInstall,
} from "@/components/layout/PwaInstallBridge"

/**
 * 「保存到桌面」精细降级引导弹窗：
 *
 * 正常流程下，入口按钮会先调 `tryAutoDesktopInstall()` 直接触发系统原生安装；
 * 只有当浏览器不支持自动安装（如 iOS Safari、微信内置、Mac Safari、Firefox）
 * 或用户拒绝/未就绪时，才弹出本引导窗，给出按设备定制的详细图文步骤、位置指向、
 * 常见卡点提醒以及电脑端快捷方式文件下载兜底。
 */

function detectCurrentEnv(): DesktopInstallEnv {
  if (typeof navigator === "undefined") return "pc-chromium"
  const minSide =
    typeof window !== "undefined"
      ? Math.min(window.screen?.width || 0, window.screen?.height || 0)
      : 0
  return detectDesktopInstallEnv(
    navigator.userAgent,
    navigator.maxTouchPoints || 0,
    minSide,
  )
}

/** 生成电脑端桌面快捷方式（Windows .url / macOS .webloc）并触发下载 */
function downloadDesktopShortcut() {
  const url = `${window.location.origin}/home`
  const isMac = /Macintosh|Mac OS X/i.test(navigator.userAgent)
  const content = isMac
    ? `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0"><dict><key>URL</key><string>${url}</string></dict></plist>\n`
    : `[InternetShortcut]\r\nURL=${url}\r\n`
  const filename = isMac ? "喵学未来.webloc" : "喵学未来.url"
  const blob = new Blob([content], { type: "application/octet-stream" })
  const href = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = href
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  window.setTimeout(() => URL.revokeObjectURL(href), 1000)
  toast.success(`已下载「${filename}」，拖到桌面双击即可打开`)
}

export function AddToDesktopModal({
  open,
  onClose,
}: {
  open: boolean
  onClose: () => void
}) {
  const [env, setEnv] = useState<DesktopInstallEnv>("pc-chromium")
  const [installed, setInstalled] = useState(false)
  const [hasNativePrompt, setHasNativePrompt] = useState(false)
  const [installing, setInstalling] = useState(false)
  const [copied, setCopied] = useState(false)
  const [showManualSteps, setShowManualSteps] = useState(false)

  const [prevOpen, setPrevOpen] = useState(open)
  if (open !== prevOpen) {
    setPrevOpen(open)
    setEnv(detectCurrentEnv())
    setInstalled(isRunningStandalone())
    setHasNativePrompt(getDeferredInstallPrompt() !== null)
    setCopied(false)
    setShowManualSteps(false)
  }

  useEffect(() => {
    if (!open) return
    const timer = window.setInterval(
      () => setHasNativePrompt(getDeferredInstallPrompt() !== null),
      500,
    )
    return () => window.clearInterval(timer)
  }, [open])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose()
    }
    window.addEventListener("keydown", onKey)
    document.body.style.overflow = "hidden"
    return () => {
      window.removeEventListener("keydown", onKey)
      document.body.style.overflow = ""
    }
  }, [open, onClose])

  async function nativeInstall() {
    if (installing) return
    setInstalling(true)
    const outcome = await tryAutoDesktopInstall()
    setInstalling(false)
    if (outcome === "installed" || outcome === "already") {
      setHasNativePrompt(false)
      onClose()
    } else {
      setShowManualSteps(true)
    }
  }

  async function copyCurrentUrl() {
    try {
      await navigator.clipboard.writeText(window.location.href)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      try {
        const ta = document.createElement("textarea")
        ta.value = window.location.href
        ta.style.position = "fixed"
        ta.style.opacity = "0"
        document.body.appendChild(ta)
        ta.select()
        document.execCommand("copy")
        document.body.removeChild(ta)
        setCopied(true)
        window.setTimeout(() => setCopied(false), 2000)
      } catch {}
    }
  }

  if (!open) return null

  const guide = getDesktopInstallGuide(env)
  const canOneClick = hasNativePrompt && !guide.inWeChat

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="relative max-w-md w-full max-h-[88dvh] overflow-y-auto rounded-2xl bg-card border border-border p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="关闭"
          className="absolute top-3.5 right-3.5 p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="flex flex-col gap-3.5">
          {/* 头部 */}
          <div className="flex items-center gap-3 pr-7">
            <div
              className="flex items-center justify-center w-11 h-11 rounded-xl shrink-0"
              style={{ background: "linear-gradient(135deg, #2563eb, #4f46e5)" }}
            >
              <MonitorSmartphone className="h-5 w-5 text-white" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-foreground leading-tight">
                保存到桌面
              </h2>
              <p className="text-xs text-muted-foreground mt-0.5 leading-snug">
                {guide.headline}
              </p>
            </div>
          </div>

          {installed ? (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-700 dark:text-emerald-300">
              <Check className="h-4 w-4 shrink-0" />
              已经保存过了，你现在正是从桌面图标打开的。
            </div>
          ) : (
            <>
              {/* 方向/位置可视化提示条 */}
              {guide.positionCue && !canOneClick && (
                <div className="flex items-center justify-between gap-2.5 rounded-xl border border-blue-500/30 bg-blue-500/10 px-3.5 py-2.5 text-xs font-semibold text-blue-800 dark:text-blue-200">
                  <span className="leading-relaxed">{guide.positionCue.text}</span>
                  {guide.positionCue.direction === "bottom" ? (
                    <ArrowDown className="h-4 w-4 shrink-0 animate-bounce text-blue-600 dark:text-blue-300" />
                  ) : (
                    <ArrowUpRight className="h-4 w-4 shrink-0 text-blue-600 dark:text-blue-300" />
                  )}
                </div>
              )}

              {/* 支持原生安装：一键直达主按钮 */}
              {canOneClick && (
                <div className="flex flex-col gap-2">
                  <button
                    type="button"
                    onClick={nativeInstall}
                    disabled={installing}
                    className="w-full inline-flex items-center justify-center gap-2 py-3 rounded-xl text-sm font-bold text-white shadow-md transition-opacity hover:opacity-95 active:scale-[0.98] disabled:opacity-50"
                    style={{
                      background:
                        "linear-gradient(135deg, var(--brand-strong, #1d4ed8), var(--brand, #2563eb))",
                    }}
                  >
                    <Download className="h-4 w-4" />
                    {installing ? "正在唤起系统安装…" : guide.nativeBtnLabel}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowManualSteps((v) => !v)}
                    className="inline-flex items-center justify-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors py-1"
                  >
                    <span>{showManualSteps ? "收起手动步骤" : "点击没反应？查看手动步骤"}</span>
                    <ChevronDown
                      className={`h-3.5 w-3.5 transition-transform ${showManualSteps ? "rotate-180" : ""}`}
                    />
                  </button>
                </div>
              )}

              {/* 分端精细步骤列表 */}
              {(!canOneClick || showManualSteps) && (
                <>
                  <p className="text-[11.5px] text-muted-foreground leading-relaxed m-0">
                    {guide.whyManual}
                  </p>
                  <ol className="flex flex-col gap-2.5 m-0 pl-0 list-none">
                    {guide.steps.map((step, i) => (
                      <li
                        key={i}
                        className="flex items-start gap-2.5 rounded-xl border border-border/80 bg-muted/40 px-3 py-2.5"
                      >
                        <span
                          className="flex items-center justify-center w-5 h-5 rounded-full text-[11px] font-bold shrink-0 mt-0.5 text-white"
                          style={{ background: "var(--brand, #2563eb)" }}
                        >
                          {i + 1}
                        </span>
                        <div className="min-w-0">
                          <div className="text-[13px] font-semibold text-foreground leading-snug">
                            {step.title}
                          </div>
                          <div className="text-[11.5px] text-muted-foreground mt-0.5 leading-relaxed">
                            {step.detail}
                          </div>
                        </div>
                      </li>
                    ))}
                  </ol>
                </>
              )}

              {/* 常见问题/避坑贴士 */}
              {guide.caution && (!canOneClick || showManualSteps) && (
                <div className="flex items-start gap-2 rounded-xl border border-amber-500/25 bg-amber-500/10 px-3 py-2.5 text-[11.5px] leading-relaxed text-amber-900 dark:text-amber-200">
                  <Info className="h-3.5 w-3.5 shrink-0 mt-0.5 text-amber-600 dark:text-amber-300" />
                  <span>{guide.caution}</span>
                </div>
              )}

              {/* 辅助兜底按钮：复制网址 / 电脑端下载桌面快捷方式 */}
              {(guide.showCopyUrl || guide.allowShortcutDownload) && (
                <div className="flex flex-col gap-2">
                  {guide.allowShortcutDownload && !canOneClick && (
                    <button
                      type="button"
                      onClick={downloadDesktopShortcut}
                      className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 rounded-xl border border-brand/30 bg-brand/10 hover:bg-brand/15 text-xs font-semibold text-brand transition-colors"
                    >
                      <FileDown className="h-3.5 w-3.5" />
                      下载电脑桌面快捷方式（拖到桌面双击即开）
                    </button>
                  )}
                  {guide.showCopyUrl && (
                    <button
                      type="button"
                      onClick={copyCurrentUrl}
                      className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 rounded-xl border border-border bg-muted/50 hover:bg-muted text-xs font-semibold text-foreground transition-colors"
                    >
                      {copied ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-emerald-500" />
                          已复制当前网址，去浏览器粘贴打开即可
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" />
                          一键复制当前网址
                        </>
                      )}
                    </button>
                  )}
                </div>
              )}

              <div className="flex items-center justify-between text-[11px] text-muted-foreground pt-1 border-t border-border/60">
                <span>已自动识别：{guide.envLabel}</span>
                <span>免费 · 无需下载安装包</span>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
