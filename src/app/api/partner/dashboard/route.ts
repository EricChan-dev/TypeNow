import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { partnerCommissions, partnerDebts, users, withdrawalRequests } from "@/lib/db/schema"
import { getSession } from "@/lib/auth/session"
import { eq, and, lte, sum, count, isNull, ne, inArray, sql, desc } from "drizzle-orm"
import { limitsView, payoutMode } from "@/lib/payout/config"
import { loadChannelConfig } from "@/lib/channel-config"
import { activeTransferAuthorization } from "@/lib/payout/execute"
import { redeemDays, redeemFenPerDay } from "@/lib/payout/redeem"

export async function GET() {
  if (!db) return NextResponse.json({ error: "服务未配置" }, { status: 500 })

  const session = await getSession()
  if (!session) return NextResponse.json({ error: "请先登录" }, { status: 401 })

  // ⚠️ 门禁依据在 2026-10-10 重新变回 `is_partner`（= 付过 ¥699 合伙人版）。
  //
  // 2026-09-29 曾把它改成「免费同意《推广合作协议》即可」（partner_agreed_at），
  // 理由就是「付费取得推广资格」命中《禁止传销条例》第七条(二)「变相入门费」，
  // 那是当年自查九个要件里唯一命中的一条。
  //
 // 现在为对齐现行合伙人版改回付费门禁，法律风险随之恢复。
  // 这对应 docs/distribution-compliance.md:27-28 的复核触发条件
  // （「把推广资格与任何付费商品重新绑定」→ 改代码前先找律师），复核尚未进行；
  // 决策方已书面确认承担风险。见 docs/membership-alignment-risk-2026-10.md。
  const [promoter] = await db
    .select({
      isPartner: users.isPartner,
      inviteCode: users.inviteCode,
      wechatOpenid: users.wechatOpenid,
      alipayAccount: users.alipayAccount,
      alipayRealName: users.alipayRealName,
    })
    .from(users)
    .where(eq(users.id, session.userId))
    .limit(1)

  if (!promoter) {
    return NextResponse.json({ error: "账号不存在" }, { status: 403 })
  }
  const channelConfig = loadChannelConfig()
  if (!promoter.isPartner) {
    return NextResponse.json({ error: "请先开通合伙人版" }, { status: 403 })
  }

  // 历史 cooling 行解冻（2026-11 取消冷静期后新佣金直接 available，
  // 这段只为迁移前遗留的数据兜底；生产迁移见 00054）。
  await db
    .update(partnerCommissions)
    .set({ status: "available" })
    .where(
      and(
        eq(partnerCommissions.partnerId, session.userId),
        eq(partnerCommissions.status, "cooling"),
        lte(partnerCommissions.availableAt, new Date())
      )
    )

  const commissions = await db
    .select({
      status: partnerCommissions.status,
      commissionAmount: partnerCommissions.commissionAmount,
    })
    .from(partnerCommissions)
    .where(eq(partnerCommissions.partnerId, session.userId))

  const totalEarned = commissions
    .filter((c) => c.status !== "clawed_back")
    .reduce((s, c) => s + c.commissionAmount, 0)

  const available = commissions
    .filter((c) => c.status === "available")
    .reduce((s, c) => s + c.commissionAmount, 0)

  // `cooling` 仅历史数据（取消冷静期后恒为 0），保留字段避免旧客户端拿不到值。
  const cooling = commissions
    .filter((c) => c.status === "cooling")
    .reduce((s, c) => s + c.commissionAmount, 0)

  const withdrawn = commissions
    .filter((c) => c.status === "withdrawn")
    .reduce((s, c) => s + c.commissionAmount, 0)

  // Referral stats
  const [referredCount] = await db
    .select({ cnt: count() })
    .from(users)
    .where(eq(users.referredBy, session.userId))

  // Distinct paid users count.
  //
  // 必须排掉 `clawed_back`：被退款扣回的人已经不算付费用户了。
  // 此前这里没有这个条件，于是退款后 `paidCount` 仍然算他一分 ——
  // 而 `/api/partner/invites` 的列表口径是"非 clawed_back 的 first 佣金"，
  // 两个数会对不上（列表说未付费、统计说付费），推广员会先怀疑平台在克扣。
  const distinctPaid = await db
    .selectDistinct({ referredUserId: partnerCommissions.referredUserId })
    .from(partnerCommissions)
    .where(
      and(
        eq(partnerCommissions.partnerId, session.userId),
        eq(partnerCommissions.commissionType, "first"),
        ne(partnerCommissions.status, "clawed_back")
      )
    )

  /**
   * 退款回扣欠款（未抵扣）。
   *
   * 展示它是必须的：用户看到"可提现 ¥29"却提不出来，而页面不解释说"要先扣 ¥14.5 回扣"，
   * 只会得出"平台吞钱"。协议承诺了从余额里扣，界面上就要写明扣了多少、还剩多少。
   */
  const [debtRow] = await db
    .select({ total: sum(partnerDebts.amount) })
    .from(partnerDebts)
    .where(and(eq(partnerDebts.partnerId, session.userId), isNull(partnerDebts.settledAt)))
  const debt = Number(debtRow?.total ?? 0)

  /**
   * 今日已提交的提现（pending / processing / completed）。
   *
   * 单日额度是"按自然日累计"的，所以必须把 pending 也算进去：否则用户提交完
   * 一笔 pending，当天还能再提第二笔，等批量出款时两笔一起撞微信的日限额。
   * 统计口径必须与 api/partner/withdraw 事务里的那段 SQL 完全一致。
   */
  const [todayRow] = await db
    .select({ total: sum(withdrawalRequests.amount) })
    .from(withdrawalRequests)
    .where(
      and(
        eq(withdrawalRequests.partnerId, session.userId),
        eq(withdrawalRequests.payoutProvider, "wechat"),
        inArray(withdrawalRequests.status, ["pending", "processing", "completed"]),
        sql`DATE(${withdrawalRequests.createdAt}) = CURDATE()`,
      ),
    )
  const todayFen = Number(todayRow?.total ?? 0)

  // 支付宝的额度是另一本账（限额高得多），单独统计；两通道互不占用对方额度。
  const [todayAlipayRow] = await db
    .select({ total: sum(withdrawalRequests.amount) })
    .from(withdrawalRequests)
    .where(
      and(
        eq(withdrawalRequests.partnerId, session.userId),
        eq(withdrawalRequests.payoutProvider, "alipay"),
        inArray(withdrawalRequests.status, ["pending", "processing", "completed"]),
        sql`DATE(${withdrawalRequests.createdAt}) = CURDATE()`,
      ),
    )
  const todayAlipayFen = Number(todayAlipayRow?.total ?? 0)

  /**
   * 商户级今日已出款：¥50,000 是**所有用户共享**的池子，撞线后微信侧会直接拒单。
   * 前端要展示"本次还能提多少"，就必须把它算进来 —— 否则界面显示"可提 ¥2,000"、
   * 点下去才被告知平台额度没了。口径与 api/partner/withdraw 里那段完全一致。
   */
  const [merchantTodayRow] = await db
    .select({ total: sum(withdrawalRequests.amount) })
    .from(withdrawalRequests)
    .where(
      and(
        inArray(withdrawalRequests.status, ["pending", "processing", "completed"]),
        sql`DATE(${withdrawalRequests.createdAt}) = CURDATE()`,
      ),
    )
  const merchantTodayFen = Number(merchantTodayRow?.total ?? 0)

  const [merchantAlipayRow] = await db
    .select({ total: sum(withdrawalRequests.amount) })
    .from(withdrawalRequests)
    .where(
      and(
        eq(withdrawalRequests.payoutProvider, "alipay"),
        inArray(withdrawalRequests.status, ["pending", "processing", "completed"]),
        sql`DATE(${withdrawalRequests.createdAt}) = CURDATE()`,
      ),
    )
  const merchantAlipayFen = Number(merchantAlipayRow?.total ?? 0)

  /**
   * 佣金兑换会员：不发钱、只加天数，是提现之外的第二个出口。
   * 换算比率来自 env（默认 60 分/天），前端只负责展示能换几天。
   */
  const fenPerDay = redeemFenPerDay()

  // 只有 processing 且有新版 out_bill_no 的提现才可能需要微信内确认。
  // 前端只展示最新一笔，真正拉起前由 confirm-package 再查微信，避免使用过期 package。
  const [pendingConfirmRow] = await db
    .select({
      outBillNo: withdrawalRequests.outBillNo,
      amount: withdrawalRequests.amount,
      state: withdrawalRequests.wxTransferState,
      createdAt: withdrawalRequests.createdAt,
    })
    .from(withdrawalRequests)
    .where(and(
      eq(withdrawalRequests.partnerId, session.userId),
      eq(withdrawalRequests.status, "processing"),
      inArray(withdrawalRequests.wxTransferState, ["WAIT_USER_CONFIRM", "TRANSFERING"]),
      sql`${withdrawalRequests.outBillNo} IS NOT NULL`,
    ))
    .orderBy(desc(withdrawalRequests.createdAt))
    .limit(1)

  return NextResponse.json({
    inviteCode: promoter.inviteCode,
    hasWechat: !!promoter.wechatOpenid,
    hasAlipay: !!(promoter.alipayAccount && promoter.alipayRealName),
    /** 前端据此渲染通道选择；开关来自 PAYOUT_*_ENABLED，模式来自 PAYOUT_MODE。 */
    payoutChannels: {
      wechat: { enabled: channelConfig.payoutWechatEnabled, bound: !!promoter.wechatOpenid },
      alipay: {
        enabled: channelConfig.payoutAlipayEnabled,
        bound: !!(promoter.alipayAccount && promoter.alipayRealName),
      },
      mode: payoutMode(),
    },
    totalEarned,
    available,
    cooling,
    withdrawn,
    debt,
    referredCount: referredCount.cnt,
    paidCount: distinctPaid.length,
    // 提现额度：前端据此展示"本次最多能提多少"，不再用全量余额去点一个会被拒的按钮
    limits: limitsView({ userUsedFen: todayFen, merchantUsedFen: merchantTodayFen }, "wechat"),
    limitsByProvider: {
      wechat: limitsView({ userUsedFen: todayFen, merchantUsedFen: merchantTodayFen }, "wechat"),
      alipay: limitsView(
        { userUsedFen: todayAlipayFen, merchantUsedFen: merchantAlipayFen },
        "alipay",
      ),
    },
    /**
     * 是否已开通「免确认收款」：开通后提现不再需要逐笔确认收款。
     * 前端据此决定是显示"开通自动到账"入口，还是显示"已开通"。
     */
    autoReceive: Boolean(await activeTransferAuthorization(session.userId)),
    todayFeeFen: todayFen,
    // 兑换会员：能换几天 + 每日单价（分），0 天表示余额还不够 1 天
    redeem: {
      fenPerDay,
      days: redeemDays(available, fenPerDay),
    },
    pendingConfirm: pendingConfirmRow
      ? {
          outBillNo: pendingConfirmRow.outBillNo,
          amount: pendingConfirmRow.amount,
          state: pendingConfirmRow.state,
          createdAt: pendingConfirmRow.createdAt,
        }
      : null,
  })
}
