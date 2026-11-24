"use client"

/**
 * 发送短信验证码：图形人机校验（**弹窗**）+ 发送触发器（登录页 / 设置页共用）。
 *
 * 交互模型（按用户反馈重做，替代"滑块常驻在验证码输入框下方"）：
 *   1. 验证码输入框右侧就是一个「获取验证码」按钮 —— 它同时是发送入口；
 *   2. 点击 → 先校验手机号 → 弹出图形验证码弹窗（滑块拼图在弹窗里）；
 *   3. 拖对图形 → /api/auth/send-sms 由**服务端**判分（答案只存库）→ 通过才真发短信；
 *   4. 成功 → 关弹窗 + 按钮进入 60s 倒计时；
 *   5. 人机没过（captchaFailed）→ reject，弹窗内自动换题重拖；
 *   6. 业务失败（限流 / 短信服务问题）→ 人机已过，关弹窗并提示 ——
 *      不让用户对着一个"已经没有下一步"的拼图干等。
 *
 * 为什么必须是弹窗而不是常驻控件：
 *   · 常驻会占掉 ~176px，把「填手机号 → 填验证码 → 登录」的主流程从中截断；
 *   · 常驻意味着页面一加载就取题（autoRequest），而绝大多数用户根本不需要发短信，
 *     白取一张题、白传一张背景图；
 *   · 用户明确要求"图形验证码要在发送短信之前校验，且是一个弹窗"。
 *
 * 结构上的两个约束（改动前请先读）：
 *   · 根节点返回的是 **fragment**：`<button>` + portal 里的弹窗。登录页把它放进
 *     验证码那一行的 `<p>` 里，靠 `login.css` 里既有的
 *     `.content .form p button` 规则定位到输入框右侧；如果这里再套一层 `<span>`，
 *     会被 `.content .form p span`（那是给 +86 前缀用的绝对定位样式）带偏。
 *   · 弹窗用 createPortal 挂到 document.body：一来 `<p>` 里不允许嵌 `<div>`，
 *     二来登录页的 `.login-ref *` 会把 box-sizing 强制成 content-box，
 *     挂到 body 才能让 Tailwind 的 preflight 正常工作。
 */
