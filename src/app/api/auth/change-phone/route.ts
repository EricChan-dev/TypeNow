import { NextRequest, NextResponse } from "next/server"
import { db } from "@/lib/db"
import { users, verificationCodes } from "@/lib/db/schema"
import { and, eq, gt } from "drizzle-orm"
import { getSession } from "@/lib/auth/session"
import { checkRateLimit, getClientIP } from "@/lib/rate-limit"

const PHONE_REGEX = /^1[3-9]\d{9}$/

/**
 * 更换已绑定的手机号。
 *
 * ── 为什么单开一个路由，复用 /api/auth/bind/phone 不行吗 ────────────────────
 * 那个路由是「进站前强制绑定」的一部分：撞号时会走 transfer —— 把微信身份搬到
 * 手机号账号上、清空当前壳账号。对一个**已经在用、有练习记录**的账号来说，
 * 那是灾难性行为。换绑只需要「改自己这行的 phone」，绝不能带任何账号转移语义，
 * 所以判定与写入都单独放这里。
 *
 * ── 安全边界 ────────────────────────────────────────────────────────────────
 * · 必须是已登录会话：换绑是账号操作，不接受匿名请求；
 * · 新号码必须过短信验证码（与登录同一张 verification_codes 表、同一套限流）；
 * · 新号码若已属于别人 → 拒绝（PHONE_TAKEN），不做任何合并；
 * · 成功后旧号码立即失效 —— 用户下次要用新号码登录，界面必须当面讲清楚。
 *
 * 这里**不**要求旧手机号的验证码：会话本身就是身份凭据（与主流产品的「已登录
 * 状态可改手机」一致）。真正的防线是短信验证码 + 目标号码归属检查。
 */
export async function POST(request: NextRequest) {
  if (!db) {
    return NextResponse.json({ error: "服务暂不可用" }, { status: 500 })
  }

  const session = await getSession()
  if (!session) {
    return NextResponse.json({ error: "请先登录" }, { status: 401 })
  }

  let body: { phone?: string; code?: string }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 })
  }

  const phone = body.phone?.trim()
  const code = body.code?.trim()

  if (!phone || !PHONE_REGEX.test(phone)) {
    return NextResponse.json({ error: "请输入有效的手机号" }, { status: 400 })
  }
  if (!code || code.length !== 6) {
    return NextResponse.json({ error: "请输入6位验证码" }, { status: 400 })
  }

  // 与 bind/phone 同口径的双维度限流：IP 10 次/分钟 + 目标号码 5 次/5 分钟。
  // 号码维度是关键——否则单个 IP 可对同一号码高速试 6 位码。
  const ip = getClientIP(request)
  const ipLimit = checkRateLimit("change-phone-ip", ip, 10, 60_000)
  if (!ipLimit.allowed) {
    return NextResponse.json({ error: `尝试次数过多，请${ipLimit.retryAfter}秒后重试` }, { status: 429 })
  }
  const phoneLimit = checkRateLimit("change-phone-phone", phone, 5, 300_000)
  if (!phoneLimit.allowed) {
    return NextResponse.json(
      { error: `该号码尝试次数过多，请${phoneLimit.retryAfter}秒后重试` },
      { status: 429 },
    )
  }

  const [me] = await db
    .select({ id: users.id, phone: users.phone })
    .from(users)
    .where(eq(users.id, session.userId))
    .limit(1)

  if (!me) {
    return NextResponse.json({ error: "请先登录" }, { status: 401 })
  }
  if (me.phone === phone) {
    return NextResponse.json({ error: "新手机号与当前手机号相同" }, { status: 400 })
  }

  const [record] = await db
    .select()
    .from(verificationCodes)
    .where(
      and(
        eq(verificationCodes.phone, phone),
        eq(verificationCodes.code, code),
        eq(verificationCodes.purpose, "bind_phone"),
        eq(verificationCodes.used, 0),
        gt(verificationCodes.expiresAt, new Date()),
      ),
    )
    .orderBy(verificationCodes.createdAt)
    .limit(1)

  if (!record) {
    return NextResponse.json({ error: "验证码错误或已过期" }, { status: 400 })
  }

  // 目标号码已属于别的账号：直接拒绝，不提供任何合并/覆盖路径。
  const [owner] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.phone, phone))
    .limit(1)

  if (owner && owner.id !== session.userId) {
    return NextResponse.json(
      { error: "该手机号已被其他账号使用，请联系客服处理", code: "PHONE_TAKEN" },
      { status: 409 },
    )
  }

  try {
    await db.transaction(async (tx) => {
      // 先原子认领验证码（used 0→1）：并发提交同一枚码时只有一次能成功
      const claim = await tx
        .update(verificationCodes)
        .set({ used: 1 })
        .where(and(eq(verificationCodes.id, record.id), eq(verificationCodes.used, 0)))

      if ((claim[0]?.affectedRows ?? 0) === 0) {
        throw new Error("CODE_ALREADY_USED")
      }

      await tx.update(users).set({ phone }).where(eq(users.id, session.userId))
    })
  } catch (err) {
    if (err instanceof Error && err.message === "CODE_ALREADY_USED") {
      return NextResponse.json({ error: "验证码已使用，请重新获取" }, { status: 409 })
    }
    // unique(phone) 竞态：两个账号同时把号码改成同一个。数据库会拦，按占用处理。
    const message = err instanceof Error ? err.message : ""
    if (message.includes("Duplicate entry") || message.includes("users_phone_unique")) {
      return NextResponse.json(
        { error: "该手机号已被其他账号使用，请联系客服处理", code: "PHONE_TAKEN" },
        { status: 409 },
      )
    }
    console.error("[change-phone] failed:", err)
    return NextResponse.json({ error: "更换失败，请稍后重试" }, { status: 500 })
  }

  // 换绑不影响当前会话（session 挂的是 user_id），也不踢其它设备：
  // 手机号只是登录凭据之一，真要「退出所有设备」走的是 /api/user/delete 那条路径。

  return NextResponse.json({ success: true, phone })
}
