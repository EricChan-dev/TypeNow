import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { analyticsEvents, paymentOrders, practiceRecords, subscriptions, users } from "@/lib/db/schema"
import { requireAdmin } from "@/lib/admin-auth"
import { activeSubscriptionSql, generateUniqueInviteCode, isProActive } from "@/lib/subscription"
import { describeAuditActor, diffAuditFields, logAdminAction } from "@/lib/admin-audit"
import { and, eq, sql } from "drizzle-orm"

/** 手机号脱敏：后台详情页只用于辨认是谁，不需要完整号码。 */
function maskPhone(phone: string | null): string | null {
  if (!phone || phone.length < 7) return phone ? "***" : null
  return `${phone.slice(0, 3)}****${phone.slice(-4)}`
}

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin()
  if (auth instanceof NextResponse) return auth
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const { id } = await params
  const [row] = await db.select().from(users).where(eq(users.id, id)).limit(1)
  if (!row) return NextResponse.json({ error: "Not found" }, { status: 404 })

  /**
   * 关键指标。
   *
   * 一律用查询构造器（.select().from().where()），**不要**手写
   * `sql\`(SELECT COUNT(*) ... WHERE user_id = ${users.id})\``——
   * drizzle 在单表查询里会把列名去掉表限定，那样 `user_id = id` 会解析成子查询自己的列，
   * 结果恒错且不报错。用户列表就踩过这个坑，见 src/app/api/admin/users/route.ts。
   */
  const [practiceCount, eventCount, paidRow, activeSubs, firstEvent, lastEvent] = await Promise.all([
    db
      .select({ n: sql<number>`COUNT(*)` })
      .from(practiceRecords)
      .where(eq(practiceRecords.userId, id))
      .then((r) => Number(r[0]?.n ?? 0)),
    db
      .select({ n: sql<number>`COUNT(*)` })
      .from(analyticsEvents)
      .where(eq(analyticsEvents.userId, id))
      .then((r) => Number(r[0]?.n ?? 0)),
    db
      .select({
        n: sql<number>`COUNT(*)`,
        fen: sql<number>`COALESCE(SUM(${paymentOrders.amount}), 0)`,
      })
      .from(paymentOrders)
      .where(and(eq(paymentOrders.userId, id), eq(paymentOrders.status, "paid")))
      .then((r) => ({ n: Number(r[0]?.n ?? 0), fen: Number(r[0]?.fen ?? 0) })),
    // 「有效订阅」这块统计同理：到期未回收的行不算生效（见 lib/subscription）
    db
      .select({ n: sql<number>`COUNT(*)` })
      .from(subscriptions)
      .where(and(eq(subscriptions.userId, id), activeSubscriptionSql()))
      .then((r) => Number(r[0]?.n ?? 0)),
    // 埋点时间跨度：判断"注册后到底有没有来过"
    db
      .select({ t: sql<string | null>`MIN(${analyticsEvents.createdAt})` })
      .from(analyticsEvents)
      .where(eq(analyticsEvents.userId, id))
      .then((r) => r[0]?.t ?? null),
    db
      .select({ t: sql<string | null>`MAX(${analyticsEvents.createdAt})` })
      .from(analyticsEvents)
      .where(eq(analyticsEvents.userId, id))
      .then((r) => r[0]?.t ?? null),
  ])

  /**
   * 邀请关系：谁把这个人带进来的、他又带进来几个人。
   *
   * 原先只有列表页「邀请人」一列给个跳转链接，详情页里看不到 —— 排查
   * 「这笔佣金为什么没给他」时要在两个人之间来回跳。上级的昵称与脱敏手机
   * 一并带上，客服一眼能认出是谁。
   */
  const [uplineRow] = row.referredBy
    ? await db
        .select({
          id: users.id,
          name: users.name,
          phone: users.phone,
          isPartner: users.isPartner,
          createdAt: users.createdAt,
        })
        .from(users)
        .where(eq(users.id, row.referredBy))
        .limit(1)
    : []
  const downlineCount = await db
    .select({ n: sql<number>`COUNT(*)` })
    .from(users)
    .where(eq(users.referredBy, id))
    .then((r) => Number(r[0]?.n ?? 0))

  // Exclude sensitive fields: OAuth tokens, phone, email
  // （phone 单独以脱敏形式给出，见下 —— 后台需要辨认"这是谁"，但不必暴露完整号码）
  const {
    wechatAccessToken, wechatRefreshToken, wechatTokenExpiresAt,
    passwordHash,
    phone, email,
    ...safeRow
  } = row

  return NextResponse.json({
    data: {
      ...safeRow,
      // 详情页显示的是"此刻是否还是会员"，不是标记本身；
      // 原始标记一并给前端，用来提示"已过期但标记没回收"（见 lib/subscription）
      isProFlagged: row.isPro === 1,
      isPro: isProActive(row),
      phoneMasked: maskPhone(phone),
      /** 上级（邀请人）。NULL = 自然流量 / 公众号扫码进来，没有归属任何人。 */
      upline: uplineRow
        ? {
            id: uplineRow.id,
            name: uplineRow.name || "微信用户",
            phoneMasked: maskPhone(uplineRow.phone),
            isPartner: uplineRow.isPartner === 1,
            joinedAt: uplineRow.createdAt,
          }
        : null,
      /** 直属下级人数（不含下级的又下级）。 */
      downlineCount,
      stats: {
        practiceCount,
        eventCount,
        paidOrderCount: paidRow.n,
        revenueFen: paidRow.fen,
        activeSubscriptions: activeSubs,
        firstEventAt: firstEvent,
        lastEventAt: lastEvent,
      },
    },
  })
}

