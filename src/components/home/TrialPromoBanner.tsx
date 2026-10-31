"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { isImmersivePracticeRoute } from "@/lib/immersive-route"
import { formatTrialCountdown, trialBannerState } from "@/lib/trial-banner"
import { TRIAL_DAYS } from "@/lib/trial-days"
import { FREE_PRACTICE_MINUTES_PER_DAY } from "@/lib/free-time"
import { PLANS, formatYuan } from "@/lib/pricing"
import { TrialClaimButton } from "@/components/home/TrialClaimButton"

/**
 * 全站顶部的体验会员入口条。
 *
 * 为什么要有它：`/api/trial/claim` 这个「免费领 3 天」的动作此前只有两个入口 ——
 * 首页的 WelcomeTrialModal（每个会话弹一次）和练习页的时长付费墙（时长用完才出现）。
 * 前者容易被关掉、后者要用户先投入几分钟。真正想领的人找不到入口，所以这里补一条
 * 常驻提示：**未领过就一直显示**，领过之后在整个体验期内继续显示倒计时引导付费。
 *
 * 2026-10-21：体验会员不再弹窗（WelcomeTrialModal 已删），本横幅成为唯一的全站入口，
 * 且**全程**显示 —— 原「剩 1 天以内让位 ExpiryBanner」的门槛已删（用户要求体验期内
 * 顶部始终有带倒计时的引导）；ExpiryBanner 已不再处理 trial 档，两条不会叠加。
 *
 * 两种状态互斥：
 *   1. 未领取（trial_available）  → 「免费领取 3 天体验会员」+ 按钮
 *   2. 体验会员有效期内          → 「体验会员 · 剩余 N天 hh:mm:ss」+ 升级
 *   3. 其余（付费会员 / 合伙人 / 已过期）→ 不渲染
 *
 * 2026-11（用户纠正）：曾按「领完就别占着顶部」把倒计时态整条删掉，连 lib/trial-banner
 * 一起删了。用户随后澄清：**体验期内的倒计时必须保留**（会员要知道还剩几天），
 * 该去掉的是**学习内容里的会员钩子**（课程详情 / 句子讲解里那些「开通会员」引导）。
 * 已原样恢复。注意：顶部横幅是体验期唯一的到期提示（ExpiryBanner 只管付费档），
 * 删掉它等于会员在整个体验期内看不到还剩多久 —— 别再删第二次。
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
  // 「now」既是 trialBannerState 的入参也是倒计时的秒针：每秒推进一次重算。
  const [now, setNow] = useState(() => Date.now())

  const state = trialBannerState(trialAvailable, memberTier, proExpires, new Date(now))
  const counting = state?.kind === "remaining"

  // 倒计时秒针。横幅不在倒计时态（未领取 / 非体验会员）时不花这个 interval。
  useEffect(() => {
    if (!counting) return
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [counting])

  // 练习页是全屏沉浸界面，顶部多一行会把正在打的句子往下顶（同 ExpiryBanner）。
  if (isImmersivePracticeRoute(pathname)) return null
  if (!state) return null

  return (
    <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 px-4 py-2 text-sm font-medium bg-gradient-to-r from-amber-500/15 to-orange-500/15 border-b border-amber-500/25">
      {state.kind === "claim" ? (
        <>
          <span className="text-foreground/80">
            {/*
              口径必须与首屏弹窗（TrialWelcomeModal）一致：**不限时长 + 全站随便练**。
              旧文案是「解锁全部课程」——只说了课程范围、没说时长，而免费档的痛点在
              每天 30 分钟，不提这一条用户就感受不到体验的价值。

              「新用户福利 ·」只在 ≥sm 显示：390px 宽的手机上带着它整条会从 65px
              涨到 85px（文字多占一行、按钮被挤到下一行），横幅越矮越好 ——
              它压在每一页顶上。窄屏留「🎁 免费领 3 天…」信息一点没少。
            */}
            🎁<span className="hidden sm:inline"> 新用户福利 ·</span> 免费领 {TRIAL_DAYS}{" "}
            天体验会员，不限时长、全站随便练
            {/*
              「免费多少 / 多少钱」压在次要位置（≥lg 才显示）。

              依据：小咪近 30 天首问里 9/11 条都在问这两件事 —— 用户不是不关心，
              是页面上找不到。这里不新增横幅（横幅越矮越好，它压在每一页顶上），
              只用一条 muted 文字挂在后面；窄屏隐藏，避免把整条挤成两行。
              价格从 lib/pricing 取，不写字面量。
            */}
            <span className="hidden lg:inline text-xs font-normal text-muted-foreground">
              （免费档每天 {FREE_PRACTICE_MINUTES_PER_DAY} 分钟 · 月卡{" "}
              {(() => {
                const monthly = PLANS.find((p) => p.key === "monthly")
                return monthly ? formatYuan(monthly.firstAmount) : "详见会员页"
              })()}
              起）
            </span>
          </span>
          <TrialClaimButton
            className="rounded-lg bg-accent text-primary-foreground hover:bg-accent/90 text-xs px-3 py-1 font-semibold transition-colors disabled:opacity-60 shrink-0"
            label="立即领取"
          />
        </>
      ) : (
        <>
          <span className="text-foreground/80">
            🎁 体验会员 · 剩余{" "}
            <span className="font-mono font-bold text-amber-600">
              {formatTrialCountdown(state.expiresAt, now)}
            </span>
          </span>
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
