import { NextResponse } from "next/server"
import { and, desc, eq } from "drizzle-orm"
import { randomUUID } from "crypto"
import { db } from "@/lib/db"
import { partnerTransferAuthorizations, users } from "@/lib/db/schema"
import { getSession } from "@/lib/auth/session"
import { activeTransferAuthorization } from "@/lib/payout/execute"
import { isWeChatPayConfigured, newTransferAuthNo, createTransferAuthorization, transferAuthNotifyUrl, transferSceneId } from "@/lib/wechat-pay"

/**
 * 申请「免确认收款授权」（用户在微信里点一次，之后提现静默到账）。
 *
 * 为什么单独一个入口，而不是塞进提现流程：授权是**长期状态**（一次授权一直有效，
 * 直到用户或我们在微信里解除）。把它藏进"点提现"的动作里，用户根本不知道自己在
 * 授权什么；独立入口 + 明确文案才配得上「长期有效」这四个字。
 *
 * 返回的 `packageInfo` 由前端在微信内用 JSAPI 拉起授权页；结果通过
 * `/api/wechat/auth-notify` 回调或查单落库。
 */
export async function POST() {
  if (!db) return NextResponse.json({ error: "服务未配置" }, { status: 500 })

  const session = await getSession()
  if (!session) return NextResponse.json({ error: "请先登录" }, { status: 401 })
  if (!isWeChatPayConfigured()) {
    return NextResponse.json({ error: "支付通道未配置，请稍后再试" }, { status: 503 })
  }
  const notifyUrl = transferAuthNotifyUrl()
  if (!notifyUrl) {
    return NextResponse.json({ error: "授权回调地址未配置" }, { status: 503 })
  }

  const [partner] = await db
    .select({ isPartner: users.isPartner, openid: users.wechatOpenid, name: users.name })
    .from(users)
    .where(eq(users.id, session.userId))
    .limit(1)

  if (!partner) return NextResponse.json({ error: "账号不存在" }, { status: 403 })
  if (!partner.isPartner) return NextResponse.json({ error: "请先开通合伙人版" }, { status: 403 })
  if (!partner.openid) {
    return NextResponse.json({ error: "请先绑定微信账号以接收转账" }, { status: 400 })
  }

  // 已经生效且场景匹配 → 不用再授权（避免撞微信"同场景最多 5 个授权单"的限制）
  const existing = await activeTransferAuthorization(session.userId)
  if (existing) {
    return NextResponse.json({ ok: true, alreadyAuthorized: true, sceneId: transferSceneId() })
  }

  // 复用 24 小时内还挂着"待确认"的那一单，避免反复申请把名额用满
  const [pending] = await db
    .select({
      outAuthorizationNo: partnerTransferAuthorizations.outAuthorizationNo,
      createdAt: partnerTransferAuthorizations.createdAt,
    })
    .from(partnerTransferAuthorizations)
    .where(
      and(
        eq(partnerTransferAuthorizations.partnerId, session.userId),
        eq(partnerTransferAuthorizations.state, "WAIT_USER_CONFIRM"),
        eq(partnerTransferAuthorizations.sceneId, transferSceneId()),
      ),
    )
    .orderBy(desc(partnerTransferAuthorizations.createdAt))
    .limit(1)

  const reusable =
    pending && Date.now() - pending.createdAt.getTime() < 23 * 3600_000 ? pending.outAuthorizationNo : null

  const outAuthorizationNo = reusable ?? newTransferAuthNo()

  if (!reusable) {
    await db.insert(partnerTransferAuthorizations).values({
      id: randomUUID(),
      partnerId: session.userId,
      openid: partner.openid,
      outAuthorizationNo,
      authorizationId: null,
      state: "WAIT_USER_CONFIRM",
      sceneId: transferSceneId(),
    })
  }

  try {
    const result = await createTransferAuthorization({
      appId: process.env.WECHAT_PAY_APP_ID || process.env.WECHAT_APP_ID || "",
      outAuthorizationNo,
      openid: partner.openid,
      // 授权详情页展示的"开通账号"：用昵称，避免用户看到一串 openid 不敢点
      userDisplayName: (partner.name || "喵学未来合伙人").slice(0, 32),
      notifyUrl,
    })

    if (result.packageInfo) {
      return NextResponse.json({
        ok: true,
        outAuthorizationNo: result.outAuthorizationNo,
        packageInfo: result.packageInfo,
        sceneId: transferSceneId(),
        // JSAPI 拉起授权页要这两个（与 confirm-package 同口径，都是公开标识）
        mchId: process.env.WECHAT_PAY_MCH_ID || "",
        appId: process.env.WECHAT_PAY_APP_ID || process.env.WECHAT_APP_ID || "",
      })
    }

    // 微信偶尔会以 2xx 返回但没给 package（例如授权单已存在）：
    // 不谎报成功，让前端提示"稍后重试"，用户下次进来会重新申请。
    return NextResponse.json({ error: "微信未返回授权参数，请稍后重试" }, { status: 502 })
  } catch (e) {
    console.error("[Withdraw/Authorize] 申请免确认授权失败:", e)
    // 明确失败（4xx，比如场景未报备 / 授权数已达上限）：如实告诉用户，
    // 不要假装成功 —— 授权没拿到，下一次提现仍然要点确认。
    return NextResponse.json(
      { error: "开通自动到账失败，请稍后重试或联系客服" },
      { status: 502 },
    )
  }
}
