"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { TRIAL_DAYS } from "@/lib/trial-days"
import { trackTrialClaimed } from "@/lib/analytics"
import { markTrialClaimed } from "@/lib/trial-status-client"

/**
 * 「免费领取 N 天体验会员」按钮 —— 顶部横幅与会员中心共用。
 *
 * 领取成功后 `router.refresh()`：会员身份是服务端算出来的（`getUser`），
 * 不刷新的话按钮不会消失、卡片上还会写着「免费版」，用户会以为没领上。
 */
export function TrialClaimButton({
  className = "",
  label,
}: {
  className?: string
  /** 覆盖默认文案（默认「免费领取 3 天体验会员」） */
  label?: string
}) {
  const router = useRouter()
  const [claiming, setClaiming] = useState(false)

  return (
    <button
      type="button"
      disabled={claiming}
      onClick={async () => {
        if (claiming) return
        setClaiming(true)
        try {
          const res = await fetch("/api/trial/claim", { method: "POST" })
          if (res.ok) {
            trackTrialClaimed(TRIAL_DAYS)
            // 让页面上所有「免费领 / 开通会员」引导立刻切成已开通态
            markTrialClaimed()
            toast.success(`已领取 ${TRIAL_DAYS} 天体验会员`)
            router.refresh()
          } else {
            const data = await res.json().catch(() => null)
            toast.error(data?.error ?? "领取失败，请稍后再试")
            // 409 = 已领过 / 已是会员：本地状态过时了，刷新一次让入口让位
            if (res.status === 409) router.refresh()
          }
        } catch {
          toast.error("网络异常，请稍后再试")
        } finally {
          setClaiming(false)
        }
      }}
      className={className}
    >
      {claiming ? "领取中…" : (label ?? `免费领取 ${TRIAL_DAYS} 天体验会员`)}
    </button>
  )
}
