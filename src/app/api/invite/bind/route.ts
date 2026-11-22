import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { users } from "@/lib/db/schema"
import { and, eq, isNull } from "drizzle-orm"
import { getSession } from "@/lib/auth/session"
import { checkRateLimit } from "@/lib/rate-limit"
import { affectedRows } from "@/lib/db/affected-rows"
import { isAdminUser } from "@/lib/admin-identity"
import { detectSelfReferral } from "@/lib/referral-guard"

/**
 * 「补绑邀请码」。
 *
 * ── 为什么需要这个入口（2026-11-02 用户决策）────────────────────────────────
 *
 * 邀请关系原本只在**注册那一刻**写入（`ref_code` cookie → `referred_by`）。
 * 于是三类人永远拿不到归因：链接过期（cookie 只有 30 天）、分享时漏带参数、
 * 先注册后来才知道有邀请这回事。对推广员来说，这些用户是"看得见拿不到"的业绩。
 *
 * 现在给一个**自助补绑**入口：个人设置 + 首页个人中心。**不强制**，只是提供。
 *
 * ── 四条硬约束（改动前先读完）──────────────────────────────────────────────
 *
 *  1. **只允许没有上级的人补绑，且只有一次**。判定与写入都在同一条条件 UPDATE 里
 *     （`WHERE referred_by IS NULL` + affectedRows），不做"先查再写"—— 那中间隔着
 *     一次往返，并发两个请求会双双通过检查（与支付回调踩过的坑同一个形状）。
 *     已绑定一律 409，**不可改绑**。协议第二条写明「先到先得、一经确立不可修改」，
 *     允许改绑等于给"抢客"开了口子。
 *  2. **窗口从绑定时刻起算**。写入时同时落 `referred_at = NOW()`，
 *     归因有效期由 `lib/partner-rules` 的 `attributionBoundAt` 取（长期有效）
 *     `referredAt ?? createdAt`。没有这一步，老用户绑完就立刻判过期，功能等于没做。
 *  3. **自我邀请拦在入口**。同账号/同手机号/同 openid 直接拒（硬身份）；
 *     同浏览器 visitor 属于"家庭共用设备"这类误伤，**不在这里拦** ——
 *     它由佣金写入时的 `referral-guard` 留痕处理，这里拒了会让正常用户莫名其妙。
 *  4. **不做任何即时发放**。补绑只建立归因，不发体验卡、不发天数、不发佣金。
 *     体验会员是注册/主动领取那一套（`lib/trial`），与归因是两条独立的线；
 *     在这里顺手发卡会让"领过的人"重复享受。
 *
 * ── 不做什么 ────────────────────────────────────────────────────────────────
 *
 *  · 不通知邀请人：站内通知 + 短信都要过频控，而"有人绑了你的码"属于低频弱信息，
 *    收益低于打扰成本。若之后要补，走 `lib/notices` 的 pushNotice。
 *  · 不校验邀请人是不是合伙人：绑定本身是中性关系（天数制奖励对所有邀请人有效），
 *    能不能拿**现金佣金**由 `triggerCommission` 里的 `isPartner` 单独判定。
 *    在这里挡掉非合伙人，会让"先绑、后开合伙人"的正常路径断掉。
 */

/**
 * 邀请码：4~12 位字母数字。
 *
 * 我们的码 2026-11 起是 **5 位数字**（`/^\d{5}$/`），这里故意宽放成 4~12 位
 * 字母数字：迁移脚本执行之前库里还躺着 8 位字母数字的老码，收紧正则会在这段
 * 窗口里让老码直接绑不上（前端也已经只让输入 5 位数字）。
 */
const CODE_RE = /^[A-Z0-9]{4,12}$/

/**
 * GET：当前绑定状态（给设置页/个人中心渲染用）。
 *
 * 只回"有没有绑、绑的是谁、自己的码是什么"，不回对方的 id / 手机号 ——
 * 邀请关系对下级来说只需要知道"绑给了谁"。
 */
export async function GET() {
  if (!db) return NextResponse.json({ error: "服务未配置" }, { status: 500 })

  const session = await getSession()
  if (!session) return NextResponse.json({ error: "请先登录" }, { status: 401 })

  // 只读接口，但仍要限流：它会在两个页面挂载时各调一次。
  const limit = checkRateLimit("invite-bind-status", session.userId, 60, 60_000)
  if (!limit.allowed) {
    return NextResponse.json(
      { error: "请求过于频繁" },
      { status: 429, headers: { "Retry-After": String(limit.retryAfter ?? 60) } },
    )
  }

  const [me] = await db
    .select({
      invitedBy: users.referredBy,
      ownCode: users.inviteCode,
      referredAt: users.referredAt,
      role: users.role,
      phone: users.phone,
    })
    .from(users)
    .where(eq(users.id, session.userId))
    .limit(1)

  if (!me) return NextResponse.json({ error: "账号不存在" }, { status: 404 })

  let inviterName: string | null = null
  if (me.invitedBy) {
    const [inviter] = await db
      .select({ name: users.name })
      .from(users)
      .where(eq(users.id, me.invitedBy))
      .limit(1)
    inviterName = inviter?.name ?? null
  }

  return NextResponse.json({
    bound: Boolean(me.invitedBy),
    inviteExempt: isAdminUser(me),
    inviterName,
    // 绑定时刻：补绑的与注册时自动归因的会不同，界面据此说明"绑定后 90 天内首付有效"
    boundAt: me.referredAt,
    ownCode: me.ownCode ?? null,
  })
}

