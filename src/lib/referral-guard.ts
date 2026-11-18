/**
 * 自我邀请（刷单）防护。
 *
 * 要防的是什么：一个人用两个账号互邀 —— A 邀请 B，B 买年卡，60% 佣金回到 A 的
 * 钱包。对自己来说等于打了五折，对平台来说是**凭空蒸发一半收入**，
 * 而且这笔钱还可能真的被提现出去。
 *
 * 能用的信号只有三类，强弱差别很大：
 *
 *   1. **同手机号 / 同微信 openid** —— 硬身份，命中即同一个账号（正常情况根本
 *      不会发生，属于数据异常兜底）。用 `detectSelfReferral`。
 *   2. **同浏览器** —— 两个账号共用同一个 `visitor_id`（长期 cookie，见
 *      `lib/visitor.ts`）。这是现实中双开最常见的形态，用 `sameVisitor` 判定。
 *      代价是家庭/同事共用一台设备会被误判，所以**只在佣金环节拦、并留风险标记**，
 *      不在注册环节拒掉归因（归因本身不发钱）。
 *   3. **同支付工具** —— ❌ 目前拿不到。收款走的是 Native 扫码
 *      （`/v3/pay/transactions/native`），微信回调里没有 payer openid，
 *      我们的 `payment_orders` 也只存 transaction_id。要做需要改成 JSAPI 支付
 *      并落 `payer_openid`，那是支付通道层面的改造，不在本模块范围内。
 *
 * 本文件是纯函数，方便单测；查库的部分在调用方。
 */

/** 参与比较的身份字段（都是「有值才比」）。 */
export interface ReferralIdentity {
  userId?: string | null
  phone?: string | null
  wechatOpenid?: string | null
  /** 长期浏览器标识（analytics_events.visitor_id），可能为空 */
  visitorId?: string | null
}

export type SelfReferralReason = "same_user" | "same_phone" | "same_openid" | "same_visitor"

/**
 * 只保留数字，并剥掉 `+86` 国家码 —— 库里有的手机号带 86、有的不带，
 * 不归一化的话同一个号码会被判成两个不同的人（假阴性比误伤更危险：
 * 假阴性意味着自我邀请照旧能拿到佣金）。
 */
function normPhone(raw: string | null | undefined): string {
  const digits = (raw ?? "").replace(/\D/g, "")
  // 国内手机号 11 位；带国家码是 86 + 11 = 13 位
  if (digits.length === 13 && digits.startsWith("86")) return digits.slice(2)
  return digits
}

function norm(raw: string | null | undefined): string {
  return (raw ?? "").trim()
}

/**
 * 硬身份比对：同账号 / 同手机号 / 同微信 openid。
 *
 * 任何一条命中都说明"邀请人和被邀请人是同一个身份"，这条佣金不该存在。
 */
export function detectSelfReferral(
  inviter: ReferralIdentity,
  invitee: ReferralIdentity,
): SelfReferralReason | null {
  const aId = norm(inviter.userId)
  const bId = norm(invitee.userId)
  if (aId && bId && aId === bId) return "same_user"

  const aPhone = normPhone(inviter.phone)
  const bPhone = normPhone(invitee.phone)
  // 手机号必须至少 6 位再比：空串/残缺数据不能算"相同"
  if (aPhone.length >= 6 && aPhone === bPhone) return "same_phone"

  const aOpenid = norm(inviter.wechatOpenid)
  const bOpenid = norm(invitee.wechatOpenid)
  // openid 至少十来个字符；dev 假 openid 也是这个量级，所以只比长度下限
  if (aOpenid.length >= 8 && aOpenid === bOpenid) return "same_openid"

  return null
}

/**
 * 弱身份比对：两个账号是否长期共用同一个浏览器。
 *
 * 只在**佣金**环节使用（钱的动作）。注册环节不拦：家庭共用一台设备是真实存在的，
 * 拒掉归因会让正常邀请失效；而"记录归因"本身不产生支出。
 */
export function sameVisitor(
  inviter: ReferralIdentity,
  invitee: ReferralIdentity,
): boolean {
  const a = norm(inviter.visitorId)
  const b = norm(invitee.visitorId)
  // 空值绝不等于"相同" —— 取不到 visitor 的历史账号很多
  return a.length >= 8 && a === b
}

/** 命中后给后台看的说明（写进 partner_risk_flags.detail）。 */
export function describeSelfReferral(
  reason: SelfReferralReason,
  ctx: { partnerId: string; buyerId: string; orderId?: string | null },
): string {
  const label: Record<SelfReferralReason, string> = {
    same_user: "邀请人与被邀请人是同一账号",
    same_phone: "邀请人与被邀请人手机号相同",
    same_openid: "邀请人与被邀请人微信 openid 相同",
    same_visitor: "邀请人与被邀请人长期共用同一浏览器（visitor_id 相同）",
  }
  return [
    `疑似自我邀请：${label[reason]}`,
    `partner=${ctx.partnerId}`,
    `buyer=${ctx.buyerId}`,
    ctx.orderId ? `order=${ctx.orderId}` : null,
    "佣金未生成（防止两个账号互邀套取返佣）",
  ]
    .filter(Boolean)
    .join("；")
}
