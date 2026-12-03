import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { analyticsEvents, paymentOrders, practiceRecords, users } from "@/lib/db/schema"
import { requireAdmin } from "@/lib/admin-auth"
import { parsePagination } from "@/lib/pagination"
import { parseRangeQuery, resolveRange } from "@/lib/admin-range"
// 列表里显示的是**一句人话**（渠道 + 微信 scene + 首触来源）。
// 让后端算而不是前端算：同一个摘要函数将来详情页、导出的 CSV 都要用，
// 各算一遍就会出现三个页面三种说法。
import { describeSignupSource } from "@/lib/signup-source"
import { activeProSql, isProActive } from "@/lib/subscription"
// 手机号只给脱敏值：完整号码对这个列表没有额外价值，但一旦出现在页面源码、
// 截图或前端日志里就是一条泄露（需要完整号码时走人工查库）
import { maskPhone } from "@/lib/mask"
import { desc, asc, eq, and, gte, lte, inArray, isNotNull, or, like, sql, type SQL } from "drizzle-orm"

/**
 * 后台「用户管理」列表。
 *
 * 带出「这个人都干了什么」—— 练习句数、埋点数、已付订单数，
 * 让列表页能一眼分辨"真在用的用户"与"注册完就没来过的"。
 *
 * 钻取（仪表盘指标点进来的落点）支持四个参数，与 lib/admin-drilldown 的词汇表一致：
 *   range=week|month|quarter|all —— 时间窗口。**window 作用在哪个字段上由同时出现的
 *                                   标志决定**，见下面 applyWindow 的说明
 *   active=1                     —— 该窗口内练过至少一句（对应「活跃用户」）
 *   trial=1                      —— 该窗口内领取过体验会员（对应「领取体验会员」）
 *   pro=1                        —— 当前是会员
 * `range` 缺省表示**不加时间条件**（列表页默认看全部），这与仪表盘上选「不限」
 * 是两件事，所以不能套用 parseRange 的默认值 week —— 否则直接打开用户列表
 * 会莫名其妙只剩近一周的人。
 *
 * ⚠️ range 的含义必须跟着指标走，不能一律当成"注册时间"：
 *   「活跃用户」问的是"**这段时间练过的人**"，与他是哪天注册的无关。
 *   如果把 range 一律作用在注册时间上，一个 60 天前注册、昨天才第一次练的用户
 *   会被排除掉 —— 而那恰恰是"活跃"最该抓到的人。这类错误的表现是
 *   列表条数少于卡片上的数字，看起来像仪表盘算错了。
 *   所以：带 active / trial 时，range 作用在**行为时间**上；都不带时才作用在注册时间上。
 *
 * ⚠️ 统计**不能**写成相关子查询的形式：
 *
 *     sql`(SELECT COUNT(*) FROM ${practiceRecords} WHERE ${practiceRecords.userId} = ${users.id})`
 *
 * 看起来对，实际生成的 SQL 是 `(SELECT COUNT(*) FROM `practice_records`
 * WHERE `user_id` = `id`)` —— Drizzle 在单表查询里会把列名**去掉表限定**，
 * 于是 `id` 解析成子查询自己的 `practice_records.id`，与外层 users 行毫无关系，
 * 结果恒为错值（实测全部为 0）。这类错误不报错、页面也正常渲染，只是数字是假的。
 *
 * 因此改成：先取当页用户（≤100 行），再用三条按 user_id 分组、带 inArray 的聚合，
 * 在 JS 里按 userId 合并。`active=1` 的筛选同理 —— 用「子查询 + inArray」，
 * 而不是在 EXISTS 里引用外层列。
 */
