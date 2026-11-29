/**
 * 请求实际来源域名（微信 OAuth 回调用）。
 *
 * 背景：站点同时在 typenow.cn / miaoxueshe.cn 上提供服务，而 OAuth 的
 * `redirect_uri` 以前来自构建时内联的 `NEXT_PUBLIC_WECHAT_REDIRECT_URI`。
 * 一份产物只能钉一个域名：在另一个域名上点微信登录，用户会被送到构建时那个
 * 域名去，session cookie 也因此写错域（表现为「登录成功后又没登录」）。
 *
 * 现在改为「按这次请求的 Host 生成」，但**必须**先过白名单：
 * Host 头是客户端可控的，直接拿来拼 redirect_uri 等于开放重定向 ——
 * 微信侧也会以 10003 拒绝未登记域名，用户只会看到一个错误页。
 *
 * 白名单 = 本项目实际在微信后台登记过的域名 + `SITE_URL` / 旧回调 env 里的域名。
 * 新增域名时两处都要改：这里（或 env）与微信后台的「网页授权域名 / 授权回调域」。
 */

import { SITE_URL, siteUrl } from "./site"

const WECHAT_CALLBACK_PATH = "/api/auth/wechat/callback"

/** 已在微信后台登记过的域名（不含端口）。 */
const STATIC_ALLOWED_HOSTS = [
  "typenow.cn",
  "www.typenow.cn",
  "miaoxueshe.cn",
  "www.miaoxueshe.cn",
  "localhost",
  "127.0.0.1",
] as const

function hostnameOf(url: string | undefined): string | null {
  if (!url) return null
  try {
    return new URL(url).hostname.toLowerCase() || null
  } catch {
    return null
  }
}

const ALLOWED_HOSTS = new Set<string>(STATIC_ALLOWED_HOSTS)
for (const url of [SITE_URL, process.env.NEXT_PUBLIC_WECHAT_REDIRECT_URI]) {
  const hostname = hostnameOf(url)
  if (hostname) ALLOWED_HOSTS.add(hostname)
}

/** `x-forwarded-*` 可能是逗号分隔的链，取最靠近客户端的第一跳。 */
function firstHeaderValue(value: string | null): string | null {
  if (!value) return null
  const first = value.split(",")[0]?.trim().toLowerCase()
  return first || null
}

/** 只接受 `host[:port]`；带协议、路径、userinfo、IPv6 字面量的一律不认。 */
function splitHost(host: string): { hostname: string; port: string | null } | null {
  if (host.includes("/") || host.includes("\\") || host.includes("@") || host.startsWith("[")) {
    return null
  }
  const colon = host.lastIndexOf(":")
  if (colon === -1) return { hostname: host, port: null }
  const hostname = host.slice(0, colon)
  const port = host.slice(colon + 1)
  if (!hostname || !/^\d{1,5}$/.test(port)) return null
  return { hostname, port }
}

/**
 * 可信来源 origin（`https://miaoxueshe.cn`），不可信/缺失时返回 null。
 *
 * 线上域名一律丢掉端口：微信后台登记的是域名，`redirect_uri` 带 `:443`
 * 会被判成另一个地址。localhost / 127.0.0.1 保留端口，方便本地 dev。
 */
export function trustedRequestOrigin(request: Request): string | null {
  const rawHost = firstHeaderValue(request.headers.get("x-forwarded-host")) ??
    firstHeaderValue(request.headers.get("host"))
  if (!rawHost) return null

  const parsed = splitHost(rawHost)
  if (!parsed) return null
  const { hostname, port } = parsed
  if (!ALLOWED_HOSTS.has(hostname)) return null

  const isLocal = hostname === "localhost" || hostname === "127.0.0.1"
  const forwardedProto = firstHeaderValue(request.headers.get("x-forwarded-proto"))
  const proto =
    forwardedProto === "http" || forwardedProto === "https"
      ? forwardedProto
      : isLocal
        ? "http"
        : "https"

  const hostForUrl = isLocal && port ? `${hostname}:${port}` : hostname
  return `${proto}://${hostForUrl}`
}

/** 用于页面跳转的 origin：解析不出来就回 canonical 域名，绝不跳到一个空 origin。 */
export function requestOriginOrSite(request: Request): string {
  return trustedRequestOrigin(request) ?? SITE_URL
}

/**
 * 本次请求应使用的微信回调地址。
 *
 * 解析成功 → `当前域/api/auth/wechat/callback`；
 * 解析失败（无 Host / 未登记域名）→ 旧 env 或 `SITE_URL`，保持改造前的兜底行为。
 */
export function wechatRedirectUri(request: Request): string {
  const origin = trustedRequestOrigin(request)
  if (origin) return `${origin}${WECHAT_CALLBACK_PATH}`
  return process.env.NEXT_PUBLIC_WECHAT_REDIRECT_URI || siteUrl(WECHAT_CALLBACK_PATH)
}
