"use client"

/**
 * 手机号绑定弹窗（软引导）。
 *
 * 为什么是弹窗、且可跳过（2026-10-26 用户决定）：
 *   原先是硬拦截 —— 微信扫码/授权登录成功后，服务端直接把人送去 `/login?bind=1`，
 *   于是用户扫完码看到的是**又一张手机号+验证码表单**。生产数据里这一步的后果
 *   很明确：两个扫码用户都在 1~4 分钟内改用手机号**重新注册**，一次扫码产出两个
 *   账号（9eec663a→6b07d5f7、d7447ecb→b19074cc）。扫码成功这件事没有任何确定感，
 *   用户以为没登上，于是走了自己唯一熟悉的那条路。
 *
 * 现在的形态：扫码成功 → 就地弹一个说明清楚的窗，「绑定 / 暂不绑定」两条路都通。
 * 手机号仍然重要（它是把微信号与手机号账号认成同一个人的唯一凭据），所以**要劝**，
 * 但不再用"不绑就进不去"的方式劝。
 *
 * 交互上刻意**只留两个出口**（没有 X、没有点遮罩关闭、没有 Esc）：
 *   · 每一条退出路径都是用户明确的选择，埋点因此干净 —— bind_prompt_shown 之后
 *     必然恰好落进 bind_completed 或 bind_skipped 之一，不会有"关掉了但不知道
 *     算什么"的第三态；
 *   · 登录页那一路，弹窗关掉就必须跳转，否则用户停在「正在跳转…」的死屏上；
 *     不做隐式关闭就不存在"关了但没走"的中间态；
 *   · 弹窗里还嵌着 SmsSlider 的人机验证弹窗（它自己也监听 Esc）—— 两个弹窗
 *     抢 Esc 会互相误关。
 *
 * 三个打点（bind_prompt_shown / bind_skipped / bind_completed）是这次改造的度量
 * 基础：没有它们就说不清软引导到底比硬拦截好还是差。
 */

import { useCallback, useEffect, useState } from "react"
import { createPortal } from "react-dom"
import { useRouter } from "next/navigation"
import { Phone, Loader2, Check } from "lucide-react"
import { toast } from "sonner"
import { track } from "@/lib/analytics"
import SmsSlider from "@/components/auth/SmsSlider"

const PHONE_REGEX = /^1[3-9]\d{9}$/

export interface WeChatBindModalProps {
  open: boolean
  /** 弹窗收起（绑定成功或跳过之后由组件内部先调它，父组件据此清状态）。 */
  onClose: () => void
  /**
   * 绑定成功/跳过后要去的地址。默认 `/home`。
   *
   * 扫码登录那一路会传 `/home?login_success=wechat&new_user=1` —— 带上它，
   * 用户进站后仍能看到「微信登录成功」与新人引导，参数由服务端决定，别在这里重造。
   */
  afterBindPath?: string
  /** 引导来源：扫码后弹的，还是进站后弹的。只用于区分埋点口径。 */
  source?: "qr_login" | "home_entry" | "login_page"
}

