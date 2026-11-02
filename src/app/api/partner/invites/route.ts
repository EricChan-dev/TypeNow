import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { partnerCommissions, practiceRecords, users } from "@/lib/db/schema"
import { getSession } from "@/lib/auth/session"
import { parsePagination } from "@/lib/pagination"
import { eq, and, ne, desc, count, inArray } from "drizzle-orm"
import { attributionDaysLeft, isWithinAttributionWindow } from "@/lib/partner-rules"

/**
 * 「我邀请的人」明细列表。
 *
 * 为什么需要这个接口：`/api/partner/dashboard` 只给两个**总数**（邀请人数、付费人数）。
 * 总数能让推广员知道成绩，但**不能让他做任何事** —— 他不知道该跟进谁。
 * 这是推广员唯一能自己动手提升转化的抓手（见 docs/membership-growth-plan.md 的 P2-4）。
 *
 * 三个必须带上的字段，各自解决一个具体问题：
 *
 *   · `practiced` —— 注册了但**一句都没练**的人，是最该被提醒的那批。
 *     注册来源归因显示「登录后零练习」是最主要的流失形态（见 docs/TODO.md），
 *     推广员本人去问一句「你试了吗」比平台发任何通知都有效。
 *
 *   · `paid` / `daysLeft` / `expired` —— 已付费与否 + 归因窗口倒计时。
 *     2026-11-02 恢复了 90 天窗口（见 lib/partner-rules），所以倒计时回来了，
 *     但**只在"还没付费"时有意义**：一旦付费，关系即正式绑定，此后续费长期有效，
 *     这时 `daysLeft` 返回 null、`expired` 恒为 false。
 *     `daysLeft === null` + 未付费 = 存量豁免关系（部署前注册的老好友），
 *     界面对它要显示"长期有效"，不能显示成"剩余 0 天"。
 *
 *   · `paid` 的判定口径与 dashboard 的 `paidCount` **完全一致**
 *     （非 clawed_back 的 first 佣金），否则列表说 3 人未付费、统计说付费 2 人，
 *     两个数字对不上，推广员会先怀疑平台在克扣。
 *
 * 隐私：手机号脱敏后再返回，与 `/api/partner/commissions` 同口径 ——
 * 推广员需要认出"这是我朋友"，不需要拿到完整号码。
 */

/** 已付费 = 有一笔未被扣回的 first 佣金。退款扣回后不该继续算已付费。 */
function paidFirstCommissionWhere(partnerId: string) {
  return and(
    eq(partnerCommissions.partnerId, partnerId),
    eq(partnerCommissions.commissionType, "first"),
    ne(partnerCommissions.status, "clawed_back"),
  )
}

export async function GET(request: Request) {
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
    .select({ isPartner: users.isPartner })
    .from(users)
    .where(eq(users.id, session.userId))
    .limit(1)

  if (!promoter) return NextResponse.json({ error: "账号不存在" }, { status: 403 })
  if (!promoter.isPartner) {
    return NextResponse.json({ error: "请先开通合伙人版" }, { status: 403 })
  }

  const { searchParams } = new URL(request.url)
  const { page, pageSize, offset } = parsePagination(searchParams, 20)

  const paidRows = await db
    .selectDistinct({ referredUserId: partnerCommissions.referredUserId })
    .from(partnerCommissions)
    .where(paidFirstCommissionWhere(session.userId))

  const paidIds = new Set(paidRows.map((r) => r.referredUserId))

  const [totalRow] = await db
    .select({ n: count() })
    .from(users)
    .where(eq(users.referredBy, session.userId))
  const total = Number(totalRow?.n ?? 0)

  // 先分页取本页用户，再只对这批 id 做一次 IN 查询。
  // 不用「相关子查询 + GROUP BY」的写法：单表查询里 drizzle 会把列名去掉表限定，
  // 手写 sql 相关子查询会**静默算错**（这个坑在 admin/users 里踩过，见那边的注释）。
  const rows = await db
    .select({
      userId: users.id,
      phone: users.phone,
      name: users.name,
      registeredAt: users.createdAt,
      // 补绑的关系窗口从绑定时刻起算（见 lib/partner-rules 的 attributionWindowStart）
      boundAt: users.referredAt,
    })
    .from(users)
    .where(eq(users.referredBy, session.userId))
    .orderBy(desc(users.createdAt))
    .limit(pageSize)
    .offset(offset)

  const pageIds = rows.map((r) => r.userId)

  const practicedIds = new Set<string>()
  if (pageIds.length) {
    const practiced = await db
      .selectDistinct({ userId: practiceRecords.userId })
      .from(practiceRecords)
      .where(inArray(practiceRecords.userId, pageIds))
    for (const p of practiced) if (p.userId) practicedIds.add(p.userId)
  }

  const now = new Date()
  const data = rows.map((r) => {
    const paid = paidIds.has(r.userId)
    // 已付费 = 关系已正式绑定，窗口不再适用；未付费才需要倒计时。
    const daysLeft = paid ? null : attributionDaysLeft(r.registeredAt, now, r.boundAt)
    return {
      userId: r.userId,
      // 与 commissions 路由同口径脱敏：推广员要能认出朋友，不需要完整号码
      phone: r.phone ? r.phone.replace(/(\d{3})\d{4}(\d{4})/, "$1****$2") : null,
      name: r.name,
      registeredAt: r.registeredAt,
      practiced: practicedIds.has(r.userId),
      // 已付费 = 有一笔未被扣回的 first 佣金；退款扣回后不该继续算已付费。
      paid,
      /**
       * 归因窗口倒计时（天）。`null` = 不设期限：
       *   · 已付费（绑定已完成），或
       *   · 存量豁免关系（部署前注册，按终身有效）。
       * 界面据此区分「还剩 N 天」/「已过期」/「长期有效」三种文案。
       */
      daysLeft,
      // 未付费且窗口已关：这位好友之后再付款也不会产生佣金。
      expired: !paid && !isWithinAttributionWindow(r.registeredAt, now, r.boundAt),
    }
  })

  return NextResponse.json({
    data,
    page,
    pageSize,
    total,
    summary: {
      total,
      paidCount: paidIds.size,
      // 未付费的都值得跟进，但**优先级不同**：窗口内的还能催单，
      // 窗口已过的催了也不产生佣金（`expired` 为 true 的那批）。
      pendingCount: total - paidIds.size,
    },
  })
}
