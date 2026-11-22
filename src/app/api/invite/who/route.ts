import { NextRequest, NextResponse } from "next/server"
import { db } from "@/lib/db"
import { users } from "@/lib/db/schema"
import { eq } from "drizzle-orm"
import { checkRateLimit, getClientIP } from "@/lib/rate-limit"

/**
 * 「是谁邀请了我」—— 首页邀请弹窗用的公开只读接口。
 *
 * 只回昵称与头像：这两样本来就是分享者主动公开在邀请里的信息。
 * **绝不回手机号、user id、会员档位** —— 这个接口匿名可访问，多回一个字段
 * 就是多一条可枚举的信息泄露面。
 *
 * 限流按 IP（60 次/分钟）：邀请码 2026-11 起是 **5 位数字**（只有 10 万种组合），
 * 没有限流就等于送了一个「按码查昵称」的批量查询器。
 */

const CODE_RE = /^[A-Z0-9-]{4,32}$/

export async function GET(request: NextRequest) {
  const ip = getClientIP(request)
  // checkRateLimit 返回 `{ allowed, retryAfter }`，**不是布尔值**。
  // 这里曾写成 `if (!checkRateLimit(...))` —— 对象恒 truthy，`if` 永不进入，
  // 限流实际为 0，等于把上面注释里那个「按码查昵称的批量查询器」原样送出去。
  // 全仓 15 个调用点只有这一处没取 `.allowed`；配套的单测会盯着这个写法。
  const limit = checkRateLimit("invite-who", ip, 60, 60_000)
  if (!limit.allowed) {
    return NextResponse.json(
      { error: "too_many_requests" },
      { status: 429, headers: { "Retry-After": String(limit.retryAfter ?? 60) } },
    )
  }

  const code = (request.nextUrl.searchParams.get("code") ?? "").trim().toUpperCase()
  if (!CODE_RE.test(code)) {
    return NextResponse.json({ error: "invalid_code" }, { status: 400 })
  }
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const [row] = await db
    .select({ name: users.name, avatar: users.avatar })
    .from(users)
    .where(eq(users.inviteCode, code))
    .limit(1)

  if (!row) return NextResponse.json({ error: "not_found" }, { status: 404 })

  return NextResponse.json({
    // 昵称截断：海报/弹窗里只放得下一行，也避免有人把超长字符串塞进来
    name: (row.name ?? "").slice(0, 24) || null,
    avatar: row.avatar ?? null,
  })
}
