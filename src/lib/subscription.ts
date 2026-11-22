import { db } from "@/lib/db"
import {
  subscriptions,
  users,
  partnerCommissions,
  paymentOrders as paymentOrdersTable,
  partnerRiskFlags,
  analyticsEvents,
  partnerDebts,
} from "@/lib/db/schema"
import { describeSelfReferral, detectSelfReferral, sameVisitor } from "@/lib/referral-guard"
import { eq, and, lte, gt, desc, ne, isNotNull, inArray, sql, count as sqlCount, type SQL } from "drizzle-orm"
import { randomInt, randomUUID } from "crypto"
import { CommissionWriteError, classifyCommissionWriteError } from "@/lib/commission-safety"
import { pushNotice } from "@/lib/notices"
import { notifyCommissionSettled } from "@/lib/oa-notify"
import { findPlan } from "@/lib/pricing"
// 时长与价格的唯一事实源都在 lib/pricing —— 加一档只改那里一处。
// 此前时长映射写在本文件、价格写在 lib/wechat-pay，加档要改两处、很容易漏。
import { planDurationDays, type PlanKey } from "@/lib/pricing"
import type { UpgradeBasis } from "@/lib/membership-upgrade"
import { renewalBaseDate, laterDate } from "@/lib/subscription-dates"
// 结算节奏 / 佣金比例是对**推广员的对外承诺**（推广中心会显示「还差多少可提现」），
// 所以数值只在 lib/partner-rules 定义一次。
// 这里若与 UI 各写一份，一漂移就会出现"看板说这样、实际那样"。
// 归因口径（注册/绑定即长期有效，2026-11-12 取消 90 天窗口）的判定在下方
// `isFirst` 分支里，数值与文案只从 partner-rules 取。
import {
  COMMISSION_COOLING_DAYS,
  COMMISSION_SETTLEMENT_NOTE,
  COMMISSION_TYPE_LABELS,
  commissionInitialStatus,
  commissionRateFor,
  isAfterAttributionBind,
} from "@/lib/partner-rules"

/**
 * 邀请码长度：**5 位数字**（`00000`–`99999`，允许前导 0）。
 *
 * 2026-11 用户要求「网站的邀请码都改为五位数字，包括存量用户」—— 之前是
 * 32 字符集 × 8 位，用户抄不下来。改数字后空间从 ~40 bit 掉到 log2(100000)
 * ≈ 16.6 bit，也就是**可枚举**：所以
 *   · `/api/invite/who`、`/api/invite/bind` 都带 IP 限流（防按码查人）；
 *   · 邀请码只是「归因凭据」，不构成任何权限 —— 拿到别人的码最多把注册记到
 *     别人名下，拿不到对方账号的任何数据；
 *   · 真正的钱（佣金）还要过 `isPartner` + 风控/自邀判定。
 * 保持不变的是**用 `crypto.randomInt` 而不是 `Math.random()`**：`Math.random()`
 * 是非密码学 PRNG（V8 是 xorshift128+），观察到若干输出即可推出后续；在一个
 * 只有 10 万组合的空间里，可预测会让「枚举」变成「顺手算出来」。
 *
 * 前导 0 必须保留（`padStart`）：`01234` 与 `1234` 是两张不同的码，而
 * `varchar(12)` 列、URL path、二维码 scene 都能存/传前导 0。
 */
export const INVITE_CODE_LENGTH = 5

/** 邀请码空间大小（10^5）。导出给测试与后台校验用，避免各处各写一遍 100000。 */
export const INVITE_CODE_SPACE = 10 ** INVITE_CODE_LENGTH

/** 生成一个邀请码（不查库；要保证当前未被占用请用 `generateUniqueInviteCode`）。 */
export function generateInviteCode(): string {
  // randomInt 自带无偏取模（内部做 rejection sampling），不是 Math.round(rand * n)。
  return String(randomInt(INVITE_CODE_SPACE)).padStart(INVITE_CODE_LENGTH, "0")
}

/**
 * 生成一个**当前没有被占用**的邀请码。
 *
 * 为什么必须查库：5 位数字只有 10 万个，而**每个新注册用户**都会分到一个码
 * （见三个注册入口），8 位字母数字时代「撞码」概率可以忽略，现在不行 ——
 * 一旦撞上 `users_invite_code_unique`，注册链路会直接 500。
 *
 * 仍然存在一个极窄的竞态窗口（两个注册在同一微秒取到同一个空码），概率约
 * `1/10^5 × 并发数`，可以忽略；`grantPartnerAccess` 等关键路径若真撞上，由
 * 调用方按唯一键错误重试（见 `lib/db/duplicate-key`）。
 *
 * @param attempts 最多试几个候选。默认 24：即使已有 9 万人，全部失败的概率
 *                 也只有 0.9^24 ≈ 8%（再往下就该扩位数了，而不是加大循环）。
 */
