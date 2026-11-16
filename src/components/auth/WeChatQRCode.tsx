"use client"

import { useEffect, useState, useCallback, useRef } from "react"
import { RefreshCw, Loader2, Smartphone, CheckCircle2 } from "lucide-react"
import { isWechatBrowser, isMobile } from "@/lib/device"
import { track } from "@/lib/analytics"

interface Props {
  /** 微信扫码成功后，在真正跳转前完成协议确认。 */
  onLoginSuccess?: (nextPath: string) => Promise<boolean>
  /**
   * 该二维码面板当前是否可见。
   *
   * 登录页把两个 tab 面板都常驻在 DOM 里（用 `hidden` 切换，为了保持
   * `.content.on` 的参考版式），但**取码请求不应该在电话 tab 上就发出去** ——
   * 那会白白消耗公众号二维码配额，还会把「获取二维码失败」直接甩到刚进页面
   * 的用户眼前。所以由父组件把激活状态传进来，只有轮到微信 tab 才真正取码。
   *
   * 它同时是**自动 OAuth 的总开关**：微信内置浏览器里，面板一激活就把人整页
   * 跳去公众号授权（见下方 effect）。没绑手机号的账号在轮询里收到 needsBind
   * 后，本组件自己把整页跳去 /bind-phone —— 那是 2026-11 的服务端硬闸
   * （第一屏写「微信登录成功」，绑完回原本要去的 /home 地址）。这里曾经是
   * `onNeedsBind?: (nextPath: string) => void`，由父组件就地弹可跳过的弹窗
   * （2026-10-26 软引导，拦不住人），硬闸改造后回调删除，绑定只剩
   * /bind-phone 一个入口。
   */
  active?: boolean
}

