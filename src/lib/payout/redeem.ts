/**
 * 佣金兑换会员时长的换算（纯函数，便于单测）。
 *
 * 为什么需要这个出口：个体户主体走微信商家转账有单笔 200 / 单日 200 /
 * 单月 10 万的硬限制，现金提现在冷启动阶段很容易撞额度；而「换会员」不经过
 * 任何支付通道，没有额度、手续费和个税问题，用户拿到的是立刻可用的权益。
 *
 * 比率的默认值 60 分/天（¥0.60/天）对齐**年卡单价**（¥199 / 365 天 ≈ ¥0.545），
 * 略高于成本、远低于月卡单价（¥29 / 30 天 ≈ ¥0.97）。这样：
 *   · 用户换到的天数与直接买年卡接近，不会觉得被克扣；
 *   · 平台付出的是会员时长的边际成本，不会像现金那样实打实少一笔钱。
 *
 * 换算取整用 round 而不是 floor：佣金金额是按订单金额乘比例算出来的，
 * 经常带零头（例如合伙人版 699×50% = 349.5 元），floor 会让用户每次都损失
 * 不到 1 天；round 最多多送半天，成本可以忽略。
 */

export const REDEEM_FEN_PER_DAY_DEFAULT = 60

export function redeemFenPerDay(): number {
  const raw = process.env.REDEEM_FEN_PER_DAY
  if (!raw) return REDEEM_FEN_PER_DAY_DEFAULT
  const n = Number(raw)
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : REDEEM_FEN_PER_DAY_DEFAULT
}

/**
 * 这笔佣金能换多少天会员。
 *
 * 不足 1 天（金额 < 1 天单价）返回 0，由调用方拒绝并提示；
 * 其余按四舍五入取整，且至少 1 天。
 */
export function redeemDays(amountFen: number, fenPerDay: number): number {
  if (!Number.isFinite(amountFen) || !Number.isFinite(fenPerDay)) return 0
  if (fenPerDay <= 0 || amountFen < fenPerDay) return 0
  return Math.max(1, Math.round(amountFen / fenPerDay))
}
