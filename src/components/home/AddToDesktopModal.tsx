"use client"

import { useEffect, useState } from "react"
import { X, MonitorSmartphone, Check } from "lucide-react"

/**
 * 「添加到桌面」引导弹窗（2026-10-21 用户决策：「客户服务与支持」里的「关注我们」
 * 先隐藏，换成对本产品更实用的「添加到桌面」—— 把网站快捷方式钉到手机主屏、
 * 平板主屏或电脑桌面，像 App 一样一点直达）。
 *
 * 三类平台的真实路径各不相同，按 UA 分流给指引：
 *   · iOS / iPadOS（只有 Safari 支持）—— 手动三步：分享 → 添加到主屏幕。
 *     iOS 没有 beforeinstallprompt 事件，全行业都只能给指引，不是我们偷懒。
 *   · Android —— Chrome 系优先走原生安装（beforeinstallprompt），拿不到事件
 *     （Firefox / 部分 WebView）就退回菜单指引。
 *   · 桌面 —— Chromium 系走原生 prompt 或「地址栏安装图标」指引；
 *     macOS Safari 走「共享 → 添加到程序坞」。
 *
 * 原生安装的前提是站点有 manifest（public/manifest.webmanifest，由
 * src/app/layout.tsx 的 metadata.manifest 挂链）—— 没有 manifest 时
 * Chromium 根本不会发 beforeinstallprompt，指引文案也拿不到一键安装。
 */

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>
}

// beforeinstallprompt 可能在组件挂载前就触发（浏览器在页面加载早期就发出），
// 必须在模块级接住，组件里只读这个引用。
let deferredPrompt: InstallPromptEvent | null = null
if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault()
    deferredPrompt = e as InstallPromptEvent
  })
}

function detectPlatform(): "ios" | "android" | "mac-safari" | "desktop" {
  if (typeof navigator === "undefined") return "desktop"
  const ua = navigator.userAgent
  // iPadOS 13+ 的 ua 伪装成 Macintosh，靠多点触控识别出来
  const isIOS =
    /iPad|iPhone|iPod/.test(ua) ||
    (ua.includes("Macintosh") && navigator.maxTouchPoints > 1)
  if (isIOS) return "ios"
  if (/Android/i.test(ua)) return "android"
  // macOS 上的 Safari（排除 Chrome/Edge 等 Chromium 内核浏览器）
  if (
    ua.includes("Macintosh") &&
    /Safari/.test(ua) &&
    !/Chrome|Chromium|Edg/.test(ua)
  ) {
    return "mac-safari"
  }
  return "desktop"
}

/** 已经以独立窗口/快捷方式运行时不再引导（iOS 主屏模式 navigator.standalone 为 true）。 */
function isStandalone(): boolean {
  if (typeof window === "undefined") return false
  return (
    window.matchMedia?.("(display-mode: standalone)").matches ||
    (navigator as { standalone?: boolean }).standalone === true
  )
}

export function AddToDesktopModal({
  open,
  onClose,
}: {
  open: boolean
  onClose: () => void
}) {
  const [platform, setPlatform] =
    useState<ReturnType<typeof detectPlatform>>("desktop")
  const [installed, setInstalled] = useState(false)
  const [hasNativePrompt, setHasNativePrompt] = useState(false)
  const [installing, setInstalling] = useState(false)

  // 打开时同步外部环境状态（平台/是否已安装/原生提示是否已就绪）。
  // 「props 变了要调 state」走 render 期调整（react.dev 推荐写法），
  // 不在 effect 里同步 setState —— 那会触发级联渲染，被 react-hooks 规则拦下。
  const [prevOpen, setPrevOpen] = useState(open)
  if (open !== prevOpen) {
    setPrevOpen(open)
    setPlatform(detectPlatform())
    setInstalled(isStandalone())
    setHasNativePrompt(deferredPrompt !== null)
  }

  useEffect(() => {
    if (!open) return
    // 打开期间原生事件可能才到达（部分 Chromium 版本点击后才补发），轮询同步
    const timer = window.setInterval(
      () => setHasNativePrompt(deferredPrompt !== null),
      500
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
        onClose()
      }
    } catch {
      // 用户取消或浏览器拒绝 prompt 都不算错误，留在指引页即可
    }
    setInstalling(false)
  }

  if (!open) return null

  const steps: string[] =
    platform === "ios"
      ? [
          "用 Safari 打开本页（其他浏览器不支持）",
          "点击底部的「分享」按钮",
          "选择「添加到主屏幕」，确认添加",
        ]
      : platform === "android"
        ? [
            "点击浏览器右上角「⋮」菜单",
            "选择「添加到主屏幕」或「安装应用」",
            "确认添加，主屏即出现图标",
          ]
        : platform === "mac-safari"
          ? [
              "点击菜单栏的「共享」按钮",
              "选择「添加到程序坞」",
              "确认后程序坞即出现图标",
            ]
          : [
              "点击地址栏右侧的「安装」图标",
              "或打开浏览器菜单 →「保存并分享」→「安装页面为应用」",
              "确认后桌面/任务栏即出现图标",
            ]

  const platformLabel =
    platform === "ios"
      ? "iPhone / iPad"
      : platform === "android"
        ? "Android 手机 / 平板"
        : platform === "mac-safari"
          ? "Mac（Safari）"
          : "Windows / Mac / Linux（Chrome、Edge 等）"

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="relative max-w-sm w-full rounded-2xl bg-card border border-border p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          onClick={onClose}
          aria-label="关闭"
          className="absolute top-4 right-4 p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="flex flex-col gap-4">
          <div className="flex items-center gap-3">
            <div
              className="flex items-center justify-center w-11 h-11 rounded-xl shrink-0"
              style={{ background: "linear-gradient(135deg, #3b82f6, #6366f1)" }}
            >
              <MonitorSmartphone className="h-5 w-5 text-white" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-foreground leading-tight">
                添加到桌面
              </h2>
              <p className="text-xs text-muted-foreground mt-0.5">
                像 App 一样一点直达，无需输入网址
              </p>
            </div>
          </div>

          {installed ? (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
              <Check className="h-4 w-4 shrink-0" />
              已经添加过了 —— 你现在就是从桌面图标打开的。
            </div>
          ) : (
            <>
              {hasNativePrompt && (
                <button
                  onClick={nativeInstall}
                  disabled={installing}
                  className="w-full py-2.5 rounded-xl text-sm font-semibold text-white transition-opacity hover:opacity-90 active:scale-95 disabled:opacity-50"
                  style={{ background: "linear-gradient(135deg, var(--brand-strong), var(--brand))" }}
                >
                  {installing ? "正在安装…" : "一键添加（推荐）"}
                </button>
              )}
              <ol className="flex flex-col gap-2.5 m-0 pl-0 list-none">
                {steps.map((s, i) => (
                  <li
                    key={i}
                    className="flex items-start gap-2.5 text-sm text-foreground/90"
                  >
                    <span
                      className="flex items-center justify-center w-5 h-5 rounded-full text-[11px] font-bold shrink-0 mt-0.5"
                      style={{
                        background: "var(--muted)",
                        color: "var(--muted-foreground)",
                      }}
                    >
                      {i + 1}
                    </span>
                    {s}
                  </li>
                ))}
              </ol>
              <p className="text-xs text-muted-foreground leading-relaxed">
                当前识别的平台：{platformLabel}
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
