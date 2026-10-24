"use client"

import { useEffect, useState, useRef, useCallback } from "react"
import { createPortal } from "react-dom"
import { X, Clock, Sparkles } from "lucide-react"
import QRCode from "qrcode"
import { cn } from "@/lib/utils"
import { trackSubscribeSuccess } from "@/lib/analytics"
// 档位名与定价从唯一事实源取，不在组件里写死分支 ——
// 这里原本是 monthly / yearly / 合伙人 三分支，加季度档时必然漏改。
import { findPlan, type PlanKey } from "@/lib/pricing"

interface CheckoutModalProps {
  plan: PlanKey
  onClose: () => void
  onSuccess: (plan: string) => void
}

export function CheckoutModal({ plan, onClose, onSuccess }: CheckoutModalProps) {
  const [step, setStep] = useState<"loading" | "ready" | "paid" | "expired" | "error">("loading")
  const [paymentChannel, setPaymentChannel] = useState<"native" | "jsapi" | "h5">("native")
  const [qrDataUrl, setQrDataUrl] = useState<string>("")
  const [orderInfo, setOrderInfo] = useState<{
    out_trade_no: string
    amount: number
    /** 升级到终身档时抵扣掉的金额（分）。服务端算好返回，本组件只显示，不参与计算。 */
    credit_amount?: number
    /** 折算前的标价（分），与 credit_amount 一起渲染「原价 / 已抵扣」。 */
    original_amount?: number
  } | null>(null)
  const [countdown, setCountdown] = useState(7200) // 2 hours — matches backend expiry
  const [errorMsg, setErrorMsg] = useState("")
  /**
   * 支付前的监护人确认（2026-10-24）。
   *
   * 产品含 194 门中小学同步课，付费方可能是家长、实际使用者可能是未成年人。
   * 注册时已要求勾选「我年满 18 周岁且为监护人」，这里再确认一次，是因为
   * **付费**是未成年人保护里最需要留痕的一步（《未成年人网络保护条例》第 43 条
   * 要求消费管理）。未确认就不发起下单 —— 下单会拉二维码/唤起支付，
   * 那已经是"正在付款"了，先拦截才有意义。
   */
  const [guardianConfirmed, setGuardianConfirmed] = useState(false)
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const countdownRef = useRef<ReturnType<typeof setInterval> | null>(null)

  const stopPolling = useCallback(() => {
    if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null }
    if (countdownRef.current) { clearInterval(countdownRef.current); countdownRef.current = null }
  }, [])

  const createOrder = useCallback(async () => {
    setStep("loading")
    setErrorMsg("")
    try {
      const res = await fetch("/api/payment/create-order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ plan }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || "创建订单失败")
      setPaymentChannel(data.payment_channel ?? "native")
      if (data.payment_channel === "h5" && data.h5_url) {
        window.location.assign(data.h5_url)
        return
      }
      if (data.payment_channel === "jsapi" && data.jsapi_payment) {
        const payment = data.jsapi_payment as {
          appId: string; timeStamp: string; nonceStr: string; package: string; signType: "RSA"; paySign: string
        }
        const invoke = () => {
          const bridge = (window as Window & { WeixinJSBridge?: { invoke: (name: string, args: unknown, cb: (result: { err_msg?: string }) => void) => void } }).WeixinJSBridge
          if (!bridge) {
            setErrorMsg("微信支付环境未就绪，请刷新页面后重试")
            return
          }
          bridge.invoke("getBrandWCPayRequest", payment, (result) => {
            const errMsg = result?.err_msg ?? ""
            if (errMsg.includes(":ok")) return
            // 取消是用户主动行为，不该当成故障刷屏；其余失败必须留下可诊断的原文。
            // 微信只给一句 get_brand_wcpay_request:fail，真正原因（授权目录、
            // 商户产品未开通、签名）都藏在商户平台，只能靠这句原文 + 单号去对。
            if (errMsg.includes(":cancel")) {
              setErrorMsg("已取消支付")
              return
            }
            setErrorMsg(`微信支付未完成（${errMsg || "无错误信息"}），请重试或联系客服`)
            void fetch("/api/client-error", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                message: `JSAPI 支付失败 ${errMsg} out_trade_no=${data.out_trade_no}`,
                name: "WechatJsapi",
                source: "client",
                url: window.location.href,
              }),
            }).catch(() => {})
          })
        }
        if ((window as Window & { WeixinJSBridge?: unknown }).WeixinJSBridge) invoke()
        else document.addEventListener("WeixinJSBridgeReady", invoke, { once: true })
      } else {
        const qrData = await QRCode.toDataURL(data.code_url, {
          width: 220,
          margin: 2,
          color: { dark: "#000000", light: "#ffffff" },
        })
        setQrDataUrl(qrData)
      }
      setOrderInfo({
        out_trade_no: data.out_trade_no,
        amount: data.amount,
        credit_amount: data.credit_amount,
        original_amount: data.original_amount,
      })
      setStep("ready")
      setCountdown(7200)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "创建订单失败")
      setStep("error")
    }
  }, [plan])

  // Start polling when order is ready
  useEffect(() => {
    if (step !== "ready" || !orderInfo) return

    // Countdown timer
    countdownRef.current = setInterval(() => {
      setCountdown((prev) => {
        if (prev <= 1) {
          stopPolling()
          setStep("expired")
          return 0
        }
        return prev - 1
      })
    }, 1000)

    // Poll order status every 3 seconds
    pollRef.current = setInterval(async () => {
      try {
        const res = await fetch(
          `/api/payment/order-status?out_trade_no=${orderInfo.out_trade_no}`
        )
        const data = await res.json()
        if (data.status === "paid") {
          stopPolling()
          setStep("paid")
          trackSubscribeSuccess(plan, orderInfo.amount)
          setTimeout(() => onSuccess(plan), 1500)
        }
      } catch {
        // Silently retry on next poll
      }
    }, 3000)

    return stopPolling
  }, [step, orderInfo, stopPolling, onSuccess])

  // 确认监护人声明后才创建订单（见 guardianConfirmed 的注释）。
  useEffect(() => {
    if (!guardianConfirmed) return
    createOrder()
  }, [guardianConfirmed, createOrder])

  const planName = findPlan(plan)?.label ?? "会员"
  const amountYuan = orderInfo?.amount ? (orderInfo.amount / 100).toFixed(2) : "—"
  const hrs = Math.floor(countdown / 3600)
  const mins = Math.floor((countdown % 3600) / 60)
  const secs = countdown % 60

  // 弹窗必须 portal 到 body：就地渲染时（如合伙人页 CTA 卡片的
  // .cta-inner{position:relative;z-index:1}）整棵子树被那个低层级的层叠上下文
  // 压住 —— z-50 只在卡片内部比较，侧边栏(z-30)/折叠圆钮(z-31)反而盖在
  // 弹窗遮罩之上。挂到 body 后 z-50 才回到根层叠上下文参赛（z-index 约定见
  // home-shell.css 顶部注释）。本组件只由点击态条件挂载，SSR 不会执行到这里。
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4" onClick={onClose}>
      <div className="relative w-full max-w-[400px] rounded-2xl bg-card border border-border p-8 shadow-2xl flex flex-col items-center gap-6" onClick={(e) => e.stopPropagation()}>
        {/* Close button */}
        <button
          onClick={onClose}
          className="absolute top-4 right-4 p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
          aria-label="关闭"
        >
          <X className="h-5 w-5" />
        </button>

        {/*
          监护人确认层：盖在内容之上，未确认时不发起下单。
          用 absolute 覆盖而不是替换 JSX —— 下面的内容依赖 step 状态机（loading/
          ready/paid/expired/error），拆开会让那条链路的条件分支全部重排一次，
          风险远大于收益。
        */}
        {!guardianConfirmed && (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-5 rounded-2xl bg-card p-8 text-center">
            <div className="flex flex-col gap-2">
              <p className="text-sm font-semibold text-card-foreground">购买前请确认</p>
              <p className="text-xs leading-relaxed text-muted-foreground">
                我已年满 18 周岁，并为该账号使用者的监护人；未成年人使用本服务
                已获得我的同意，消费由我本人决定。
              </p>
            </div>
            <button
              type="button"
              onClick={() => setGuardianConfirmed(true)}
              className="w-full rounded-xl bg-accent px-6 py-2.5 text-sm font-semibold text-foreground transition-colors hover:bg-accent/90"
            >
              我确认，继续支付
            </button>
            <button
              type="button"
              onClick={onClose}
              className="text-xs text-muted-foreground underline underline-offset-2"
            >
              暂不购买
            </button>
          </div>
        )}

        {/* Header */}
        <div className="text-center">
          <h3 className="text-lg font-bold text-card-foreground">
            订阅 {planName}
          </h3>
          <p className="text-sm text-muted-foreground mt-1">
            {paymentChannel === "jsapi" && step !== "loading"
              ? "请在微信收银台完成支付"
              : "请使用微信扫描二维码完成支付"}
          </p>
        </div>

        {/* QR Code area */}
        <div className="relative flex items-center justify-center">
          {step === "loading" && (
            <div className="h-[220px] w-[220px] rounded-xl bg-muted animate-pulse flex items-center justify-center">
              <Sparkles className="h-8 w-8 text-muted-foreground animate-spin" />
            </div>
          )}

          {step === "ready" && paymentChannel === "jsapi" && (
            <div className={`h-[220px] w-[220px] rounded-xl border-2 flex flex-col items-center justify-center gap-3 px-6 text-center ${
              errorMsg ? "bg-destructive/10 border-destructive/30" : "bg-success/10 border-success/30"
            }`}>
              <span className="text-sm font-semibold text-foreground">
                {errorMsg ? "支付未完成" : "已调起微信支付"}
              </span>
              <span className="text-xs text-muted-foreground">
                {errorMsg || "请在微信收银台完成支付"}
              </span>
              {errorMsg && (
                <button
                  onClick={() => { setErrorMsg(""); void createOrder() }}
                  className="mt-1 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground"
                >
                  重新支付
                </button>
              )}
            </div>
          )}

          {step === "ready" && paymentChannel === "native" && qrDataUrl && (
            <div className="rounded-xl border-2 border-border p-2 bg-card">
              <img
                src={qrDataUrl}
                alt="微信支付二维码"
                className="h-[200px] w-[200px]"
              />
            </div>
          )}

          {step === "paid" && (
            <div className="h-[220px] w-[220px] rounded-xl bg-success/10 border-2 border-success flex flex-col items-center justify-center gap-3">
              <div className="h-14 w-14 rounded-full bg-success flex items-center justify-center">
                <svg className="h-8 w-8 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
                </svg>
              </div>
              <span className="text-sm font-semibold text-success">支付成功</span>
            </div>
          )}

          {step === "expired" && (
            <div className="h-[220px] w-[220px] rounded-xl bg-muted border-2 border-border flex flex-col items-center justify-center gap-4">
              <Clock className="h-10 w-10 text-muted-foreground" />
              <span className="text-sm text-muted-foreground">二维码已过期</span>
              <button
                onClick={createOrder}
                className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90"
              >
                重新获取
              </button>
            </div>
          )}

          {step === "error" && (
            <div className="h-[220px] w-[220px] rounded-xl bg-muted border-2 border-border flex flex-col items-center justify-center gap-4 px-4">
              <span className="text-sm text-muted-foreground text-center">{errorMsg}</span>
              <button
                onClick={createOrder}
                className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90"
              >
                重试
              </button>
            </div>
          )}
        </div>

        {/* Price + countdown */}
        {step === "ready" && (
          <>
            <div className="text-center">
              <p className="text-2xl font-extrabold text-card-foreground">
                ¥{amountYuan}
              </p>
              {/* 升级到合伙人版时把折算摊开写清楚：否则用户会拿卡面标价跟实付
                  对不上账（金额全部由服务端算，这里只显示）。 */}
              {orderInfo?.credit_amount ? (
                <p className="mt-1 text-xs text-muted-foreground">
                  原价 ¥{(((orderInfo.original_amount ?? 0) / 100)).toFixed(2)} · 已抵扣 ¥
                  {(orderInfo.credit_amount / 100).toFixed(2)}
                </p>
              ) : null}
              <p className="flex items-center justify-center gap-1.5 text-xs text-muted-foreground mt-1">
                <Clock className="h-3 w-3" />
                二维码有效期 {hrs > 0 ? `${hrs}:` : ""}{String(mins).padStart(2, "0")}:{String(secs).padStart(2, "0")}
              </p>
            </div>

            <p className="text-xs text-muted-foreground text-center leading-relaxed">
              支付成功后自动开通会员，可在设置中管理订阅
            </p>
          </>
        )}
        </div>

      </div>,
      document.body,
    )
}