export async function generateUniqueInviteCode(attempts = 24): Promise<string> {
  if (!db) return generateInviteCode()
  for (let attempt = 0; attempt < attempts; attempt++) {
    const candidate = generateInviteCode()
    const [taken] = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.inviteCode, candidate))
      .limit(1)
    if (!taken) return candidate
  }
  // 到这一步说明空间基本满了 —— 继续循环没有意义，宁可让注册失败并报警。
  throw new Error("生成邀请码失败，请稍后重试")
}

async function grantPartnerAccess(userId: string): Promise<void> {
  if (!db) return

  // Preserve existing inviteCode if user already has one (avoid breaking referral links)
  const [existingUser] = await db
    .select({ inviteCode: users.inviteCode })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1)

  let inviteCode = existingUser?.inviteCode
  if (!inviteCode) {
    // 生成到不冲突为止。此前是一个 `do { inviteCode = generateInviteCode() } while
    // (attempts < 10)` 的空循环：从不查询数据库，只是重复赋值十次同一个新码。
    // 一旦撞上 users.invite_code 唯一索引，整条开通链路会直接 500。
    // 5 位数字的空间只有 10 万，查库这一步从「保险」变成了「必需」。
    inviteCode = await generateUniqueInviteCode()
  }

  await db
    .update(users)
    .set({ isPartner: 1, partnerAgreedAt: new Date(), inviteCode })
    .where(eq(users.id, userId))

  // Retroactive: scan referred users' past purchases and award commissions
  const referredUsers = await db
    .select({
      userId: users.id,
      orderId: subscriptions.paymentOrderId,
      // 佣金比例按成交产品分档，追溯补记同样要知道这一单买的是什么
      plan: subscriptions.plan,
    })
    .from(users)
    .innerJoin(subscriptions, eq(users.id, subscriptions.userId))
    .where(eq(users.referredBy, userId))

  for (const row of referredUsers) {
    if (!row.orderId) continue
    const [order] = await db
      .select({ amount: paymentOrdersTable.amount })
      .from(paymentOrdersTable)
      .where(and(eq(paymentOrdersTable.id, row.orderId), eq(paymentOrdersTable.status, "paid")))
      .limit(1)
    if (order?.amount) {
      // 追溯扫描刻意保持"失败不阻断"：这是合伙人开通之后的补记，
      // 让它把整笔开通事务炸掉更糟。但必须留下可检索的 CRITICAL 痕迹 ——
      // 这一档没有重试路径，靠日志人工补。
      await triggerCommission(row.userId, row.orderId, order.amount, row.plan ?? "").catch((e) =>
        console.error(
          `[Partner] CRITICAL: 追溯佣金写入失败，需人工补记 referredUserId=${row.userId} orderId=${row.orderId}`,
          e,
        )
      )
    }
  }
}

/**
 * 取某个用户**最近一次**带 visitor_id 的埋点里的 visitor_id。
 *
 * 为什么不用 users 表存：匿名访客在注册前就有 visitor_id（见 lib/visitor.ts），
 * 归因写入的时机永远晚于第一次访问，所以"账号 → 浏览器"的映射只能从埋点里取。
 * 取最近一条即可：用户换设备后我们只关心当前设备。
 */
async function latestVisitorId(userId: string): Promise<string | null> {
  if (!db) return null
  const [row] = await db
    .select({ visitorId: analyticsEvents.visitorId })
    .from(analyticsEvents)
    .where(and(eq(analyticsEvents.userId, userId), isNotNull(analyticsEvents.visitorId)))
    .orderBy(desc(analyticsEvents.createdAt))
    .limit(1)
  return row?.visitorId ?? null
}

