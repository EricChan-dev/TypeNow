import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { userFeedback, users } from "@/lib/db/schema"
import { eq } from "drizzle-orm"
import { getSession } from "@/lib/auth/session"
import { checkRateLimit } from "@/lib/rate-limit"

/**
 * 「申请免费开通推广权益」。
 *
 * ── 为什么必须有这个入口 ────────────────────────────────────────────────────
 *
 * 现在的结构是「付 ¥699 合伙人才有推广资格」，这正是《禁止传销条例》第七条(二)
 * 「变相交纳费用…取得加入或者发展其他人员加入的资格」的要件形态。
 *
 * 要让这条不成立，靠改文案不够，必须存在一条**真实可走的不付费路径**：
 * 只要「不交钱也能拿到资格」成立，费用就不再是取得资格的对价，而是会员
 * （真实内容权益）的对价。所以这个接口不是装饰，它是这条合规逻辑的支点。
 *
 * ── 实现取舍 ────────────────────────────────────────────────────────────────
 *
 * · 不新建表：开通量极低（人工审核），复用 `user_feedback` 就能进现有的后台
 *   反馈列表，运营按 `source='partner-apply'` 筛选处理。加一张表要手写迁移、
 *   在生产库执行一次 DDL，为一个低频入口不值得。
 * · 审核后由运营在后台把 `users.is_partner` 置 1（接口见 admin/users/[id]）。
 * · 限流 2 次/小时：防止有人反复提交把后台刷满。
 */
export async function POST(request: Request) {
  if (!db) return NextResponse.json({ error: "服务未配置" }, { status: 500 })

  const session = await getSession()
  if (!session) return NextResponse.json({ error: "请先登录" }, { status: 401 })

  const limit = checkRateLimit("partner-apply-user", session.userId, 2, 3600_000)
  if (!limit.allowed) {
    return NextResponse.json(
      { error: `提交过于频繁，请 ${limit.retryAfter} 秒后再试` },
      { status: 429, headers: { "Retry-After": String(limit.retryAfter ?? 3600) } },
    )
  }

  const [user] = await db
    .select({ isPartner: users.isPartner })
    .from(users)
    .where(eq(users.id, session.userId))
    .limit(1)

  if (!user) return NextResponse.json({ error: "账号不存在" }, { status: 404 })
  if (user.isPartner) {
    return NextResponse.json(
      { error: "你已经拥有推广权益，无需申请", code: "already_partner" },
      { status: 409 },
    )
  }

  // 备注可选。截断到 300 字：后台列表要能一眼看完，也避免把 request body 当存储用。
  const body = (await request.json().catch(() => null)) as { note?: unknown } | null
  const note = typeof body?.note === "string" ? body.note.trim().slice(0, 300) : ""

  await db.insert(userFeedback).values({
    userId: session.userId,
    category: "other",
    content:
      "【合伙人免费开通申请】用户申请免费获得推广权益（不购买会员）。" +
      (note ? `\n申请说明：${note}` : ""),
    source: "partner-apply",
    via: "user",
  })

  return NextResponse.json({ ok: true })
}
