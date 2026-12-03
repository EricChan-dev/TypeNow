"use client"

import { useEffect, useState } from "react"
import {
  X,
  MonitorSmartphone,
  Check,
  Copy,
  Download,
  ArrowUpRight,
  ChevronDown,
} from "lucide-react"
import {
  detectDesktopInstallEnv,
  getDesktopInstallGuide,
  type DesktopInstallEnv,
} from "@/lib/add-to-desktop"

/**
 * 「保存到桌面」全端精准引导弹窗：
 *   - 自动识别微信内（iOS / Android / PC 微信）、iPhone Safari、iPad Safari、
 *     iOS 第三方浏览器、Android 手机/平板、Mac Safari、PC Chrome/Edge；
 *   - PC Chrome/Edge 与 Android Chrome 拿到 beforeinstallprompt 时，直接主推
 *     「一键添加到桌面」按钮，手动步骤默认折叠，最大程度降低用户心智负担；
 *   - 微信内打开时，顶部给出醒目的「右上角 ⋯ 去浏览器打开」引导条 + 一键复制网址。
 */

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>
}

// beforeinstallprompt 在页面加载早期就可能触发，必须在模块级接住。
let deferredPrompt: InstallPromptEvent | null = null
if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault()
    deferredPrompt = e as InstallPromptEvent
  })
}

function isStandalone(): boolean {
  if (typeof window === "undefined") return false
  return (
    window.matchMedia?.("(display-mode: standalone)").matches ||
    (navigator as { standalone?: boolean }).standalone === true
  )
}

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
    setInstalled(isStandalone())
    setHasNativePrompt(deferredPrompt !== null)
    setCopied(false)
    setShowManualSteps(false)
  }

  useEffect(() => {
    if (!open) return
    const timer = window.setInterval(
      () => setHasNativePrompt(deferredPrompt !== null),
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
    if (!deferredPrompt || installing) return
    setInstalling(true)
    try {
      await deferredPrompt.prompt()
      const choice = await deferredPrompt.userChoice
      if (choice.outcome === "accepted") {
        deferredPrompt = null
        setHasNativePrompt(false)
        onClose()
      }
    } catch {
      // 用户取消或浏览器拒绝 prompt 时展开手动指引兜底
      setShowManualSteps(true)
    }
    setInstalling(false)
  }

  async function copyCurrentUrl() {
    try {
      await navigator.clipboard.writeText(window.location.href)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      // 某些 WebView 禁用 clipboard API 时回退 execCommand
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
        className="relative max-w-sm w-full rounded-2xl bg-card border border-border p-5 shadow-2xl"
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

        <div className="flex flex-col gap-4">
          {/* 头部 */}
          <div className="flex items-center gap-3 pr-6">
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
              <p className="text-xs text-muted-foreground mt-0.5">
                {guide.headline}
              </p>
            </div>
          </div>

          {installed ? (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
              <Check className="h-4 w-4 shrink-0" />
              已经保存过了，你现在正是从桌面图标打开的。
            </div>
          ) : (
            <>
              {/* 微信内置浏览器醒目提示条 */}
              {guide.inWeChat && (
                <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-300/60 bg-amber-50/90 dark:bg-amber-950/35 px-3.5 py-2.5 text-xs font-medium text-amber-900 dark:text-amber-200">
                  <span>请先点击右上角「⋯」在浏览器中打开</span>
                  <ArrowUpRight className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-300" />
                </div>
              )}

              {/* 支持原生安装（PC Chrome/Edge、Android Chrome）：一键直达主按钮 */}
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

              {/* 分端精准步骤列表（一键安装就绪时默认折叠，减少心智负担） */}
              {(!canOneClick || showManualSteps) && (
                <ol className="flex flex-col gap-2.5 m-0 pl-0 list-none">
                  {guide.steps.map((step, i) => (
                    <li
                      key={i}
                      className="flex items-start gap-2.5 rounded-xl border border-border/70 bg-muted/35 px-3 py-2.5"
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
              )}

              {/* 微信 / iOS 非 Safari / 其他浏览器：一键复制网址 */}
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
