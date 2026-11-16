import { NextRequest, NextResponse } from "next/server"
import { generateOAuthUrl, isWeChatConfigured, isWeChatOAConfigured, type WechatFlowType } from "@/lib/wechat"
import { siteUrl } from "@/lib/site"

export async function GET(request: NextRequest) {
  const flowParam = request.nextUrl.searchParams.get("flow")
  const flow: WechatFlowType = flowParam === "oa" ? "oa" : "open"

  /**
   * 两条 flow 的配置依赖**不同**，必须分开判定。
   *
   * 公众号网页授权（flow=oa）只需要 `WECHAT_OA_APP_ID/SECRET`，用来在微信内置
   * 浏览器里一跳即回，不碰扫码；开放平台扫码（flow=open）才需要 `WECHAT_APP_ID`
   * + `WECHAT_APP_SECRET`。
   *
   * 此前这里一进门就 `isWeChatConfigured()` —— 而线上 `WECHAT_APP_ID` 是空的
   * （开放平台应用还没建），于是微信内点「微信登录」拿到 `{devMode:true}`、前端
   * 没有 url 可用，只能报错留在二维码面板上。用户反馈的「手机端在微信里还是要
   * 扫码」就是这个：不是设计如此，是闸门卡在了错的那条 flow 上。
   */
  if (flow === "oa") {
    if (!isWeChatOAConfigured()) {
      return NextResponse.json({ error: "服务号未配置" }, { status: 400 })
    }
  } else if (!isWeChatConfigured()) {
    return NextResponse.json({ devMode: true })
  }

  /**
   * 回调地址：优先显式配置，缺省按站点域名兜底。
   *
   * `NEXT_PUBLIC_*` 是构建时内联，线上这套 env 里根本没有这一行，硬要求它会让
   * 整条 OAuth 直接 500。兜底值由 `SITE_URL` 拼出，与 sitemap/页脚同一个真源。
   * 注意公众号后台的「网页授权域名」只登记主域名（miaoxueshe.cn），这里不要带端口。
   */
  const redirectUri =
    process.env.NEXT_PUBLIC_WECHAT_REDIRECT_URI || siteUrl("/api/auth/wechat/callback")

  const { url, state } = generateOAuthUrl(redirectUri, { flow })

  const response = NextResponse.json({ url })

  response.cookies.set("wechat_oauth_state", state, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 600,
    path: "/",
  })

  return response
}
