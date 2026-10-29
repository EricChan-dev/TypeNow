"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import Link from "next/link"
import QRCode from "qrcode"
import { ArrowLeft, Clock, ShieldCheck, Sparkles } from "lucide-react"
import { trackSubscribeSuccess } from "@/lib/analytics"
import {
  findPlan,
  formatYuan,
  planPriceNote,
  type PlanKey,
} from "@/lib/pricing"
import { PaymentReceipt, type PaymentReceiptData } from "@/components/payment/PaymentReceipt"

/**
 * 收银台主体。
 *
 * 逻辑从原来的 CheckoutModal 搬过来（同一套 create-order / 轮询 / 倒计时），
 * 变的是"壳"：不再有遮罩和关闭按钮，成功态不再跳走，而是原地换成小票。
 *
 * 几个刻意保留的细节：
 *   · 倒计时初值 7200 秒 —— 与后端 expireStaleOrders 的 2 小时对齐。前端这个
 *     数字只是提示，真正判过期的是服务端；两边不一致会让用户看到"还有时间"
 *     的二维码其实已经作废。
 *   · `startedRef` 兜住只下单一次 —— createOrder 是 useCallback，依赖变化会让
 *     effect 重跑；没有这层保护会重复下单（微信侧多出几笔可付订单）。
 *   · 金额一律用服务端返回的 amount，不用卡面标价：首购价、升级抵扣都在服务端算，
 *     前端算一遍必然漂移。
 */

type Step = "loading" | "ready" | "paid" | "expired" | "error"

interface OrderInfo {
  out_trade_no: string
  amount: number
  credit_amount?: number
  original_amount?: number
}

const COUNTDOWN_SECONDS = 7200 // 2 小时，对齐后端过期时间
const POLL_INTERVAL_MS = 3000