const VALID_ROLES = ["user", "admin"] as const

/** 等级的取值范围。库里实测只有 1，取一个宽松但有界的区间防脏数据。 */
const MAX_LEVEL = 1000

/**
 * 修改用户的角色 / 会员状态 / 等级 / 推广资格。
 *
 * 调用方：后台用户详情页的「免费开通推广资格」按钮（PATCH，只传 isPartner）。
 * 其余字段（role / isPro / level）目前仍没有界面入口，只能手工构造请求。
 *
 * ⚠️ 正因为大部分字段没有入口、不会有人顺手发现它坏掉，校验必须写在服务端，
 * 而且要挡得住**自锁与提权**：
 *
 *   0. 方法名必须是 PATCH：按钮发的是 PATCH，这个路由一度只导出 PUT，
 *      生产上直接 405，推广资格一直开不了（2026-11 修复，PUT 保留为别名）。
 *
 *   1. 逐字段校验类型与范围。原先只校验了 role，`isPro` / `level` 是任意值直写 ——
 *      `isPro: 999`、`level: "abc"` 都能落库，之后所有读 isPro 的地方
 *      （会员判定、付费墙、免费时长闸门）行为都不确定。
 *
 *   2. **禁止自我降权**。管理员把自己改成 user，就再也进不了后台；
 *      如果他还是唯一的管理员，等于把整个后台锁死，只能改库救回来。
 *
 *   3. **禁止降级最后一个管理员**。同上，针对"改别人"的情形兜一层。
 *      注意 requireAdmin 还认 ADMIN_PHONES，所以"有后台权限的人"可能多于
 *      `role='admin'` 的人数 —— 这条守卫按 role 计数，是保守的那个方向。
 *
 *   4. **isPro 与 proExpires 必须一致**。checkAndExpirePro 只在
 *      `proExpires` 非空且已过期时才降级，所以 `isPro=1` + `proExpires=NULL`
 *      意味着**永久会员、永不自动过期**。这是最容易被无意中造出来的状态
 *      （想送一个月，结果写成了永久），所以要求：把 isPro 置 1 时必须给出
 *      proExpires（想永久就显式传一个很远的日期，让意图写在请求里）。
 */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin()
  if (auth instanceof NextResponse) return auth
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })
  const database = db

  const { id } = await params
  const body = await request.json().catch(() => ({}))
  const { role, isPro, level, proExpires, isPartner, adminNote } = body as {
    role?: unknown
    isPro?: unknown
    level?: unknown
    proExpires?: unknown
    isPartner?: unknown
    adminNote?: unknown
  }

  // ── 逐字段校验 ──
  if (role !== undefined && !(VALID_ROLES as readonly unknown[]).includes(role)) {
    return NextResponse.json(
      { error: `无效角色（只能是 ${VALID_ROLES.join(" / ")}）` },
      { status: 400 },
    )
  }

  // isPro 接受 0/1 与布尔，统一归一成 0/1 落库（tinyint 列）
  let normalizedIsPro: 0 | 1 | undefined
  if (isPro !== undefined) {
    if (isPro === 0 || isPro === 1) normalizedIsPro = isPro
    else if (isPro === true) normalizedIsPro = 1
    else if (isPro === false) normalizedIsPro = 0
    else {
      return NextResponse.json({ error: "isPro 只能是 0 / 1 / true / false" }, { status: 400 })
    }
  }

  /**
   * 推广资格（2026-10-24 补）。
   *
   * 为什么后台必须能改它：「申请免费开通推广权益」这条路径（api/partner/apply）
   * 只有入口、没有出口的话，就等于没有免费通道 —— 而「存在不付费也能拿到资格
   * 的路径」正是让 ¥699 不构成《禁止传销条例》七条(二)「变相入门费」的关键。
   * 所以运营必须能在后台直接把 `is_partner` 置 1。
   *
   * 置 1 时同时写 `partner_agreed_at`：协议写的生效时点就是「确认加入之日」，
   * 由人工开通时那一刻即视为确认，不能留空。
   */
  let normalizedIsPartner: 0 | 1 | undefined
  if (isPartner !== undefined) {
    if (isPartner === 0 || isPartner === 1) normalizedIsPartner = isPartner
    else if (isPartner === true) normalizedIsPartner = 1
    else if (isPartner === false) normalizedIsPartner = 0
    else {
      return NextResponse.json({ error: "isPartner 只能是 0 / 1 / true / false" }, { status: 400 })
    }
  }

  if (level !== undefined) {
    if (typeof level !== "number" || !Number.isInteger(level) || level < 0 || level > MAX_LEVEL) {
      return NextResponse.json(
        { error: `level 必须是 0~${MAX_LEVEL} 之间的整数` },
        { status: 400 },
      )
    }
  }

  let normalizedProExpires: Date | null | undefined
  if (proExpires !== undefined) {
    if (proExpires === null || proExpires === "") {
      normalizedProExpires = null
    } else {
      const d = new Date(proExpires as string)
      if (Number.isNaN(d.getTime())) {
        return NextResponse.json({ error: "proExpires 不是合法时间" }, { status: 400 })
      }
      normalizedProExpires = d
    }
  }

  /**
   * 内部备注（2026-11 新增，用户要求「用户管理增加一个备注」）。
   *
   * 它只影响后台展示，不参与权限 / 计费 / 任何自动流程，所以这里唯一的校验是
   * 「别把异常的巨型字符串写进库」：上限 500 字，够写一条便签，也保证列表页
   * 那一列能撑得住。
   *
   * `null` 与空串都归一成 NULL —— 备注写错了必须能删掉，而不是只能留一条空白
   * 记录在那儿，让「有没有备注」这个判断永远为真。
   */
  let normalizedAdminNote: string | null | undefined
  if (adminNote !== undefined) {
    if (adminNote === null) {
      normalizedAdminNote = null
    } else if (typeof adminNote !== "string") {
      return NextResponse.json({ error: "adminNote 必须是字符串或 null" }, { status: 400 })
    } else {
      const trimmed = adminNote.trim()
      if (trimmed.length > 500) {
        return NextResponse.json({ error: "备注最多 500 个字符" }, { status: 400 })
      }
      normalizedAdminNote = trimmed === "" ? null : trimmed
    }
  }

  // 一个字段都没给：明确报错。原先会把 {role:undefined,isPro:undefined,level:undefined}
  // 交给 drizzle，而它没有可写的列 —— 要么抛错 500，要么静默什么也没做，
  // 两种都不是调用方想要的
  if (
    role === undefined &&
    normalizedIsPro === undefined &&
    level === undefined &&
    normalizedProExpires === undefined &&
    normalizedIsPartner === undefined &&
    normalizedAdminNote === undefined
  ) {
    return NextResponse.json({ error: "没有要更新的字段" }, { status: 400 })
  }

  // ── 读现状：守卫、一致性判断与审计差异都要用它 ──
  // 这里多取了 isPro / level / name / phone：审计要给出"从什么改成什么"，
  // 只取 id/role/proExpires 的话日志里就只有 role 的变更。
  const [existing] = await database
    .select({
      id: users.id,
      role: users.role,
      proExpires: users.proExpires,
      isPro: users.isPro,
      isPartner: users.isPartner,
      partnerAgreedAt: users.partnerAgreedAt,
      inviteCode: users.inviteCode,
      level: users.level,
      // 备注也取出来：审计要能写出"备注从什么改成了什么"，
      // 否则后台改备注在日志里完全无痕（而备注里可能写着"欠款/投诉"这类敏感约定）
      adminNote: users.adminNote,
      name: users.name,
      phone: users.phone,
    })
    .from(users)
    .where(eq(users.id, id))
    .limit(1)
  if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 })

  // ── 2. 禁止自我降权 ──
  if (role !== undefined && role !== "admin" && id === auth.userId) {
    return NextResponse.json(
      { error: "不能取消自己的管理员权限（会让当前账号立刻失去后台访问权）。请让另一位管理员操作。" },
      { status: 400 },
    )
  }

  // ── 3. 禁止降级最后一个管理员 ──
  if (role !== undefined && role !== "admin" && existing.role === "admin") {
    const [row] = await database
      .select({ n: sql<number>`COUNT(*)` })
      .from(users)
      .where(eq(users.role, "admin"))
    if (Number(row?.n ?? 0) <= 1) {
      return NextResponse.json(
        { error: "这是最后一位管理员，降级后没人能进后台。请先指定另一位管理员。" },
        { status: 400 },
      )
    }
  }

  // ── 4. isPro 与 proExpires 的一致性 ──
  // 判定用的是**写完之后**的 proExpires：本次给了就用本次的，没给就沿用库里的现值。
  const resultingProExpires =
    normalizedProExpires !== undefined ? normalizedProExpires : existing.proExpires
  if (normalizedIsPro === 1 && (resultingProExpires === null || resultingProExpires === undefined)) {
    return NextResponse.json(
      {
        error:
          "把用户设为会员时必须同时给 proExpires —— 否则就是永久会员、永不自动过期" +
          "（checkAndExpirePro 只在 proExpires 非空且已过期时才降级）。" +
          "确实想永久开通，请显式传一个很远的日期，让意图写在请求里。",
      },
      { status: 400 },
    )
  }

  const generatedInviteCode =
    normalizedIsPartner === 1 && !existing.inviteCode
      ? await generateUniqueInviteCode()
      : undefined

  await database
    .update(users)
    .set({
      ...(role !== undefined ? { role: role as (typeof VALID_ROLES)[number] } : {}),
      ...(normalizedIsPro !== undefined ? { isPro: normalizedIsPro } : {}),
      ...(level !== undefined ? { level: level as number } : {}),
      ...(normalizedProExpires !== undefined ? { proExpires: normalizedProExpires } : {}),
      ...(normalizedIsPartner !== undefined
        ? {
            isPartner: normalizedIsPartner,
            // 置 1 时若尚无同意时间则补当前时间，已有则不覆盖；若缺邀请码自动补生成。
            ...(normalizedIsPartner === 1
              ? {
                  partnerAgreedAt: existing.partnerAgreedAt ?? new Date(),
                  ...(generatedInviteCode ? { inviteCode: generatedInviteCode } : {}),
                }
              : {}),
          }
        : {}),
      ...(normalizedAdminNote !== undefined ? { adminNote: normalizedAdminNote } : {}),
    })
    .where(eq(users.id, id))

  const [row] = await database.select().from(users).where(eq(users.id, id)).limit(1)
  if (!row) return NextResponse.json({ error: "Not found" }, { status: 404 })

  // 给谁开了会员/提了权，是审计里最需要留痕的一类操作 —— 它直接改变权限与付费状态。
  // 操作者用 adminLabel 快照，对象用 describeAuditActor（姓名 + 脱敏手机号）：
  // 用户改名或删除之后这行日志仍然读得懂。
  await logAdminAction(auth, {
    action: "update",
    targetType: "user",
    targetId: id,
    targetLabel: describeAuditActor(row, id),
    detail: diffAuditFields(existing, row, ["role", "isPro", "level", "proExpires", "isPartner", "inviteCode", "adminNote"]),
  }, request)
  // Exclude sensitive fields
  const {
    wechatAccessToken, wechatRefreshToken, wechatTokenExpiresAt,
    passwordHash,
    phone: _phone, email: _email,
    ...safeRow
  } = row
  return NextResponse.json({ data: safeRow })
}

/**
 * PUT 保留为同一套实现的别名。
 *
 * 后台「免费开通推广资格 / 取消推广资格」按钮发的是 **PATCH**
 * （`src/app/admin/users/[id]/page.tsx` 的 togglePartner），而这个路由此前只导出了
 * `PUT` —— 生产上点按钮直接 405 Method Not Allowed，推广资格开不了、也取消不了。
 *
 * 这里的更新语义本来就是「只写请求里给了的字段」（role / isPro / level /
 * proExpires / isPartner 各自可选），所以 PATCH 才是对的名字；PUT 留着是为了
 * 不打断可能存在的旧调用（手工 curl、脚本）。两者共用同一份校验与审计。
 */
export async function PUT(request: Request, ctx: { params: Promise<{ id: string }> }) {
  return PATCH(request, ctx)
}
