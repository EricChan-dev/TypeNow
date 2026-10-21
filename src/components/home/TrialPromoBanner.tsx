"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { isImmersivePracticeRoute } from "@/lib/immersive-route"
import { trialBannerState } from "@/lib/trial-banner"
import { TRIAL_DAYS } from "@/lib/trial-days"
import { TrialClaimButton } from "@/components/home/TrialClaimButton"

/**
 * 全站顶部的体验会员入口条。
 *
 * 为什么要有它：`/api/trial/claim` 这个「免费领 3 天」的动作此前只有两个入口 ——
 * 首页的 WelcomeTrialModal（每个会话弹一次）和练习页的试学墙（练到第 6 句才出现）。
 * 前者容易被关掉、后者要用户先投入几分钟。真正想领的人找不到入口，所以这里补一条
 * 常驻提示：**未领过就一直显示**，领过之后改为显示剩余天数 + 升级入口。
 *
 * 三种状态互斥：
 *   1. 未领取（trial_available）      → 「免费领取 3 天体验会员」+ 按钮
 *   2. 体验会员且剩余 > 1 天           → 「体验会员 · 剩余 N 天」+ 升级
 *   3. 其余（付费会员 / 合伙人 / 已过期 / 即将到期）→ 不渲染
 *
 * 第 2 条的门槛是「剩余 > 1 天」：体验会员总共只有 3 天，门槛写成 3 天等于
 * 永远不显示；最后 24 小时交给 `ExpiryBanner`（按小时倒计时），两条都渲染
 * 会在顶部叠两行黄条。
 */
export function TrialPromoBanner({
  trialAvailable,
  memberTier,
  proExpires,
}: {
  trialAvailable: boolean
  memberTier: string
  proExpires: string | null
}) {
  const pathname = usePathname()

  // 练习页是全屏沉浸界面，顶部多一行会把正在打的句子往下顶（同 ExpiryBanner）。
  if (isImmersivePracticeRoute(pathname)) return null

  const state = trialBannerState(trialAvailable, memberTier, proExpires)
  if (!state) return null

  return (
    <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 px-4 py-2 text-sm font-medium bg-gradient-to-r from-amber-500/15 to-orange-500/15 border-b border-amber-500/25">
      {state.kind === "claim" ? (
        <>
          <span className="text-foreground/80">
            🎁 新用户福利 · 免费领取 {TRIAL_DAYS} 天体验会员，解锁全部课程
          </span>
          <TrialClaimButton
            className="rounded-lg bg-accent text-primary-foreground hover:bg-accent/90 text-xs px-3 py-1 font-semibold transition-colors disabled:opacity-60 shrink-0"
            label="立即领取"
          />
        </>
      ) : (
        <>
          <span className="text-foreground/80">🎁 体验会员 · 剩余 {state.daysLeft} 天</span>
          <Link
            href="/home/membership"
            className="rounded-lg bg-accent text-primary-foreground hover:bg-accent/90 text-xs px-3 py-1 font-semibold transition-colors shrink-0"
          >
            立即升级
          </Link>
        </>
      )}
    </div>
  )
}