export async function GET(request: Request) {
  const auth = await requireAdmin()
  if (auth instanceof NextResponse) return auth
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })
  const database = db

  const { searchParams } = new URL(request.url)
  const { pageSize, offset } = parsePagination(searchParams)
  const q = (searchParams.get("q") ?? "").trim().slice(0, 64)

  // 显式判断"参数是否存在"，而不是 parseRange（它会把缺省当成 week）
  const rangeQuery = parseRangeQuery(searchParams)
  const range = rangeQuery ? resolveRange(rangeQuery) : null
  const from = range?.start ?? null
  const to = range?.end ?? null
  const active = searchParams.get("active") === "1"
  const trial = searchParams.get("trial") === "1"
  const proOnly = searchParams.get("pro") === "1"
  const paidOnly = searchParams.get("paid") === "1"
  const hasNoteOnly = searchParams.get("hasNote") === "1"
  const summaryOnly = searchParams.get("summaryOnly") === "1"
  // 更多筛选：渠道 / 合伙人 / 角色。都是"有值时精确匹配"，空值表示不加条件。
  const channel = (searchParams.get("channel") ?? "").trim().slice(0, 30)
  const partnerOnly = searchParams.get("partner") === "1"
  const partnerNone = searchParams.get("partner") === "0"
  const role = (searchParams.get("role") ?? "").trim()
  const withRank = searchParams.get("rank") === "1"
  const withoutRank = searchParams.get("rank") === "0"

  const conditions: SQL[] = []
  if (q) {
    // 搜索项：昵称、手机号（按库里的原值搜，展示才脱敏）、邀请码
    const hits = [
      like(users.name, `%${q}%`),
      like(users.phone, `%${q}%`),
      like(users.inviteCode, `%${q}%`),
    ]
    const nameOrPhone = or(...hits)
    if (nameOrPhone) conditions.push(nameOrPhone)
  }
  if (channel) conditions.push(eq(users.signupChannel, channel))
  if (partnerOnly) conditions.push(eq(users.isPartner, 1))
  if (partnerNone) conditions.push(or(eq(users.isPartner, 0), sql`${users.isPartner} IS NULL`) as SQL)
  if (role === "admin" || role === "user") conditions.push(eq(users.role, role))
  if (withRank) conditions.push(isNotNull(users.referredBy))
  if (withoutRank) conditions.push(sql`${users.referredBy} IS NULL`)
  if (hasNoteOnly) conditions.push(isNotNull(users.adminNote))
  if (paidOnly) {
    const paidUsers = database
      .select({ userId: paymentOrders.userId })
      .from(paymentOrders)
      .where(eq(paymentOrders.status, "paid"))
    conditions.push(inArray(users.id, paidUsers))
  }

  // 只有"没有行为标志"时，range 才作用在注册时间上（对应「新增用户」）
  if (from && !active && !trial) conditions.push(gte(users.createdAt, from))
  if (to && !active && !trial) conditions.push(lte(users.createdAt, to))

  if (trial) {
    // 没有窗口时必须退化成"领过就行"（IS NOT NULL）。
    // 这里曾经写成 `if (trial && from)`，于是 range=all 时整个条件被静默丢掉，
    // 从没领过的人（trial_claimed_at 为 NULL）也会被列出来
    conditions.push(from ? gte(users.trialClaimedAt, from) : isNotNull(users.trialClaimedAt))
    if (to) conditions.push(lte(users.trialClaimedAt, to))
  }

  // 「会员」= 此刻仍然是会员，不是"标记写着 1"。过期未回收的标记会把
  // 这些数字全部抬高（线上实测 21 → 真实 3），口径见 lib/subscription
  if (proOnly) conditions.push(activeProSql())

  if (active) {
    // 「这个时间范围内练过」= 练习记录的时间落在窗口内，而不是用户的注册时间
    const activeWindow: SQL[] = []
    if (from) activeWindow.push(gte(practiceRecords.createdAt, from))
    if (to) activeWindow.push(lte(practiceRecords.createdAt, to))
    const practiced = database
      .select({ userId: practiceRecords.userId })
      .from(practiceRecords)
      .where(activeWindow.length > 0 ? and(...activeWindow) : undefined)
    conditions.push(inArray(users.id, practiced))
  }

  const where: SQL | undefined = conditions.length > 0 ? and(...conditions) : undefined

  if (summaryOnly) {
    const withWhere = (extra: SQL) => (where ? and(where, extra) : extra)
    const paidUsersSub = database
      .select({ userId: paymentOrders.userId })
      .from(paymentOrders)
      .where(eq(paymentOrders.status, "paid"))
    const practicedUsersSub = database
      .select({ userId: practiceRecords.userId })
      .from(practiceRecords)

    const [
      [{ total }],
      [{ proCount }],
      [{ partnerCount }],
      [{ notedCount }],
      [{ paidUserCount }],
      [{ practicedUserCount }],
    ] = await Promise.all([
      database.select({ total: sql<number>`count(*)` }).from(users).where(where),
      database.select({ proCount: sql<number>`count(*)` }).from(users).where(withWhere(activeProSql())),
      database.select({ partnerCount: sql<number>`count(*)` }).from(users).where(withWhere(eq(users.isPartner, 1))),
      database.select({ notedCount: sql<number>`count(*)` }).from(users).where(withWhere(isNotNull(users.adminNote))),
      database.select({ paidUserCount: sql<number>`count(*)` }).from(users).where(withWhere(inArray(users.id, paidUsersSub))),
      database.select({ practicedUserCount: sql<number>`count(*)` }).from(users).where(withWhere(inArray(users.id, practicedUsersSub))),
    ])

    return NextResponse.json({
      summary: {
        total: Number(total) || 0,
        proCount: Number(proCount) || 0,
        partnerCount: Number(partnerCount) || 0,
        notedCount: Number(notedCount) || 0,
        paidUserCount: Number(paidUserCount) || 0,
        practicedUserCount: Number(practicedUserCount) || 0,
      },
    })
  }

  /**
   * 服务端排序。
   *
   * 白名单而不是把参数直接拼进 SQL —— sort 是用户可控字符串，直接当列名用
   * 就是注入面。表里的每一项都对应一个真实存在的列/聚合。
   *
   * 「练习句数 / 已付订单」这类计数字段必须**在 SQL 里聚合后再排**：
   * 早先它们是"取当页 20 行再在 JS 里排"，翻页就乱（第 2 页的排序结果与第 1 页
   * 毫无关系）。所以用 leftJoin 把两个计数子查询挂上来，排序与展示共用同一列。
   */
  // ⚠️ 两个子查询的计数列必须**不同名**。
  //
  // Drizzle 在 sql`` 模板里引用子查询列时只渲染列名本身（不带派生表名），
  // 于是 coalesce(${practiceAgg.n}, 0) 和 coalesce(${paidAgg.n}, 0) 都会渲染成
  // coalesce(`n`, 0)；而两个 left join 的派生表各自都有一列 n，
  // MySQL 直接报 ERROR 1052 "Column 'n' in field list is ambiguous" ——
  // 表现是后台「用户管理」整页 500（列表查询在 select 里就挂了，还没到排序）。
  //
  // 所以 SQL 别名各取一个：practice_count / paid_count，
  // 在 TS 侧仍然叫 n，`${practiceAgg.n}` 就会渲染成不重名的列。
  const practiceAgg = database
    .select({
      userId: practiceRecords.userId,
      n: sql<number>`count(*)`.as("practice_count"),
      lastPracticedAt: sql<string | null>`max(${practiceRecords.createdAt})`.as("last_practiced_at"),
    })
    .from(practiceRecords)
    .groupBy(practiceRecords.userId)
    .as("practice_agg")
  const paidAgg = database
    .select({
      userId: paymentOrders.userId,
      n: sql<number>`count(*)`.as("paid_count"),
      revenueFen: sql<number>`coalesce(sum(${paymentOrders.amount}), 0)`.as("paid_revenue_fen"),
    })
    .from(paymentOrders)
    .where(eq(paymentOrders.status, "paid"))
    .groupBy(paymentOrders.userId)
    .as("paid_agg")

  const practiceCountSql = sql<number>`coalesce(${practiceAgg.n}, 0)`
  const paidCountSql = sql<number>`coalesce(${paidAgg.n}, 0)`
  const revenueFenSql = sql<number>`coalesce(${paidAgg.revenueFen}, 0)`

  const SORT_COLUMNS: Record<string, SQL | ReturnType<typeof sql>> = {
    createdAt: sql`${users.createdAt}`,
    name: sql`${users.name}`,
    phone: sql`${users.phone}`,
    phoneMasked: sql`${users.phone}`,
    level: sql`${users.level}`,
    coins: sql`${users.coins}`,
    diamonds: sql`${users.diamonds}`,
    proExpires: sql`${users.proExpires}`,
    trialClaimedAt: sql`${users.trialClaimedAt}`,
    practiceCount: practiceCountSql,
    paidOrderCount: paidCountSql,
    revenueFen: revenueFenSql,
  }
  const sortField = (searchParams.get("sort") ?? "createdAt").trim()
  const sortExpr = SORT_COLUMNS[sortField] ?? sql`${users.createdAt}`
  const sortAsc = (searchParams.get("order") ?? "desc").toLowerCase() === "asc"

  const [pageUsers, [{ total }]] = await Promise.all([
    database
      .select({
        id: users.id,
        name: users.name,
        phone: users.phone,
        inviteCode: users.inviteCode,
        isPro: users.isPro,
        role: users.role,
        level: users.level,
        diamonds: users.diamonds,
        coins: users.coins,
        isPartner: users.isPartner,
        referredBy: users.referredBy,
        wechatOpenid: users.wechatOpenid,
        trialClaimedAt: users.trialClaimedAt,
        proExpires: users.proExpires,
        // 注册来源：列表页要能一眼看出"这个人从哪来的"
        signupChannel: users.signupChannel,
        signupSource: users.signupSource,
        // 后台内部备注：列表页要能直接看到「这个人有没有被标注过」，
        // 不必逐个人点进详情（标注内容可能正是"为什么该特殊对待"）
        adminNote: users.adminNote,
        // 原始标记：用来提示"标记还没回收"（见下面的映射）
        isProFlagged: users.isPro,
        createdAt: users.createdAt,
        practiceCount: practiceCountSql,
        lastPracticedAt: practiceAgg.lastPracticedAt,
        paidOrderCount: paidCountSql,
        revenueFen: revenueFenSql,
      })
      .from(users)
      .leftJoin(practiceAgg, eq(practiceAgg.userId, users.id))
      .leftJoin(paidAgg, eq(paidAgg.userId, users.id))
      .where(where)
      // 次级键固定用 id：同一个排序值下（比如一堆 practiceCount=0）翻页时
      // 顺序才不会抖，否则会出现"同一行在两页都出现 / 一页都没出现"
      .orderBy(sortAsc ? asc(sortExpr) : desc(sortExpr), desc(users.id))
      .limit(pageSize)
      .offset(offset),
    database.select({ total: sql<number>`count(*)` }).from(users).where(where),
  ])

  const ids = pageUsers.map((u) => u.id)

  const eventMap = new Map<string, { count: number; lastEventAt: string | null }>()

  if (ids.length > 0) {
    const eventRows = await database
      .select({
        userId: analyticsEvents.userId,
        n: sql<number>`COUNT(*)`,
        lastEventAt: sql<string | null>`MAX(${analyticsEvents.createdAt})`,
      })
      .from(analyticsEvents)
      .where(inArray(analyticsEvents.userId, ids))
      .groupBy(analyticsEvents.userId)
    // analytics_events.user_id 可空（匿名事件），这里只统计到人
    for (const r of eventRows as Array<{ userId: string | null; n: number; lastEventAt: string | null }>) {
      if (r.userId != null) {
        eventMap.set(r.userId, { count: Number(r.n) || 0, lastEventAt: r.lastEventAt ?? null })
      }
    }
  }

  return NextResponse.json({
    data: pageUsers.map((u) => {
      const ev = eventMap.get(u.id)
      return {
        ...u,
        // 手机号只下发脱敏值，原值不出接口（搜索仍然按库里的原值 LIKE）
        phone: undefined,
        phoneMasked: maskPhone(u.phone),
        // isPro 一律返回**此刻是否真的还是会员**：直接回标记会让过期的体验会员
        // 在列表里显示成 PRO（线上 18 行就是这样）
        isPro: isProActive(u),
        isProFlagged: u.isProFlagged === 1,
        hasWechat: u.wechatOpenid != null,
        // 不把 openid 原文发给前端
        wechatOpenid: undefined,
        // 原始 JSON 之外再给一个算好的摘要，前端直接渲染，不必重复实现优先级规则
        signupLabel: describeSignupSource(u.signupChannel, u.signupSource),
        practiceCount: Number(u.practiceCount) || 0,
        lastPracticedAt: u.lastPracticedAt ?? null,
        eventCount: ev?.count ?? 0,
        lastEventAt: ev?.lastEventAt ?? null,
        paidOrderCount: Number(u.paidOrderCount) || 0,
        revenueFen: Number(u.revenueFen) || 0,
      }
    }),
    total: Number(total),
    appliedSort: { field: sortField in SORT_COLUMNS ? sortField : "createdAt", order: sortAsc ? "asc" : "desc" },
    // 回显生效的口径：界面的提示条据此说明"这批数字是怎么筛出来的"，
    // 也避免接口悄悄把 range 解析成别的档位而前端无从发现
    appliedRange: range,
    appliedRangeLabel: range?.label ?? null,
  })
}