export function CheckoutClient({ plan }: { plan: PlanKey }) {
  const spec = findPlan(plan)
  const [step, setStep] = useState<Step>("loading")
  const [paymentChannel, setPaymentChannel] = useState<"native" | "jsapi" | "h5">("native")
  const [qrDataUrl, setQrDataUrl] = useState("")
  const [order, setOrder] = useState<OrderInfo | null>(null)
  const [countdown, setCountdown] = useState(COUNTDOWN_SECONDS)
  const [errorMsg, setErrorMsg] = useState("")
  const [receipt, setReceipt] = useState<PaymentReceiptData | null>(null)

  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const countdownRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const startedRef = useRef(false)

  const stopTimers = useCallback(() => {
    if (pollRef.current) {
      clearInterval(pollRef.current)
      pollRef.current = null
    }
    if (countdownRef.current) {
      clearInterval(countdownRef.current)
      countdownRef.current = null
    }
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
        // 手机浏览器拿不到 JSAPI，后端直接给 H5 收银台地址，整页跳过去
        window.location.assign(data.h5_url)
        return
      }

      if (data.payment_channel === "jsapi" && data.jsapi_payment) {
        const payment = data.jsapi_payment as {
          appId: string
          timeStamp: string
          nonceStr: string
          package: string
          signType: "RSA"
          paySign: string
        }
        const invoke = () => {
          const bridge = (
            window as Window & {
              WeixinJSBridge?: {
                invoke: (
                  name: string,
                  args: unknown,
                  cb: (result: { err_msg?: string }) => void,
                ) => void
              }
            }
          ).WeixinJSBridge
          if (!bridge) {
            setErrorMsg("微信支付环境未就绪，请刷新页面后重试")
            return
          }
          bridge.invoke("getBrandWCPayRequest", payment, (result) => {
            const errMsg = result?.err_msg ?? ""
            if (errMsg.includes(":ok")) return
            // 取消是用户主动行为，不该当故障；其余失败必须留下可诊断的原文，
            // 真正原因（授权目录 / 商户产品未开通 / 签名）只藏在微信商户平台。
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
        const qr = await QRCode.toDataURL(data.code_url, {
          width: 240,
          margin: 2,
          color: { dark: "#000000", light: "#ffffff" },
        })
        setQrDataUrl(qr)
      }

      setOrder({
        out_trade_no: data.out_trade_no,
        amount: data.amount,
        credit_amount: data.credit_amount,
        original_amount: data.original_amount,
      })
      setCountdown(COUNTDOWN_SECONDS)
      setStep("ready")
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "创建订单失败")
      setStep("error")
    }
  }, [plan])

  // 进页面即下单（只一次，见 startedRef 的说明）
  useEffect(() => {
    if (startedRef.current) return
    startedRef.current = true
    void createOrder()
  }, [createOrder])

  // 订单就绪后开始倒计时 + 轮询支付结果
  useEffect(() => {
    if (step !== "ready" || !order) return

    countdownRef.current = setInterval(() => {
      setCountdown((prev) => {
        if (prev <= 1) {
          stopTimers()
          setStep("expired")
          return 0
        }
        return prev - 1
      })
    }, 1000)

    pollRef.current = setInterval(async () => {
      try {
        const res = await fetch(
          `/api/payment/order-status?out_trade_no=${order.out_trade_no}`,
        )
        const data = await res.json()
        if (data.status === "paid") {
          stopTimers()
          setStep("paid")
          trackSubscribeSuccess(plan, order.amount)
          setReceipt({
            outTradeNo: order.out_trade_no,
            plan,
            amountFen: order.amount,
            paidAt: new Date(),
            originalAmountFen: order.original_amount,
            creditAmountFen: order.credit_amount,
          })
        }
      } catch {
        // 单次失败不改变界面：下一轮继续查（服务端有微信回调兜底）
      }
    }, POLL_INTERVAL_MS)

    return stopTimers
  }, [step, order, plan, stopTimers])

  const amountFen = order?.amount ?? spec?.firstAmount ?? 0
  const hrs = Math.floor(countdown / 3600)
  const mins = Math.floor((countdown % 3600) / 60)
  const secs = countdown % 60
  const backHref = plan === "partner" ? "/home/partner" : "/home/membership"

  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-6 sm:py-10">
      <Link
        href={backHref}
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" />
        {plan === "partner" ? "返回推广中心" : "返回会员中心"}
      </Link>

      <header className="mt-4">
        <h1 className="text-xl font-bold text-foreground sm:text-2xl">收银台</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {receipt
            ? "已完成支付，下面是这笔订单的凭证"
            : "订单已生成，扫码支付后自动开通，无需手动确认"}
        </p>
      </header>

      {receipt ? (
        <div className="mt-8 flex flex-col items-center gap-5">
          <PaymentReceipt data={receipt} />
          <p className="text-xs text-muted-foreground">
            权益已生效，可在会员中心查看有效期与订阅记录
          </p>
        </div>
      ) : (
        <div className="mt-6 grid gap-4 md:grid-cols-[minmax(0,1fr)_340px]">
          {/* 左：订单信息 */}
          <section className="order-2 rounded-2xl border border-border bg-card p-5 md:order-1">
            <h2 className="text-sm font-semibold text-card-foreground">订单信息</h2>
            <dl className="mt-4 space-y-3 text-sm">
              <div className="flex items-baseline justify-between gap-4">
                <dt className="text-muted-foreground">商品</dt>
                <dd className="text-right font-medium text-card-foreground">
                  {spec?.label ?? "会员"}
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-4">
                <dt className="text-muted-foreground">有效期</dt>
                <dd className="text-right text-card-foreground">
                  {spec?.lifetime
                    ? "终身有效"
                    : `${spec?.months ?? 1} 个月（${spec?.durationDays ?? 30} 天）`}
                </dd>
              </div>
              {spec?.tagline ? (
                <div className="flex items-baseline justify-between gap-4">
                  <dt className="text-muted-foreground">说明</dt>
                  <dd className="text-right text-muted-foreground">{spec.tagline}</dd>
                </div>
              ) : null}
            </dl>

            <div className="mt-5 border-t border-border pt-4">
              <div className="flex items-end justify-between gap-4">
                <span className="text-sm text-muted-foreground">应付金额</span>
                <span className="text-2xl font-extrabold tabular-nums text-card-foreground">
                  {formatYuan(amountFen)}
                </span>
              </div>
              {order?.credit_amount ? (
                <p className="mt-1 text-right text-xs text-muted-foreground">
                  原价 {formatYuan(order.original_amount ?? 0)} · 已抵扣{" "}
                  {formatYuan(order.credit_amount)}
                </p>
              ) : planPriceNote(plan) ? (
                <p className="mt-1 text-right text-xs text-muted-foreground">
                  {planPriceNote(plan)}
                </p>
              ) : null}
            </div>
          </section>

          {/* 右：支付 */}
          <section className="order-1 flex flex-col items-center rounded-2xl border border-border bg-card p-5 md:order-2">
            <h2 className="self-start text-sm font-semibold text-card-foreground">
              {paymentChannel === "jsapi" && step !== "loading"
                ? "微信支付"
                : "扫码支付"}
            </h2>

            <div className="mt-4 flex min-h-[240px] w-full items-center justify-center">
              {step === "loading" && (
                <div className="flex h-[240px] w-[240px] animate-pulse items-center justify-center rounded-xl bg-muted">
                  <Sparkles className="h-8 w-8 animate-spin text-muted-foreground" />
                </div>
              )}

              {step === "ready" && paymentChannel === "native" && qrDataUrl && (
                <div className="rounded-xl border-2 border-border bg-card p-2">
                  <img
                    src={qrDataUrl}
                    alt="微信支付二维码"
                    className="block h-[208px] w-[208px]"
                  />
                </div>
              )}

              {step === "ready" && paymentChannel === "jsapi" && (
                <div
                  className={`flex h-[240px] w-[240px] flex-col items-center justify-center gap-3 rounded-xl border-2 px-6 text-center ${
                    errorMsg
                      ? "border-destructive/30 bg-destructive/10"
                      : "border-success/30 bg-success/10"
                  }`}
                >
                  <span className="text-sm font-semibold text-foreground">
                    {errorMsg ? "支付未完成" : "已调起微信支付"}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {errorMsg || "请在微信收银台完成支付"}
                  </span>
                  {errorMsg && (
                    <button
                      type="button"
                      onClick={() => {
                        setErrorMsg("")
                        void createOrder()
                      }}
                      className="mt-1 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground"
                    >
                      重新支付
                    </button>
                  )}
                </div>
              )}

              {step === "expired" && (
                <div className="flex h-[240px] w-[240px] flex-col items-center justify-center gap-4 rounded-xl border-2 border-border bg-muted">
                  <Clock className="h-10 w-10 text-muted-foreground" />
                  <span className="text-sm text-muted-foreground">二维码已过期</span>
                  <button
                    type="button"
                    onClick={() => void createOrder()}
                    className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
                  >
                    重新获取
                  </button>
                </div>
              )}

              {step === "error" && (
                <div className="flex h-[240px] w-[240px] flex-col items-center justify-center gap-4 rounded-xl border-2 border-border bg-muted px-4">
                  <span className="text-center text-sm text-muted-foreground">
                    {errorMsg}
                  </span>
                  <button
                    type="button"
                    onClick={() => void createOrder()}
                    className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
                  >
                    重试
                  </button>
                </div>
              )}
            </div>

            {step === "ready" && (
              <p className="mt-4 flex items-center gap-1.5 text-xs text-muted-foreground tabular-nums">
                <Clock className="h-3 w-3" />
                二维码有效期 {hrs > 0 ? `${hrs}:` : ""}
                {String(mins).padStart(2, "0")}:{String(secs).padStart(2, "0")}
              </p>
            )}

            <p className="mt-3 flex items-start gap-1.5 text-[11px] leading-relaxed text-muted-foreground">
              <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              支付成功后自动开通，可在设置中管理订阅
            </p>
          </section>
        </div>
      )}
    </div>
  )
}
