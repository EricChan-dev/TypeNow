import { randomUUID } from "crypto"
import { NextRequest, NextResponse } from "next/server"
import { db } from "@/lib/db"
import { verificationCodes, users } from "@/lib/db/schema"
import { eq, and, gt } from "drizzle-orm"
import { createSession } from "@/lib/auth/session"
import { checkRateLimit, getClientIP } from "@/lib/rate-limit"
import { generateUniqueInviteCode } from "@/lib/subscription"
import { requestSignupContext, signupFields } from "@/lib/signup-source"
import { FIRST_TOUCH_COOKIE, parseFirstTouch } from "@/lib/first-touch"
import { recordServerEvent, visitorIdFromRequest } from "@/lib/analytics-server"
import { trialGrantFields } from "@/lib/trial"
import { INVITE_REGISTER_DAYS } from "@/lib/invite-rules"
import { detectSelfReferral } from "@/lib/referral-guard"
import { isMiaoxuesheTestAccount } from "@/lib/auth/test-account"

const PHONE_REGEX = /^1[3-9]\d{9}$/

function isDevMode() {
  return process.env.NODE_ENV === "development" && !process.env.DATABASE_URL
}

/** 邀请码 → 邀请人身份（id + 手机号/openid，用于自我邀请比对）。 */
async function resolveReferrer(
  refCode: string | null | undefined,
): Promise<{ id: string; phone: string | null; wechatOpenid: string | null } | null> {
  if (!refCode || !db) return null
  const code = refCode.toUpperCase()
  const [partner] = await db
    .select({ id: users.id, phone: users.phone, wechatOpenid: users.wechatOpenid })
    .from(users)
    .where(eq(users.inviteCode, code))
    .limit(1)
  return partner ?? null
}

