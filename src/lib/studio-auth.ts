/**
 * 孵化间的**服务端**权限判定。
 *
 * 与 `lib/studio.ts` 的分工：那个文件是纯逻辑（提示词、解析、质量关卡），
 * 不碰数据库和 session —— 所以它能被单测直接 import。这里负责「这次请求是谁、
 * 他配不配用」，只在路由里调用。
 *
 * 口径与首页 layout 的 `memberTier` 完全一致（partner / monthly / yearly / trial / free）：
 * 入口对「所有会员」开放，**不含免费会员和体验会员**。两处各写一份判定，
 * 迟早会分裂成「侧栏看得到、接口 403」或反过来，所以 tier 解析只写在这里，
 * home/layout 与接口都从这里取。
 */

import { and, eq } from "drizzle-orm"
import { db } from "@/lib/db"
import { users } from "@/lib/db/schema"
import { getSession } from "@/lib/auth/session"
import { getActiveSubscription, isProActive } from "@/lib/subscription"
import { canUseStudio } from "@/lib/studio-tier"

export type MemberTier = "partner" | "monthly" | "quarterly" | "yearly" | "trial" | "free"

/**
 * 解析某个用户的会员档位。
 *
 * 顺序照抄 home/layout：合伙人 > 在期订阅 > 体验 > 免费。
 * 失败一律退到 "free"（宁可少给权限，不要误放行）。
 */
export async function resolveMemberTier(userId: string): Promise<MemberTier> {
  if (!db) return "free"
  const [row] = await db
    .select({
      isPro: users.isPro,
      proExpires: users.proExpires,
      isPartner: users.isPartner,
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1)
  if (!row) return "free"
  if (row.isPartner) return "partner"
  if (!isProActive(row)) return "free"
  const sub = await getActiveSubscription(userId)
  const plan = sub?.plan
  if (plan === "monthly" || plan === "quarterly" || plan === "yearly" || plan === "partner") {
    return plan
  }
  // 在期但没有订阅记录 = 体验会员（与 layout 的 `?? "trial"` 同口径）
  return "trial"
}

export interface StudioAccess {
  userId: string
  tier: MemberTier
}

/**
 * 孵化间的准入检查。
 *
 * 返回 `null` 表示未登录；返回 `{ tier }` 时调用方仍需自己判断
 * `canUseStudio(tier)` —— 把「未登录」和「会员档位不够」分开，接口才能给出
 * 401 与 403 两种不同响应，前端也能分别引导（登录 / 升级会员）。
 */
export async function getStudioAccess(): Promise<StudioAccess | null> {
  const session = await getSession()
  if (!session) return null
  const tier = await resolveMemberTier(session.userId)
  return { userId: session.userId, tier }
}

/** 便捷判定：已登录 + 档位够。 */
export async function hasStudioAccess(): Promise<StudioAccess | null> {
  const access = await getStudioAccess()
  if (!access) return null
  return canUseStudio(access.tier) ? access : null
}

/** 管理员判定（复用后台同一套：users.role）。 */
export async function isStudioReviewer(userId: string): Promise<boolean> {
  if (!db) return false
  const [row] = await db
    .select({ role: users.role })
    .from(users)
    .where(and(eq(users.id, userId)))
    .limit(1)
  return row?.role === "admin"
}
