import { db } from "@/lib/db"
import { taskLogs, users } from "@/lib/db/schema"
import { eq, sql } from "drizzle-orm"
import { toShanghaiDateStr } from "@/lib/practice-stats"
import {
  purchaseReward,
  INVITE_REGISTER_DAYS,
  INVITE_REGISTER_INVITER_DAYS,
} from "@/lib/invite-rules"
import { ATTRIBUTION_LABEL, ATTRIBUTION_WINDOW_DAYS } from "@/lib/partner-rules"
import { isDuplicateKeyError } from "@/lib/db/duplicate-key"
import { pushNotice } from "@/lib/notices"

/**
 * 「邀请有礼」天数制的发放逻辑（与佣金制 partner_commissions 并行，互不冲突）。
 *
 * 两档规则：
 *   注册档：被邀请人得体验会员，天数 = `TRIAL_DAYS`（`INVITE_REGISTER_DAYS` 直接引用它，
 *           2026-11 由 5 收到 3 —— 走邀请链接不再比主动领取多拿天数，
 *           差别只剩「注册时自动到账」）；
 *           邀请人得 1 天会员（`INVITE_REGISTER_INVITER_DAYS`，2026-10-21 用户决策，
 *           推翻了下面「邀请人不发天数」的反刷立场；合伙人版除外）。
 *           被邀请人的天数由注册流程直接写入（见 lib/trial 的 trialGrantFields），
 *           邀请人的天数在本函数里用 extendProDays 发放；本函数同时负责记账
 *           （供「已邀请 N 人」统计）与幂等。
 *   首购档：**只有邀请人**得天数（2026-11 起被邀请人不再叠送），仅首次购买有效；
 *           邀请关系**终身有效**（2026-11 取消 30 天窗口），好友何时首购都发。
 *           ⚠️ 注意这里是**天数制**：2026-11-02 现金佣金那一侧恢复了 90 天窗口
 *           （见 lib/partner-rules），但天数制**未同步**，仍按终身有效发放。
 *           两者口径不一致是有意留的待决项，不要因为"看起来不一致"就随手改掉 ——
 *           改这里会直接影响已发出的会员天数。
 *
 * 「邀请人不发天数」曾是 2026-09-29 的反刷立场（否则「拉一批小号」就能刷天数）；
 * 2026-10-21 用户在知悉后仍决定每人送 1 天 —— 力度压到很低（1 天/人），决策归属用户。
 *
 * ── 两个已经被修掉的坑（改这里之前请先读）────────────────────────────────────
 *
 * 1. **`catch {}` 把两类错误混为一谈。** 原先无论什么错误都当成「已经发过」，
 *    于是 DB 抖动也会静默吞掉奖励。现在用 isDuplicateKeyError 只把真正的
 *    唯一键冲突当作幂等，其余错误一律记日志。
 *
 * 2. **记账失败曾阻断发放。** 首购档原先「插进 task_logs 失败就 return」，
 *    而插不进去的原因可能只是记账冲突或库抖动 —— 用户真金白银买来的会员天数
 *    就此消失。调用方（payment/notify）刻意会吞掉本函数的异常、不让微信重试
 *    （会员已经开通，重试只会走幂等分支），所以这里不能指望重试兜底：
 *    非幂等原因的记账失败必须**继续发放**。
 *
 *    配套的 DDL 见 db/migrations/00025：原先 uk_task_user_type_date 对
 *    所有 task_type 生效，同一邀请人同一天的第二笔邀请奖励会撞键被吞掉。
 */

/**
 * 把用户的会员到期时间往后推 N 天；当前没有有效会员则从现在起算。
 *
 * 用**一条 SQL** 完成，而不是「先读 pro_expires、在 JS 里算、再写回」：
 * 后者在并发下会丢天数 —— 两个请求读到同一个基准值，各自算出 基准+30 天
 * 再写回，最终只生效一次。`GREATEST(COALESCE(pro_expires, NOW()), NOW())`
 * 把「已过期就现在起算、未过期就顺延」交给数据库，天然原子。
 *
 * 时间基准用数据库的 NOW() 而不是 Node 的 Date.now()：连接会话已统一到 +08:00
 * （见 lib/db/index.ts），与库里的 datetime 表示一致，避免两地时钟/时区差异。
 */
async function extendProDays(userId: string, days: number): Promise<void> {
  if (!db) return
  if (!Number.isFinite(days) || days <= 0) return
  await db
    .update(users)
    .set({
      isPro: 1,
      proExpires: sql`TIMESTAMPADD(DAY, ${days}, GREATEST(COALESCE(${users.proExpires}, NOW()), NOW()))`,
    })
    .where(eq(users.id, userId))
}

/**
 * 记录一次「受邀注册」，并给邀请人发放会员天数（合伙人版除外）。
 *
 * 写一条任务流水，作用有三个：
 *   1. `/api/tasks/status` 靠它统计「已邀请 N 人」；
 *   2. 唯一键 (invite_register, ref_id) 保证同一个被邀请人只被计一次（幂等锁）；
 *   3. rewardAmount 记录「邀请人本人这次实际拿到的天数」——发放必须发生在记账
 *      成功之后，记账被幂等挡掉（同一被邀请人重复回调）时不能重复发天数。
 */
