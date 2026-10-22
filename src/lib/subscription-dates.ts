/**
 * 订阅期限计算的纯函数（不依赖 DB，便于单测）。
 */

/**
 * 续费/新购的会员起点：取「当前会员到期时间」与「现在」中更晚的一个。
 *
 * 此前 activateSubscription 续费直接以 now 为起点：会员还剩 20 天时再买
 * 30 天，到期日从今天起算，等于吃掉剩余 20 天；反过来若无条件沿用旧到期
 * 日，已过期很久的用户会被白送停摆期的天数。所以必须取两者中更晚的。
 *
 * currentExpiry 也接受字符串/数字时间戳（防御不同驱动/调用方传法）；
 * 无法解析的一律当作"没有会员"，从现在起算（偏安全的一侧）。
 */
export function renewalBaseDate(
  now: Date,
  currentExpiry: Date | string | number | null | undefined
): Date {
  const expiryMs =
    currentExpiry === null || currentExpiry === undefined
      ? NaN
      : currentExpiry instanceof Date
        ? currentExpiry.getTime()
        : new Date(currentExpiry).getTime()
  if (!Number.isFinite(expiryMs) || expiryMs <= now.getTime()) {
    return new Date(now)
  }
  return new Date(expiryMs)
}

/**
 * 两者中更晚的一个；某侧为 null/undefined/无法解析时取另一侧，双侧都没有返回 null。
 *
 * 用于写 `users.pro_expires`：开通/续费只能把会员到期**往后推**，不能拉回来。
 * 否则终身档（plan=partner，到期日在几十年后）的用户买一张月卡，pro_expires
 * 会被改写成 30 天后，users 表上的会员状态直接"缩水"几十年。幂等重试分支
 * 同理 —— 微信重放旧订单回调时，不能把更晚的 pro_expires 回滚成旧单的到期日。
 */
export function laterDate(
  a: Date | string | number | null | undefined,
  b: Date | string | number | null | undefined
): Date | null {
  const toMs = (v: Date | string | number | null | undefined): number => {
    if (v === null || v === undefined) return NaN
    const ms = v instanceof Date ? v.getTime() : new Date(v).getTime()
    return Number.isFinite(ms) ? ms : NaN
  }
  const am = toMs(a)
  const bm = toMs(b)
  if (!Number.isFinite(am) && !Number.isFinite(bm)) return null
  if (!Number.isFinite(am)) return new Date(bm)
  if (!Number.isFinite(bm)) return new Date(am)
  return new Date(Math.max(am, bm))
}
