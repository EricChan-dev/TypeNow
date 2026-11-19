"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import QRCode from "qrcode"
import { ArrowLeft, Check, ChevronRight, Clock, Copy, ShieldCheck, Sparkles } from "lucide-react"
import { trackSubscribeSuccess } from "@/lib/analytics"
import { findPlan, formatYuan, planProductName, type PlanKey } from "@/lib/pricing"
import {
  LIFETIME_BENEFITS,
  PRO_BENEFITS,
  PROMOTER_BENEFITS,
} from "@/lib/membership-benefits"
import { PaymentReceipt, type PaymentReceiptData } from "@/components/payment/PaymentReceipt"
import { PartnerInviteGateModal } from "@/components/home/PartnerInviteGateModal"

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

type Step = "choose" | "blocked" | "loading" | "ready" | "paid" | "expired" | "error"

interface OrderInfo {
  out_trade_no: string
  amount: number
  credit_amount?: number
  original_amount?: number
}

const COUNTDOWN_SECONDS = 7200 // 2 小时，对齐后端过期时间
const POLL_INTERVAL_MS = 3000

/**
 * 本单包含的权益。
 *
 * 文案一律取自 `lib/membership-benefits`（权益的唯一事实源），不在这里另写一份 ——
 * 收银台是用户付款前的**最后一道承诺**，也正是最容易被临时改文案的地方。
 * 价格页就因为各处各写一份，出现过「7 条卖点里 4 条是代码里不存在的功能」。
 */
function benefitsFor(plan: PlanKey): { id: string; label: string; claim: string }[] {
  // 合伙人版是另一条产品线：终身买断 + 推广分佣，不能套会员卡的额度表
  const list = plan === "partner" ? [...LIFETIME_BENEFITS, ...PROMOTER_BENEFITS] : PRO_BENEFITS
  return list.map((b) => ({ id: b.id, label: b.label, claim: b.claim }))
}

