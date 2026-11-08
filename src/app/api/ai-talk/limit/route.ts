/**
 * GET /api/ai-talk/limit —— 今日 AI 口语对话额度。
 *
 * 与 /api/youdao/evaluate/limit 的做法一致：额度快照单独一条轻量接口，
 * 让入口页/对话页在**开口之前**就能显示剩余次数，而不是等被 429 拒绝。
 */
import { NextResponse } from "next/server"
import { eq } from "drizzle-orm"
import { getSession } from "@/lib/auth/session"
import { db } from "@/lib/db"
import { users } from "@/lib/db/schema"
import { isProActive } from "@/lib/subscription"
import {
  FREE_AI_TALK_PER_DAY,
  PRO_AI_TALK_PER_DAY,
  aiTalkQuotaExhaustedMessage,
} from "@/lib/membership-benefits"
import { getAiTalkQuota } from "@/lib/ai-talk/quota"

export async function GET() {
  const session = await getSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const [viewer] = await db
    .select({
      isPro: users.isPro,
      proExpires: users.proExpires,
      isPartner: users.isPartner,
      trialClaimedAt: users.trialClaimedAt,
    })
    .from(users)
    .where(eq(users.id, session.userId))
    .limit(1)

  const isPro = isProActive(viewer)
  const quota = await getAiTalkQuota(
    session.userId,
    isPro,
    FREE_AI_TALK_PER_DAY,
    PRO_AI_TALK_PER_DAY,
  )
  return NextResponse.json({
    ok: true,
    isPro,
    ...quota,
    allowed: quota.remaining > 0,
    message: quota.remaining > 0 ? "" : aiTalkQuotaExhaustedMessage(isPro),
  })
}
