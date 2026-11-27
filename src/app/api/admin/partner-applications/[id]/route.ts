import { NextResponse } from "next/server"
import { eq } from "drizzle-orm"
import { db } from "@/lib/db"
import { userFeedback, users } from "@/lib/db/schema"
import { requireAdmin } from "@/lib/admin-auth"
import { diffAuditFields, logAdminAction } from "@/lib/admin-audit"
import { PARTNER_TIER_LABELS, partnerPlanPercent, type PartnerTier } from "@/lib/partner-rules"
import { maskPhone } from "@/lib/mask"

/**
 * 审批一条「免费开通推广权益」申请。
 *
 * 三件事必须落在**同一次判定**里，否则会出现「资格开了但申请还挂着」
 * 或「申请标了已处理但没开资格」这种看不懂的状态：
 *   1. 把 `users.is_partner` 置 1（资格）；
 *   2. 写 `partner_tier`（普通 / 高级，只影响合伙人版分佣比例）；
 *   3. 把渠道反馈标成 resolved/ignored（待办消失）。
 *
 * `partner_agreed_at` 只在**首次**开通时写：协议写的生效时点是「确认加入之日」，
 * 重复审批不应该把日期往后推（用户在推广中心会看到开通时间）。
 *
 * 为什么不复用 `PATCH /api/admin/users/[id]` 的 isPartner：那条接口是「改字段」，
 * 它不知道申请的存在，也不会把待办收掉；审批是有业务含义的动作，单独一条路由
 * 才能把审计写成「谁批的、批成什么等级」。
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin()
  if (auth instanceof NextResponse) return auth
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const { id } = await params
  let body: { action?: unknown; tier?: unknown; note?: unknown }
  try {
    body = (await request.json()) as typeof body
  } catch {
    return NextResponse.json({ error: "请求体不是 JSON" }, { status: 400 })
  }

  const action = body.action
  if (action !== "approve" && action !== "reject") {
    return NextResponse.json({ error: "action 只能是 approve / reject" }, { status: 400 })
  }

  const note = typeof body.note === "string" ? body.note.trim().slice(0, 2000) : ""
  if (action === "reject") {
    // 驳回不需要等级；只有审批通过时才校验并采用运营选择的等级。
  } else if (body.tier !== "standard" && body.tier !== "senior" && body.tier !== "expert" && body.tier !== "strategic") {
    return NextResponse.json({ error: "tier 只能是 standard / senior / expert / strategic" }, { status: 400 })
  }
  const tier: PartnerTier = body.tier === "strategic"
    ? "strategic"
    : body.tier === "expert"
      ? "expert"
      : body.tier === "senior"
        ? "senior"
        : "standard"

  const [application] = await db
    .select({
      id: userFeedback.id,
      userId: userFeedback.userId,
      status: userFeedback.status,
      content: userFeedback.content,
    })
    .from(userFeedback)
    .where(eq(userFeedback.id, id))
    .limit(1)

  if (!application) return NextResponse.json({ error: "申请不存在" }, { status: 404 })
  if (application.status === "resolved" || application.status === "ignored") {
    return NextResponse.json({ error: "这条申请已经处理过了" }, { status: 409 })
  }

  const [target] = await db
    .select({
      id: users.id,
      name: users.name,
      phone: users.phone,
      isPartner: users.isPartner,
      partnerTier: users.partnerTier,
      partnerAgreedAt: users.partnerAgreedAt,
    })
    .from(users)
    .where(eq(users.id, application.userId))
    .limit(1)

  if (!target) return NextResponse.json({ error: "申请人账号不存在" }, { status: 404 })

  const now = new Date()

  if (action === "reject") {
    await db
      .update(userFeedback)
      .set({
        status: "ignored",
        handledBy: auth.userId,
        handledAt: now,
        adminNote: note || "未通过：材料不足以判断推广能力",
      })
      .where(eq(userFeedback.id, id))

    await logAdminAction(
      auth,
      {
        action: "handle",
        targetType: "partner_application",
        targetId: id,
        targetLabel: target.name ? `${target.name}(${maskPhone(target.phone) ?? ""})` : target.id,
        detail: { decision: "reject", note: note || null },
      },
      request,
    )

    return NextResponse.json({ ok: true, decision: "reject" })
  }

  // ── 通过 ────────────────────────────────────────────────────────────────
  // 以**这次选的等级**为准，即使对方已经有资格：弹窗上的选择是运营的显式意图，
  // 静默保留旧等级会让「批成高级」看起来没生效（界面已提示"只会更新等级"）。
  const nextTier: PartnerTier = tier

  await db
    .update(users)
    .set({
      isPartner: 1,
      partnerTier: nextTier,
      // 只在首次开通时写「加入时间」，重复审批不后移
      ...(target.isPartner ? {} : { partnerAgreedAt: now }),
    })
    .where(eq(users.id, target.id))

  await db
    .update(userFeedback)
    .set({
      status: "resolved",
      handledBy: auth.userId,
      handledAt: now,
      adminNote: note || `已开通推广资格（${PARTNER_TIER_LABELS[nextTier]}）`,
    })
    .where(eq(userFeedback.id, id))

  await logAdminAction(
    auth,
    {
      action: "handle",
      targetType: "partner_application",
      targetId: id,
      targetLabel: target.name ? `${target.name}(${maskPhone(target.phone) ?? ""})` : target.id,
      detail: {
        decision: "approve",
        partnerTier: nextTier,
        partnerPlanRate: partnerPlanPercent(nextTier),
        ...diffAuditFields(
          { isPartner: target.isPartner, partnerTier: target.partnerTier },
          { isPartner: 1, partnerTier: nextTier },
          ["isPartner", "partnerTier"],
        ),
      },
    },
    request,
  )

  return NextResponse.json({ ok: true, decision: "approve", partnerTier: nextTier })
}