async function triggerCommission(
  userId: string,
  orderId: string,
  orderAmount: number,
  /** 成交产品（subscriptions.plan）：佣金比例按它分档，见 lib/partner-rules。 */
  plan: string,
): Promise<void> {
  if (!db) return

  const [buyer] = await db
    .select({
      referredBy: users.referredBy,
      phone: users.phone,
      wechatOpenid: users.wechatOpenid,
      // 归因窗口按「绑定时间 → 首次付费时间」判定（见 lib/partner-rules）。
      // 注册时自动归因的两者同刻；补绑的按 referredAt 起算，否则老用户绑完就过期。
      createdAt: users.createdAt,
      referredAt: users.referredAt,
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1)

  if (!buyer?.referredBy) return

  // 2026-11-02 用户决策：恢复 90 天归因窗口（此前 2026-11 曾改为终身绑定）。
  // 窗口只在下面的 `isFirst` 分支里判定，语义与边界见 lib/partner-rules 文件头。

  // ── 推广资格在 2026-10-10 重新绑定到合伙人版（⚠️ 未经律师复核）──────────────
  //
  // ⚠️ 下面这两行是《禁止传销条例》第七条(二)「变相入门费」在**数据层的唯一落点**。
  //
  // 2026-09-29 曾把这里改成「任何注册用户都能拿佣金」，以消除当初九个审查要件里
  // **唯一命中**的那个 —— 交费取得的是"发展他人加入的资格"，命中七(二)；
  // 而单级直推只让人通过七(三)。
  //
 // 2026-10-10 为对齐现行合伙人版，**改回了付费门禁**，即
  // "付过 ¥699 合伙人版才能拿现金佣金"。这恢复了原来的法律风险，
  // 而且发生在用户完全看不见的地方。
  //
  // 这直接对应 docs/distribution-compliance.md:27-28 的复核触发条件
  // （「把推广资格与任何付费商品重新绑定」→ 改代码前先找律师），
  // 该复核**尚未进行**；决策方已书面确认承担风险。
  // 风险评估见 docs/membership-alignment-risk-2026-10.md。
  const [partner] = await db
    .select({
      id: users.id,
      isPartner: users.isPartner,
      // 高级合伙人的合伙人版分佣 60%（普通 50%）；会员卡两者一致。见 lib/partner-rules。
      partnerTier: users.partnerTier,
      phone: users.phone,
      wechatOpenid: users.wechatOpenid,
    })
    .from(users)
    .where(eq(users.id, buyer.referredBy))
    .limit(1)

  if (!partner || !partner.isPartner) return

  // ── 自我邀请防护（两个账号互邀套返佣）───────────────────────────────────
  //
  // 硬身份（同账号/同手机号/同 openid）命中即不生成佣金；
  // 弱身份（长期共用同一浏览器 visitor_id）也拦，但写一条风险标记供人工复核 ——
  // 家庭共用设备会命中这一条，所以留痕比静默吞掉更重要。
  //
  // ⚠️ 拿不到「同支付工具」信号：收款走 Native 扫码，回调里没有 payer openid。
  // 详见 lib/referral-guard.ts 文件头。
  const [partnerVisitor, buyerVisitor] = await Promise.all([
    latestVisitorId(partner.id),
    latestVisitorId(userId),
  ])
  const hardReason = detectSelfReferral(
    { userId: partner.id, phone: partner.phone, wechatOpenid: partner.wechatOpenid },
    { userId, phone: buyer.phone, wechatOpenid: buyer.wechatOpenid },
  )
  const weakHit = !hardReason && sameVisitor({ visitorId: partnerVisitor }, { visitorId: buyerVisitor })
  if (hardReason || weakHit) {
    const reason = hardReason ?? "same_visitor"
    const detail = describeSelfReferral(reason, { partnerId: partner.id, buyerId: userId, orderId })
    console.warn("[commission] 疑似自我邀请，已跳过佣金:", detail)
    // 标记失败不能影响支付回调：这里只是留痕，钱的事已经决定了（不发佣金）
    await db
      .insert(partnerRiskFlags)
      .values({ userId: partner.id, flagType: "self_referral", detail })
      .catch((e) => console.error("[commission] 风险标记写入失败:", e))
    return
  }

  // 「首购」只看真正结算过的佣金。被退款扣回的记录（clawed_back）等于从没
  // 结算过：如果把它也算进去，被邀请人退款后重新购买会被判成续费，
  // 会员卡佣金会从首单档 60% 掉到续签档 40%，合伙人替平台承担了退款成本。
  const [{ cnt }] = await db
    .select({ cnt: sqlCount() })
    .from(partnerCommissions)
    .where(
      and(
        eq(partnerCommissions.referredUserId, userId),
        ne(partnerCommissions.status, "clawed_back")
      )
    )

  const isFirst = Number(cnt) === 0

  /**
   * ── 归因有效性（2026-11-12 取消 90 天窗口）────────────────────────────────
   *
   * 关系一旦建立就**长期有效**：只有「付款必须晚于绑定」这一条下界，
   * 没有上界（口径说明见 lib/partner-rules 的 isAfterAttributionBind）。
   *
   * 只判 `isFirst`：上面那个 count 已经能区分两种情况 ——
   *   · `isFirst === true` → 这笔付款负责建立/确认关系，要求付款晚于绑定；
   *   · `isFirst === false` → 早已绑定过，续费直接计佣，不再判时间。
   *
   * 用**订单支付时间**而不是回调到达时间：微信回调会重试，可能隔几小时才到，
   * 用 `new Date()` 判会把补绑那一刻的边界订单判错。
   *
   * 下界拦的是真实场景：`grantPartnerAccess()` 开通合伙人时会追溯扫描名下
   * 历史订单补记佣金，没有下界就会给「绑定之前」的付款发钱。
   */
  if (isFirst) {
    const [order] = await db
      .select({ paidAt: paymentOrdersTable.paidAt })
      .from(paymentOrdersTable)
      .where(eq(paymentOrdersTable.id, orderId))
      .limit(1)
    const paidAt = order?.paidAt ? new Date(order.paidAt) : new Date()

    if (!isAfterAttributionBind(buyer.createdAt, paidAt, buyer.referredAt)) {
      console.log(
        `[commission] 付款早于绑定时刻，未生成佣金: ` +
          `referredUserId=${userId} orderId=${orderId} registered=${String(buyer.createdAt)} boundAt=${String(buyer.referredAt)} paidAt=${paidAt.toISOString()}`,
      )
      return
    }
  }

  // 佣金比例按**成交产品**分档：会员卡首单 50% / 续签 30%，合伙人版普通 50% / 高级 60%
  // （数值唯一来源 lib/partner-rules；推广中心的展示也取同一处，见 partner-rules 头注释）。
  const rate = commissionRateFor(plan, isFirst, partner.partnerTier)
  const commissionAmount = Math.floor(orderAmount * rate)
  /**
   * 2026-11：冷静期取消（COMMISSION_COOLING_DAYS = 0），新佣金入账即 `available`，
   * 当日就能在推广中心提现。`available_at` 仍照写：它是提现选行（先提最早的）
   * 的排序键，冷却期为 0 时就是入账时间。
   *
   * 历史 `cooling` 行继续走三个读接口里的到期解冻，不会被这条改动卡住。
   */
  const availableAt = new Date(Date.now() + COMMISSION_COOLING_DAYS * 24 * 60 * 60 * 1000)
  const initialStatus = commissionInitialStatus()

  try {
    await db.insert(partnerCommissions).values({
      id: randomUUID(),
      partnerId: partner.id,
      orderId,
      referredUserId: userId,
      grossAmount: orderAmount,
      commissionAmount,
      rate: String(rate),
      commissionType: isFirst ? "first" : "renewal",
      status: initialStatus,
      availableAt,
    })

    /**
     * 佣金入账通知（钱相关 → 允许补一条短信，仍受 24h 冷却 / 每周 2 条约束）。
     * 放在 insert 成功后：这是唯一能证明"钱真的记上了"的时机。
     * pushNotice 内部吞异常，不会影响支付回调。
     */
    await pushNotice({
      userId: partner.id,
      kind: "commission_earned",
      title: "你有一笔推广佣金已入账",
      body: `${COMMISSION_TYPE_LABELS[isFirst ? "first" : "renewal"]} · 订单 ${(orderAmount / 100).toFixed(2)} 元 → 佣金 ${(commissionAmount / 100).toFixed(2)} 元，${COMMISSION_SETTLEMENT_NOTE}。`,
      link: "/home/partner",
      smsMoney: { type: "推广佣金已入账", amountFen: commissionAmount },
    })
    await notifyCommissionSettled(partner.id, {
      amountFen: commissionAmount,
      typeLabel: COMMISSION_TYPE_LABELS[isFirst ? "first" : "renewal"],
      product: findPlan(plan)?.label ?? plan,
    })
  } catch (err) {
    // 撞唯一键 idx_pc_order_id = 这一单已经结算过（微信重试回调必然走到），
    // 属于正常的幂等结果，静默返回。
    if (classifyCommissionWriteError(err) === "already_awarded") return
    // 其余是真故障：**必须抛出去**。此前这里是 fire-and-forget，进程抖动就
    // 让这笔佣金永久消失（没有重试、也没有定时任务补偿）。抛出去 → 回调 500
    // → 微信重试 → activateSubscription 的幂等分支再补一次，即可自愈。
    throw new CommissionWriteError(orderId, err)
  }
}

export async function activateSubscription(
  userId: string,
  plan: PlanKey,
  paymentOrderId?: string,
  orderAmount?: number
) {
  if (!db) throw new Error("Database not configured")

  const days = planDurationDays(plan)

  // Idempotency: if this payment order was already processed, skip duplicate activation
  if (paymentOrderId) {
    const [dup] = await db
      .select({ id: subscriptions.id, expiresAt: subscriptions.expiresAt })
      .from(subscriptions)
      .where(eq(subscriptions.paymentOrderId, paymentOrderId))
      .limit(1)
    if (dup) {
      // 幂等：该订单已经开通过订阅。此前直接 return，若上一次在"写入订阅"之后、
      // "更新用户权益"之前失败，就会永久留下"有订阅但没会员"的状态；这里把
      // 用户权益补齐再返回。
      if (dup.expiresAt && new Date(dup.expiresAt) > new Date()) {
        // pro_expires 只增不减：重放的是旧订单回调，绝不能把用户更晚的
        // pro_expires 回滚成这笔旧单的到期日（laterDate 见 subscription-dates）。
        const [self] = await db
          .select({ proExpires: users.proExpires })
          .from(users)
          .where(eq(users.id, userId))
          .limit(1)
        await db
          .update(users)
          .set({ isPro: 1, proExpires: laterDate(self?.proExpires, dup.expiresAt) })
          .where(eq(users.id, userId))
      }
      // 合伙人资格同样要补：上一次若在"写订阅"之后、"grantPartnerAccess 之前"
      // 失败，重试只补会员不补资格，会留下"partner 订单已付款却无法提佣"。
      if (plan === "partner") {
        await grantPartnerAccess(userId)
      }
      // 补一次佣金写入：上一次可能在"写入订阅"之后、"写入佣金"之前失败
      // （佣金原先是 fire-and-forget，那条路径失败不会有任何重试）。
      // 幂等由 partner_commissions.order_id 的唯一索引保证，重复调用安全；
      // 若这次仍失败就继续抛，交给微信的回调重试再试。
      if (paymentOrderId && orderAmount) {
        await triggerCommission(userId, paymentOrderId, orderAmount, plan)
      }
      console.warn(`[Subscription] Duplicate activation skipped for paymentOrder: ${paymentOrderId}`)
      return
    }
  }

  // ── 开通/续费：读-算-写放进同一事务，并锁住现有 active 订阅行 ──────────────
  // 此前是三条独立语句，且 limit(1) 不排序：
  //   · 可能挑到一条任意（甚至更早到期）的 active 订阅当续费起点；
  //   · 续费起点直接用 now —— 会员还剩 20 天时再买 30 天，到期日从今天起算，
  //     吃掉剩余 20 天（现在用 renewalBaseDate 取 max(now, 旧到期日)）；
  //   · 两个支付回调并发时都读到同一个旧到期日、各自顺延一份，后者覆盖前者，
  //     白丢一个月 —— FOR UPDATE 让后到的事务等前者提交后再读。
  const activation = await db.transaction(async (tx) => {
    // 先锁用户行读出当前 pro_expires：后面所有对它的写入都必须"只增不减"
    // （终身档用户的 pro_expires 远在几十年后，任何一笔小额续费都无权把它改小）。
    const [userRow] = await tx
      .select({ proExpires: users.proExpires })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1)
      .for("update")

    // 事务内按 paymentOrderId 再查一次（当前读）：并发同单回调可能双双通过
    // 上面那次快照检查，后拿到锁的一方在这里仍能看到前者已提交的行，
    // 避免同一订单重复开通/重复顺延（subscriptions.paymentOrderId 没有唯一索引）。
    if (paymentOrderId) {
      const [dupInTx] = await tx
        .select({ id: subscriptions.id, expiresAt: subscriptions.expiresAt })
        .from(subscriptions)
        .where(eq(subscriptions.paymentOrderId, paymentOrderId))
        .limit(1)
        .for("update")
      if (dupInTx) {
        if (dupInTx.expiresAt && new Date(dupInTx.expiresAt) > new Date()) {
          await tx
            .update(users)
            .set({
              isPro: 1,
              // 同上：幂等重放也不能把 pro_expires 往回改。
              proExpires: laterDate(userRow?.proExpires, dupInTx.expiresAt),
              ...(plan === "partner" ? { isPartner: 1 } : {}),
            })
            .where(eq(users.id, userId))
        }
        if (orderAmount) {
          await triggerCommission(userId, paymentOrderId, orderAmount, plan)
        }
        return { duplicate: true as const }
      }
    }

    // 叠加基准只看"有时长"的会员档：plan=partner 是终身档（pricing.ts 的
    // LIFETIME_PLAN_KEY，到期日本身写在几十年后），把它当续费起点会得到
    // "2125 年 + 30 天"这种荒谬到期日 —— 2026-10-22 线上真实发生：月卡叠在
    // 2125-09-28 的终身订阅上 → expires_at=2125-10-28。终身档的权益由它
    // 自己那行订阅保证，续费月卡/年卡从当下（或其它有时长的会员到期日）起算。
    const [latest] = await tx
      .select({ expiresAt: subscriptions.expiresAt })
      .from(subscriptions)
      .where(
        and(
          eq(subscriptions.userId, userId),
          eq(subscriptions.status, "active"),
          ne(subscriptions.plan, "partner")
        )
      )
      .orderBy(desc(subscriptions.expiresAt))
      .limit(1)
      .for("update")

    const startsAt = new Date()
    const baseDate = renewalBaseDate(startsAt, latest?.expiresAt)
    const expiresAt = new Date(baseDate.getTime() + days * 24 * 60 * 60 * 1000)

    await tx.insert(subscriptions).values({
      userId,
      plan,
      status: "active",
      paymentOrderId: paymentOrderId || null,
      startsAt,
      expiresAt,
    })

    // pro_expires 只增不减：终身档用户买月卡，新到期日只有 30 天，
    // 不能把 users 表上几十年后的 pro_expires 改写成 30 天后（会员状态会"缩水"）。
    await tx
      .update(users)
      .set({ isPro: 1, proExpires: laterDate(userRow?.proExpires, expiresAt) })
      .where(eq(users.id, userId))

    return { duplicate: false as const, startsAt, expiresAt }
  })

  if (activation.duplicate) {
    console.warn(`[Subscription] Duplicate activation skipped for paymentOrder: ${paymentOrderId}`)
    return
  }

  const { startsAt, expiresAt } = activation

  if (plan === "partner") {
    await grantPartnerAccess(userId)
  }
  // 佣金：与订阅开通同一条路径，且**必须 await**。
  // 原来这里是 `void ... .catch(console.error)` —— 记账失败时用户已经拿到会员，
  // 而合作方的佣金永久消失。现在让它抛出去：payment/notify 返回 500 → 微信重试
  // → 上面的幂等分支再补一次，最终要么记上、要么在日志里留下明确的失败。
  if (paymentOrderId && orderAmount) {
    await triggerCommission(userId, paymentOrderId, orderAmount, plan)
  }

  return { plan, startsAt, expiresAt }
}

