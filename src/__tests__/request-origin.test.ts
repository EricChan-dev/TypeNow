import { describe, expect, it } from "vitest"

import {
  requestOriginOrSite,
  trustedRequestOrigin,
  wechatRedirectUri,
} from "@/lib/request-origin"

function makeRequest(headers: Record<string, string>): Request {
  return new Request("http://localhost/api/auth/wechat/url", { headers })
}

describe("trustedRequestOrigin", () => {
  it("白名单域名按请求生成 https origin", () => {
    expect(
      trustedRequestOrigin(
        makeRequest({ host: "miaoxueshe.cn", "x-forwarded-proto": "https" })
      )
    ).toBe("https://miaoxueshe.cn")
  })

  it("x-forwarded-host 优先于 host，并取第一跳", () => {
    expect(
      trustedRequestOrigin(
        makeRequest({
          host: "internal:3000",
          "x-forwarded-host": "typenow.cn, proxy.local",
          "x-forwarded-proto": "https",
        })
      )
    ).toBe("https://typenow.cn")
  })

  it("未登记域名返回 null（不能拿来拼 redirect_uri）", () => {
    expect(trustedRequestOrigin(makeRequest({ host: "evil.example.com" }))).toBeNull()
  })

  it("线上域名即使带端口也去掉（微信后台登记的是域名）", () => {
    expect(
      trustedRequestOrigin(makeRequest({ host: "miaoxueshe.cn:443" }))
    ).toBe("https://miaoxueshe.cn")
  })

  it("localhost 保留端口，缺省协议为 http", () => {
    expect(trustedRequestOrigin(makeRequest({ host: "localhost:3000" }))).toBe(
      "http://localhost:3000"
    )
  })

  it("带路径 / 协议的 Host 一律拒绝", () => {
    expect(
      trustedRequestOrigin(makeRequest({ host: "miaoxueshe.cn/evil" }))
    ).toBeNull()
    expect(
      trustedRequestOrigin(makeRequest({ host: "https://miaoxueshe.cn" }))
    ).toBeNull()
  })

  it("没有 Host 时返回 null", () => {
    expect(trustedRequestOrigin(makeRequest({}))).toBeNull()
  })

  it("解析失败时跳转回落 canonical 域名", () => {
    expect(requestOriginOrSite(makeRequest({ host: "evil.example.com" }))).toBe(
      "https://typenow.cn"
    )
  })

  it("回调地址使用本次请求的域名", () => {
    expect(
      wechatRedirectUri(makeRequest({ host: "typenow.cn", "x-forwarded-proto": "https" }))
    ).toBe("https://typenow.cn/api/auth/wechat/callback")
  })

  it("回调地址解析失败时仍以回调路径结尾", () => {
    expect(wechatRedirectUri(makeRequest({ host: "evil.example.com" }))).toMatch(
      /\/api\/auth\/wechat\/callback$/
    )
  })
})
