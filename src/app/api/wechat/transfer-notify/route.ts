import { NextResponse } from "next/server"
import { and, eq, inArray } from "drizzle-orm"
import {
  decryptNotifyResource,
  matchesWechatPayMerchant,
  verifyNotifySignature,
} from "@/lib/wechat-pay"
import { db } from "@/lib/db"
import { partnerCommissions, partnerDebts, withdrawalRequests } from "@/lib/db/schema"
import { parseClaimedCommissionIds } from "@/lib/withdraw-safety"
import { pushNotice } from "@/lib/notices"
import { fmtFen } from "@/lib/partner-rules"

/** 新版商家转账终态回调。验签后只做幂等落库；查单 cron 是第二条兜底链路。 */
export async function POST(request: Request) {
  const body = await request.text()
  const ok = await verifyNotifySignature(
    request.headers.get("Wechatpay-Timestamp") || "",
    request.headers.get("Wechatpay-Nonce") || "",
    body,
    request.headers.get("Wechatpay-Signature") || "",
    request.headers.get("Wechatpay-Serial") || "",
  )
  if (!ok) return NextResponse.json({ code: "FAIL", message: "Invalid signature" }, { status: 401 })

  let notify: {
    event_type?: string
    resource?: { ciphertext?: string; nonce?: string; associated_data?: string }
  }
  try {
    notify = JSON.parse(body) as typeof notify
  } catch {
    return NextResponse.json({ code: "FAIL", message: "Invalid JSON" }, { status: 400 })
  }
  if (notify.event_type !== "MCHTRANSFER.BILL.FINISHED") {
    return new NextResponse(null, { status: 200 })
  }
  const resource = notify.resource
  if (!resource?.ciphertext || !resource.nonce) {
    return NextResponse.json({ code: "FAIL", message: "Missing resource" }, { status: 400 })
  }

  let bill: {
    out_bill_no?: string
    transfer_bill_no?: string
    state?: string
    mch_id?: string
    openid?: string
    transfer_amount?: number
    fail_reason?: string
  }
  try {
    bill = decryptNotifyResource(resource.ciphertext, resource.nonce, resource.associated_data || "") as typeof bill
  } catch (e) {
    console.error("[TransferNotify] resource 解密失败:", e)
    return NextResponse.json({ code: "FAIL", message: "Invalid resource" }, { status: 400 })
  }
  if (!bill.out_bill_no || !bill.state) {
    return NextResponse.json({ code: "FAIL", message: "Missing bill fields" }, { status: 400 })
  }
  // 回调解密字段使用 mch_id；公共校验函数沿用支付资源的 mchid 命名。
  const merchantCheck = matchesWechatPayMerchant({ mchid: bill.mch_id })
  if (!merchantCheck.ok) {
    console.error("[TransferNotify] 商户不匹配:", merchantCheck.reason)
    return NextResponse.json({ code: "FAIL", message: "Merchant mismatch" }, { status: 400 })
  }
  if (!db) return NextResponse.json({ code: "FAIL", message: "DB unavailable" }, { status: 503 })

  const [row] = await db.select({
    id: withdrawalRequests.id,
    partnerId: withdrawalRequests.partnerId,
    amount: withdrawalRequests.amount,
    status: withdrawalRequests.status,
    claimedCommissionIds: withdrawalRequests.claimedCommissionIds,
  }).from(withdrawalRequests).where(eq(withdrawalRequests.outBillNo, bill.out_bill_no)).limit(1)

  // 未知单号也返回 200：验签通过的通知无需微信反复重试，人工日志足够。
  if (!row) {
    console.warn("[TransferNotify] 未找到本地提现单:", bill.out_bill_no)
    return new NextResponse(null, { status: 200 })
  }
  if (row.status === "completed" || row.status === "failed") {
    return new NextResponse(null, { status: 200 })
  }

  const state = bill.state.toUpperCase()
  if (state === "SUCCESS") {
    await db.update(withdrawalRequests).set({
      status: "completed",
      wxTransferId: bill.transfer_bill_no || null,
      wxTransferState: state,
      completedAt: new Date(),
      failReason: null,
    }).where(and(eq(withdrawalRequests.id, row.id), inArray(withdrawalRequests.status, ["pending", "processing"])))
    await pushNotice({
      userId: row.partnerId,
      kind: "withdraw_paid",
      title: "提现已到账",
      body: `${fmtFen(row.amount)} 已转入你的微信零钱，可在微信中提现至银行卡。`,
      link: "/home/partner",
      smsMoney: { type: "提现已到账", amountFen: row.amount },
    }).catch((e) => console.error("[TransferNotify] 到账通知失败:", e))
  } else if (state === "FAIL" || state === "CANCELLED") {
    const claimedIds = parseClaimedCommissionIds(row.claimedCommissionIds)
    await db.transaction(async (tx) => {
      await tx.update(withdrawalRequests).set({
        status: "failed",
        wxTransferId: bill.transfer_bill_no || null,
        wxTransferState: state,
        failReason: `微信转账未成功：${bill.fail_reason || state}`.slice(0, 500),
      }).where(and(eq(withdrawalRequests.id, row.id), inArray(withdrawalRequests.status, ["pending", "processing"])))
      if (claimedIds.length > 0) {
        await tx.update(partnerCommissions).set({ status: "available" }).where(and(
          eq(partnerCommissions.partnerId, row.partnerId),
          eq(partnerCommissions.status, "withdrawn"),
          inArray(partnerCommissions.id, claimedIds),
        ))
      }
      await tx.update(partnerDebts).set({ settledAt: null, settledWithdrawalId: null }).where(and(
        eq(partnerDebts.partnerId, row.partnerId),
        eq(partnerDebts.settledWithdrawalId, row.id),
      ))
    })
    await pushNotice({
      userId: row.partnerId,
      kind: "withdraw_failed",
      title: "提现未成功，余额已退回",
      body: `${fmtFen(row.amount)} 未完成转账，金额已退回可提现余额，可稍后重新申请。`,
      link: "/home/partner",
    }).catch((e) => console.error("[TransferNotify] 失败通知失败:", e))
  }
  return new NextResponse(null, { status: 200 })
}