export function WeChatBindModal({
  open,
  onClose,
  afterBindPath,
  source = "qr_login",
}: WeChatBindModalProps) {
  const router = useRouter()
  const [phone, setPhone] = useState("")
  const [code, setCode] = useState("")
  const [submitting, setSubmitting] = useState(false)
  const [done, setDone] = useState(false)

  const destination = afterBindPath ?? "/home"

  // 每次打开记一次"引导触达"。放在 open 变化上而不是挂载上：站内那个引导
  // 组件是常驻挂载的，挂载打点会把同一次浏览记成很多次。
  useEffect(() => {
    if (!open) return
    track("bind_prompt_shown", { source })
  }, [open, source])

  const go = useCallback(
    (path: string) => {
      router.push(path)
      // 服务端要重新取一遍用户（phone 变了 / 引导该消失了），否则弹窗关掉后
      // layout 里那份 serverUser 还是旧的，刷新一下又弹出来。
      router.refresh()
    },
    [router],
  )

  /** 跳过：软引导的出口，用户可以先不绑，之后在 /home/settings 随时补。 */
  const handleSkip = useCallback(() => {
    track("bind_skipped", { source })
    onClose()
    go(destination)
  }, [source, onClose, go, destination])

  const handleSubmit = useCallback(async () => {
    const p = phone.trim()
    const c = code.trim()

    if (!PHONE_REGEX.test(p)) {
      toast.error("请输入有效的手机号")
      return
    }
    if (c.length !== 6) {
      toast.error("请输入6位验证码")
      return
    }

    setSubmitting(true)
    try {
      // 复用既有的绑定接口：撞号转移、限流、验证码校验全在服务端，
      // 弹窗不做第二套判定（两套判定迟早会不一致）。
      const res = await fetch("/api/auth/bind/phone", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: p, code: c }),
      })
      const data = await res.json().catch(() => ({}))

      if (!res.ok) {
        // PHONE_TAKEN 的 message 是服务端给出的具体原因（例如这个微信号已经
        // 练过内容 → 不能自动合并，需要联系客服），比任何通用文案都有用，原样展示。
        toast.error(data.error || "绑定失败，请重试")
        return
      }

      track("bind_completed", { source, switched: Boolean(data.switched) })
      setDone(true)
      toast.success(
        data.switched ? "已登录你的手机号账号，微信也绑上了" : "手机号绑定成功",
      )
      // 让「绑定成功」这一帧先画出来再跳，否则用户看不到任何反馈
      setTimeout(() => {
        onClose()
        go(destination)
      }, 700)
    } catch {
      toast.error("绑定失败，请重试")
    } finally {
      setSubmitting(false)
    }
  }, [phone, code, source, onClose, go, destination])

  if (!open) return null

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="wechat-bind-title"
    >
      <div
        className="relative w-full max-w-[360px] rounded-2xl p-5 shadow-2xl"
        style={{ background: "var(--card)", border: "1px solid var(--border)" }}
      >
        <div className="flex flex-col items-center gap-1.5 pb-4">
          <div
            className="mb-1 flex h-12 w-12 items-center justify-center rounded-full"
            style={{ background: "rgba(34,197,94,0.14)" }}
          >
            {done ? (
              <Check className="h-6 w-6 text-emerald-500" aria-hidden />
            ) : (
              <Phone className="h-5 w-5 text-emerald-500" aria-hidden />
            )}
          </div>
          <h2 id="wechat-bind-title" className="text-[17px] font-bold text-foreground">
            {done ? "绑定成功" : "微信登录成功"}
          </h2>
          <p className="text-center text-[13px] leading-5 text-muted-foreground">
            {done
              ? "以后用微信或手机号都能进同一个账号"
              : "绑定手机号后，用微信或手机号都能进同一个账号，学习记录不会分家"}
          </p>
        </div>

        {done ? (
          <div className="flex items-center justify-center gap-2 py-3 text-[13px] text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            正在进入…
          </div>
        ) : (
          <>
            <div className="space-y-2.5">
              <div
                className="flex items-center gap-2 rounded-lg border px-3"
                style={{ borderColor: "var(--border)" }}
              >
                <span className="shrink-0 text-xs text-muted-foreground">+86</span>
                <input
                  value={phone}
                  onChange={(e) => setPhone(e.target.value.replace(/\D/g, ""))}
                  maxLength={11}
                  inputMode="numeric"
                  placeholder="输入手机号"
                  aria-label="手机号"
                  className="min-w-0 flex-1 bg-transparent py-2.5 text-sm text-foreground placeholder:text-muted-foreground/50 focus:outline-none"
                />
              </div>

              <div
                className="flex items-center gap-2 rounded-lg border px-3"
                style={{ borderColor: "var(--border)" }}
              >
                <input
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
                  maxLength={6}
                  inputMode="numeric"
                  placeholder="验证码"
                  aria-label="验证码"
                  className="min-w-0 flex-1 bg-transparent py-2.5 text-sm text-foreground placeholder:text-muted-foreground/50 focus:outline-none"
                />
                {/* 「获取验证码」走的是全站同一个 SmsSlider（图形人机弹窗 → 服务端判分
                    → 才真发短信）。深色配色因为弹窗在 /home 的深色主题下也要能看。 */}
                <SmsSlider
                  phone={phone}
                  id="bind-modal-sms-slider"
                  tone="dark"
                  triggerClassName="shrink-0 rounded-md px-2 py-1 text-[12px] font-medium text-[#2563eb] transition-opacity hover:opacity-80 disabled:cursor-not-allowed disabled:opacity-50"
                />
              </div>
            </div>

            <button
              type="button"
              onClick={handleSubmit}
              disabled={submitting}
              className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-semibold text-white transition-all disabled:opacity-60"
              style={{
                background: "linear-gradient(135deg, #7c3aed, #a855f7)",
                boxShadow: "0 0 16px rgba(124,58,237,0.25)",
              }}
            >
              {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              绑定并进入
            </button>

            <button
              type="button"
              onClick={handleSkip}
              className="mt-2 w-full py-2 text-[12px] text-muted-foreground transition-colors hover:text-foreground/70"
            >
              暂不绑定，直接进入
            </button>
          </>
        )}
      </div>
    </div>,
    document.body,
  )
}

export default WeChatBindModal
