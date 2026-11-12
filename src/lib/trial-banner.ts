/**
 * 顶部体验会员入口条的状态判定（纯函数，无 React 依赖）。
 *
 * 抽出来的理由与 `lib/free-time` 相同：这条横幅的几种状态是**互斥**的，
 * 互斥关系一旦被后续改动破坏，表现是「领完 3 天体验后横幅立刻消失」
 * 或「和到期倒计时黄条叠两行」这类只有真跑才能发现的问题。放进纯函数就能用单测钉住。
 *
 * 2026-10-21 起体验会员**全程**由本横幅负责展示（不再把最后 24 小时让给
 * ExpiryBanner）：体验期内顶部要始终有一条带倒计时的引导付费横幅，
 * ExpiryBanner 因此不再处理 trial 档（见该组件注释），避免两行黄条叠加。
 */

export type TrialBannerState =
  /** 还没领过：显示「免费领取 N 天体验会员」+ 按钮 */
  | { kind: "claim" }
  /** 体验会员有效期内：顶部常驻倒计时引导付费（expiresAt 为毫秒时间戳） */
  | { kind: "remaining"; expiresAt: number; daysLeft: number }
  /** 不显示（付费会员 / 合伙人 / 已过期） */
  | null

function daysUntil(expires: number, now: number): number {
  return Math.max(0, Math.ceil((expires - now) / 86_400_000))
}

export function trialBannerState(
  trialAvailable: boolean,
  memberTier: string,
  proExpires: string | number | Date | null,
  now: Date = new Date(),
): TrialBannerState {
  // Paid membership wins even if an older eligibility flag is still present.
  if (memberTier !== "free" && memberTier !== "trial") return null
  if (trialAvailable) return { kind: "claim" }

  if (memberTier !== "trial" || proExpires === null) return null

  const expires = proExpires instanceof Date ? proExpires.getTime() : new Date(proExpires).getTime()
  if (Number.isNaN(expires) || expires <= now.getTime()) return null

  return { kind: "remaining", expiresAt: expires, daysLeft: daysUntil(expires, now.getTime()) }
}

/**
 * 体验横幅的倒计时文案：未满一天给 `hh:mm:ss`，满一天给「N天 hh:mm:ss」。
 *
 * 服务器只下发 expiresAt（毫秒时间戳），秒针在客户端走 —— 抽成纯函数便于单测钉住格式。
 */
export function formatTrialCountdown(expiresAt: number, now: number): string {
  const ms = Math.max(0, expiresAt - now)
  const totalSecs = Math.floor(ms / 1000)
  const days = Math.floor(totalSecs / 86_400)
  const rest = totalSecs % 86_400
  const h = Math.floor(rest / 3600)
  const m = Math.floor((rest % 3600) / 60)
  const s = rest % 60
  const clock = [h, m, s].map((v) => String(v).padStart(2, "0")).join(":")
  return days > 0 ? `${days}天 ${clock}` : clock
}
