import { NextResponse } from "next/server"
import { generateOAuthUrl, isWeChatOAConfigured } from "@/lib/wechat"

export async function GET() {
  if (!isWeChatOAConfigured()) {
    return NextResponse.json({ devMode: true })
  }

  const redirectUri = process.env.NEXT_PUBLIC_WECHAT_REDIRECT_URI
  if (!redirectUri) {
    return NextResponse.json(
      { error: "微信回调地址未配置" },
      { status: 500 }
    )
  }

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