export async function POST(request: NextRequest) {
  let body: { phone?: string; code?: string; policyAgreed?: boolean; guardianDeclared?: boolean }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 })
  }

  const phone = body.phone?.trim()
  const code = body.code?.trim()
  const isTestAccount = !!phone && isMiaoxuesheTestAccount(request, phone, code)

  if (!phone || (!PHONE_REGEX.test(phone) && !isTestAccount)) {
    return NextResponse.json({ error: "请输入有效的手机号" }, { status: 400 })
  }
  if (!code || code.length !== 6) {
    return NextResponse.json({ error: "请输入6位验证码" }, { status: 400 })
  }

  // Rate limit: IP (10/min) + phone (5/5min)
  const ip = getClientIP(request)
  const ipLimit = checkRateLimit("verify-code-ip", ip, 10, 60_000)
  if (!ipLimit.allowed) {
    return NextResponse.json({ error: `尝试次数过多，请${ipLimit.retryAfter}秒后重试` }, { status: 429 })
  }
  const phoneLimit = checkRateLimit("verify-code-phone", phone, 5, 300_000)
  if (!phoneLimit.allowed) {
    return NextResponse.json({ error: `该号码尝试次数过多，请${phoneLimit.retryAfter}秒后重试` }, { status: 429 })
  }

  // Dev mode: accept 123456 without DB
  if (isDevMode() || !db) {
    if (code !== "123456") {
      return NextResponse.json({ error: "验证码错误（开发模式请输入 123456）" }, { status: 400 })
    }
    return NextResponse.json({ success: true })
  }

  // 新站联调账号：固定验证码不落库、不消耗真实短信；后续继续走正常建号/登录流程。
  // 命中时跳过数据库验证码查询，下面的用户查找/创建逻辑保持不变。
  if (!isMiaoxuesheTestAccount(request, phone, code)) {
    // Verify code
    const [record] = await db
      .select()
      .from(verificationCodes)
      .where(
        and(
          eq(verificationCodes.phone, phone),
          eq(verificationCodes.code, code),
          eq(verificationCodes.purpose, "login"),
          eq(verificationCodes.used, 0),
          gt(verificationCodes.expiresAt, new Date())
        )
      )
      .orderBy(verificationCodes.createdAt)
      .limit(1)

    if (!record) {
      return NextResponse.json({ error: "验证码错误或已过期" }, { status: 400 })
    }

    // Mark code as used
    const claim = await db
      .update(verificationCodes)
      .set({ used: 1 })
      .where(and(eq(verificationCodes.id, record.id), eq(verificationCodes.used, 0)))
    if ((claim[0]?.affectedRows ?? 0) === 0) {
      return NextResponse.json({ error: "验证码已使用，请重新获取" }, { status: 409 })
    }
  }

  // Find or create user
  let [user] = await db
    .select()
    .from(users)
    .where(eq(users.phone, phone))
    .limit(1)

  if (!user) {
    const refCode = request.cookies.get("ref_code")?.value
    const referrer = await resolveReferrer(refCode)
    // 自我邀请防护（硬身份）：邀请人就是这个手机号本人 → 不建立归因。
    // 正常流程走不到这里（同手机号会进上面的登录分支），属于数据异常兜底。
    const selfHit = referrer
      ? detectSelfReferral(
          { userId: referrer.id, phone: referrer.phone, wechatOpenid: referrer.wechatOpenid },
          { phone },
        )
      : null
    const referredBy = selfHit ? null : (referrer?.id ?? null)
    if (selfHit) {
      console.warn("[invite] 疑似自我邀请，已跳过归因:", selfHit, "phone:", phone.slice(0, 3) + "****")
    }
    const id = randomUUID()
    const defaultName = `用户${Math.floor(1000 + Math.random() * 9000)}`
    // 注册不再无条件送会员：未受邀用户保持非会员，免费时长用完后由
    // /api/trial/claim 主动领取；受邀用户注册即自动领取。
    // 为什么/安全性见 db/migrations/00012_trial_claim.sql。
    // 手机号渠道没有微信侧字段，能记的是首触来源 + 这次请求的 Referer/UA/IP
    const signup = signupFields({
      channel: "phone",
      firstTouch: parseFirstTouch(request.cookies.get(FIRST_TOUCH_COOKIE)?.value),
      request: requestSignupContext(request),
    })

    /**
     * 年龄与监护人声明的留痕（2026-10-24）。
     *
     * 产品含 194 门中小学同步课，实际使用者包含未成年人，而个保法第 31 条要求
     * 处理不满 14 周岁儿童信息取得监护人单独同意。我们暂时没有年龄门，能做到的
     * 最小合规动作是：注册时要求勾选「我已年满 18 周岁且为监护人」，并在建号时
     * 把声明时间写进 `signup_source`（该列本就是来源/同意一类的 JSON 备注）。
     *
     * 写在 signup_source 而不是新增列：新增列要手写迁移并在生产库执行 DDL，
     * 而这个字段只用于事后举证，不需要被索引或查询。
     */
    /*
      留痕：用户在注册时勾选了「同意用户协议 / 隐私政策 / 儿童隐私保护政策」。

      字段名从 guardianDeclaredAt 改为 policyAgreedAt —— 勾选框已经只表示
      「同意这三份协议」，监护人代为注册的声明在《儿童隐私保护政策》正文里，
      不再由勾选框单独声明。继续叫 guardianDeclaredAt 会记下一个用户从未做过的
      意思表示（他把那句话勾掉过，但原话里没有监护人造次内容）。

      旧字段仍接受：线上可能有缓存了旧包的页面在提交。
    */
    const agreed = body.policyAgreed === true || body.guardianDeclared === true
    const guardian = agreed
      ? { policyAgreedAt: new Date().toISOString() }
      : {}
    await db.insert(users).values({
      id,
      phone,
      name: defaultName,
      referredBy,
      // 绑定时刻：注册时自动归因，与 createdAt 同刻。
      // 之后若用户走「补绑」入口，这个时间戳会被改写成补绑那一刻（见 /api/invite/bind）。
      referredAt: referredBy ? new Date() : null,
      // 5 位数字空间小（10 万），必须查库避开已占用的码，否则唯一索引会打挂注册。
      inviteCode: await generateUniqueInviteCode(),
      signupChannel: signup.signupChannel,
      signupSource: { ...(signup.signupSource ?? {}), ...guardian } as never,
      ...(referredBy ? trialGrantFields(new Date(), INVITE_REGISTER_DAYS) : {}),
    })

    await recordServerEvent({
      event: "register_success",
      userId: id,
      properties: { channel: signup.signupChannel, referred: Boolean(referredBy) },
      pageUrl: "/login",
      // 把这次手机号注册绑到浏览器的匿名访客上（见 lib/visitor.ts）。
      // 没有它，匿名流量与注册用户之间就没有任何字段可join。
      visitorId: visitorIdFromRequest(request),
    })
    const [newUser] = await db.select().from(users).where(eq(users.id, id)).limit(1)
    user = newUser

    if (referredBy) {
      const { awardInviteRegister } = await import("@/lib/auth/invite")
      await awardInviteRegister(referredBy, id).catch(() => null)
    }
  }

  await createSession(user.id)

  return NextResponse.json({ success: true, user: { id: user.id, phone: user.phone } })
}
