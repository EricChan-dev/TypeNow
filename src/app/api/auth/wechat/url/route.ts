import { NextRequest, NextResponse } from "next/server"
import { generateOAuthUrl, isWeChatConfigured, isWeChatOAConfigured, type WechatFlowType } from "@/lib/wechat"
import { wechatRedirectUri } from "@/lib/request-origin"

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
   * 回调地址跟着**本次请求的域名**走：typenow.cn / miaoxueshe.cn 共用一份产物，
   * 不能再由构建时内联的 env 钉死（否则 B 域登录会跳到 A 域，cookie 也写错域）。
   *
   * 只认白名单内的 Host，未登记的域名回落到 `SITE_URL` —— 见 lib/request-origin.ts。
   * 微信后台需要为每个域名分别登记「网页授权域名 / 授权回调域」。
   */
  const redirectUri = wechatRedirectUri(request)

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
