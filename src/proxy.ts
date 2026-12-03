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

/**
 * 受信来源集合。
 *
 * 必须把「本站 origin」和「SITE_URL」都算上，且回落到 NEXT_PUBLIC_SITE_URL ——
 * 全站其他地方（oa-notify / ref 跳转 / payout）用的就是 `SITE_URL ?? NEXT_PUBLIC_SITE_URL`，
 * 只有这里认 `SITE_URL` 一个，配了公开域名没配 SITE_URL 时校验口径就和别处漂移了。
 */
function trustedOrigins(request: NextRequest): string[] {
  const list = new Set<string>([request.nextUrl.origin])
  const configured = (process.env.SITE_URL ?? process.env.NEXT_PUBLIC_SITE_URL)?.replace(/\/$/, "")
  if (configured) list.add(configured)
  return [...list]
}

function isLoopbackOrLan(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/g, "")
  if (host === "localhost" || host === "0.0.0.0" || host === "::1") return true
  if (/^127\./.test(host)) return true
  if (/^10\./.test(host)) return true
  if (/^192\.168\./.test(host)) return true
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(host)) return true
  return false
}

/**
 * 判断 Origin 是否可信。
 *
 * 开发态的坑：`next dev` 下 `request.nextUrl.origin` 恒为 `http://localhost:<port>`，
 * 而开发者常从 `http://127.0.0.1:<port>`（或局域网 IP）打开页面 —— 两者 host 不同，
 * 于是收银台下单（POST /api/payment/create-order）被当成 CSRF 打回纯文本
 * "Invalid origin"，前端 `res.json()` 抛 `Unexpected token 'I', "Invalid origin" is not valid JSON`。
 * 所以非生产环境额外放行「本机/内网 + 同端口」；生产仍只认上面那组配置来源。
 */
function isTrustedOrigin(origin: string, request: NextRequest): boolean {
  if (trustedOrigins(request).includes(origin)) return true
  if (process.env.NODE_ENV === "production") return false
  try {
    const from = new URL(origin)
    const self = new URL(request.nextUrl.origin)
    return isLoopbackOrLan(from.hostname) && from.port === self.port
  } catch {
    return false
  }
}

function isTrustedReferer(referer: string, request: NextRequest): boolean {
  const trusted = trustedOrigins(request)
  if (trusted.some((o) => referer.startsWith(o))) return true
  if (process.env.NODE_ENV === "production") return false
  try {
    const url = new URL(referer)
    const self = new URL(request.nextUrl.origin)
    return isLoopbackOrLan(url.hostname) && url.port === self.port
  } catch {
    return false
  }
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
  const CRITICAL_MUTATIONS = [
    "/api/payment/",
    "/api/partner/withdraw",
    "/api/subscription/cancel",
    "/api/admin/",
  ]
  const isCriticalMutation = CRITICAL_MUTATIONS.some((p) => pathname.startsWith(p))
  if (isCriticalMutation && !["GET", "HEAD"].includes(request.method)) {
    if (!isWechatCallback(pathname)) {
      const origin = request.headers.get("origin")
      const referer = request.headers.get("referer")
      if (origin && !isTrustedOrigin(origin, request)) {
        return new NextResponse("Invalid origin", { status: 403 })
      }
      if (!origin && referer && !isTrustedReferer(referer, request)) {
        return new NextResponse("Invalid referer", { status: 403 })
      }
    }
  }

  /**
   * AI 口语对练（/ai-talk）先留设计、不上线（2026-11 用户决定）。
   *
   * 2026-11 起口语对练已经进站内（/home/ai-talk，跟着侧边栏走），页面本身
   * 由 /home 的登录态守着，所以这里只留一道接口闸：
   *   · 页面 /home/ai-talk 不再拦；
   *   · 接口 /api/ai-talk/* 仍然要求 `AI_TALK_PREVIEW=1`（生产配在
   *     /home/admin/TypeNow/.env.production，PM2 由 admin 用户托管），
   *     因为它没有自己的登录校验 —— 闸在这里是不让人白烧模型额度；
   *   · 这个值**不是**构建期内联：服务端产物里留下的是运行时 `process.env`
   *     读取，所以要动的是服务器环境 + 重启进程，而不是重新 build
   *     （2026-11-23 实测：只重新 build 而运行时 env 没有，接口照旧 404）。
   *
   * 为什么闸在 proxy 而不是各页自己判：一共 7 个页面 + 2 个接口，
   * 逐个写迟早漏一个；接口漏了更糟 —— 那是不登录也能烧模型额度的口子。
   */
  const isAiTalkApi = pathname.startsWith("/api/ai-talk/")
  if (isAiTalkApi && process.env.NODE_ENV === "production" && process.env.AI_TALK_PREVIEW !== "1") {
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
      loginUrl.searchParams.set("redirect", pathname + request.nextUrl.search)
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
