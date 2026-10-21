/**
 * 免费时长的状态查询（GET）与练习心跳（POST）。
 *
 * 免费额度口径：每天 30 分钟（lib/free-time 是数值事实源），全站课程完整可用。
 * 心跳不携带任何秒数 —— 服务端按 now - last_beat_at 自量入账，见 lib/free-time-server。
 *
 * 会员：freeTime 恒为 null（「不限时长」），练习页据此不启动心跳、不显示倒计时。
 */

import { NextResponse } from "next/server"
import { eq } from "drizzle-orm"
import { db } from "@/lib/db"
import { users } from "@/lib/db/schema"
import { getSession } from "@/lib/auth/session"
import { checkAndExpirePro } from "@/lib/subscription"
import { beatFreeTime, loadFreeTimeState } from "@/lib/free-time-server"

async function resolveIsPro(userId: string): Promise<boolean> {
  const revoked = await checkAndExpirePro(userId)
  if (!db) return false
  const [row] = await db.select({ isPro: users.isPro }).from(users).where(eq(users.id, userId)).limit(1)
  return revoked ? false : !!row?.isPro
}

export async function GET() {
  const session = await getSession()
  if (!session) return NextResponse.json({ error: "请先登录" }, { status: 401 })
  const isPro = await resolveIsPro(session.userId)
  // 会员「不限时长」：freeTime 为 null，客户端据此不启动心跳、不显示倒计时。
  if (isPro) return NextResponse.json({ freeTime: null })
  const freeTime = await loadFreeTimeState(session.userId, false)
  return NextResponse.json({ freeTime })
}

export async function POST() {
  const session = await getSession()
  if (!session) return NextResponse.json({ error: "请先登录" }, { status: 401 })
  const isPro = await resolveIsPro(session.userId)
  // 会员练习不入账（表里不写他们的行）：直接回 null。
  if (isPro) return NextResponse.json({ freeTime: null })
  const freeTime = await beatFreeTime(session.userId)
  return NextResponse.json({ freeTime })
}
