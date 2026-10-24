import { NextResponse } from "next/server"
import { eq } from "drizzle-orm"
import { decryptNotifyResource, verifyNotifySignature } from "@/lib/wechat-pay"
import { db } from "@/lib/db"
import { partnerTransferAuthorizations } from "@/lib/db/schema"
import { pushNotice } from "@/lib/notices"

/**
 * 免确认收款授权结果通知。
 *
 * 两种事件：
 *   · MCHTRANSFER.AUTHORIZATION.CONFIRMED → state=TAKING_EFFECT，记下 authorization_id
 *     （发起转账时用它，或者用 we 的 out_authorization_no，二选一）；
 *   · MCHTRANSFER.AUTHORIZATION.CLOSED    → state=CLOSED，用户或我们在微信里解除了授权。
 *
 * 幂等：微信会重发同一通知，这里按 out_authorization_no 做覆盖写，重复处理无副作用。
 * 查单（payout-batch / 授权页）是第二条兜底链路，回调丢了也不会永远卡住。
 */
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

  const eventType = notify.event_type || ""
  if (
    eventType !== "MCHTRANSFER.AUTHORIZATION.CONFIRMED" &&
    eventType !== "MCHTRANSFER.AUTHORIZATION.CLOSED"
  ) {
    // 不是我们关心的事件：已验签，直接 200，免得更信重试
    return new NextResponse(null, { status: 200 })
  }

  const resource = notify.resource
  if (!resource?.ciphertext || !resource.nonce) {
    return NextResponse.json({ code: "FAIL", message: "Missing resource" }, { status: 400 })
  }

  let auth: {
    out_authorization_no?: string
    authorization_id?: string
    state?: string
    appid?: string
    openid?: string
  }
  try {
    auth = decryptNotifyResource(resource.ciphertext, resource.nonce, resource.associated_data || "") as typeof auth
  } catch (e) {
    console.error("[AuthNotify] resource 解密失败:", e)
    return NextResponse.json({ code: "FAIL", message: "Invalid resource" }, { status: 400 })
  }
  if (!auth.out_authorization_no) {
    return NextResponse.json({ code: "FAIL", message: "Missing out_authorization_no" }, { status: 400 })
  }

  // 授权的回调里**没有 mch_id / mchid**，所以不能复用支付回调那套商户校验。
  // "是不是我们的单"由 out_authorization_no 唯一键保证：它只可能是我们自己生成的。
  if (!db) return NextResponse.json({ code: "FAIL", message: "DB unavailable" }, { status: 503 })

  const state = (auth.state || "").toUpperCase()
  if (state !== "TAKING_EFFECT" && state !== "CLOSED") {
    return new NextResponse(null, { status: 200 })
  }

  await db
    .update(partnerTransferAuthorizations)
    .set({
      state,
      authorizationId: auth.authorization_id || null,
    })
    .where(eq(partnerTransferAuthorizations.outAuthorizationNo, auth.out_authorization_no))

  if (state === "TAKING_EFFECT") {
    const [row] = await db
      .select({ partnerId: partnerTransferAuthorizations.partnerId })
      .from(partnerTransferAuthorizations)
      .where(eq(partnerTransferAuthorizations.outAuthorizationNo, auth.out_authorization_no))
      .limit(1)
    if (row) {
      await pushNotice({
        userId: row.partnerId,
        kind: "withdraw_authorized",
        title: "自动到账已开通",
        body: "之后申请提现无需再逐笔确认收款，金额会直接进入你的微信零钱。",
        link: "/home/partner",
      }).catch((e) => console.error("[AuthNotify] 授权成功通知失败:", e))
    }
  }

  return new NextResponse(null, { status: 200 })
}