/**
 * POST：补绑邀请码。
 *
 * 请求：`{ code: string }`
 * 响应：`{ ok: true, inviterName }`
 * 失败码：`already_bound` / `self_code` / `code_not_found` / `same_identity` /
 *         `circular` / `invalid_code`
 */
export async function POST(request: Request) {
  if (!db) return NextResponse.json({ error: "服务未配置" }, { status: 500 })

  const session = await getSession()
  if (!session) return NextResponse.json({ error: "请先登录" }, { status: 401 })

  /**
   * 限流 5 次/小时。
   *
   * 为什么不给更多：这个接口唯一的失败原因是"码不存在"，而邀请码是短码
   * （现在是 5 位数字，只有 10 万种组合）—— 不限流就等于送一个可枚举的
   * "按码查人"接口。
   * 正常用户一次就能成功，5 次足够覆盖手滑。
   */
  const limit = checkRateLimit("invite-bind", session.userId, 5, 3600_000)
  if (!limit.allowed) {
    return NextResponse.json(
      { error: `尝试过于频繁，请 ${limit.retryAfter} 秒后再试` },
      { status: 429, headers: { "Retry-After": String(limit.retryAfter ?? 3600) } },
    )
  }

  const body = (await request.json().catch(() => null)) as { code?: unknown } | null
  const code = typeof body?.code === "string" ? body.code.trim().toUpperCase() : ""
  if (!CODE_RE.test(code)) {
    return NextResponse.json(
      { error: "邀请码格式不正确（应为 5 位数字）", code: "invalid_code" },
      { status: 400 },
    )
  }

  const [me] = await db
    .select({
      id: users.id,
      phone: users.phone,
      wechatOpenid: users.wechatOpenid,
      invitedBy: users.referredBy,
      ownCode: users.inviteCode,
    })
    .from(users)
    .where(eq(users.id, session.userId))
    .limit(1)

  if (!me) return NextResponse.json({ error: "账号不存在" }, { status: 404 })
  if (me.invitedBy) {
    return NextResponse.json(
      { error: "你已经绑定过邀请人，不可更改", code: "already_bound" },
      { status: 409 },
    )
  }
  // 用别人的码之前先排掉自己的码：拿自己的码绑自己没有意义，
  // 且会让"自我邀请"的脏数据进库（后续佣金判定还要再拦一次）。
  if (me.ownCode && code === me.ownCode.toUpperCase()) {
    return NextResponse.json(
      { error: "不能填写自己的邀请码", code: "self_code" },
      { status: 400 },
    )
  }

  const [target] = await db
    .select({
      id: users.id,
      name: users.name,
      phone: users.phone,
      wechatOpenid: users.wechatOpenid,
      // 用于拦 A↔B 互绑：如果目标用户已经绑了我，我再绑他就形成闭环
      invitedBy: users.referredBy,
    })
    .from(users)
    .where(eq(users.inviteCode, code))
    .limit(1)

  if (!target) {
    return NextResponse.json(
      { error: "邀请码不存在，请核对后重试", code: "code_not_found" },
      { status: 404 },
    )
  }
  if (target.id === me.id) {
    return NextResponse.json(
      { error: "不能填写自己的邀请码", code: "self_code" },
      { status: 400 },
    )
  }

  // 硬身份自我邀请（同手机号 / 同 openid）：直接在入口拒掉，不让脏关系进库。
  const selfHit = detectSelfReferral(
    { userId: target.id, phone: target.phone, wechatOpenid: target.wechatOpenid },
    { userId: me.id, phone: me.phone, wechatOpenid: me.wechatOpenid },
  )
  if (selfHit) {
    return NextResponse.json(
      { error: "不能绑定自己或自己的其他账号", code: "same_identity" },
      { status: 400 },
    )
  }

  /**
   * 拦直接互绑（A 绑 B、B 又绑 A）。
   *
   * 双向各拿一次 60% 佣金在算术上赚不到钱（都要真金白银付款），但它是
   * "互刷业绩"的雏形，且会让归因图出现环。只拦 2-cycle —— 更长的环需要
   * 沿 referred_by 往上走，代价与收益不成比例，且真实利用价值极低（详见文件头）。
   */
  if (target.invitedBy === me.id) {
    return NextResponse.json(
      { error: "对方已经是你的邀请好友，不能再互相绑定", code: "circular" },
      { status: 400 },
    )
  }

  /**
   * 条件更新：`referred_by IS NULL` 是**唯一**的并发安全点。
   *
   * 两个请求同时到达时，只有一个能把 NULL 改成自己的目标，另一个
   * affectedRows = 0 → 走 already_bound。绝不先 SELECT 判断再 UPDATE。
   *
   * `referred_at` 与 `referred_by` 必须同一条语句写：分两步写的话，
   * 中间失败会留下"有上级、无绑定时间"的行 —— 那时窗口会回落到注册时间，
   * 补绑的用户又被判过期（正是这次要修的问题）。
   */
  const result = await db
    .update(users)
    .set({ referredBy: target.id, referredAt: new Date() })
    .where(and(eq(users.id, me.id), isNull(users.referredBy)))

  if (affectedRows(result) === 0) {
    return NextResponse.json(
      { error: "你已经绑定过邀请人，不可更改", code: "already_bound" },
      { status: 409 },
    )
  }

  return NextResponse.json({ ok: true, inviterName: target.name ?? null })
}
