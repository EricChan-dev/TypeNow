import { NextResponse } from "next/server"
import { generateOAuthUrl, isWeChatOAConfigured } from "@/lib/wechat"
import { siteUrl } from "@/lib/site"

export async function GET() {
  if (!isWeChatOAConfigured()) {
    return NextResponse.json({ devMode: true })
  }

  // 生产一直没有配 NEXT_PUBLIC_WECHAT_REDIRECT_URI（它原本只服务开放平台扫码），
  // 这里再拿它当唯一来源，绑定入口就永远是 500。回落到本站回调地址。
  const redirectUri = process.env.NEXT_PUBLIC_WECHAT_REDIRECT_URI || siteUrl("/api/auth/wechat/callback")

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
