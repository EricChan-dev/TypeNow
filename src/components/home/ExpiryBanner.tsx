"use client"

import { useState, useEffect } from "react"
import type { MemberTier } from "@/lib/pricing"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { X } from "lucide-react"
import { isImmersivePracticeRoute } from "@/lib/immersive-route"


interface ExpiryBannerProps {
  memberTier: MemberTier
  proExpires: string | null
}

const STORAGE_KEY = "expiry_banner_dismissed"
/**
 * 付费档到期前 3 天开始提醒。
 *
 * 体验档（trial）不在这里：2026-11 起顶部那条体验横幅只对**还没领过**的人显示，
 * 领取后整条消失，所以体验期内没有「快到期」的黄条 —— 到期时间可以在会员信息
 * 弹窗/会员中心查到。这里专职服务付费档，两者不会叠加。
 */
const THREE_DAYS_MS = 3 * 24 * 60 * 60 * 1000

function formatCountdown(ms: number): string {
  if (ms <= 0) return "00:00:00"
  const totalSecs = Math.floor(ms / 1000)
  const h = Math.floor(totalSecs / 3600)
  const m = Math.floor((totalSecs % 3600) / 60)
  const s = totalSecs % 60
  return [h, m, s].map((v) => String(v).padStart(2, "0")).join(":")
}

export function ExpiryBanner({ memberTier, proExpires }: ExpiryBannerProps) {
  const pathname = usePathname()
  const [dismissed, setDismissed] = useState(() => {
    // 当天已手动关过 → 不再出现。用惰性初始化读 sessionStorage，而不是
    // effect 里同步 setState（react-hooks/set-state-in-effect 会拦）。
    // SSR 首帧 typeof window 守住；横幅本体反正要等倒计时就绪才渲染，无 hydration 差异。
    if (typeof window === "undefined") return false
    return sessionStorage.getItem(STORAGE_KEY) === new Date().toDateString()
  })
  // 「now」既是到期判定的时针也是倒计时的秒针：
  // Date.now() 不纯，render 期只消费 state，推进交给下面的 interval。
  const [now, setNow] = useState(() => Date.now())
  const expiresAt = proExpires ? new Date(proExpires).getTime() : null

  // 只管付费档，合伙人例外（trial 与 free 一律跳过）。
  // 时间无关的判定先算出来，interval 只为可能展示横幅的用户跑。
  const candidate =
    !dismissed &&
    memberTier !== "trial" &&
    memberTier !== "partner" &&
    memberTier !== "free" &&
    expiresAt !== null

  useEffect(() => {
    if (!candidate) return
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [candidate])

  // 付费档到期前 3 天开始提醒（THREE_DAYS_MS）。
  const shouldShow =
    candidate && expiresAt !== null && expiresAt - now < THREE_DAYS_MS && expiresAt > now
  const countdown = shouldShow && expiresAt !== null ? formatCountdown(expiresAt - now) : ""

  // 练习页是全屏沉浸界面，横幅会占掉一行、把正在打的句子往下顶，进来就退出渲染
  if (!shouldShow || isImmersivePracticeRoute(pathname)) return null

  function handleDismiss() {
    sessionStorage.setItem(STORAGE_KEY, new Date().toDateString())
    setDismissed(true)
  }

  return (
    <div className="w-full flex items-center justify-center gap-3 py-2 px-4 text-sm font-medium bg-gradient-to-r from-amber-500/15 to-orange-500/15 border-b border-amber-500/25">
      <span className="text-foreground/80">👑 会员专属优惠 · 会员即将到期，剩余</span>
      <span className="font-mono font-bold text-amber-600">{countdown}</span>
      <Link
        href="/home/membership"
        className="rounded-lg bg-accent text-primary-foreground hover:bg-accent/90 text-xs px-3 py-1 font-semibold transition-colors shrink-0"
      >
        立即续费
      </Link>
      <button
        onClick={handleDismiss}
        className="shrink-0 p-1 rounded text-foreground/30 hover:text-foreground/60 transition-colors"
        aria-label="关闭"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  )
}
