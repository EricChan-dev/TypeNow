import { NextResponse } from "next/server"
import { and, desc, eq, like, or, sql, type SQL } from "drizzle-orm"
import { db } from "@/lib/db"
import { partnerCommissions, users } from "@/lib/db/schema"
import { requireAdmin } from "@/lib/admin-auth"
import { logAdminAction } from "@/lib/admin-audit"
import { maskPhone } from "@/lib/mask"
import { PARTNER_TIER_LABELS, partnerPlanPercent } from "@/lib/partner-rules"

/**
 * 后台「合伙人」列表（供订阅管理页的合伙人区块使用）。
 *
 * 为什么需要它：审批只解决「新人拿到资格」，但**已经在推广的普通合伙人**
 * 要升成高级，后台此前没有任何界面能看到这批人 —— 用户管理列表虽然能搜到，
 * 但那页是「按人找」，不是「按推广身份找」。
 *
 * 只返回合伙人（is_partner = 1），按开通时间倒序。佣金用一条聚合子查询带出来，
 * 因为这个区块的用途之一是判读「这个人值不值得升高级」。
 * 退款扣回（clawed_back）的记录不计入：那不是有效业绩，理由同 triggerCommission。
 */
const COMMISSION_SUM = sql<number>`(
  SELECT COALESCE(SUM(pc.commission_amount), 0)
  FROM partner_commissions pc
  WHERE pc.partner_id = ${users.id} AND pc.status <> 'clawed_back'
)`

export async function GET(request: Request) {
  const auth = await requireAdmin()
  if (auth instanceof NextResponse) return auth
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const { searchParams } = new URL(request.url)
  const q = (searchParams.get("q") ?? "").trim().slice(0, 50)
  const tier = searchParams.get("tier")
  const limit = Math.min(Math.max(Number(searchParams.get("limit") ?? 50), 1), 200)

  const conditions: SQL[] = [eq(users.isPartner, 1)]
  if (q) {
    const matched = or(like(users.name, `%${q}%`), like(users.phone, `%${q}%`))
    if (matched) conditions.push(matched)
  }
  if (tier === "standard" || tier === "senior" || tier === "expert" || tier === "strategic") {
    conditions.push(eq(users.partnerTier, tier))
  }

  const rows = await db
    .select({
      id: users.id,
      name: users.name,
      phone: users.phone,
      partnerTier: users.partnerTier,
      partnerAgreedAt: users.partnerAgreedAt,
      commissionFen: COMMISSION_SUM,
    })
    .from(users)
    .where(and(...conditions))
    .orderBy(desc(users.partnerAgreedAt))
    .limit(limit)

  const seniorRows = await db
    .select({ senior: sql<number>`COUNT(*)` })
    .from(users)
    .where(and(eq(users.isPartner, 1), eq(users.partnerTier, "senior")))

  return NextResponse.json({
    data: rows.map((r) => ({
      id: r.id,
      name: r.name ?? null,
      phone: maskPhone(r.phone),
      partnerTier: r.partnerTier,
      tierLabel: PARTNER_TIER_LABELS[r.partnerTier] ?? PARTNER_TIER_LABELS.standard,
      partnerPlanRate: partnerPlanPercent(r.partnerTier),
      partnerAgreedAt: r.partnerAgreedAt,
      commissionFen: Number(r.commissionFen ?? 0),
    })),
    total: rows.length,
    seniorCount: Number(seniorRows[0]?.senior ?? 0),
  })
}

/**
 * 升级 / 降级一个合伙人的等级。
 *
 * 只改等级、不动 is_partner —— 降级不等于取消资格，取消资格走用户管理那条 PATCH
 * （它同时会处理 partner_agreed_at 与后续的提现校验）。
 *
 * 明确**不重算历史佣金**（用户 2026-11 决策）：等级只对之后的订单生效。
 * 已入账/已提现的记录如果按新比例补差，账目会来回改，对账与税务都对不上。
 */
export async function PATCH(request: Request) {
  const auth = await requireAdmin()
  if (auth instanceof NextResponse) return auth
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  let body: { id?: unknown; tier?: unknown }
  try {
    body = (await request.json()) as typeof body
  } catch {
    return NextResponse.json({ error: "请求体不是 JSON" }, { status: 400 })
  }

  const id = typeof body.id === "string" ? body.id : ""
  const tier = body.tier
  if (!id) return NextResponse.json({ error: "缺少 id" }, { status: 400 })
  if (tier !== "standard" && tier !== "senior" && tier !== "expert" && tier !== "strategic") {
    return NextResponse.json({ error: "tier 只能是 standard / senior / expert / strategic" }, { status: 400 })
  }

  const [target] = await db
    .select({
      id: users.id,
      name: users.name,
      phone: users.phone,
      isPartner: users.isPartner,
      partnerTier: users.partnerTier,
    })
    .from(users)
    .where(eq(users.id, id))
    .limit(1)

  if (!target) return NextResponse.json({ error: "用户不存在" }, { status: 404 })
  if (!target.isPartner) {
    return NextResponse.json({ error: "该用户还不是合伙人，请先审批开通" }, { status: 409 })
  }

  await db.update(users).set({ partnerTier: tier }).where(eq(users.id, id))

  await logAdminAction(
    auth,
    {
      action: "update",
      targetType: "partner_tier",
      targetId: id,
      targetLabel: target.name ? `${target.name}(${maskPhone(target.phone) ?? ""})` : target.id,
      detail: {
        from: target.partnerTier,
        to: tier,
        partnerPlanRate: partnerPlanPercent(tier),
      },
    },
    request,
  )

  return NextResponse.json({ ok: true, partnerTier: tier })
}
