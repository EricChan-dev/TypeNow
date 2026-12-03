import { NextResponse } from "next/server"
import { eq } from "drizzle-orm"
import { db } from "@/lib/db"
import { userFeedback, users } from "@/lib/db/schema"
import { requireAdmin } from "@/lib/admin-auth"
import { diffAuditFields, logAdminAction } from "@/lib/admin-audit"
import { PARTNER_TIER_LABELS, partnerPlanPercent, type PartnerTier } from "@/lib/partner-rules"
import { maskPhone } from "@/lib/mask"
import { pushNotice, type NoticeKind } from "@/lib/notices"
import { generateUniqueInviteCode } from "@/lib/subscription"

/**
 * 审批一条「免费开通推广权益」申请。
 *
 * 三件事必须落在**同一个事务**里，避免「资格开了但申请还挂着」或「申请标了已处理但没开资格」：
 *   1. 把 `users.is_partner` 置 1（若无邀请码则自动生成唯一 5 位数字邀请码）；
 *   2. 写 `partner_tier`（普通 / 高级 / 资深 / 战略）；
 *   3. 把 `user_feedback`（必须 `source === 'partner-apply'`）标成 resolved/ignored。
 *
 * 事务提交后通过 `pushNotice` 发送审批结果站内通知。
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin()
  if (auth instanceof NextResponse) return auth
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })
  const database = db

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
  if (action === "approve") {
    if (
      body.tier !== "standard" &&
      body.tier !== "senior" &&
      body.tier !== "expert" &&
      body.tier !== "strategic"
    ) {
      return NextResponse.json({ error: "tier 只能是 standard / senior / expert / strategic" }, { status: 400 })
    }
  }
  const tier: PartnerTier =
    body.tier === "strategic"
      ? "strategic"
      : body.tier === "expert"
        ? "expert"
        : body.tier === "senior"
          ? "senior"
          : "standard"

  const [application] = await database
    .select({
      id: userFeedback.id,
      userId: userFeedback.userId,
      source: userFeedback.source,
      status: userFeedback.status,
      content: userFeedback.content,
    })
    .from(userFeedback)
    .where(eq(userFeedback.id, id))
    .limit(1)

  if (!application) return NextResponse.json({ error: "申请不存在" }, { status: 404 })
  if (application.source !== "partner-apply") {
    return NextResponse.json({ error: "该记录不是推广资格申请，无法在此审批" }, { status: 400 })
  }
  if (application.status === "resolved" || application.status === "ignored") {
    return NextResponse.json({ error: "这条申请已经处理过了" }, { status: 409 })
  }

  const [target] = await database
    .select({
      id: users.id,
      name: users.name,
      phone: users.phone,
      inviteCode: users.inviteCode,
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
    const rejectReason = note || "未通过：材料不足以判断推广能力"
    await database.transaction(async (tx) => {
      await tx
        .update(userFeedback)
        .set({
          status: "ignored",
          handledBy: auth.userId,
          handledAt: now,
          adminNote: rejectReason,
        })
        .where(eq(userFeedback.id, id))
    })

    const noticeKind = "partner_application_rejected" as NoticeKind
    await pushNotice({
      userId: target.id,
      kind: noticeKind,
      title: "推广资格申请未通过",
      body: `你提交的免费开通推广资格申请暂未通过。说明：${rejectReason.slice(0, 200)}`,
      link: "/home/partner",
    })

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
  const nextTier: PartnerTier = tier
  const nextInviteCode = target.inviteCode || (await generateUniqueInviteCode())

  await database.transaction(async (tx) => {
    await tx
      .update(users)
      .set({
        isPartner: 1,
        partnerTier: nextTier,
        ...(target.inviteCode ? {} : { inviteCode: nextInviteCode }),
        // 只在尚未记录加入时间时写入，重复审批不后移
        ...(target.partnerAgreedAt ? {} : { partnerAgreedAt: now }),
      })
      .where(eq(users.id, target.id))

    await tx
      .update(userFeedback)
      .set({
        status: "resolved",
        handledBy: auth.userId,
        handledAt: now,
        adminNote: note || `已开通推广资格（${PARTNER_TIER_LABELS[nextTier]}）`,
      })
      .where(eq(userFeedback.id, id))
  })

  const noticeKind = "partner_application_approved" as NoticeKind
  await pushNotice({
    userId: target.id,
    kind: noticeKind,
    title: "推广资格申请已通过",
    body: "你的免费推广资格已开通，现在可以前往推广中心生成专属邀请链接与海报。",
    link: "/home/partner",
  })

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
        inviteCodeGenerated: !target.inviteCode,
        ...diffAuditFields(
          { isPartner: target.isPartner, partnerTier: target.partnerTier },
          { isPartner: 1, partnerTier: nextTier },
          ["isPartner", "partnerTier"],
        ),
      },
    },
    request,
  )

  return NextResponse.json({
    ok: true,
    decision: "approve",
    partnerTier: nextTier,
    inviteCode: nextInviteCode,
  })
}