/**
 * 顺手把已过期的会员权益回收掉。
 *
 * 返回「本次是否真的回收了」：调用方若在调用前就读过 users 行，那份快照已经
 * 过期，必须据此修正，否则会把 is_pro:true 回给一个刚被降级的用户。
 */
export async function checkAndExpirePro(userId: string): Promise<boolean> {
  if (!db) return false

  const [user] = await db
    .select({ proExpires: users.proExpires })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1)

  if (user?.proExpires && new Date(user.proExpires) <= new Date()) {
    await db
      .update(subscriptions)
      .set({ status: "expired" })
      .where(
        and(
          eq(subscriptions.userId, userId),
          eq(subscriptions.status, "active"),
          lte(subscriptions.expiresAt, new Date())
        )
      )

    await db
      .update(users)
      // ⚠️ `lastExpiryAt` 不是顺手加的字段，缺了它「会员已到期挽回」就发不出去。
      //
      // 这一行把 proExpires 清成 NULL，而 NULL 与"从未有过会员"在库里长得一样。
      // 主动触达体系要按"该用户的会员何时到期"挑人（见 lib/notify.ts 与 00032），
      // 清空前不留底，那批**过期后回过站、发现自己练不了了**的用户就永远查不出来 ——
      // 而他们恰恰是最该被挽回的一批。所以清空与留底必须是同一次 UPDATE。
      .set({ isPro: 0, proExpires: null, lastExpiryAt: user.proExpires })
      .where(eq(users.id, userId))

    return true
  }

  return false
}