export async function awardInviteRegister(inviterId: string, inviteeId: string): Promise<void> {
  if (!db) return

  // 2026-10-24 起邀请人**不再**按人头得天数（`INVITE_REGISTER_INVITER_DAYS = 0`）。
  // 法律原因见 lib/invite-rules 的常量注释：按发展人员数量计酬是「拉人头」的
  // 构成要件之一，而它正好与「付 ¥699 取得推广资格」叠在一起。
  //
  // 记账照旧（rewardAmount 记 0）—— `/api/tasks/status` 的「已邀请 N 人」与
  // 幂等锁都靠这一行，删掉会让统计归零、且同一个被邀请人被重复计数。
  const inviterDays = INVITE_REGISTER_INVITER_DAYS

  try {
    await db.insert(taskLogs).values({
      userId: inviterId,
      taskType: "invite_register",
      rewardType: "trial_days",
      rewardAmount: inviterDays,
      date: toShanghaiDateStr(),
      refId: inviteeId,
    })
  } catch (err) {
    // 唯一键冲突 = 这个被邀请人已经记过，正常忽略。
    // 其余错误要留痕：这一档不涉及天数，失败只表现为「已邀请 N 人」少算，
    // 但正是这种无声少算最难被发现。
    if (!isDuplicateKeyError(err)) {
      console.error("[invite] 受邀注册记账失败（注册本身不受影响，仅统计少算）:", err)
    }
    // 记账失败就不发通知了：这条通知的内容是"你邀请的好友注册了"，
    // 而记账行就是它的事实依据，没记上说明这一单我们根本没承认。
    return
  }

  /**
   * 站内通知邀请人。
   *
   * 为什么必须有：这是邀请人**唯一的实时反馈** —— 以前有人通过他的链接注册，
   * 他要自己回推广中心刷新才能看到。
   *
   * 2026-10-24 起文案里不再出现「你也获得 N 天」：邀请人侧已无按人头奖励。
   */
  await pushNotice({
    userId: inviterId,
    kind: "invite_registered",
    title: "有好友通过你的邀请链接注册了",
    body: `对方已获得 ${INVITE_REGISTER_DAYS} 天体验会员。邀请关系${ATTRIBUTION_LABEL}：TA 在注册后 ${ATTRIBUTION_WINDOW_DAYS} 天内首次付费即正式绑定，此后续费你都能获得佣金（需开通合伙人版）。`,
    link: "/home/partner",
  })
}

/**
 * 首购奖励：被邀请人首次购买会员时，**邀请人**获得会员天数。
 *
 * 2026-11 用户决策：被邀请人不再获得赠送天数（「对方首次购买不用再送会员」）。
 * 他付钱换来的会员就是他该得的那份；再从邀请奖励里叠送 3 / 7 天，等于
 * 让走邀请链接的订单比自然订单更便宜 —— 这不是我们想要的价格歧视方向。
 *
 * 幂等与「仅首购有效」由数据库唯一键 (invite_purchase, ref_id) 兜住 ——
 * 这一行同时充当**幂等锁**：写得进去说明是首购，撞唯一键说明已经发过。
 * 不要改成「先查有没有再决定发不发」：那中间隔着网络往返，并发回调会同时通过判断。
 *
 * plan 为 partner 时 purchaseReward 返回 null，直接不发：¥699 合伙人另有现金佣金，
 * 叠加天数就是双重让利。
 */
export async function awardInvitePurchase(inviteeId: string, plan: string): Promise<void> {
  if (!db) return

  const reward = purchaseReward(plan)
  if (!reward) return

  const [invitee] = await db
    .select({ referredBy: users.referredBy })
    .from(users)
    .where(eq(users.id, inviteeId))
    .limit(1)

  if (!invitee?.referredBy) return
  // 2026-11：邀请关系终身有效，不再判断「注册后多少天内首购」。
  // 唯一的约束回到「这一单是不是首购」（由 purchaseReward 与 task_logs 唯一键保证）。

  const inviterId = invitee.referredBy

  let alreadyGranted = false
  try {
    await db.insert(taskLogs).values({
      userId: inviterId,
      taskType: "invite_purchase",
      rewardType: "trial_days",
      rewardAmount: reward.inviterDays,
      date: toShanghaiDateStr(),
      refId: inviteeId,
    })
  } catch (err) {
    if (isDuplicateKeyError(err)) {
      alreadyGranted = true
    } else {
      // 不是「已发过」，而是我们自己的故障（连接抖动、库不可用…）。
      // 不给用户补发是不可接受的：这是真金白银买来的权益，而调用方刻意会吞掉
      // 这里的异常、不会让微信重试。因此继续发放，只把故障记下来。
      // 代价是极端情况下可能重复发一次（"记账其实成功、但响应丢失"），
      // 这远小于「用户永远拿不到」的伤害。
      console.error("[invite] 首购记账失败，仍继续发放奖励:", err)
    }
  }

  if (alreadyGranted) return

  // 只给邀请人。被邀请人这一侧的天数在 2026-11 取消 —— 见函数头注释；
  // 别在这里「顺手补回来」，那会让走邀请链接的订单比自然订单更便宜。
  await extendProDays(inviterId, reward.inviterDays)
}