export function WeChatQRCode({ active = true, onLoginSuccess }: Props) {
  const [qrImageUrl, setQrImageUrl] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  /**
   * 错误码（如 OA_IP_NOT_ALLOWED）。用于区分「有明确修复动作的配置问题」和
   * 「纯临时故障」——后者给一句提示 + 重试就够了，前者还要告诉用户怎么修。
   */
  const [errorCode, setErrorCode] = useState<string | null>(null)
  const [devMode, setDevMode] = useState(false)
  const [devScene, setDevScene] = useState<string | null>(null)
  const [redirecting, setRedirecting] = useState(false)
  const [showMobileHint, setShowMobileHint] = useState(false)
  const [loggedIn, setLoggedIn] = useState(false)
  const [expiresIn, setExpiresIn] = useState(0)
  const [expired, setExpired] = useState(false)

  const pollingRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const mountedRef = useRef(true)

  /**
   * 过期只在**每张码**上打一次点。
   *
   * 两个触发源会同时命中同一张码：前端计时器（expiresIn + 2）到点，以及轮询里
   * 服务端回 no_scene。若不按码去重，同一张过期码会写两条 qr_expired，把
   * "扫码转化率"的分母和分子一起夸大。每次 fetchQrCode 重置。
   */
  const expiredTrackedRef = useRef(false)

  const trackExpired = useCallback((reason: "expired" | "no_scene") => {
    if (expiredTrackedRef.current) return
    expiredTrackedRef.current = true
    track("qr_expired", { reason })
  }, [])

  const stopPolling = useCallback(() => {
    if (pollingRef.current) {
      clearInterval(pollingRef.current)
      pollingRef.current = null
    }
  }, [])

  const startPolling = useCallback((devSceneOverride?: string) => {
    stopPolling()
    mountedRef.current = true

    pollingRef.current = setInterval(async () => {
      if (!mountedRef.current) {
        stopPolling()
        return
      }

      try {
        const params = devSceneOverride
          ? `?dev_scene=${encodeURIComponent(devSceneOverride)}`
          : ""
        const res = await fetch(`/api/auth/wechat/oa-check${params}`)
        const data = await res.json()

        if (data.success) {
          stopPolling()
          const nextPath =
            "/home?login_success=wechat" + (data.isNewUser ? "&new_user=1" : "")
          // 微信身份已确认，但协议同意仍须由用户明确确认。
          const target = data.needsBind
            ? `/bind-phone?next=${encodeURIComponent(nextPath)}`
            : nextPath
          if (onLoginSuccess && !(await onLoginSuccess(target))) return
          setLoggedIn(true)
          // 本来要去的地址。带着它跳：绑完手机号后仍能落到 /home 并看到
          // 「微信登录成功」与新人引导（参数由 oa-check 决定，别在这里重造）。
          const next =
            "/home?login_success=wechat" + (data.isNewUser ? "&new_user=1" : "")
          if (data.needsBind) {
            /**
             * 微信账号没绑手机号：**直接去 /bind-phone**（2026-11 硬闸）。
             *
             * 这里曾经是 `onNeedsBindRef.current?.(next)` —— 由父组件在那个页面上
             * 就地弹出可跳过的绑定弹窗（2026-10-26 的软引导）。软引导拦不住人，
             * 现在改成硬闸：整页跳过去，`next` 原样带走，绑完直接落回 /home。
             *
             * 不再走父组件的回调：绑定只有一个入口（/bind-phone），
             * 多留一条"在本页弹窗"的路，两边的判定迟早会不一致。
             */
            window.location.href = `/bind-phone?next=${encodeURIComponent(next)}`
            return
          }
          setTimeout(() => {
            window.location.href = next
          }, 800)
        } else if (data.error === "no_scene") {
          stopPolling()
          // Scene cookie missing — show error instead of auto-refresh
          setError("二维码已过期，请刷新重试")
          setExpired(true)
          // no_scene 与计时器到点不同：服务端都不认识这张码了。单独记为
          // reason=no_scene，故障排查时这一半才是有嫌疑的部分。
          trackExpired("no_scene")
        }
      } catch {
        // Network error — try again next interval
      }
    }, 2000)
    // startPolling 只依赖 stopPolling（useCallback 稳定引用）：轮询节拍不能被
    // 父组件的重渲染打断。这个 effect 里已经不再引用父组件传来的回调
    // （绑定跳转已改为本组件自己整页跳 /bind-phone），所以依赖是完整的。
  }, [stopPolling, onLoginSuccess])

  const fetchQrCode = useCallback(async () => {
    stopPolling()
    setLoading(true)
    setError(null)
    setErrorCode(null)
    setExpired(false)
    try {
      const res = await fetch("/api/auth/wechat/oa-qrcode")
      const data = await res.json()

      if (!res.ok) {
        setError(data.error || "获取二维码失败")
        setErrorCode(typeof data.code === "string" ? data.code : null)
        return
      }

      if (data.devMode) {
        setDevMode(true)
        setDevScene(data.scene)
        startPolling(data.scene)
        return
      }

      setDevMode(false)
      setDevScene(null)
      setQrImageUrl(data.qrImageUrl)
      setExpiresIn(data.expiresIn || 30)
      // 每拿到一张新码就重置过期去重标记，并上报一次展示 —— qr_shown 是
      // 扫码链路的底数（不是页面浏览）：与 qr_scan_received 比就是"码有没有被扫"。
      expiredTrackedRef.current = false
      track("qr_shown", { expiresIn: data.expiresIn || 30 })

      startPolling()
    } catch {
      setError("获取二维码失败，请重试")
    } finally {
      setLoading(false)
    }
  }, [stopPolling, startPolling])

  // When QR code expires, show mask instead of auto-refreshing
  useEffect(() => {
    if (expiresIn <= 0 || devMode || !qrImageUrl) return
    const refreshTimer = setTimeout(() => {
      if (mountedRef.current) {
        stopPolling()
        setExpired(true)
        trackExpired("expired")
      }
    }, (expiresIn + 2) * 1000)
    return () => clearTimeout(refreshTimer)
  }, [expiresIn, devMode, qrImageUrl, stopPolling, trackExpired])

  /**
   * 微信内置浏览器 + 手机：直接走公众号 OAuth（不用扫码）。
   *
   * ⚠️ 只在面板**激活**时才跳。此前这个 effect 依赖数组是空的、也不看 active，
   * 于是面板一挂载就跳 —— 登录页在绑定流程（/login?bind=1）里再挂一次面板，
   * 又跳一次授权，回调回来又落回登录页……表现就是用户反馈的「登录页一直在刷新」。
   * 现在：touchOnly 设备根本不挂载本组件（服务端按 UA 判定），绑定模式也不渲染，
   * 这里再补一道 active 守卫，三条路都不会在用户没选微信时把人踢去授权。
   */
  useEffect(() => {
    if (!active) return
    if (!isWechatBrowser() || !isMobile()) {
      if (isMobile()) setShowMobileHint(true)
      return
    }
    setRedirecting(true)
    fetch("/api/auth/wechat/url?flow=oa")
      .then((r) => r.json())
      .then((data) => {
        if (data.url) {
          window.location.href = data.url
        } else {
          setError(data.error || "微信授权跳转失败")
          setRedirecting(false)
        }
      })
      .catch(() => {
        setError("微信授权跳转失败，请重试")
        setRedirecting(false)
      })
  }, [active])

  // Fetch QR code when this panel becomes active.
  //
  // 注意这里是按 `active` 取码，不是无脑 mount 时取码：登录页的两个 tab 面板
  // 为了保持 `.content.on` 的参考版式是**常驻 DOM** 的，挂载即取码会让停在
  // 电话 tab 的用户也白发一次公众号二维码请求。
  //
  // 离开时停轮询、回来时**必须把轮询接回去**：二维码仍有效时不能重新取码
  // （重新取码会作废旧码，而用户可能刚扫完、还没在公众号里点关注），
  // 但轮询一停，扫码后的 oa-check 就没人问了 —— 用户扫完会一直卡在「等待」。
  useEffect(() => {
    if (!active) {
      stopPolling()
      return
    }
    // 开发模式：把模拟轮询接回去
    if (devMode && devScene) {
      startPolling(devScene)
      return
    }
    // 还没取到码 —— 正常取码（fetchQrCode 内部会启动轮询）
    if (!qrImageUrl) {
      fetchQrCode()
      return
    }
    // 已有二维码：只把轮询接回去。已过期的不接，等用户点「点击刷新」。
    if (!expired) startPolling()
    // fetchQrCode / startPolling / stopPolling 都是 useCallback 稳定引用，这里
    // 只想在「激活状态变化」时决策，不希望在拿到二维码后因 qrImageUrl 变化再触发。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active])

  // Cleanup
  useEffect(() => {
    return () => {
      mountedRef.current = false
      stopPolling()
    }
  }, [stopPolling])

  // WeChat browser redirecting state
  if (redirecting) {
    return (
      <div className="flex flex-col items-center gap-4">
        <div className="code-box" style={{ minHeight: 360 }}>
          <Loader2 className="h-10 w-10 text-[#2563eb] animate-spin" />
          <span className="text-[13px] text-[#64748B]">正在跳转微信授权...</span>
        </div>
      </div>
    )
  }

  // Logged in successfully
  if (loggedIn) {
    return (
      <div className="flex flex-col items-center gap-4">
        <div className="code-box" style={{ minHeight: 360 }}>
          <CheckCircle2 className="h-12 w-12 text-green-500" />
          <span className="text-[15px] font-medium text-[#0F172A]">登录成功</span>
          <span className="text-[13px] text-[#64748B]">正在跳转...</span>
        </div>
      </div>
    )
  }

  // Dev mode: show mock button
  if (devMode && devScene) {
    return (
      <div className="flex flex-col items-center gap-4">
        <div className="code-box" style={{ minHeight: 360 }}>
          <a
            href={`/api/auth/wechat/oa-check?dev_scene=${encodeURIComponent(devScene)}`}
            className="flex flex-col items-center gap-3 py-4 px-6 rounded-lg bg-[#2563eb] text-white hover:bg-[#1D4ED8] transition-colors"
          >
            <Smartphone className="h-10 w-10" />
            <span className="text-[13px] font-medium">开发模式登录</span>
            <span className="text-[11px] opacity-70">模拟公众号关注</span>
          </a>
        </div>
        <p className="text-[13px] text-[#64748B]">开发模式：点击按钮模拟关注公众号登录</p>
      </div>
    )
  }

  // Loading state
  if (loading) {
    return (
      <div className="flex flex-col items-center gap-4">
        <div className="code-box" style={{ minHeight: 360 }}>
          <Loader2 className="h-10 w-10 text-[#2563eb] animate-spin" />
        </div>
        <p className="text-[13px] text-[#64748B]">正在获取二维码...</p>
      </div>
    )
  }

  // Error state
  if (error && !qrImageUrl) {
    // OA_IP_NOT_ALLOWED 是**可自助修复**的配置问题（服务器出口 IP 未加入公众号
    // 白名单），文案比通用故障长得多，所以单独走一个左对齐、可换行的版式：
    // 通用故障居中一行就够，长文案挤在 .code-box 里会读不清。
    const isConfigError = errorCode === "OA_IP_NOT_ALLOWED"
    return (
      <div className="flex flex-col items-center gap-4">
        <div
          className={
            isConfigError
              ? "code-box !h-auto !items-start !gap-3 !px-5 !py-6 text-left"
              : "code-box"
          }
          style={isConfigError ? undefined : { minHeight: 360 }}
        >
          {isConfigError && (
            <span className="text-[14px] font-semibold text-[#0F172A]">
              二维码暂时无法生成
            </span>
          )}
          <span
            className={
              isConfigError
                ? "text-[13px] leading-[22px] text-[#64748B]"
                : "text-[13px] text-[#64748B]"
            }
          >
            {error}
          </span>
          <button
            type="button"
            onClick={fetchQrCode}
            className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[#2563eb] hover:opacity-80 transition-opacity"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            重试
          </button>
        </div>
        {isConfigError && (
          <p className="text-[13px] text-[#64748B]">
            着急登录？可先切换到「验证码登录」，或用短信验证码登录。
          </p>
        )}
      </div>
    )
  }

  // QR code ready — show with optional expired mask overlay
  return (
    <div className="flex flex-col items-center gap-4">
 {/* 二维码容器：外层的 .code-box 只提供 #f8fafc 圆角底板（那圈虚线框已按
      用户要求去掉，见 app/login/login.css）；卡片自身的实线描边在下面这层。 */}
      <div className="code-box">
        <div className="relative overflow-hidden rounded-lg border border-[#E2E8F0] bg-white">
          {qrImageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={qrImageUrl}
              alt="扫码关注公众号登录"
              width={300}
              height={400}
              className={`block ${expired ? "opacity-20" : ""}`}
            />
          ) : (
            <div className="w-[300px] h-[400px] bg-[#F8FAFC] animate-pulse" />
          )}

          {/* Expired overlay mask */}
          {expired && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/5">
              <span className="text-[14px] font-medium text-[#475569]">二维码已过期</span>
              <button
                type="button"
                onClick={fetchQrCode}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563eb] text-white text-[13px] font-medium px-4 py-2 hover:bg-[#1D4ED8] transition-colors"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                点击刷新
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Footer text.
          这两句话是**用户明确要求保留**的原文：
            「请使用微信扫码关注公众号登录」
            「关注公众号后自动登录，无需手动确认」
          它们解释的正是我们这套扫码的机制（扫码 → 关注公众号 → 自动登录），
          和"扫码即可登录"是两回事 —— 后者会让用户以为要在手机上确认一次。
          改版时不要顺手精简成「扫码登录即可」（m0xxxx 已提过一次）。
          第二行原来是 #94A3B8 / 12px，太淡；这里提到与第一行同色，一字不改。 */}
      <div className="flex items-center gap-2">
        <p className="text-[13px] text-[#64748B]">
          {expired ? "二维码已过期，请点击刷新" : "请使用微信扫码关注公众号登录"}
        </p>
        {!expired && (
          <button
            type="button"
            onClick={fetchQrCode}
            className="inline-flex items-center gap-1 text-[12px] text-[#2563eb] hover:opacity-80 transition-opacity"
            title="刷新二维码"
          >
            <RefreshCw className="h-3 w-3" />
          </button>
        )}
      </div>

      {!expired && (
        <p className="text-[13px] text-[#64748B]">关注公众号后自动登录，无需手动确认</p>
      )}
      {showMobileHint && (
        <p className="text-[12px] text-[#94A3B8]">
          推荐在微信中打开此页面，可直接授权登录
        </p>
      )}
    </div>
  )
}
