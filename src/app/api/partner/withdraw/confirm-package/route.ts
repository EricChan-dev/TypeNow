import { NextResponse } from "next/server"
import { and, desc, eq } from "drizzle-orm"
import { db } from "@/lib/db"
import { users, withdrawalRequests } from "@/lib/db/schema"
import { getSession } from "@/lib/auth/session"
import { isWeChatPayConfigured, queryTransferBill } from "@/lib/wechat-pay"

export async function GET() {
  if (!db) return NextResponse.json({ error: "服务未配置" }, { status: 500 })
  const session = await getSession()
  if (!session) return NextResponse.json({ error: "请先登录" }, { status: 401 })
  const [user] = await db.select({ isPartner: users.isPartner }).from(users).where(eq(users.id, session.userId)).limit(1)
  if (!user?.isPartner) return NextResponse.json({ error: "请先开通合伙人版" }, { status: 403 })
  if (!isWeChatPayConfigured()) return NextResponse.json({ error: "微信支付未配置" }, { status: 503 })

  const [row] = await db.select({
    id: withdrawalRequests.id,
    amount: withdrawalRequests.amount,
    outBillNo: withdrawalRequests.outBillNo,
    status: withdrawalRequests.status,
    packageInfo: withdrawalRequests.wxPackageInfo,
  }).from(withdrawalRequests).where(and(
    eq(withdrawalRequests.partnerId, session.userId),
    eq(withdrawalRequests.status, "processing"),
  )).orderBy(desc(withdrawalRequests.createdAt)).limit(1)
  if (!row?.outBillNo) return NextResponse.json({ error: "暂无待确认提现" }, { status: 404 })

  const bill = await queryTransferBill(row.outBillNo)
  await db.update(withdrawalRequests).set({
    wxTransferId: bill.transferBillNo || null,
    wxTransferState: bill.state,
  }).where(eq(withdrawalRequests.id, row.id))

  if (bill.state !== "WAIT_USER_CONFIRM" && bill.state !== "TRANSFERING") {
    return NextResponse.json({ state: bill.state, amount: row.amount })
  }
  return NextResponse.json({
    state: bill.state,
    amount: row.amount,
    mchId: process.env.WECHAT_PAY_MCH_ID || "",
    appId: process.env.WECHAT_PAY_APP_ID || process.env.WECHAT_APP_ID || "",
    packageInfo: row.packageInfo,
    message: row.packageInfo ? undefined : "该转账单仍待微信确认，请从微信服务通知进入确认页面",
  })
}