import { useCallback, useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import SliderCaptcha, { type ActionType, type VerifyParam } from "rc-slider-captcha"
import { X } from "lucide-react"
import { toast } from "sonner"
import { cn } from "@/lib/utils"
import { isTestAccountPhone } from "@/lib/auth/test-account"

const PHONE_REGEX = /^1[3-9]\d{9}$/

/** 联调测试号不过正则，这里要和 send-sms / verify-code 的服务端放行口径保持一致。 */
function isAcceptablePhone(phone: string) {
  return PHONE_REGEX.test(phone.trim()) || isTestAccountPhone(phone)
}

// 轨迹数组直接透传服务端；截断到 300 点防止极端拖拽把请求体撑爆
const MAX_TRAIL_POINTS = 300

// 发送成功后的冷却秒数（与后端 60s/号 的限流口径一致）
const COOLDOWN_SECONDS = 60

export interface SmsSliderProps {
  /** 收件手机号（发送前先校验格式） */
  phone: string
  /**
   * 手机号无效时的提示文案；null/undefined = 有效。
   * 不传则用内置正则校验。
   */
  phoneError?: string | null
  /** 短信发送成功后的额外副作用 */
  onSent?: () => void
  /** 配色：light=登录卡片（默认），dark=设置面板（深底） */
  tone?: "light" | "dark"
  /** 触发按钮 id（wiring 测试锚点：login-sms-slider / settings-sms-slider） */
  id?: string
  /** 触发按钮额外 className（登录页靠 login.css 的既有规则，不需要传） */
  triggerClassName?: string
  /** 触发按钮文案（默认「获取验证码」） */
  triggerText?: string
  /** 验证码用途；旧调用默认为登录，绑定/换号必须显式指定。 */
  purpose?: "login" | "bind_phone" | "reset_password"
}

const CAPTCHA_VARS = {
  light: {
    "--rcsc-bg-color": "#f8fafc",
  } as React.CSSProperties,
  dark: {
    "--rcsc-bg-color": "rgba(255,255,255,0.06)",
    "--rcsc-border-color": "rgba(255,255,255,0.14)",
    "--rcsc-text-color": "#d4d4d8",
    "--rcsc-button-bg-color": "rgba(255,255,255,0.08)",
    "--rcsc-button-hover-color": "rgba(255,255,255,0.16)",
    "--rcsc-button-color": "#a78bfa",
  } as React.CSSProperties,
}

/** 138****8000：弹窗里提示"发给谁"，手机号本身没必要整串回显 */
function maskPhone(phone: string): string {
  return phone.trim().replace(/^(\d{3})\d{4}(\d{4})$/, "$1****$2")
}

export default function SmsSlider({
  phone,
  phoneError,
  onSent,
  tone = "light",
  id,
  triggerClassName,
  triggerText = "获取验证码",
  purpose = "login",
}: SmsSliderProps) {
  const [open, setOpen] = useState(false)
  const [cooldown, setCooldown] = useState(0)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const actionRef = useRef<ActionType | undefined>(undefined)
  // 当前题目的 id：request() 成功时记下，onVerify 时作为「这题的答案」提交
  const challengeIdRef = useRef<string | null>(null)
  const cooldownTimerRef = useRef<ReturnType<typeof setInterval> | null>(null)

  useEffect(() => {
    return () => {
      if (cooldownTimerRef.current) clearInterval(cooldownTimerRef.current)
    }
  }, [])

  const closeModal = useCallback(() => {
    setOpen(false)
    // 关窗后把焦点还给触发按钮：键盘用户不必再 Tab 一圈找回来
    triggerRef.current?.focus({ preventScroll: true })
  }, [])

  // 弹窗打开时：Esc 关闭 + 锁滚动（锁的是 body，弹窗挂载在 body 上）
  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeModal()
    }
    document.addEventListener("keydown", onKeyDown)
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = "hidden"
    return () => {
      document.removeEventListener("keydown", onKeyDown)
      document.body.style.overflow = previousOverflow
    }
  }, [open, closeModal])

  const startCooldown = useCallback(() => {
    // **同步**先置 60，不等 setState 落地，否则用户能在 React 提交前再点一次，
    // 并发发出第二条短信。
    setCooldown(COOLDOWN_SECONDS)
    if (cooldownTimerRef.current) clearInterval(cooldownTimerRef.current)
    cooldownTimerRef.current = setInterval(() => {
      setCooldown((prev) => {
        if (prev <= 1) {
          if (cooldownTimerRef.current) clearInterval(cooldownTimerRef.current)
          cooldownTimerRef.current = null
          return 0
        }
        return prev - 1
      })
    }, 1000)
  }, [])

  /** 点击「获取验证码」：先自己校验手机号，避免弹窗打开后才发现号码不对 */
  const handleTrigger = useCallback(() => {
    const invalidPhone =
      phoneError ?? (isAcceptablePhone(phone) ? null : "请输入有效的手机号")
    if (invalidPhone) {
      toast.error(invalidPhone)
      return
    }
    setOpen(true)
  }, [phone, phoneError])

  /** 取一张新题（弹窗里的 rc-slider-captcha 挂载/刷新时调用） */
  const request = useCallback(async () => {
    const res = await fetch("/api/auth/captcha")
    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      throw new Error(data.error || "验证码加载失败，请重试")
    }
    challengeIdRef.current = data.id
    // 服务端几何与库默认一致（320x160 / 拼图宽 60），不做缩放 ——
    // VerifyParam.x 就是原始像素位移，无需换算。
    return { bgUrl: data.background as string, puzzleUrl: data.puzzle as string }
  }, [])

  /** 拖动完成：服务端判分并发送短信。resolve=成功，reject=失败（自动换题）。 */
  const onVerify = useCallback(
    async (data: VerifyParam) => {
      if (!challengeIdRef.current) {
        throw new Error("验证码未就绪，请重试")
      }

      const res = await fetch("/api/auth/send-sms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone: phone.trim(),
          purpose,
          captcha: {
            id: challengeIdRef.current,
            x: data.x,
            duration: data.duration,
            trail: Array.isArray(data.trail)
              ? data.trail.slice(0, MAX_TRAIL_POINTS)
              : [],
          },
        }),
      })
      const result = await res.json().catch(() => ({}))

      if (!res.ok) {
        if (result.captchaFailed === true) {
          // 人机没过（题目过期/已用/判分不过）：reject 让控件自动换题重试，
          // 弹窗保持打开 —— 用户就在弹窗前，重拖一次比重新点按钮快。
          throw new Error(result.error || "人机验证未通过，请重试")
        }
        // 业务失败（限流/短信服务问题）：人机已经过了，用户在弹窗里无事可做，
        // 关掉并提示。重新点「获取验证码」会拿到一张新题。
        toast.error(result.error || "发送验证码失败，请重试")
        closeModal()
        return
      }

      toast.success(result.message || "验证码已发送")
      startCooldown()
      onSent?.()
      closeModal()
    },
    [phone, startCooldown, onSent, closeModal],
  )

  const isDark = tone === "dark"

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        id={id}
        className={triggerClassName}
        disabled={cooldown > 0}
        aria-haspopup="dialog"
        onClick={handleTrigger}
      >
        {cooldown > 0 ? `${cooldown}s 后重发` : triggerText}
      </button>

      {open &&
        createPortal(
          <div
            className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-950/50 p-3 backdrop-blur-[2px]"
            // 只在遮罩本身按下时才关：否则从弹窗内按下、拖到遮罩上松开也会误关
            //（拖动滑块时手滑出弹窗是最常见的情形）。
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) closeModal()
            }}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby={`${id ?? "sms-captcha"}-title`}
              className={cn(
                "relative w-[340px] max-w-full rounded-2xl p-2.5 shadow-2xl",
                isDark
                  ? "border border-white/10 bg-zinc-900 text-zinc-100"
                  : "bg-white text-slate-900",
              )}
            >
              <button
                type="button"
                aria-label="关闭"
                onClick={closeModal}
                className={cn(
                  "absolute right-2 top-2 rounded-full p-1.5 transition-colors",
                  isDark
                    ? "text-zinc-500 hover:bg-white/10 hover:text-zinc-200"
                    : "text-slate-400 hover:bg-slate-100 hover:text-slate-600",
                )}
              >
                <X className="h-4 w-4" />
              </button>

              <h4
                id={`${id ?? "sms-captcha"}-title`}
                className="px-1 pr-8 text-[15px] font-semibold"
              >
                安全验证
              </h4>
              <p
                className={cn(
                  "mb-2 mt-1 px-1 text-xs leading-5",
                  isDark ? "text-zinc-400" : "text-slate-500",
                )}
              >
                拖动滑块，把图形对齐到缺口。验证通过后向 {maskPhone(phone) || "你的手机号"}{" "}
                发送短信验证码。
              </p>

              <div
                className="flex justify-center"
                style={CAPTCHA_VARS[tone]}
                data-testid="sms-captcha-stage"
              >
                <SliderCaptcha
                  actionRef={actionRef}
                  mode="embed"
                  request={request}
                  onVerify={onVerify}
                  // autoRefreshOnError 默认 true：onVerify reject 后自动换题重试
                  tipText={{ default: "按住滑块，拖动对齐图形缺口" }}
                  style={{ width: "100%" }}
                />
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  )
}