/**
 * 「此刻真的还是会员」的统一口径。
 *
 * 为什么需要它：`users.is_pro` 是一个**标记**，不是事实 —— 它只在
 * `checkAndExpirePro` 被调用的那一刻才被回收，而后者只挂在三个接口上
 * （`/api/auth/me`、`/api/subscription/status`、`/api/courses/sentences`）。
 * 于是**再也不回来的用户会一直挂着 `is_pro=1`**：2026-09-27 实测线上有 18 行
 * （全是注册时领的 3 天体验会员，早已过期），把后台的会员数从真实的 3 抬到 21。
 *
 * 所以凡是**统计、筛选、展示**会员身份的地方，都必须按下面的口径算，
 * 而不是直接读标记。它们与 checkAndExpirePro 同义（那条规则是权威）：
 * **只有 pro_expires 非空且已过期才算失效**；`pro_expires IS NULL` 表示不设到期，
 * 仍算会员（历史遗留的"永久会员"就是这种形态）。
 *
 * 反过来，**权限判定**仍然可以继续读标记 + 先调 checkAndExpirePro
 * （那条路径会当场把自己修正过来），不要为了统一而改动鉴权逻辑。
 */
export function activeProSql(): SQL<boolean> {
  return sql<boolean>`(${users.isPro} = 1 AND (${users.proExpires} IS NULL OR ${users.proExpires} > NOW()))`
}