export function CheckoutClient({ plan }: { plan: PlanKey }) {
  const router = useRouter()
  const spec = findPlan(plan)
  /**
   * 首屏状态给 "loading" 而不是 "choose"。
   *
   * 默认渠道是支付宝（由 /api/payment/channels 决定），在渠道回来之前显示
   * 「请选择支付方式」会让用户在首屏看到一个马上要消失的选择题；SSR 的 HTML
   * 也会把这句话吐给所有爬虫和首屏截图。现在是先转圈，渠道一到就直接下单。
   * 真正需要用户挑的场景（微信内无可用渠道、邀请码未绑）仍会显式 setStep。
   */
  const [step, setStep] = useState<Step>("loading")
  const [paymentChannel, setPaymentChannel] = useState<
    "native" | "jsapi" | "h5" | "alipay_qr" | "alipay_wap" | "alipay_page"
  >("native")
  const [provider, setProvider] = useState<"wechat" | "alipay">("wechat")
  /** 服务端按 UA + 配置给出的可用渠道；未到达前不渲染任何支付区块 */
  const [channels, setChannels] = useState<
    { id: "wechat" | "alipay"; label: string; hint: string; disabled?: boolean }[]
  >([])
  /** 已选渠道。单渠道时自动选定并直接下单，不给用户制造无意义的选择 */
  const [selected, setSelected] = useState<"wechat" | "alipay" | null>(null)
  /**
   * 渠道是否已确定。
   *
   * 加这个是因为 2026-11 切到「只开放支付宝」之后，页面默认的 provider 仍是
   * "wechat"：从进页面到 channels/create-order 返回这一秒里，收银台会写着
   * 「微信扫码支付」——用户第一眼看到的就是这句话，以为支付方式没改过来
   * （实际是被这句默认文案骗了）。渠道未知时只能显示中性文案，不能猜。
   */
  const [channelResolved, setChannelResolved] = useState(false)
  const [qrDataUrl, setQrDataUrl] = useState("")
  const [order, setOrder] = useState<OrderInfo | null>(null)
  /** 本地模拟支付宝：只预览界面，不跳转、不落库（见 lib/alipay-mock） */
  const [mockOrder, setMockOrder] = useState(false)
  const [countdown, setCountdown] = useState(COUNTDOWN_SECONDS)
  const [errorMsg, setErrorMsg] = useState("")
  const [receipt, setReceipt] = useState<PaymentReceiptData | null>(null)
  /** 单号复制成功的短暂反馈；失败时保持 false（单号本身可选可读，不算功能缺失） */
  const [copied, setCopied] = useState(false)
  const [inviteGateOpen, setInviteGateOpen] = useState(false)
  const inviteAllowedRef = useRef(false)
  const pendingChannelRef = useRef<"wechat" | "alipay" | undefined>(undefined)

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

  const createOrder = useCallback(async (channel?: "wechat" | "alipay") => {
    if (!inviteAllowedRef.current) {
      try {
        const bindRes = await fetch("/api/invite/bind", { cache: "no-store" })
        if (!bindRes.ok) throw new Error(`邀请码状态查询失败（HTTP ${bindRes.status}）`)
        const status = await bindRes.json() as { bound?: boolean; inviteExempt?: boolean }
        if (!status.bound && !status.inviteExempt) {
          pendingChannelRef.current = channel
          setStep("choose")
          setInviteGateOpen(true)
          return
        }
        inviteAllowedRef.current = true
      } catch {
        setErrorMsg("暂时无法确认邀请码绑定状态，请重试")
        setStep("error")
        return
      }
    }
    setStep("loading")
    setErrorMsg("")
    try {
      const res = await fetch("/api/payment/create-order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ plan, channel }),
      })
      // 不能直接 res.json()：proxy 的 CSRF 闸、网关/WAF 拦下来时回的是纯文本
      // （"Invalid origin" / HTML 错误页），json() 在解析阶段就抛
      // `Unexpected token 'I', "Invalid origin" is not valid JSON`，
      // 用户看到的是这句英文而不是「下单失败，请重试」。先拿原文再决定怎么解析。
      const raw = await res.text()
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- 成功时是订单 JSON、失败时可能是纯文本，形状由后端决定
      let data: any
      try {
        data = raw ? JSON.parse(raw) : {}
      } catch {
        throw new Error(`下单失败（HTTP ${res.status}）：${raw.slice(0, 120) || "无响应内容"}`)
      }
      if (!res.ok) {
        if (data.code === "NEED_INVITE_CODE") {
          inviteAllowedRef.current = false
          pendingChannelRef.current = channel
          setStep("choose")
          setInviteGateOpen(true)
          return
        }
        throw new Error(data.error || "创建订单失败")
      }

      setPaymentChannel(data.payment_channel ?? "native")
      setProvider(data.provider === "alipay" ? "alipay" : "wechat")
      setChannelResolved(true)
      setMockOrder(Boolean(data.mock))

      // 支付宝：拿 pay_url 整页跳走（wap 会唤起 App，page 是电脑网页收银台）
      // mock 下单没有 pay_url，留在本页由「模拟支付」按钮推进（见下方 ready 分支）
      if (data.provider === "alipay" && data.pay_url) {
        window.location.assign(data.pay_url)
        return
      }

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
        // PC 端两个渠道都是二维码：微信给 code_url（Native），支付宝给 qr_code
        // （当面付预下单）。字段不同、画法相同，所以这里只认「有哪一个」。
        const qrSource: string | undefined = data.qr_code ?? data.code_url
        if (!qrSource) {
          throw new Error("下单成功但没有拿到支付二维码，请重试")
        }
        const qr = await QRCode.toDataURL(qrSource, {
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
      // 已经有明确渠道（单渠道自动选中 / 用户点的）时，错误态也要显示这个渠道，
      // 否则重试按钮上方永远停在「识别中…」，看不出是在下哪个渠道的单
      if (channel) {
        setProvider(channel)
        setChannelResolved(true)
      }
      setErrorMsg(err instanceof Error ? err.message : "创建订单失败")
      setStep("error")
    }
  }, [plan])

  /**
   * 进页面先问「能怎么付」，再决定要不要让用户选。
   *
   * 这一步不能省：渠道可用性取决于 UA（微信内没有支付宝）和运行时配置
   * （支付宝商户号还没下来），两者都只有服务端知道。单渠道时直接下单，
   * 避免为了一个按钮点两次。
   */
  useEffect(() => {
    if (startedRef.current) return
    startedRef.current = true
    void (async () => {
      try {
        const res = await fetch("/api/payment/channels")
        const data = (await res.json()) as {
          channels?: { id: "wechat" | "alipay"; label: string; hint: string; disabled?: boolean }[]
          blocked?: "wechat_inapp"
          env?: string
          jsapi_ready?: boolean
        }

        /*
          微信内置浏览器 + 已登录但库里没有可用 openid（典型是验证码登录的人）。
          这种状态下 create-order 只能退成 Native 扫码，而微信里扫不了自己屏幕上的码 ——
          表现就是「能登录、不能付钱」。先去做一次静默授权（用户无感知，只换 openid），
          授权完带着 sb=1 回到本页，这时 jsapi_ready 为 true，下单直接走 JSAPI。

          sb=1 是防循环标记：万一授权回来 openid 仍然不可用（例如授权域名没配好），
          绝不能再跳一次，否则页面会无限重定向。
        */
        const alreadyTriedSilentBind = new URLSearchParams(window.location.search).has("sb")
        if (data.env === "wechat_inapp" && data.jsapi_ready === false && !alreadyTriedSilentBind) {
          const params = new URLSearchParams(window.location.search)
          params.set("sb", "1")
          const nextPath = `${window.location.pathname}?${params.toString()}`
          window.location.replace(
            `/api/auth/wechat/silent-bind?next=${encodeURIComponent(nextPath)}`,
          )
          return
        }

        const list = data.channels ?? []
        if (list.length === 0) {
          // 微信内置浏览器里没有可用渠道（支付宝被 webview 屏蔽）
          // —— 这时下单只会换来 400，直接给「去浏览器打开」的指引。
          if (data.blocked === "wechat_inapp") {
            // 徽标跟着实际支持的渠道走，别在「只支持支付宝」的页面上挂着微信标
            setProvider("alipay")
            setStep("blocked")
            return
          }
          void createOrder()
          return
        }
        setChannels(list)
        // 占位渠道（灰按钮）不参与自动选择：否则用户会被直接推进「即将开通」那一条
        const pickable = list.filter((c) => !c.disabled)
        /**
         * 默认支付宝，不再让用户先挑一次。
         *
         * 2026-11 口径：出款只走支付宝，用户在支付宝里本来就有钱；微信支付要么
         * 长按识别二维码、要么跳 App，多一道「选择支付方式」就多一次流失。
         * 两个渠道都在时直接用支付宝下单；收银台页仍保留切换条（点一下重开单），
         * 想用微信的人没有被挡住，只是不再被要求先做这道选择题。
         */
        const preferred = pickable.find((c) => c.id === "alipay") ?? pickable[0]
        if (preferred) {
          setSelected(preferred.id)
          // 先落渠道再下单：否则下面 createOrder 的 loading 期仍显示默认的微信文案
          setProvider(preferred.id)
          setChannelResolved(true)
          void createOrder(preferred.id)
        } else {
          void createOrder()
        }
      } catch {
        // 渠道接口挂了不该把用户挡在门外：按历史行为走微信
        void createOrder()
      }
    })()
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

    // mock 订单不在库里，轮询只会一路拿到 404 —— 这里直接不轮询，
    // 界面由「模拟支付成功」按钮推进（见 ready 分支的 mock 面板）
    if (!mockOrder) pollRef.current = setInterval(async () => {
      try {
        const res = await fetch(
          `/api/payment/order-status?out_trade_no=${order.out_trade_no}`,
        )
        const data = await res.json()
        if (data.status === "paid") {
          stopTimers()
          setStep("paid")
          trackSubscribeSuccess(plan, order.amount)
          router.refresh() // Reload server layout membership/avatar/banner after confirmed payment.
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
  }, [step, order, plan, stopTimers, mockOrder, router])

  const amountFen = order?.amount ?? spec?.firstAmount ?? 0
  const hrs = Math.floor(countdown / 3600)
  const mins = Math.floor((countdown % 3600) / 60)
  const secs = countdown % 60
  const backHref = plan === "partner" ? "/home/partner" : "/home/membership"
  const validityText = spec?.lifetime
    ? "终身有效 · 一次买断"
    : `${spec?.months ?? 1} 个月（${spec?.durationDays ?? 30} 天）`
  const benefits = benefitsFor(plan)

  // 复制单号：客服工单、对账都要用，手抄 24 位商户单号很容易错一位。
  // clipboard 在非安全上下文（http）下不可用，失败就静默 —— 单号本身仍可选择。
  const copyOrderNo = async () => {
    if (!order?.out_trade_no) return
    try {
      await navigator.clipboard.writeText(order.out_trade_no)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1600)
    } catch {
      /* 保持静默，不弹任何东西打断支付流程 */
    }
  }

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-6 sm:py-10">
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
            : !channelResolved
              ? "正在准备支付方式，请稍候…"
              : `订单已生成，用${provider === "alipay" ? "支付宝" : "微信支付"}后自动开通，无需手动确认`}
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
        <div className="mt-6 grid gap-4 md:grid-cols-[minmax(0,1fr)_360px]">
          {/* 左：订单信息 */}
          <section className="order-2 rounded-2xl border border-border bg-card p-5 md:order-1">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-sm font-semibold text-card-foreground">订单信息</h2>
              <span className="rounded-full bg-amber-400/15 px-2.5 py-0.5 text-[11px] font-semibold text-amber-600">
                待支付
              </span>
            </div>

            {/* 商品 + 金额：付款前用户最想确认的就这两件事，单独占一块高亮区，
                不混在 dl 的键值对里（原来的「商品/有效期/说明」三行读起来像后台表单） */}
            <div className="mt-4 rounded-xl border border-border bg-muted/40 p-4">
              <p className="text-base font-bold text-card-foreground">{planProductName(plan)}</p>
              {/* 副标题放「这一档适合谁」而不是时长 —— 时长下面 dl 里还有一行，
                  同一句话写两遍会让整块看起来像没填完的模板 */}
              {spec?.tagline ? (
                <p className="mt-1 text-xs text-muted-foreground">{spec.tagline}</p>
              ) : null}
              <div className="mt-3 flex items-end justify-between gap-4">
                <span className="text-xs text-muted-foreground">应付金额</span>
                <span className="text-2xl font-extrabold tabular-nums text-card-foreground">
                  {formatYuan(amountFen)}
                </span>
              </div>
              {/* 升级抵扣时把「原价 / 抵扣」摊开，否则用户不知道 699 和 1970 是怎么算出来的。
                  没有抵扣就**什么都不写** —— 原来这里回落成「续费同价 ¥29/月」，
                  在一个待支付订单上谈续费，既误导又干扰对账。 */}
              {order?.credit_amount ? (
                <p className="mt-1 text-right text-xs text-muted-foreground">
                  原价 {formatYuan(order.original_amount ?? 0)} · 已抵扣{" "}
                  {formatYuan(order.credit_amount)}
                </p>
              ) : null}
            </div>

            <dl className="mt-4 space-y-3 text-sm">
              {/* 单号：付款前就给出来，用户截屏/报客服都有据可查；
                  支付完成后 PaymentReceipt 会再展示一次同一串单号 */}
              <div className="flex items-baseline justify-between gap-4">
                <dt className="shrink-0 text-muted-foreground">订单号</dt>
                <dd className="flex min-w-0 items-center gap-1.5">
                  <span className="truncate font-mono text-xs text-card-foreground">
                    {order?.out_trade_no ?? "生成中…"}
                  </span>
                  {order?.out_trade_no ? (
                    <button
                      type="button"
                      onClick={() => void copyOrderNo()}
                      className="shrink-0 rounded-md p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                      aria-label="复制订单号"
                      title={copied ? "已复制" : "复制订单号"}
                    >
                      {copied ? (
                        <Check className="h-3.5 w-3.5 text-success" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                    </button>
                  ) : null}
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-4">
                <dt className="text-muted-foreground">支付方式</dt>
                <dd className="flex items-center gap-1.5 text-right text-card-foreground">
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${!channelResolved ? "bg-muted-foreground/40" : provider === "alipay" ? "bg-[#1677FF]" : "bg-[#07C160]"}`}
                    aria-hidden
                  />
                  {!channelResolved ? "识别中…" : provider === "alipay" ? "支付宝" : "微信支付"}
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-4">
                <dt className="text-muted-foreground">有效期</dt>
                <dd className="text-right text-card-foreground">{validityText}</dd>
              </div>
              <div className="flex items-baseline justify-between gap-4">
                <dt className="text-muted-foreground">开通方式</dt>
                <dd className="text-right text-card-foreground">
                  {spec?.lifetime ? "支付后立即生效，永久有效" : "支付成功后自动开通，无需手动确认"}
                </dd>
              </div>
            </dl>

            {/* 权益：把「这 29 块买到什么」摊开在付款按钮旁边。
                文案全部来自 lib/membership-benefits，改额度只改那一处。 */}
            <div className="mt-5 border-t border-border pt-4">
              <p className="text-sm font-semibold text-card-foreground">本单包含</p>
              <ul className="mt-3 space-y-2.5">
                {benefits.map((b) => (
                  <li key={b.id} className="flex items-start gap-2">
                    <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" aria-hidden />
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-card-foreground">{b.label}</p>
                      <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                        {b.claim}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            </div>

            <p className="mt-4 text-[11px] leading-relaxed text-muted-foreground">
              虚拟商品，开通后即时生效。付款即表示同意
              <Link href="/terms" className="mx-0.5 text-primary hover:underline">
                用户协议
              </Link>
              。
            </p>
          </section>

          {/* 右：支付 */}
          <section className="order-1 flex flex-col items-center rounded-2xl border border-border bg-card p-5 md:order-2">
            {/* 通道要等到服务端返回 payment_channel 才确定，所以 loading 阶段只能给通用标题；
                文案里出现「微信」不是装饰 —— 用户要能确认自己是在用微信付钱，
                尤其 H5 通道会整页跳走，跳之前必须让人放心 */}
            <div className="flex w-full items-start justify-between gap-2">
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-card-foreground">
                  {!channelResolved
                    ? "正在准备支付…"
                    : provider === "alipay"
                      ? mockOrder
                        ? "支付宝支付（本地模拟）"
                        : paymentChannel === "alipay_qr"
                          ? "支付宝扫码支付"
                          : "支付宝支付"
                      : paymentChannel === "jsapi" && step !== "loading"
                        ? "微信内支付"
                        : "微信扫码支付"}
                </h2>
                {step === "ready" && (
                  <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                    {provider === "alipay"
                      ? mockOrder
                        ? "演示环境不会真的扣款，点「模拟支付成功」看后续界面"
                        : paymentChannel === "alipay_qr"
                          ? "打开支付宝「扫一扫」，扫描二维码完成付款"
                          : "已跳转支付宝收银台，请在新页面完成付款"
                      : paymentChannel === "jsapi"
                        ? "已调起微信收银台，请在微信内确认付款"
                        : "打开微信「扫一扫」，扫描二维码完成付款"}
                  </p>
                )}
              </div>
              {!channelResolved ? (
                // 渠道还没问出来（首屏 SSR + channels 请求在飞）——这里以前直接挂「微信支付」
                // 绿标，切到只开支付宝之后就成了首屏最扎眼的一句错话
                <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[11px] font-semibold text-muted-foreground">
                  <span className="h-1.5 w-1.5 rounded-full bg-muted-foreground/40" aria-hidden />
                  识别中
                </span>
              ) : provider === "alipay" ? (
                <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#1677FF]/10 px-2 py-0.5 text-[11px] font-semibold text-[#1677FF]">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#1677FF]" aria-hidden />
                  支付宝
                </span>
              ) : (
                <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#07C160]/10 px-2 py-0.5 text-[11px] font-semibold text-[#07C160]">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#07C160]" aria-hidden />
                  微信支付
                </span>
              )}
            </div>

            {/* 渠道切换条：以前只有「选择支付方式」那一步能选，选完就锁死在当前二维码，
                想换支付宝得去找角落里的「重新生成订单」（绝大多数人找不到）。
                切换即重新下单：一个订单号只挂一个渠道，旧单交给 order-sweep 过期即可。 */}
            {step === "ready" &&
              !mockOrder &&
              channels.filter((c) => !c.disabled).length > 1 && (
                <div className="mt-4 inline-flex rounded-full border border-border bg-muted/40 p-0.5">
                  {channels
                    .filter((c) => !c.disabled)
                    .map((c) => {
                      const active = provider === c.id
                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => {
                            if (active) return
                            setSelected(c.id)
                            void createOrder(c.id)
                          }}
                          className={`rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
                            active
                              ? c.id === "alipay"
                                ? "bg-[#1677FF] text-white"
                                : "bg-[#07C160] text-white"
                              : "text-muted-foreground hover:text-foreground"
                          }`}
                        >
                          {c.id === "alipay" ? "支付宝" : "微信支付"}
                        </button>
                      )
                    })}
                </div>
              )}

            <div className="mt-4 flex min-h-[240px] w-full items-center justify-center">
              {step === "blocked" && (
                <div className="w-full max-w-sm rounded-xl border border-border bg-card p-5 text-center">
                  <p className="text-sm font-semibold text-card-foreground">请到浏览器里完成支付</p>
                  <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                    微信里打不开支付宝收银台。点右上角「···」，选「在浏览器打开」，再回到这里付款即可。
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(window.location.href)
                    }}
                    className="mt-4 w-full rounded-lg border border-border px-4 py-2 text-sm font-medium transition-colors hover:border-primary hover:text-primary"
                  >
                    复制本页链接
                  </button>
                </div>
              )}

              {step === "choose" && (
                <div className="w-full max-w-xs space-y-2">
                  <p className="mb-3 text-center text-xs text-muted-foreground">
                    请选择支付方式
                  </p>
                  {channels.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      disabled={c.disabled}
                      onClick={() => {
                        if (c.disabled) return
                        setSelected(c.id)
                        void createOrder(c.id)
                      }}
                      aria-disabled={c.disabled || undefined}
                      className={`flex w-full items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3 text-left transition-colors ${
                        c.disabled
                          ? "cursor-not-allowed opacity-55"
                          : "hover:border-primary hover:bg-muted/40"
                      }`}
                    >
                      <span className="flex flex-col">
                        <span className="text-sm font-semibold text-card-foreground">
                          {c.label}
                        </span>
                        <span className="text-[11px] text-muted-foreground">{c.hint}</span>
                      </span>
                      {c.disabled ? (
                        <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold text-muted-foreground">
                          即将开通
                        </span>
                      ) : (
                        <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                      )}
                    </button>
                  ))}
                </div>
              )}

              {step === "loading" && (
                <div className="flex h-[240px] w-[240px] animate-pulse items-center justify-center rounded-xl bg-muted">
                  <Sparkles className="h-8 w-8 animate-spin text-muted-foreground" />
                </div>
              )}

              {/* 本地模拟支付宝：真实环境这里已经整页跳到支付宝了，
                  演示环境用一张假收银台把「付款成功 → 小票」这段走通。
                  刻意不发统计事件：假支付不应进转化率。 */}
              {step === "ready" && mockOrder && (
                <div className="flex w-full max-w-[300px] flex-col items-center gap-3 rounded-xl border-2 border-[#1677FF]/30 bg-[#1677FF]/5 p-5 text-center">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-[#1677FF] px-2.5 py-1 text-[11px] font-semibold text-white">
                    <span className="h-1.5 w-1.5 rounded-full bg-white/90" aria-hidden />
                    支付宝 · 本地模拟
                  </span>
                  <p className="text-2xl font-extrabold tabular-nums text-card-foreground">
                    {formatYuan(amountFen)}
                  </p>
                  <p className="text-[11px] leading-relaxed text-muted-foreground">
                    线上 PC 端显示支付宝二维码，手机端整页跳转到支付宝；
                    演示环境不扣款、不写库、不开通会员。
                  </p>
                  {paymentChannel === "alipay_qr" && qrDataUrl && (
                    <img
                      src={qrDataUrl}
                      alt="支付宝支付二维码（本地模拟）"
                      className="block h-[168px] w-[168px] rounded-lg border border-border bg-white p-1"
                    />
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      stopTimers()
                      setStep("paid")
                      setReceipt({
                        outTradeNo: order?.out_trade_no ?? "",
                        plan,
                        amountFen,
                        paidAt: new Date(),
                        originalAmountFen: order?.original_amount,
                        creditAmountFen: order?.credit_amount,
                      })
                    }}
                    className="w-full rounded-lg bg-[#1677FF] px-4 py-2.5 text-sm font-semibold text-white transition-opacity hover:opacity-90"
                  >
                    模拟支付成功
                  </button>
                  <button
                    type="button"
                    onClick={() => void createOrder(selected ?? "alipay")}
                    className="text-[11px] text-muted-foreground transition-colors hover:text-foreground"
                  >
                    重新生成订单
                  </button>
                </div>
              )}

              {step === "ready" && !mockOrder && (paymentChannel === "native" || paymentChannel === "alipay_qr") && qrDataUrl && (
                <div className="flex flex-col items-center gap-2">
                  <div
                    className={`rounded-xl border-2 bg-card p-2 ${
                      provider === "alipay" ? "border-[#1677FF]/30" : "border-border"
                    }`}
                  >
                    <img
                      src={qrDataUrl}
                      alt={provider === "alipay" ? "支付宝支付二维码" : "微信支付二维码"}
                      className="block h-[208px] w-[208px]"
                    />
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {provider === "alipay" ? "请用支付宝扫一扫" : "请用微信扫一扫"}
                  </p>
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
                        void createOrder(selected ?? undefined)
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
                    onClick={() => void createOrder(selected ?? undefined)}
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
                    onClick={() => void createOrder(selected ?? undefined)}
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
                {/* 说「订单」而不是「二维码」：微信内支付根本没有二维码，
                    过期重来会重新下单，用户得知道是这个订单号失效了 */}
                订单有效期 {hrs > 0 ? `${hrs}:` : ""}
                {String(mins).padStart(2, "0")}:{String(secs).padStart(2, "0")}
              </p>
            )}

            <p className="mt-3 flex items-start gap-1.5 text-[11px] leading-relaxed text-muted-foreground">
              <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              {/* 这句不在 step==="ready" 里，是常驻页脚：渠道未知时不能写「由微信支付完成收款」，
                  否则首屏（渠道接口还没回来）就先说了句错的 */}
              {!channelResolved
                ? "支付成功后自动开通，无需手动确认"
                : `由${provider === "alipay" ? "支付宝" : "微信支付"}完成收款，支付成功后自动开通，无需手动确认`}
            </p>

            {/* 用户要求（2026-11）：虚拟商品不支持退款必须在购买页最下方写清楚，
                有争议引导到客服。放在这里而不是仅条款页 —— 条款页没人看。 */}
            <p className="mt-1.5 text-[11px] leading-relaxed text-muted-foreground/80">
              虚拟商品，开通后不支持退款；如有争议请联系客服协商处理。
            </p>
          </section>
        </div>
      )}
      <PartnerInviteGateModal
        open={inviteGateOpen}
        onClose={() => setInviteGateOpen(false)}
        onBound={() => {
          inviteAllowedRef.current = true
          setInviteGateOpen(false)
          void createOrder(pendingChannelRef.current)
        }}
      />
    </div>
  )
}
