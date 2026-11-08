import { Crown } from "lucide-react"
import { cn } from "@/lib/utils"

export type TierBadgeVariant = "partner" | "member" | "trial" | "free"

export interface TierBadgeInfo {
  variant: TierBadgeVariant
  label: string
}

/**
 * 会员版本徽章信息 —— 侧边栏底部用户区（RefSidebar）与移动端「我的」抽屉
 * （MobileTabBar）共用。
 *
 * 2026-10-23 用户要求：不同版本的会员在头像区展示不同效果（合伙人版 / 会员卡）。
 *   · partner（终身档）→ 合伙人版：金色徽章 + 金色头像环 + 皇冠角标
 *   · monthly/quarterly/yearly → 会员·月/季/年卡：紫色系 + 皇冠角标
 *     （不写成「会员卡·月卡」—— 产品线名已带「卡」，叠字读着别扭）
 *   · trial → 体验会员：青色细环，无皇冠
 *   · free → 普通用户：无装饰，徽章退化为灰字
 */
export function tierBadgeInfo(tier: string): TierBadgeInfo {
  if (tier === "partner") return { variant: "partner", label: "合伙人版" }
  if (tier === "monthly") return { variant: "member", label: "会员·月卡" }
  if (tier === "quarterly") return { variant: "member", label: "会员·季卡" }
  if (tier === "yearly") return { variant: "member", label: "会员·年卡" }
  if (tier === "trial") return { variant: "trial", label: "体验会员" }
  return { variant: "free", label: "普通用户" }
}

/** 版本徽章 pill：合伙人版金 / 会员卡紫 / 体验会员青 / 普通用户纯灰字 */
export function TierBadge({ tier, className }: { tier: string; className?: string }) {
  const info = tierBadgeInfo(tier)
  return (
    <span
      className={cn("tier-badge", `tier-badge--${info.variant}`, className)}
      aria-label={`会员版本：${info.label}`}
    >
      {info.label}
    </span>
  )
}

/** 头像右上角的皇冠角标：只给付费版本（合伙人版 / 会员卡），体验与普通用户没有 */
export function TierAvatarCrown({ variant }: { variant: TierBadgeVariant }) {
  if (variant !== "partner" && variant !== "member") return null
  return (
    <span
      className={cn("tier-avatar-crown", `tier-avatar-crown--${variant}`)}
      aria-hidden="true"
    >
      <Crown strokeWidth={2.5} />
    </span>
  )
}
