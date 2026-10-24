/**
 * 「邀请有礼」天数制的规则层（纯函数，无数据库依赖）。
 *
 * 邀请激励是双轨设计：佣金制（partner_commissions）
 * 与天数制（邀请有礼）**并行、互不冲突**。本文件只管天数制。
 * ⚠️ 2026-10-10：佣金制重新绑回合伙人版（¥699 附赠推广权益），
 * 2026-09-29 的「所有注册用户均可加入」已撤销。本文件的天数制不受影响。
 * 见 docs/membership-alignment-risk-2026-10.md。
 *
 * 规则结构：
 *   - 好友注册：好友获得体验会员（与主动领取**同额**，只是注册时自动到账）
 *   - 好友首购：**只有邀请者**获得会员时长奖励，年卡更多
 *   - 仅首次购买有效，续费不触发
 *   - 好友需在建立邀请关系后 30 天内完成首次购买
 *   - 奖励无上限
 *
 * **数值口径**：
 *   - 2026-09-29：注册档 5 天；首购档月/季卡各 3 天、年卡各 7 天（双方对称）。
 *   - 2026-11（用户决策）：注册档 5 → 3（= 普通注册的 `TRIAL_DAYS`，不再多发）；
 *     首购档**被邀请人不再获得天数**，只保留邀请者的 3 / 7 天。
 *
 * 2026-11 的理由：注册档多送 2 天与首购双方对称，本质是把「拉人」变成收益更高的
 * 路径；用户明确的立场是邀请激励只奖励**拉新的那一侧**，被邀请人拿到的权益
 * 与普通注册完全一致，不因走邀请链接而升值。
 */
import { TRIAL_DAYS } from "@/lib/trial-days"

/**
 * 受邀注册时，被邀请人获得的体验会员天数。
 *
 * 2026-11 用户决策：5 → **3**，直接在 `TRIAL_DAYS` 上取值 ——
 * 「走邀请链接」不再比「自己领取」多拿一天，两个数字也就不该存在两份。
 * 受邀用户的差别只剩「注册时自动到账，不用再点领取」。
 */
export const INVITE_REGISTER_DAYS = TRIAL_DAYS

/**
 * 邀请一人注册成功后，**邀请人**获得的会员天数。
 *
 * 2026-10-24 起为 **0**（此前 1 天，2026-10-21 决策）。
 *
 * 为什么改回 0：这是《禁止传销条例》第七条(二)认定「拉人头」最直接的证据之一 ——
 * 「以发展的人员数量为依据计算和给付报酬」。邀请 1 人注册即得 1 天、且**无上限**，
 * 与「付 ¥699 取得推广资格」叠加，构成「交费拿资格 + 按人头计酬」的完整链条。
 * 佣金制（按成交金额分成）是另一回事：它按**销售业绩**计酬，不是按人头。
 *
 * 保留常量的意义只剩「口径单一来源」：UI 文案与 site-knowledge 都用它插值，
 * 置 0 后全站自动不再承诺「你得 N 天」，不会有人漏改某处文案又变回按人头奖励。
 */
export const INVITE_REGISTER_INVITER_DAYS: number = 0

/** 建立邀请关系后，多久内完成首购才发奖励。 */
export const INVITE_ATTRIBUTION_DAYS = 30

const DAY_MS = 24 * 60 * 60 * 1000

/** 可触发邀请首购奖励的套餐。partner（合伙人版）不参与天数制，见 purchaseReward。 */
export type InvitePurchasePlan = "monthly" | "quarterly" | "yearly"

export interface InvitePurchaseReward {
  /** 邀请人获得的天数 */
  inviterDays: number
}

/**
 * 首购奖励额度。年卡高于月卡/季卡 —— 靠这个差额把邀请人引导到推广年卡。
 *
 * **只发邀请者一侧**（2026-11 用户决策）。此前是双方对称，被邀请人首购还能再得
 * 3 / 7 天；用户的立场是「对方首次购买不用再送会员」——他买的会员已经就是
 * 他付钱换来的那份权益，再叠送等于给邀请链接打折。
 *
 * 历史数值：
 *   - 2026-09-29 大幅收紧（原为 年卡 30/20、月卡 5/3）→ 月/季各 3、年卡各 7。
 *     理由：原值一次年卡首购就送出 50 天会员，对尚无收入的产品是纯让利；
 *     而且邀请人拉一个新用户即得 30 天，会让「拉人」比「卖课」更划算。
 *   - 2026-11 砍掉被邀请人一侧，邀请者 3 / 7 不动。
 *
 * partner（合伙人版）返回 null。
 * ⚠️ 2026-10-10：该档现为 ¥699 且重新含推广权益，但**仍然不参与天数制** ——
 * 理由回到最初的双重让利判断：它本身已是推广身份、另有现金佣金，再叠加几十天
 * 会员就是双重让利。这与 2026-09-29 曾写的「纯粹产品判断」不同，是该次
 * 解绑被撤销后随之恢复的口径。见 docs/membership-alignment-risk-2026-10.md。
 */
export function purchaseReward(plan: string): InvitePurchaseReward | null {
  if (plan === "yearly") return { inviterDays: 7 }
  if (plan === "monthly" || plan === "quarterly") return { inviterDays: 3 }
  return null
}

/**
 * 是否仍在归因窗口内（默认 30 天）。
 *
 * registeredAt 为空时返回 true：schema 里 created_at 是 NOT NULL，真出现 null 说明
 * 是异常数据，此时宁可发奖励也不要静默吞掉用户的权益。窗口按毫秒严格比较。
 */
export function isWithinAttributionWindow(
  registeredAt: Date | null | undefined,
  now: Date = new Date(),
  days: number = INVITE_ATTRIBUTION_DAYS,
): boolean {
  if (!registeredAt) return true
  return now.getTime() - new Date(registeredAt).getTime() <= days * DAY_MS
}

/** 受邀注册时被邀请人的体验会员到期时间。 */
export function inviteTrialExpiryFrom(now: number = Date.now()): Date {
  return new Date(now + INVITE_REGISTER_DAYS * DAY_MS)
}
