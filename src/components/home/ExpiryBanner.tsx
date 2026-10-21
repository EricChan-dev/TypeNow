"use client"

import { useState, useEffect, useRef } from "react"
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
/** 付费档到期前 3 天开始提醒。体验档不在这里 —— trial 全程由 TrialPromoBanner 倒计时。 */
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
  const [dismissed, setDismissed] = useState(false)
  const [countdown, setCountdown] = useState("")
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null)

  const expiresAt = proExpires ? new Date(proExpires).getTime() : null

  // trial 档整段交给 TrialPromoBanner（它带全程倒计时）；这里只管付费档，合伙人例外。
  const shouldShow =
    !dismissed &&
    memberTier !== "trial" &&
    memberTier !== "partner" &&
    memberTier !== "free" &&
    expiresAt !== null &&
    expiresAt - Date.now() < THREE_DAYS_MS &&
    expiresAt > Date.now()

  useEffect(() => {
    const today = new Date().toDateString()
    const stored = sessionStorage.getItem(STORAGE_KEY)
    if (stored === today) setDismissed(true)
  }, [])

  useEffect(() => {
    if (!shouldShow || expiresAt === null) return

    function tick() {
      setCountdown(formatCountdown(expiresAt! - Date.now()))
    }
    tick()
    intervalRef.current = setInterval(tick, 1000)
    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current)
    }
  }, [shouldShow, expiresAt])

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
