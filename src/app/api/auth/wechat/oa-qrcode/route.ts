import crypto from "crypto"
import { NextRequest, NextResponse } from "next/server"
import { bindScenePoller, createOAQrCode, isWeChatOAConfigured, WechatApiError } from "@/lib/wechat"
import { OA_QR_EXPIRE_SECONDS } from "@/lib/oa-qr"
import { checkRateLimit, getClientIP } from "@/lib/rate-limit"

/** 轮询凭据的 cookie 名（与 scene 分离，见下方说明）。 */
export const POLLER_COOKIE = "wechat_oa_poller"

/**
 * 把邀请码编进二维码 scene。
 *
 * scene_str 上限 64 字符，并且它同时充当「扫码登录」的一次性令牌，随机部分必须
 * 保持足够长。这里用 24 字节（48 hex）+ "_" + 邀请码（5 位数字）≤ 54 字符。
 *
 * 背景：此前 scene 是纯随机 32 字节，而 oa/event 又拿这个随机串去 users.invite_code
 * 里找邀请人 —— 永远查不到，公众号渠道注册的新用户完全没有归属，邀请人拿不到
 * 任何奖励与佣金。
 */
function buildScene(refCode: string): string {
  const randomPart = crypto.randomBytes(24).toString("hex")
  return refCode ? `${randomPart}_${refCode}` : randomPart
}

/**
 * 同源校验：Origin 存在且不同源才拦。
 *
 * 不强制要求 Origin —— 部分微信内置浏览器与原生 webview 在 GET 上不带该头，
 * 强制要求会把正常登录挡死。这里挡的是「别的站点用 <img>/fetch 批量触发本接口」，
 * 那种请求一定带 Origin。
 */
function isCrossOrigin(request: NextRequest): boolean {
  const origin = request.headers.get("origin")
  if (!origin) return false
  const host = request.headers.get("host")
  if (!host) return false
  try {
    return new URL(origin).host !== host
  } catch {
    return true
  }
}

export async function GET(request: NextRequest) {
  // 每次调用都会打一次微信 `qrcode/create`，匿名可打。没有限流时，一个脚本
  // 就能把公众号的日配额耗尽 —— 结果是正常用户生成不出二维码、登录不了。
  // 10 次/分钟足够覆盖「刷新二维码 / 换网络重试」，远低于打满配额所需的频率。
  const limit = checkRateLimit("oa-qrcode-ip", getClientIP(request), 10, 60_000)
  if (!limit.allowed) {
    return NextResponse.json(
      { error: "获取二维码过于频繁，请稍后重试" },
      { status: 429, headers: { "Retry-After": String(limit.retryAfter ?? 60) } },
    )
  }
  if (isCrossOrigin(request)) {
    return NextResponse.json({ error: "非法来源" }, { status: 403 })
  }

  // 邀请码来源与手机号注册一致：/ref/[code] 页面落下的 ref_code cookie。
  const rawRef = (request.cookies.get("ref_code")?.value ?? "").trim().toUpperCase()
  const refCode = /^[A-Z0-9]{4,12}$/.test(rawRef) ? rawRef : ""

  /**
   * 下发给浏览器的 pollerToken 与 scene 绑定。
   *
   * 它**不进二维码、不进响应体**，只写 HttpOnly cookie —— 这样「别人把我的码
   * 发给你扫」这一招就失效了：攻击者拿到了 scene 也没有这个 cookie，
   * oa-check 会拒绝。详见 lib/wechat.ts 的 pollerStore 注释。
   */
  const pollerToken = crypto.randomBytes(32).toString("hex")

  // Dev mode: return a mock QR code
  if (!isWeChatOAConfigured()) {
    const devScene = buildScene(refCode)
    bindScenePoller(devScene, pollerToken)
    // 开发态仍回显 scene：前端要用它拼 `?dev_scene=` 走「模拟扫码」按钮，
    // 否则本地没法在没有真公众号的情况下测完整链路。
    const response = NextResponse.json({
      devMode: true,
      scene: devScene,
      qrImageUrl: null,
      expiresIn: OA_QR_EXPIRE_SECONDS,
    })
    const base = {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax" as const,
      maxAge: 600,
      path: "/",
    }
    response.cookies.set("wechat_oa_scene", devScene, base)
    response.cookies.set(POLLER_COOKIE, pollerToken, base)
    return response
  }

  const scene = buildScene(refCode)
  bindScenePoller(scene, pollerToken)

  try {
    const qr = await createOAQrCode(scene, OA_QR_EXPIRE_SECONDS)
    // **不**把 scene 放进响应体：那是换取会话的秘密之一，回显等于把二维码
    // 内容抄给任何能调本接口的人（改造前就是明文返回的）。前端生产路径只用
    // qrImageUrl，不需要它。
    const response = NextResponse.json({
      qrImageUrl: qr.qrImageUrl,
      expiresIn: qr.expireSeconds,
    })

    const base = {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax" as const,
      maxAge: 600,
      path: "/",
    }
    response.cookies.set("wechat_oa_scene", scene, base)
    response.cookies.set(POLLER_COOKIE, pollerToken, base)

    return response
  } catch (err) {
    // 不要把内部的 err.message 直接回给客户端：微信接口的错误信息里可能带着
    // appid、access_token 片段或内部 URL。日志留全量，响应给通用文案。
    console.error("[wechat/oa-qrcode] 创建二维码失败:", err)

    // 少数错误是**运维配置问题、有明确修复动作**，给通用文案会让排障人无从下手。
    // 目前只区分 40164（出口 IP 不在公众号白名单）——它回一句「获取二维码失败」
    // 完全等于没说，而修法是确定的。其余一律保持通用文案，不泄漏内部细节。
    if (err instanceof WechatApiError && err.errcode === 40164) {
      return NextResponse.json(
        {
          error:
            "公众号二维码暂不可用：服务器出口 IP 不在公众平台白名单，请在公众号后台「设置与开发 → 基本配置 → IP 白名单」中添加后重试",
          code: "OA_IP_NOT_ALLOWED",
        },
        { status: 500 }
      )
    }

    return NextResponse.json({ error: "获取二维码失败，请稍后重试" }, { status: 500 })
  }
}
