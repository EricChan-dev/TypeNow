import { NextRequest, NextResponse } from "next/server"
import { db } from "@/lib/db"
import { users } from "@/lib/db/schema"
import { eq } from "drizzle-orm"

/**
 * 邀请链接入口：`/ref/<code>`。
 *
 * 2026-11 用户重做：**不再单独做一个邀请落地页**。
 * 旧实现是一个独立页面（RefLandingClient：品牌 + 邀请人 + 权益 + 注册按钮），
 * 好友点进来先看到一张陌生页面，再被送去登录页 —— 链路长、转化低，
 * 而且微信授权回来后又落回登录页，体验割裂。
 *
 * 现在只做两件事，然后立刻回到**正常首页**：
 *   1. 把邀请码写进 cookie（`ref_code`，30 天），注册归因读的就是它；
 *   2. 302 到 `/`，由首页上的「邀请弹窗」告诉用户是谁邀请的、送几天。
 *
 * 为什么必须是 Route Handler（而不是 page.tsx）：Server Component 里不能写
 * cookie，只有 Route Handler / Server Action 可以。写成 page 就只能靠客户端
 * JS 半路写 cookie，微信内置浏览器里 JS 执行到一半跳转就可能丢 —— 这也是旧链路
 * 不稳的原因之一。
 *
 * 邀请码无效时不报错、也不写 cookie，直接回首页：分享链接可能过期或拼错，
 * 给用户一个 404 只会让人以为站挂了。
 */

const COOKIE_KEY = "ref_code"
const COOKIE_DAYS = 30

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ code: string }> },
) {
  const { code } = await params
  const inviteCode = decodeURIComponent(code).trim().toUpperCase()

  // 目标恒为首页；保留站内已有 query（如 utm_*）没有意义，统一回根路径。
  // origin 优先取环境变量：nginx 反代时 request 的 Host 不一定是公网域名，
  // 跳错域会让刚写下的 ref_code cookie 落到另一个域上（归因直接丢）。
  const origin =
    (process.env.SITE_URL ?? process.env.NEXT_PUBLIC_SITE_URL)?.replace(/\/$/, "") ||
    request.nextUrl.origin
  const home = new URL("/", origin)
  const res = NextResponse.redirect(home, 302)

  if (!inviteCode || inviteCode.length > 32) return res

  // 只有真实存在的邀请码才落 cookie：否则首页弹窗会去查一个不存在的邀请人
  let exists = false
  if (db) {
    try {
      const [row] = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.inviteCode, inviteCode))
        .limit(1)
      exists = !!row
    } catch {
      // 库抖动时宁可放行（归因还可以在注册时按 cookie 再查一次），不要 500
      exists = true
    }
  }

  if (exists) {
    res.cookies.set(COOKIE_KEY, inviteCode, {
      maxAge: COOKIE_DAYS * 24 * 60 * 60,
      path: "/",
      sameSite: "lax",
      // 前端要用它决定弹不弹窗（/api/invite/who 也按 code 查），所以不能 httpOnly；
      // 里面只有一个公开的邀请码，没有敏感信息。
      httpOnly: false,
      secure: process.env.NODE_ENV === "production",
    })
  }

  return res
}
