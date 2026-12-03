import { NextResponse } from "next/server"
import { and, desc, eq, like, or, sql, type SQL } from "drizzle-orm"
import { db } from "@/lib/db"
import { users } from "@/lib/db/schema"
import { requireAdmin } from "@/lib/admin-auth"
import { logAdminAction } from "@/lib/admin-audit"
import { maskPhone } from "@/lib/mask"
import { parsePagination } from "@/lib/pagination"
import { PARTNER_TIER_LABELS, partnerPlanPercent } from "@/lib/partner-rules"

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
  const { page, pageSize, offset } = parsePagination(searchParams, 10)

  const conditions: SQL[] = [eq(users.isPartner, 1)]
  if (q) {
    const matched = or(like(users.name, `%${q}%`), like(users.phone, `%${q}%`))
    if (matched) conditions.push(matched)
  }
  if (tier === "standard" || tier === "senior" || tier === "expert" || tier === "strategic") {
    conditions.push(eq(users.partnerTier, tier))
  }
  const where = and(...conditions)

  const [rows, countRows, tierSummary] = await Promise.all([
    db
      .select({
        id: users.id,
        name: users.name,
        phone: users.phone,
        partnerTier: users.partnerTier,
        partnerAgreedAt: users.partnerAgreedAt,
        commissionFen: COMMISSION_SUM,
      })
      .from(users)
      .where(where)
      .orderBy(desc(users.partnerAgreedAt), desc(users.id))
      .limit(pageSize)
      .offset(offset),
    db
      .select({ total: sql<number>`COUNT(*)` })
      .from(users)
      .where(where),
    db
      .select({
        tier: users.partnerTier,
        n: sql<number>`COUNT(*)`,
      })
      .from(users)
      .where(eq(users.isPartner, 1))
      .groupBy(users.partnerTier),
  ])

  const countsByTier: Record<string, number> = {
    standard: 0,
    senior: 0,
    expert: 0,
    strategic: 0,
  }
  for (const r of tierSummary) {
    countsByTier[String(r.tier)] = Number(r.n ?? 0)
  }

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
    total: Number(countRows[0]?.total ?? 0),
    page,
    pageSize,
    standardCount: countsByTier.standard,
    seniorCount: countsByTier.senior,
    expertCount: countsByTier.expert,
    strategicCount: countsByTier.strategic,
  })
}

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
