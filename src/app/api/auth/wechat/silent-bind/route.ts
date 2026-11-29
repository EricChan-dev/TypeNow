import { NextResponse, type NextRequest } from "next/server"
import { generateOAuthUrl, isWeChatOAConfigured } from "@/lib/wechat"
import { getSession } from "@/lib/auth/session"
import { requestOriginOrSite, wechatRedirectUri } from "@/lib/request-origin"

/**
 * 静默授权：给「已经登录、但没有可用于 JSAPI 支付的 openid」的人补一次 openid。
 *
 * 为什么需要这条路由：
 *   微信内置浏览器里用**验证码**登录的人，库里没有 openid，
 *   `create-order` 的 JSAPI 闸门（payMode === "jsapi" && openid.appid === 支付 appid）
 *   不成立，只能退回 Native 扫码 —— 而微信内根本扫不了自己屏幕上的码。
 *   结果是「微信里能登录、不能付钱」。
 *
 * 与 /api/auth/bind/wechat/url 的区别（那个是设置页的手动绑定）：
 *   · 用 `snsapi_base`，不弹授权页、用户无感知，只换 openid（不需要昵称头像）；
 *   · 服务端 302 直跳，因为它要在收银台加载途中就把人送走再送回来；
 *   · 带回 `next`，绑完落回收银台继续下单，而不是丢去设置页。
 */
export const dynamic = "force-dynamic"

/** 只允许站内相对路径：这条路由带 302，放过绝对地址就是一个开放跳转 */
function safeNext(raw: string | null): string {
  if (!raw) return "/home"
  if (!raw.startsWith("/") || raw.startsWith("//")) return "/home"
  if (raw.length > 300) return "/home"
  return raw
}

const COOKIE_OPTS = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  maxAge: 600,
  path: "/",
}

export async function GET(request: NextRequest) {
  const next = safeNext(request.nextUrl.searchParams.get("next"))

  // 静默授权只在公众号授权域名下有效；未配置时直接把用户送回原页面，
  // 宁可少一条支付路径，也不要把人丢到一个打不开的微信授权页。
  if (!isWeChatOAConfigured()) {
    return NextResponse.redirect(new URL(next, requestOriginOrSite(request)))
  }

  // 必须已登录：静默授权的用途是「把 openid 绑到这个账号上」，
  // 没有账号就没有可绑的对象（未登录的人走 /api/auth/wechat/url 的正常登录流程）。
  const session = await getSession()
  if (!session) {
    return NextResponse.redirect(new URL(`/login?next=${encodeURIComponent(next)}`, requestOriginOrSite(request)))
  }

  // 回调域跟着当前页面域名走（白名单校验见 lib/request-origin.ts），
  // 这样 miaoxueshe.cn 上的收银台补 openid 不会把人送去 typenow.cn。
  const redirectUri = wechatRedirectUri(request)
  const { url, state } = generateOAuthUrl(redirectUri, {
    forBind: true,
    flow: "oa",
    scope: "snsapi_base",
  })

  const response = NextResponse.redirect(url)
  response.cookies.set("wechat_bind_state", state, COOKIE_OPTS)
  response.cookies.set("wechat_bind_intent", "1", COOKIE_OPTS)
  // 标记这次绑定是静默的：回调里据此**不覆盖**昵称头像（snsapi_base 拿不到 profile）
  response.cookies.set("wechat_bind_silent", "1", COOKIE_OPTS)
  response.cookies.set("wechat_bind_next", next, COOKIE_OPTS)
  return response
}
