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