/** 同上的纯函数版本：用于把已取回的行走一遍（例如接口返回前的映射、单测）。 */
export function isProActive(
  user: { isPro?: number | boolean | null; proExpires?: Date | string | null } | null | undefined,
  now: Date = new Date(),
): boolean {
  if (!user) return false
  if (!user.isPro) return false
  if (user.proExpires === null || user.proExpires === undefined) return true
  const expires = user.proExpires instanceof Date ? user.proExpires : new Date(user.proExpires)
  if (Number.isNaN(expires.getTime())) return false
  return expires.getTime() > now.getTime()
}

/**
 * 「此刻仍然生效」的订阅口径，与 activeProSql 同一类问题的另一面：
 * `subscriptions.status='active'` 同样只在 checkAndExpirePro 被调用时才回收，
 * 所以到期未清理的行会一直留在 active 上。
 *
 * 仪表盘「活跃订阅」与订阅列表的 `status=active` **必须**共用这一份 ——
 * 否则卡片上的数字与点进去的列表条数对不上（这条不变量有 e2e 钉着）。
 */
export function activeSubscriptionSql(): SQL<boolean> {
  return sql<boolean>`(${subscriptions.status} = 'active' AND (${subscriptions.expiresAt} IS NULL OR ${subscriptions.expiresAt} > NOW()))`
}

