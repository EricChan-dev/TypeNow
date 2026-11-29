import { NextRequest, NextResponse } from "next/server"
import { generateOAuthUrl, isWeChatOAConfigured } from "@/lib/wechat"
import { wechatRedirectUri } from "@/lib/request-origin"

export async function GET(request: NextRequest) {
  if (!isWeChatOAConfigured()) {
    return NextResponse.json({ devMode: true })
  }

  // 绑定回调同样跟着当前页面域名走；解析失败才回落到 env / SITE_URL。
  // 以前把它当唯一来源，结果「在哪个域名上绑定，就回哪个域名」做不到。
  const redirectUri = wechatRedirectUri(request)

  // 绑定必须走公众号 OAuth：该 openid 才能与 WECHAT_PAY_APP_ID（生产同为公众号 AppID）用于 JSAPI。
  const { url, state } = generateOAuthUrl(redirectUri, { forBind: true, flow: "oa" })

  const response = NextResponse.json({ url })

  response.cookies.set("wechat_bind_state", state, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 600,
    path: "/",
  })

  response.cookies.set("wechat_bind_intent", "1", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 600,
    path: "/",
  })

  return response
}
