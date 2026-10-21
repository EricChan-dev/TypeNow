/**
 * 顶部体验会员入口条的状态判定（纯函数，无 React 依赖）。
 *
 * 抽出来的理由与 `lib/free-trial` 相同：这条横幅的三种状态是**互斥**的，
 * 而互斥关系一旦被后续改动破坏（比如把「剩余天数」的门槛从 1 天改回 3 天），
 * 表现是「领完 3 天体验后横幅立刻消失」或「和到期倒计时黄条叠两行」这类
 * 只有真跑才能发现的问题。放进纯函数就能用单测钉住。
 */

export type TrialBannerState =
  /** 还没领过：显示「免费领取 N 天体验会员」+ 按钮 */
  | { kind: "claim" }
  /** 体验会员且还没进入最后 24 小时：显示剩余天数 + 升级入口 */
  | { kind: "remaining"; daysLeft: number }
  /** 不显示（付费会员 / 合伙人 / 已过期 / 已进入最后 24 小时） */
  | null

/**
 * 剩余 1 天以内交给 `ExpiryBanner`（它按小时倒计时，更紧迫）。
 *
 * 体验会员总共只有 3 天：门槛若写成「> 3 天」会永远不成立，横幅在领取成功的
 * 那一刻就消失 —— 用户反而看不到自己刚领到的权益。
 */
const REMAINING_THRESHOLD_DAYS = 1

function daysUntil(expires: number, now: number): number {
  return Math.max(0, Math.ceil((expires - now) / 86_400_000))
}

export function trialBannerState(
  trialAvailable: boolean,
  memberTier: string,
  proExpires: string | number | Date | null,
  now: Date = new Date(),
): TrialBannerState {
  if (trialAvailable) return { kind: "claim" }

  if (memberTier !== "trial" || proExpires === null) return null

  const expires = proExpires instanceof Date ? proExpires.getTime() : new Date(proExpires).getTime()
  if (Number.isNaN(expires) || expires <= now.getTime()) return null

  const daysLeft = daysUntil(expires, now.getTime())
  if (daysLeft <= REMAINING_THRESHOLD_DAYS) return null

  return { kind: "remaining", daysLeft }
}