/** 同上的纯函数版本。 */
export function isSubscriptionActive(
  sub: { status?: string | null; expiresAt?: Date | string | null } | null | undefined,
  now: Date = new Date(),
): boolean {
  if (!sub) return false
  if (sub.status !== "active") return false
  if (sub.expiresAt === null || sub.expiresAt === undefined) return true
  const expires = sub.expiresAt instanceof Date ? sub.expiresAt : new Date(sub.expiresAt)
  if (Number.isNaN(expires.getTime())) return false
  return expires.getTime() > now.getTime()
}

export async function getActiveSubscription(userId: string) {
  if (!db) return null

  const [sub] = await db
    .select()
    .from(subscriptions)
    .where(and(eq(subscriptions.userId, userId), eq(subscriptions.status, "active")))
    .orderBy(desc(subscriptions.createdAt))
    .limit(1)

  return sub ?? null
}

/**
 * 升级到终身档时用于折算的"当前订阅事实"。
 *
 * 只认**付费的、还没到期的、有时长的**那一条订阅：
 *   · `plan = partner` 排除在外 —— 已经是终身档就没有"剩余时长"可折算；
 *   · `payment_order_id` 为空（管理员赠送 / 体验会员）返回 null —— 没有实付
 *     金额就没有可折算的额度，凭空送折扣等于平台白给钱；
 *   · 订单还不是 `paid` 同样返回 null（pending / expired / 退款）。
 *
 * 折算公式本身在 `lib/membership-upgrade`（纯函数、有单测），
 * 这里只负责把事实读出来。
 */
export async function getUpgradeBasis(userId: string): Promise<UpgradeBasis | null> {
  if (!db) return null

  const [sub] = await db
    .select({
      plan: subscriptions.plan,
      startsAt: subscriptions.startsAt,
      expiresAt: subscriptions.expiresAt,
      paymentOrderId: subscriptions.paymentOrderId,
    })
    .from(subscriptions)
    .where(
      and(
        eq(subscriptions.userId, userId),
        eq(subscriptions.status, "active"),
        ne(subscriptions.plan, "partner"),
        gt(subscriptions.expiresAt, new Date())
      )
    )
    // 取"最晚到期"的那条：多条 active 行并存时（历史数据 / 并发送达的续费），
    // 用户真实的剩余权益是最晚的那个到期日，不是最近创建的那条。
    .orderBy(desc(subscriptions.expiresAt))
    .limit(1)

  if (!sub?.paymentOrderId) return null

  const [order] = await db
    .select({ amount: paymentOrdersTable.amount, status: paymentOrdersTable.status })
    .from(paymentOrdersTable)
    .where(eq(paymentOrdersTable.id, sub.paymentOrderId))
    .limit(1)

  if (!order || order.status !== "paid") return null

  return {
    plan: sub.plan,
    paidFen: order.amount,
    startsAt: sub.startsAt,
    expiresAt: sub.expiresAt,
  }
}

