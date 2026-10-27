"use client"

/**
 * 绑定手机号表单（/bind-phone 页的主体）。
 *
 * 为什么是**整页**而不是弹窗（这是 2026-11 硬闸的关键取舍）：
 *   弹窗拦不住任何东西 —— /home 的内容照样被渲染进响应里，关掉遮罩就能用；
 *   JS 失效时更是等于没有闸。整页由服务端 redirect 强制送来，页面本身就是闸。
 *
 * 为什么第一屏先写「微信登录成功」：
 *   2026-10-24 那版硬拦截把用户丢回登录页，用户看到的是又一张手机号表单，
 *   以为没登上，于是 1~4 分钟内重新注册，一次扫码产出两个账号。
 *   现在把「你已经登录了，只差一个手机号」这件事写在最上面，不让历史重演。
 *
 * 表单本身与登录页用同一套组件（SmsSlider → 图形人机校验 → 才发短信），
 * 提交打 /api/auth/bind/phone：撞号转移、限流、验证码校验全在服务端，
 * 这里不做第二套判定（两套判定迟早会不一致）。
 */

import { useCallback, useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { Loader2, Phone } from "lucide-react"
import { toast } from "sonner"
import { track } from "@/lib/analytics"
import SmsSlider from "@/components/auth/SmsSlider"
import { signOutAction } from "@/app/actions/auth"

const PHONE_REGEX = /^1[3-9]\d{9}$/

export function BindPhoneForm({ next }: { next: string }) {
  const router = useRouter()
  const [phone, setPhone] = useState("")
  const [code, setCode] = useState("")
  const [submitting, setSubmitting] = useState(false)

  // 到达这个页面就等于"硬闸被触发了一次"，是硬闸最干净的度量分母。
  useEffect(() => {
    track("bind_prompt_shown", { source: "bind_page" })
  }, [])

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

      track("bind_completed", { source: "bind_page", switched: Boolean(data.switched) })
      toast.success(
        data.switched ? "已登录你的手机号账号，微信也绑上了" : "手机号绑定成功",
      )
      // replace 而不是 push：绑定页不该留在返回栈里（否则用户一按返回又回到闸门）
      router.replace(next)
      router.refresh()
    } catch {
      toast.error("绑定失败，请重试")
    } finally {
      setSubmitting(false)
    }
  }, [phone, code, next, router])

  return (
    <div className="w-full max-w-[380px]">
      <div className="flex flex-col items-center gap-2 pb-6 text-center">
        <div className="mb-1 flex h-14 w-14 items-center justify-center rounded-full bg-emerald-500/10">
          <Phone className="h-6 w-6 text-emerald-500" aria-hidden />
        </div>
        <h1 className="text-[19px] font-bold text-slate-900">微信登录成功</h1>
        <p className="text-[13px] leading-5 text-slate-500">
          还差最后一步：绑定手机号后才能开始学习。
          <br />
          以后用微信或手机号都能进同一个账号，学习记录不会分家。
        </p>
      </div>

      <div className="space-y-2.5">
        <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3">
          <span className="shrink-0 text-xs text-slate-400">+86</span>
          <input
            value={phone}
            onChange={(e) => setPhone(e.target.value.replace(/\D/g, "").slice(0, 11))}
            maxLength={11}
            inputMode="numeric"
            placeholder="输入手机号"
            aria-label="手机号"
            className="min-w-0 flex-1 bg-transparent py-3 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
          />
        </div>

        <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3">
          <input
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
            maxLength={6}
            inputMode="numeric"
            placeholder="验证码"
            aria-label="验证码"
            className="min-w-0 flex-1 bg-transparent py-3 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
          />
          <SmsSlider
            phone={phone}
            id="bind-page-sms-slider"
            triggerClassName="shrink-0 rounded-md px-2 py-1 text-[12px] font-medium text-[#2563eb] transition-opacity hover:opacity-80 disabled:cursor-not-allowed disabled:opacity-50"
          />
        </div>
      </div>

      <button
        type="button"
        onClick={handleSubmit}
        disabled={submitting}
        className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-[#2563eb] py-3 text-sm font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-60"
      >
        {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
        绑定并开始学习
      </button>

      {/* 逃生口：万一是别人的微信号（共用手机、扫码扫错），不能把人卡死在这里。
          这不是「跳过绑定」——退出后仍要重新登录，闸门照旧。 */}
      <p className="mt-4 text-center text-[12px] text-slate-400">
        <button
          type="button"
          onClick={async () => {
            try {
              await signOutAction()
            } catch {
              /* 失败也照样回首页 */
            }
            window.location.href = "/login"
          }}
          className="transition-colors hover:text-slate-600"
        >
          不是我的微信号？退出登录
        </button>
      </p>
    </div>
  )
}

export default BindPhoneForm
