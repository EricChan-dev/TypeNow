import { type NextRequest, NextResponse } from "next/server"
import { db } from "@/lib/db"
import { sessions, users } from "@/lib/db/schema"
import { and, eq, gt } from "drizzle-orm"
import { isAdminUser } from "@/lib/admin-identity"
import { redactQuery } from "@/lib/log-redact"

async function getSessionUser(request: NextRequest) {
  if (!db) return null
  const sessionId = request.cookies.get("typenow_session")?.value
  if (!sessionId) return null

  const [row] = await db
    .select({ userId: sessions.userId, role: users.role, phone: users.phone })
    .from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .where(and(eq(sessions.id, sessionId), gt(sessions.expiresAt, new Date())))
    .limit(1)

  return row ?? null
}

function isWechatCallback(pathname: string): boolean {
  return pathname.startsWith("/api/auth/wechat/callback") ||
    pathname.startsWith("/api/wechat/oa/event") ||
    pathname.startsWith("/api/payment/notify")
}

// 管理员判定收敛到 lib/admin-identity：这里曾经自己写了一份 role/phone 判定，
// 而前端 authProvider 是第三份（只认 role），漂移会导致"合法的手机号管理员进不去后台"
function isAdmin(user: { role: string | null; phone: string | null } | null) {
  return isAdminUser(user)
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl

  // Log API requests
  if (pathname.startsWith("/api/")) {
    // 脱敏后再打印：/api/auth/wechat/callback?code=… 里的 code 是 OAuth 授权码，
    // state 是 CSRF 令牌 —— 凭据不该落进日志（见 lib/log-redact）
    console.log(`[API] → ${request.method} ${pathname}${redactQuery(request.nextUrl.search)}`)
  }

  // CSRF defense-in-depth: check Origin/Referer on critical mutation endpoints.
  // Skip server-to-server endpoints (WeChat callbacks, payment notify).
  const CRITICAL_MUTATIONS = ["/api/payment/", "/api/partner/withdraw", "/api/subscription/cancel"]
  const isCriticalMutation = CRITICAL_MUTATIONS.some((p) => pathname.startsWith(p))
  if (isCriticalMutation && !["GET", "HEAD"].includes(request.method)) {
    if (!isWechatCallback(pathname)) {
      const siteOrigin = process.env.SITE_URL?.replace(/\/$/, "") ?? request.nextUrl.origin
      const origin = request.headers.get("origin")
      const referer = request.headers.get("referer")
      if (origin && origin !== siteOrigin) {
        return new NextResponse("Invalid origin", { status: 403 })
      }
      if (!origin && referer && !referer.startsWith(siteOrigin)) {
        return new NextResponse("Invalid referer", { status: 403 })
      }
    }
  }

  /**
   * AI 口语对练（/ai-talk）先留设计、不上线（2026-11 用户决定）。
   *
   * 代码与六套方案全部保留在仓库里，只是把公网入口关掉：
   *   · 页面 /ai-talk、/ai-talk/* 与接口 /api/ai-talk/* 在生产上直接 404；
   *   · 本地 `npm run dev` 不受影响，选型、演示照常；
   *   · 以后要在生产上预览，在服务器 .env.local 里加 `AI_TALK_PREVIEW=1`
   *     再部署一次即可（这个值在构建时被内联，改完必须重新 build）。
   *
   * 为什么闸在 proxy 而不是各页自己判：一共 7 个页面 + 2 个接口，
   * 逐个写迟早漏一个；接口漏了更糟 —— 那是不登录也能烧模型额度的口子。
   */
  const isAiTalk =
    pathname === "/ai-talk" ||
    pathname.startsWith("/ai-talk/") ||
    pathname.startsWith("/api/ai-talk/")
  if (isAiTalk && process.env.NODE_ENV === "production" && process.env.AI_TALK_PREVIEW !== "1") {
    return new NextResponse("Not Found", { status: 404 })
  }

  // Dev mode: allow all
  if (process.env.NODE_ENV === "development") return NextResponse.next()

  const protectedPaths = ["/home", "/practice", "/profile", "/strengthen", "/share"]
  const isProtected = protectedPaths.some((p) => pathname.startsWith(p))
  const isAdminRoute = pathname.startsWith("/admin") && pathname !== "/admin/login"

  if (!isProtected && !isAdminRoute) return NextResponse.next()

  const sessionUser = await getSessionUser(request)

  if (isProtected && !sessionUser) {
    return NextResponse.redirect(new URL("/login", request.url))
  }

  /**
   * 手机号硬闸（2026-11 用户决定）。
   *
   * 为什么闸在这里而不是只闸在 /home/layout：layout 只覆盖 /home/*，而 entrance
   * 还有 /practice、/profile、/strengthen、/share 这些兄弟路径 —— 它们不在
   * home 的 layout 下面，只拦 layout 等于留了四道侧门。
   *
   * 为什么闸在 proxy 而不是各页自己判：proxy 已经在这次请求里查过 users（`phone`
   * 那列本来就在 select 里），再判一次不产生额外查询；而每个页面各写一遍
   * `needsPhoneBinding` 迟早会漏一个。
   *
   * 只拦**页面**、不拦 API：练习数据的上报接口在绑定前本来就不会被调用（页面进
   * 不去），而且接口层拦会在 e2e 与既有单测里造出一批和本次改动无关的失败。
   * 页面进不去，数据写不进来 —— 闸要的是这个效果。
   */
  if (isProtected && sessionUser && !(sessionUser.phone ?? "").trim()) {
    const bindUrl = new URL("/bind-phone", request.url)
    // 带上本来要去的地方（含 query）：绑完直接落回去，不必再点一次。
    bindUrl.searchParams.set("next", pathname + request.nextUrl.search)
    return NextResponse.redirect(bindUrl)
  }

  if (isAdminRoute) {
    // 带上回跳目标：登录后能直接回到用户本来想去的页面。
    // 不带的话（原先就是）从 /admin/analytics 被踢去登录，登完只能落在主页，
    // 用户得自己再点一次后台。
    if (!sessionUser) {
      const loginUrl = new URL("/login", request.url)
      loginUrl.searchParams.set("redirect", pathname)
      return NextResponse.redirect(loginUrl)
    }
    // 已登录但不是管理员：留在 /admin/login 并说明原因，而不是静默丢回首页
    // （原先重定向到 "/"，用户只看到"点后台就跳回首页"，完全看不出问题在哪）。
    if (!isAdmin(sessionUser)) {
      return NextResponse.redirect(new URL("/admin/login", request.url))
    }
  }

  return NextResponse.next()
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
}