export async function cancelSubscription(userId: string) {
  if (!db) throw new Error("Database not configured")

  const [sub] = await db
    .select({ id: subscriptions.id, paymentOrderId: subscriptions.paymentOrderId })
    .from(subscriptions)
    .where(and(eq(subscriptions.userId, userId), eq(subscriptions.status, "active")))
    .limit(1)

  if (!sub) throw new Error("No active subscription found")

  await db
    .update(subscriptions)
    .set({ status: "cancelled", cancelledAt: new Date() })
    .where(eq(subscriptions.id, sub.id))

  /**
   * 退款回扣（协议第六条：佣金随退款撤销）。
   *
   * 分两种情况，不能混为一谈：
   *
   *   ① 佣金还在 cooling / available —— 钱没付出去，直接改 clawed_back 即可；
   *   ② 佣金**已经提现** —— 钱早打到推广员微信了，只改状态等于假装没收过，
   *      平台自己吞损失。这种情况记一条欠款（partner_debts），
   *      下次提现时先从可提现余额里抵扣（见 api/partner/withdraw）。
   *
   * 幂等：欠款表在 (order_id, partner_id) 上有唯一键，重复退款不会重复记账；
   * 佣金状态更新用 inArray 限定本次要改的行，不会波及历史批次。
   */
  if (sub.paymentOrderId) {
    try {
      const rows = await db
        .select({
          id: partnerCommissions.id,
          partnerId: partnerCommissions.partnerId,
          commissionAmount: partnerCommissions.commissionAmount,
          status: partnerCommissions.status,
        })
        .from(partnerCommissions)
        .where(eq(partnerCommissions.orderId, sub.paymentOrderId))

      const clawbackIds = rows
        .filter((r) => r.status === "cooling" || r.status === "available")
        .map((r) => r.id)
      if (clawbackIds.length > 0) {
        await db
          .update(partnerCommissions)
          .set({ status: "clawed_back" })
          .where(inArray(partnerCommissions.id, clawbackIds))
      }

      // 已提现 / 已兑换会员时长的佣金都追不回来，统一转为欠款。
      // 兑换那条必须也走这里：会员天数已经发出去了，不退成欠款就是平台白送。
      const withdrawn = rows.filter((r) => r.status === "withdrawn" || r.status === "redeemed")
      for (const r of withdrawn) {
        const reason =
          r.status === "redeemed"
            ? "退款回扣（佣金已兑换会员时长，转为欠款待抵扣）"
            : "退款回扣（佣金已提现，转为欠款待抵扣）"
        await db
          .insert(partnerDebts)
          .values({
            partnerId: r.partnerId,
            orderId: sub.paymentOrderId,
            amount: r.commissionAmount,
            reason,
          })
          // 唯一键冲突 = 这一单的欠款已经记过了（重复退款），静默跳过
          .onDuplicateKeyUpdate({ set: { amount: r.commissionAmount } })

        // 钱相关但**不补短信**：这是在告诉用户"你要被扣钱"，短信容易引投诉，
        // 站内通知 + 推广中心的欠款提示已经足够，且提现时会再提示一次。
        await pushNotice({
          userId: r.partnerId,
          kind: "debt_created",
          title: "因退款产生待抵扣的回扣",
          body: `被邀请人退款，对应佣金 ${(r.commissionAmount / 100).toFixed(2)} 元${
            r.status === "redeemed" ? "已兑换会员时长" : "已提现"
          }，记为待抵扣回扣，将在下次提现时先从余额中扣除。`,
          link: "/home/partner",
        })
      }
    } catch (e) {
      // 回扣失败不能把退款本身回滚成失败（钱已经退给用户了）。
      // 但要留下明确日志：这条漏了就是平台白送一笔佣金。
      console.error("[subscription] 退款回扣处理失败，需要人工核对:", sub.paymentOrderId, e)
    }
  }

  return { success: true }
}
