"use client"

import Link from "next/link"
import { cn } from "@/lib/utils"
import { useTrialStatus } from "@/lib/trial-status-client"
import { TrialClaimButton } from "@/components/home/TrialClaimButton"

/**
 * 「免费额度用完了 → 怎么办」的统一引导。
 *
 * 用户反馈：像「免费账户每节课可试学前 5 句，开通会员解锁全部内容」这种地方，
 * 只陈述限制、不给动作，等于把用户晾在原地。所有这类提示统一挂这一个组件：
 *
 *   · 还没领过体验会员 → 「免费领 3 天体验会员」（点了直接领，不用先跳会员页）
 *   · 已领过 / 已是会员  → 只给「开通会员」，不重复推体验
 *   · 已是付费/合伙人     → 整个不渲染（不给已付费用户看广告）
 *
 * 状态来自 /api/auth/me 的共享单例（lib/trial-status-client）：全站只请求一次，
 * 领取成功后所有引导同时让位。
 *
 * 样式一律由调用方传 class 决定 —— 这些提示分别落在课程详情（浅色卡片）、
 * 练习壳（深色）、AI 小咪气泡（暗色）里，一套写死的配色必然有一处不搭。
 */
export function UpgradeCta({
  className,
  claimClassName,
  upgradeClassName,
  claimLabel = "免费领 3 天体验会员",
  upgradeLabel = "开通会员",
  join = "·",
}: {
  className?: string
  claimClassName?: string
  upgradeClassName?: string
  claimLabel?: string
  upgradeLabel?: string
  /** 两个动作之间的分隔符（不想要可以传空字符串） */
  join?: string
}) {
  const status = useTrialStatus()
  // 状态未知时不渲染：先渲染「开通会员」再变成「免费领」会闪一下，
  // 而且会让已经领过的人误以为还有一次免费机会。
  if (!status || status.isPro) return null

  const actionClass = "underline underline-offset-2 hover:opacity-80"

  return (
    <span className={cn("inline-flex flex-wrap items-center gap-x-1.5 gap-y-1", className)}>
      {status.trialAvailable && (
        <>
          <TrialClaimButton
            className={cn("font-semibold", actionClass, claimClassName)}
            label={claimLabel}
          />
          {join ? <span aria-hidden="true">{join}</span> : null}
        </>
      )}
      <Link href="/home/membership" className={cn("font-semibold", actionClass, upgradeClassName)}>
        {upgradeLabel}
      </Link>
    </span>
  )
}
