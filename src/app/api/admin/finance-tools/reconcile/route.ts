import { NextResponse } from "next/server"
import { and, eq, gte, inArray, lt, or } from "drizzle-orm"
import { db } from "@/lib/db"
import { paymentOrders } from "@/lib/db/schema"
import { requireAdmin } from "@/lib/admin-auth"
import { FINANCE_EXPORT_MAX_ROWS, FINANCE_UPLOAD_MAX_BYTES, monthWindow, parseWechatBillCsv, reconcileWechatBills } from "@/lib/finance-tools"

export async function POST(request: Request) {
  const auth = await requireAdmin()
  if (auth instanceof NextResponse) return auth
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })
  const form = await request.formData().catch(() => null)
  const period = String(form?.get("period") ?? "")
  const file = form?.get("file")
  const window = monthWindow(period)
  if (!window) return NextResponse.json({ error: "period must be YYYY-MM" }, { status: 400 })
  if (!(file instanceof File)) return NextResponse.json({ error: "请上传解密后的微信支付 CSV 账单" }, { status: 400 })
  if (file.size > FINANCE_UPLOAD_MAX_BYTES) return NextResponse.json({ error: `账单超过 ${FINANCE_UPLOAD_MAX_BYTES / 1024 / 1024}MB，请拆分后上传` }, { status: 413 })
  let official
  try {
    official = parseWechatBillCsv(await file.text())
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "无法识别账单格式" }, { status: 400 })
  }
  if (official.length === 0) return NextResponse.json({ error: "账单中没有可对账交易行，请确认上传的是微信支付交易账单而非退款汇总账单" }, { status: 400 })
  if (official.length > FINANCE_EXPORT_MAX_ROWS) return NextResponse.json({ error: `账单超过 ${FINANCE_EXPORT_MAX_ROWS} 行，请上传完整自然月账单，或先拆分后在相同月份完整合并再对账` }, { status: 413 })

  const officialOrderNos = official.map((row) => row.outTradeNo).filter(Boolean).slice(0, FINANCE_EXPORT_MAX_ROWS)
  const localRows = await db.select({ outTradeNo: paymentOrders.outTradeNo, transactionId: paymentOrders.transactionId, amountFen: paymentOrders.amount, status: paymentOrders.status })
    .from(paymentOrders)
    .where(and(
      eq(paymentOrders.provider, "wechat"),
      or(
        and(gte(paymentOrders.paidAt, window.start), lt(paymentOrders.paidAt, window.end)),
        officialOrderNos.length ? inArray(paymentOrders.outTradeNo, officialOrderNos) : undefined,
      ),
    ))
    .limit(FINANCE_EXPORT_MAX_ROWS + 1)
  if (localRows.length > FINANCE_EXPORT_MAX_ROWS) return NextResponse.json({ error: `本地订单超过 ${FINANCE_EXPORT_MAX_ROWS} 行，请缩小月份范围` }, { status: 413 })
  const items = reconcileWechatBills(localRows, official)
  const counts = items.reduce<Record<string, number>>((acc, item) => { acc[item.result] = (acc[item.result] ?? 0) + 1; return acc }, {})
  return NextResponse.json({ period, officialCount: official.length, localCount: localRows.length, counts, data: items, note: "只读对账结果；不会修改支付订单状态" })
}
