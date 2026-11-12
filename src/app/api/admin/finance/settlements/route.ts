import { randomUUID } from "node:crypto"
import { NextResponse } from "next/server"
import { and, desc, eq } from "drizzle-orm"
import { db } from "@/lib/db"
import { adminAuditLogs, financeSettlementRecords, withdrawalRequests } from "@/lib/db/schema"
import { requireAdmin } from "@/lib/admin-auth"
import { parseSettlementInput } from "@/lib/finance-settlements"

export async function GET(request: Request) {
  const auth = await requireAdmin()
  if (auth instanceof NextResponse) return auth
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })
  const period = new URL(request.url).searchParams.get("period")
  if (!period || !/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) return NextResponse.json({ error: "请指定 YYYY-MM 期间" }, { status: 400 })
  const rows = await db.select().from(financeSettlementRecords).where(eq(financeSettlementRecords.period, period)).orderBy(desc(financeSettlementRecords.updatedAt)).limit(501)
  if (rows.length > 500) return NextResponse.json({ error: "本月超过500条，请联系财务分批查询，不返回截断报表" }, { status: 422 })
  await db.insert(adminAuditLogs).values({ action: "finance_read", targetType: "settlements", adminId: auth.userId === "dev-admin" ? null : auth.userId, detail: { period, count: rows.length } })
  return NextResponse.json({ data: rows }, { headers: { "Cache-Control": "no-store" } })
}

export async function POST(request: Request) {
  const auth = await requireAdmin()
  if (auth instanceof NextResponse) return auth
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })
  if (!request.headers.get("content-type")?.includes("application/json") || request.headers.get("sec-fetch-site") === "cross-site") {
    return NextResponse.json({ error: "仅接受同站 JSON 请求" }, { status: 403 })
  }
  let input
  try { input = parseSettlementInput(await request.json()) } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "请求格式错误" }, { status: 400 })
  }
  const payload = input
  try {
    const data = await db.transaction(async (tx) => {
      // 锁提现父单，避免两个首次录入并发创建，同时不触碰资金字段。
      const [withdrawal] = await tx.select().from(withdrawalRequests).where(eq(withdrawalRequests.id, payload.withdrawalId)).for("update")
      if (!withdrawal) throw new Error("提现单不存在")
      const [previous] = await tx.select().from(financeSettlementRecords).where(eq(financeSettlementRecords.withdrawalId, payload.withdrawalId))
      if ((previous?.revision ?? 0) !== payload.revision) throw new Error("档案已被更新，请刷新后重新录入")
      if (previous?.status === "filed") throw new Error("已申报档案不可覆盖，请由会计处理更正申报并另行留档")
      // 现有出款链路不会自动扣税；不允许在档案中假装已经少付了税额。
      if (payload.status !== "draft" && (withdrawal.status !== "completed" || payload.netFen !== withdrawal.amount)) {
        throw new Error("复核/申报前提现必须已完成，实付金额必须与实际提现金额一致；系统不会自动扣税")
      }
      const now = new Date()
      const row = { ...payload, id: previous?.id ?? randomUUID(), partnerId: withdrawal.partnerId, revision: payload.revision + 1, updatedBy: auth.userId, updatedAt: now }
      if (previous) {
        await tx.update(financeSettlementRecords).set(row).where(and(eq(financeSettlementRecords.id, previous.id), eq(financeSettlementRecords.revision, payload.revision)))
      } else {
        await tx.insert(financeSettlementRecords).values(row)
      }
      await tx.insert(adminAuditLogs).values({ adminId: auth.userId === "dev-admin" ? null : auth.userId, action: "finance_settlement", targetType: "settlements", targetId: row.id, detail: { before: previous ?? null, after: row } })
      return row
    })
    return NextResponse.json({ data }, { headers: { "Cache-Control": "no-store" } })
  } catch (error) {
    const message = error instanceof Error ? error.message : "保存失败"
    const known = ["提现单不存在", "档案已被更新", "已申报档案不可覆盖", "复核/申报前提现"].some((prefix) => message.startsWith(prefix))
    if (!known) { console.error("[finance/settlements] 保存失败", error); return NextResponse.json({ error: "保存失败，请检查数据库迁移及服务日志" }, { status: 500 }) }
    return NextResponse.json({ error: message }, { status: 409 })
  }
}
