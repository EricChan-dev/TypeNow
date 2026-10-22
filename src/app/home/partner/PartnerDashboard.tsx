"use client"

import { useState, useEffect, useRef, useCallback, Suspense } from "react"
import { toast } from "sonner"
import QRCode from "qrcode"
import { ChevronRight, ArrowLeft, AlertTriangle } from "lucide-react"
import { PaymentSuccessModal } from "@/components/payment/PaymentSuccessModal"
import { BRAND } from "@/lib/brand"
import {
  ATTRIBUTION_WINDOW_DAYS,
  COMMISSION_RATE,
  COMMISSION_TYPE_LABELS,
  COMMISSION_COOLING_DAYS,
  WITHDRAW_MIN_FEN,
  commissionPercent,
  fmtFen as fmt,
  withdrawProgress,
} from "@/lib/partner-rules"
import {
  PROMOTION_MATERIALS_VERSION,
  buildCopyText,
  materialsForPlatform,
  ruleForPlatform,
  type PromotionMaterial,
  type PromotionPlatform,
} from "@/lib/promotion-materials"

interface DashboardData {
  inviteCode: string
  hasWechat: boolean
  totalEarned: number
  available: number
  cooling: number
  /** 未抵扣的退款回扣欠款（分） */
  debt: number
  referredCount: number
  paidCount: number
  /** 提现额度（服务端下发，前端只展示，不参与任何资金判断） */
  limits?: {
    mode: "review" | "wechat"
    maxFen: number
    dailyMaxFen: number
    remainingTodayFen: number
  }
  /** 今日已提交的提现总额（分） */
  todayFeeFen?: number
  /** 佣金兑换会员：能换几天 + 每天单价（分） */
  redeem?: {
    fenPerDay: number
    days: number
  }
  pendingConfirm?: {
    outBillNo: string
    amount: number
    state: string | null
    createdAt: string
  } | null
}

interface Commission {
  id: string
  commissionAmount: number
  commissionType: "first" | "renewal"
  status: string
  availableAt: string
  createdAt: string
  referredUserPhone: string | null
}

/** 我邀请的人（见 /api/partner/invites）。 */
interface Invite {
  userId: string
  phone: string | null
  name: string | null
  registeredAt: string
  practiced: boolean
  paid: boolean
  /** 归因窗口剩余天数；已付费的人为 null */
  daysLeft: number | null
  expired: boolean
}

interface InviteSummary {
  total: number
  paidCount: number
  pendingCount: number
  /** 未付费**且**归因窗口还没过期 —— 现在值得花时间跟进的那批 */
  pendingInWindow: number
}

/**
 * 平台展示顺序：**微信排第一**。
 *
 * 微信是唯一可以自由放链接和二维码的场景，也就是唯一能把人直接带到产品的场景；
 * 小红书/抖音只能做"内容种草 + 让人自己去搜"。推广员的时间应该先花在转化率最高的地方，
 * 所以素材默认打开微信这一栏。
 */
const PLATFORM_ORDER: PromotionPlatform[] = ["微信", "小红书", "抖音"]

/** 归因窗口的中文标签。数值来自 lib/partner-rules，这里只负责显示。 */
const ATTRIBUTION_WINDOW_LABEL = `${ATTRIBUTION_WINDOW_DAYS} 天`

export default function PartnerDashboard() {
  const [data, setData] = useState<DashboardData | null>(null)
  const [commissions, setCommissions] = useState<Commission[]>([])
  const [withdrawals, setWithdrawals] = useState<
    {
      id: string
      amount: number
      status: string
      createdAt: string
      completedAt?: string | null
      partnerTradeNo?: string | null
      wxTransferId?: string | null
      handledAt?: string | null
      handledNote?: string | null
      failReason?: string | null
    }[]
  >([])
  const [invites, setInvites] = useState<Invite[]>([])
  const [inviteSummary, setInviteSummary] = useState<InviteSummary | null>(null)
  const [tab, setTab] = useState<"link" | "poster" | "scripts">("link")
  const [materialPlatform, setMaterialPlatform] = useState<PromotionPlatform>("微信")
  const [detailPanel, setDetailPanel] = useState<"withdrawals" | "commissions" | "invites" | null>(null)
  const [withdrawing, setWithdrawing] = useState(false)
  const [withdrawAmount, setWithdrawAmount] = useState("")
  // 记录「上一次自动填入」的值：用户没改过它时，余额变化后允许覆盖；
  // 用户手改过就绝不覆盖（否则填到一半的金额被刷掉，比不预填更糟）。
  const autoAmountRef = useRef("")
  // 从「提现待确认」模板消息跳进来时（?confirm=1），只自动拉起一次确认页
  const autoConfirmRef = useRef(false)
  const [redeeming, setRedeeming] = useState(false)
  // 提现记录里展开看打款详情的那一条（微信转账单号 / 到账时间 / 人工核对）
  const [openWithdrawal, setOpenWithdrawal] = useState<string | null>(null)
  const [posterUrl, setPosterUrl] = useState<string | null>(null)
  const [generatingPoster, setGeneratingPoster] = useState(false)
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    fetch("/api/partner/dashboard")
      .then((r) => r.json())
      .then((d) => applyDashboard(d))
      .catch(() => toast.error("加载数据失败"))

    fetch("/api/partner/commissions")
      .then((r) => r.json())
      .then((d) => setCommissions(d.data ?? []))

    fetch("/api/partner/withdrawals")
      .then((r) => r.json())
      .then((d) => setWithdrawals(d.data ?? []))

    // 待付费邀请记录 —— 推广员唯一能自己动手做转化的抓手（见 invites 路由的注释）
    fetch("/api/partner/invites")
      .then((r) => r.json())
      .then((d) => { setInvites(d.data ?? []); setInviteSummary(d.summary ?? null) })
      .catch(() => { /* 列表拿不到不影响主流程，不打断 */ })
  }, [])

  /**
   * 收下看板数据，并顺手把「本次最多能提」预填到金额框。
   *
   * 为什么要预填：输入框旁边原来写着「最低 ¥10.00」，用户（包括我们自己）就会
   * 顺手填 10 元 —— 但佣金是整笔占用的，只有一笔 ¥17.40 时填 10 会直接报
   * 「不够整笔提取」。预填 + 「全部」按钮从源头避免这个误用。
   *
   * 只在用户没改过金额时覆盖（autoAmountRef 记住上一次自动值）：
   * 用户手填的数字不能被余额刷新冲掉。
   *
   * 刻意不写成 useEffect：在 effect 里同步 setState 会触发
   * react-hooks/set-state-in-effect（React Compiler 会拒绝优化），而这里本来
   * 就只在数据落地的回调里执行一次，放进同一个函数更直白。
   */
  function applyDashboard(d: DashboardData) {
    setData(d)
    const p = withdrawProgress(d.available ?? 0, d.debt ?? 0)
    const max = Math.max(
      0,
      Math.min(
        p.payableFen,
        d.limits?.maxFen ?? p.payableFen,
        d.limits?.remainingTodayFen ?? p.payableFen,
      ),
    )
    const text = max >= WITHDRAW_MIN_FEN ? (max / 100).toFixed(2) : ""
    setWithdrawAmount((prev) => (prev === "" || prev === autoAmountRef.current ? text : prev))
    autoAmountRef.current = text
  }

  const inviteLink = data?.inviteCode
    ? `${typeof window !== "undefined" ? window.location.origin : ""}/ref/${data.inviteCode}`
    : ""

  function copyLink() {
    if (!inviteLink) return
    navigator.clipboard.writeText(inviteLink).then(() => toast.success("邀请链接已复制"))
  }

  /**
   * 复制素材。
   *
   * 走 `buildCopyText` 而不是自己拼链接：小红书禁止发布站外链接/二维码
   * （《交易导流违规管理细则》，处罚可到永久封禁账号），所以那里**必须**省略链接。
   * 省略时要如实告诉推广员，而不是静默丢掉 —— 否则他会以为链接已经在里面了。
   */
  function copyMaterial(m: PromotionMaterial, which: "skeleton" | "example") {
    const raw = which === "skeleton"
      ? m.skeleton.map((s, i) => `${i + 1}. ${s}`).join("\n")
      : m.example
    const { text, linkIncluded } = buildCopyText(raw, m.platform, inviteLink)
    navigator.clipboard.writeText(text).then(() => {
      if (linkIncluded) {
        toast.success("已复制（含你的邀请链接）")
      } else {
        toast.success(`${m.platform}不能放链接，已只复制文字 —— 请引导对方搜索「${BRAND.searchKeyword}」`)
      }
    })
  }

  const generatePoster = useCallback(async () => {
    if (!data?.inviteCode || !canvasRef.current) return
    setGeneratingPoster(true)
    try {
      const canvas = canvasRef.current
      const ctx = canvas.getContext("2d")!
      canvas.width = 750
      canvas.height = 1334

      // Background gradient
      const grad = ctx.createLinearGradient(0, 0, 0, 1334)
      grad.addColorStop(0, "#0a0a0a")
      grad.addColorStop(1, "#1a0a00")
      ctx.fillStyle = grad
      ctx.fillRect(0, 0, 750, 1334)

      // Brand name。
      //
      // canvas 不会等网页字体加载完 —— 不等的话，首次点「生成海报」时字体还没
      // 就绪，ctx.font 会静默落回系统字体（系统里并没有装站酷快乐体，所以是
      // 彻底的降级，而且不报任何错）。这里显式等一下；字体已在字体栈里，
      // 通常前面几个页面已经加载过，这一行几乎不耗时。
      await document.fonts.load("64px 'TypeNow Brand'", BRAND.lockup)
      ctx.fillStyle = "#ffffff"
      ctx.font = "64px 'TypeNow Brand', system-ui"
      ctx.textAlign = "center"
      ctx.fillText(BRAND.lockup, 375, 200)

      ctx.fillStyle = "rgba(255,255,255,0.5)"
      ctx.font = "32px system-ui"
      ctx.fillText("AI 全程陪练，打字练就地道英语", 375, 260)

      // Divider
      ctx.fillStyle = "rgba(255,255,255,0.1)"
      ctx.fillRect(60, 310, 630, 1)

      // Invite text
      ctx.fillStyle = "rgba(255,255,255,0.7)"
      ctx.font = "36px system-ui"
      ctx.fillText("我的朋友邀请你加入", 375, 400)

      // QR Code
      const qrDataUrl = await QRCode.toDataURL(inviteLink, {
        width: 300,
        margin: 2,
        color: { dark: "#000000", light: "#ffffff" },
      })
      const qrImg = new Image()
      await new Promise<void>((res) => { qrImg.onload = () => res(); qrImg.src = qrDataUrl })
      ctx.fillStyle = "#ffffff"
      ctx.roundRect(375 - 170, 440, 340, 340, 16)
      ctx.fill()
      ctx.drawImage(qrImg, 375 - 150, 460, 300, 300)

      // Invite code
      ctx.fillStyle = "rgba(245,158,11,0.9)"
      ctx.font = "bold 40px monospace"
      ctx.fillText(data.inviteCode, 375, 860)

      ctx.fillStyle = "rgba(255,255,255,0.4)"
      ctx.font = "28px system-ui"
      ctx.fillText("扫码注册 · 免费体验", 375, 920)

      // Features
      const features = ["AI 智能拆句练习", "音标 + 词性即时反馈", "科学间隔复习"]
      features.forEach((f, i) => {
        ctx.fillStyle = "rgba(255,255,255,0.5)"
        ctx.font = "26px system-ui"
        ctx.fillText(`✓  ${f}`, 375, 1020 + i * 60)
      })

      setPosterUrl(canvas.toDataURL("image/png"))
    } catch (e) {
      toast.error("海报生成失败")
      console.error(e)
    } finally {
      setGeneratingPoster(false)
    }
  }, [data?.inviteCode, inviteLink])

  async function handleWithdraw() {
    if (!withdrawAmount.trim()) {
      toast.error("请输入提现金额")
      return
    }
    setWithdrawing(true)
    try {
      const res = await fetch("/api/partner/withdraw", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amount: withdrawAmount }),
      })
      const d = await res.json()
      if (!res.ok) throw new Error(d.error || "提现失败")
      // 提现不再同步打款：只落 pending 单，等审核/批量出款。
      // 绝不谎报「已到账」。
      if (d.awaitingReview) {
        toast.info(d.message || "提现已提交，平台审核通过后转账到微信零钱")
      } else {
        toast.success(d.message || `提现已提交 ${fmt(d.amount ?? 0)}，1 个工作日内到账`)
      }
      // 提现会同时改动三处数据，三个接口都得重新拉：
      //   dashboard   —— 可提现余额（佣金行被占用后归零）
      //   withdrawals —— 新落下的 pending 单。不重拉这一个，列表就一直停在进页面时的
      //                  快照，用户刚提交完点「提现记录」看到的还是「暂无提现记录」
      //   commissions —— 被占用的佣金行状态从 available 变成 withdrawn
      // 之前只重拉了 dashboard，于是「提现成功、记录里却查不到」。
      const [refreshed, withdrawalsRes, commissionsRes] = await Promise.all([
        fetch("/api/partner/dashboard").then((r) => r.json()),
        fetch("/api/partner/withdrawals").then((r) => r.json()).catch(() => null),
        fetch("/api/partner/commissions").then((r) => r.json()).catch(() => null),
      ])
      applyDashboard(refreshed)
      if (withdrawalsRes) setWithdrawals(withdrawalsRes.data ?? [])
      if (commissionsRes) setCommissions(commissionsRes.data ?? [])
      // 提交成功后清空：余额已被占用，留着旧数字会让人以为还能再提一次。
      // 同时清掉 autoAmountRef，让预填逻辑在下次余额到账时能重新填入。
      setWithdrawAmount("")
      autoAmountRef.current = ""
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "提现失败")
    } finally {
      setWithdrawing(false)
    }
  }

  const [confirming, setConfirming] = useState(false)

  async function handleConfirmTransfer() {
    if (!data?.pendingConfirm) return
    if (!/MicroMessenger/i.test(navigator.userAgent)) {
      toast.info("请在微信内打开推广中心完成确认收款")
      return
    }
    setConfirming(true)
    try {
      const res = await fetch("/api/partner/withdraw/confirm-package")
      const payload = await res.json()
      if (!res.ok) throw new Error(payload.error || "查询提现状态失败")
      if (payload.state !== "WAIT_USER_CONFIRM" && payload.state !== "TRANSFERING") {
        toast.info(payload.state === "SUCCESS" ? "这笔提现已到账" : `当前状态：${payload.state || "待更新"}`)
        const refreshed = await fetch("/api/partner/dashboard").then((r) => r.json())
        applyDashboard(refreshed)
        return
      }
      if (!payload.packageInfo) {
        toast.info(payload.message || "请从微信服务通知进入确认页面")
        return
      }
      const invoke = () => {
        const bridge = (window as Window & { WeixinJSBridge?: { invoke: (name: string, args: Record<string, string>, cb: (result: { err_msg?: string }) => void) => void } }).WeixinJSBridge
        if (!bridge) {
          toast.info("请在微信内重新打开本页后确认收款")
          return
        }
        bridge.invoke("requestMerchantTransfer", {
          mchId: payload.mchId,
          appId: payload.appId,
          package: payload.packageInfo,
        }, (result) => {
          if (result.err_msg === "requestMerchantTransfer:ok") {
            toast.success("已发起确认，请等待微信完成到账")
          } else {
            toast.info(`微信确认未完成：${result.err_msg || "请稍后重试"}`)
          }
        })
      }
      if ((window as Window & { WeixinJSBridge?: unknown }).WeixinJSBridge) invoke()
      else document.addEventListener("WeixinJSBridgeReady", invoke, { once: true })
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "确认收款失败")
    } finally {
      setConfirming(false)
    }
  }

  /**
   * 用佣金兑换会员时长（不发钱、只加天数）。
   *
   * 这是提现之外的第二个出口：额度不够、或者用户更想要会员时用它。
   * 服务端把**全部**可提现佣金一次性换成天数，所以这里先让用户确认一次，
   * 兑换不可撤销。
   */
  async function handleRedeem() {
    const days = data?.redeem?.days ?? 0
    if (days < 1) return
    const ok = window.confirm(
      `用全部可提现佣金兑换 ${days} 天会员？兑换后佣金会清零，且不可撤销。`,
    )
    if (!ok) return
    setRedeeming(true)
    try {
      const res = await fetch("/api/partner/redeem", { method: "POST" })
      const d = await res.json()
      if (!res.ok) throw new Error(d.error || "兑换失败")
      toast.success(`已兑换 ${d.days} 天会员`)
      const refreshed = await fetch("/api/partner/dashboard").then((r) => r.json())
      applyDashboard(refreshed)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "兑换失败")
    } finally {
      setRedeeming(false)
    }
  }

  /**
   * 从公众号模板消息进来时自动拉起确认收款页。
   *
   * 模板消息的跳转地址是 `/home/partner?confirm=1`：用户点消息 → 落到推广中心 →
   * 这里自动查一次包并调起微信确认页，少一次「找到黄色提示再点按钮」。
   * 只自动触发一次；失败就回落到页面上的手动按钮，不反复弹。
   */
  useEffect(() => {
    if (autoConfirmRef.current) return
    if (!data?.pendingConfirm) return
    if (typeof window === "undefined") return
    if (new URLSearchParams(window.location.search).get("confirm") !== "1") return
    autoConfirmRef.current = true
    // 微任务里再调：effect 内同步 setState 会触发
    // react-hooks/set-state-in-effect（handleConfirmTransfer 一进来就 setConfirming）。
    queueMicrotask(() => {
      void handleConfirmTransfer()
    })
    // handleConfirmTransfer 是稳定的页面内函数，只依赖 data.pendingConfirm 是否出现
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data])

  if (!data) {
    return (
      <div className="min-h-full flex items-center justify-center">
        <div className="text-muted-foreground text-sm">加载中...</div>
      </div>
    )
  }

  const conversionRate = data.referredCount > 0
    ? ((data.paidCount / data.referredCount) * 100).toFixed(1)
    : "0.0"

  const progress = withdrawProgress(data.available, data.debt)
  /**
   * 本次最多能提多少：三个上限取最小。
   *   · 抵扣欠款后的应付额（服务端口径）
   *   · 单笔上限（个体工商户默认 200 元）
   *   · 今日剩余额度（单日默认 200 元）
   * 这只是展示值，真正的选取由服务端按佣金行做，前端不参与资金判断。
   */
  const maxThisTime = Math.max(
    0,
    Math.min(
      progress.payableFen,
      data.limits?.maxFen ?? progress.payableFen,
      data.limits?.remainingTodayFen ?? progress.payableFen,
    ),
  )
  // 输入框「全部」按钮要填的值；余额不足 ¥10（业务下限）时为空
  const allAmountText = maxThisTime >= WITHDRAW_MIN_FEN ? (maxThisTime / 100).toFixed(2) : ""
  const platformMaterials = materialsForPlatform(materialPlatform)
  const platformRule = ruleForPlatform(materialPlatform)

  return (
    // min-h-full 而不是 min-h-screen：页面现在住在 `.ref-mainbox` 里，
    // 那个盒子本身已经比视口矮（要减去外框的 margin 与内边距），
    // 再撑一个 100vh 会固定多出一条滚动条。
    <div className="min-h-full text-foreground pb-20">
      <canvas ref={canvasRef} className="hidden" />

      <div className="max-w-lg mx-auto px-3 pt-5 flex flex-col gap-4 sm:px-4 sm:pt-8 sm:gap-6">
        <div className="text-xl font-bold sm:text-2xl">推广中心</div>

        {/* Stats */}
        <div className="grid grid-cols-2 gap-2 sm:gap-3">
          <StatCard label="累计佣金" value={fmt(data.totalEarned)} onClick={() => setDetailPanel("commissions")} clickable />
          {/* 有退款回扣时，"可提现"要给真正能拿到手的数，否则用户按毛利去提会被扣 */}
          <StatCard
            label="可提现余额"
            value={fmt(data.debt > 0 ? Math.max(0, data.available - progress.offsetFen) : data.available)}
            sub={data.debt > 0 ? `另有 ${fmt(data.debt)} 退款回扣待抵扣` : undefined}
            accent
          />
          <StatCard label="待生效" value={fmt(data.cooling)} sub={`${COMMISSION_COOLING_DAYS}天冷静期`} />
          <StatCard
            label="邀请注册"
            value={String(data.referredCount)}
            sub={`付费 ${data.paidCount} 人 · 转化 ${conversionRate}%`}
            onClick={() => setDetailPanel("invites")}
            clickable
          />
        </div>

        {/* Material tabs */}
        <div className="bg-muted/40 border border-border rounded-2xl overflow-hidden">
          <div className="flex border-b border-border">
            {([["link", "邀请链接"], ["poster", "分享海报"], ["scripts", "推广素材"]] as const).map(([key, label]) => (
              <button
                key={key}
                onClick={() => setTab(key)}
                className={`flex-1 py-2.5 text-[13px] font-medium transition-colors sm:py-3 sm:text-sm ${tab === key ? "text-foreground border-b-2 border-foreground" : "text-muted-foreground"}`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="p-3 sm:p-4">
            {tab === "link" && (
              <div className="flex flex-col gap-3">
                <div className="bg-muted/60 rounded-xl p-2.5 text-[12.5px] text-foreground/70 font-mono break-all sm:p-3 sm:text-sm">{inviteLink}</div>
                <button onClick={copyLink} className="w-full py-2.5 rounded-xl bg-foreground text-background font-medium text-[13px] hover:bg-foreground/90 transition-colors sm:py-3 sm:text-sm">
                  复制邀请链接
                </button>
                <div className="text-xs text-muted-foreground/70 text-center">邀请码：{data.inviteCode}</div>
                <div className="text-xs text-muted-foreground/60 text-center leading-relaxed">
                  被推荐人注册后 {ATTRIBUTION_WINDOW_LABEL} 内付款：推荐畅学版，首单拿订单实付金额的{" "}
                  {commissionPercent(COMMISSION_RATE.subscription.first)}%、续签拿{" "}
                  {commissionPercent(COMMISSION_RATE.subscription.renewal)}%；推荐合伙人版，固定拿{" "}
                  {commissionPercent(COMMISSION_RATE.partner.first)}%。
                </div>
              </div>
            )}

            {tab === "poster" && (
              <div className="flex flex-col gap-3">
                {posterUrl ? (
                  <>
                    <img src={posterUrl} alt="分享海报" className="w-full rounded-xl" />
                    <p className="text-xs text-muted-foreground text-center">长按图片保存到相册</p>
                    <button onClick={() => setPosterUrl(null)} className="text-xs text-muted-foreground/70 text-center">重新生成</button>
                  </>
                ) : (
                  <button
                    onClick={generatePoster}
                    disabled={generatingPoster}
                    className="w-full py-3 rounded-xl bg-foreground text-background font-medium text-sm hover:bg-foreground/90 disabled:opacity-50 transition-colors"
                  >
                    {generatingPoster ? "生成中..." : "生成分享海报"}
                  </button>
                )}
                {/* 海报里带二维码，而小红书明令禁止二维码/水印 —— 必须在这里说清楚，
                    否则等于平台在教推广员踩线（处罚可到永久封禁账号）。 */}
                <div className="bg-amber-500/10 border border-amber-500/20 rounded-xl p-3 text-xs text-amber-400 leading-relaxed">
                  这张海报<b>带二维码</b>，只能用在<b>微信朋友圈 / 私聊</b>。
                  小红书明令禁止二维码、水印与站外链接，发在那里会被限流甚至封号 ——
                  小红书请改用「推广素材」里的小红书版本。
                </div>
              </div>
            )}

            {tab === "scripts" && (
              <div className="flex flex-col gap-3">
                {/* 平台切换：默认微信（唯一能直接放链接的场景） */}
                <div className="flex gap-2">
                  {PLATFORM_ORDER.map((p) => (
                    <button
                      key={p}
                      onClick={() => setMaterialPlatform(p)}
                      className={`flex-1 py-2 rounded-lg text-xs font-medium transition-colors ${
                        materialPlatform === p
                          ? "bg-foreground text-background"
                          : "bg-muted/60 text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {p}
                    </button>
                  ))}
                </div>

                {/* 该平台的红线。asOf 必须显示 —— 平台规则会变，
                    一张不标日期的"红线表"比没有更危险。 */}
                {platformRule && (
                  <div
                    className={`rounded-xl p-3 text-xs leading-relaxed border ${
                      platformRule.linkAllowed
                        ? "bg-emerald-500/10 border-emerald-500/20 text-emerald-400"
                        : "bg-amber-500/10 border-amber-500/20 text-amber-400"
                    }`}
                  >
                    <div className="flex items-center gap-1.5 font-medium">
                      <AlertTriangle className="h-3.5 w-3.5" />
                      {platformRule.linkAllowed ? "可以放链接和二维码" : "不能放链接，也不能放二维码"}
                    </div>
                    <p className="mt-1 opacity-90">{platformRule.note}</p>
                    <p className="mt-1 opacity-60">{platformRule.asOf}</p>
                  </div>
                )}

                {platformMaterials.map((m) => (
                  <div key={m.id} className="bg-muted/60 rounded-xl p-4 flex flex-col gap-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs text-muted-foreground font-medium">{m.scene}</span>
                      <button
                        onClick={() => copyMaterial(m, "example")}
                        className="text-xs text-sky-400 hover:text-sky-300"
                      >
                        复制示例
                      </button>
                    </div>

                    {/* 骨架：告诉推广员"按什么顺序说"，不是让他抄 */}
                    <div className="flex flex-col gap-1.5">
                      <span className="text-[11px] text-muted-foreground/70">按这个结构用自己的话写：</span>
                      {m.skeleton.map((s, i) => (
                        <div key={i} className="flex gap-2 text-xs text-foreground/70 leading-relaxed">
                          <span className="text-muted-foreground/50 shrink-0">{i + 1}.</span>
                          <span>{s}</span>
                        </div>
                      ))}
                    </div>

                    <div className="border-t border-border/50 pt-3">
                      <span className="text-[11px] text-muted-foreground/70">示例（记得改成你自己的话）：</span>
                      <p className="text-sm text-foreground/70 leading-relaxed whitespace-pre-line mt-1">{m.example}</p>
                    </div>

                    <details className="text-xs">
                      <summary className="text-muted-foreground/70 cursor-pointer">为什么这样写</summary>
                      <p className="text-foreground/60 leading-relaxed mt-2">{m.why}</p>
                    </details>

                    <div className="bg-red-500/5 border border-red-500/15 rounded-lg p-2.5 flex flex-col gap-1">
                      {m.avoid.map((a, i) => (
                        <div key={i} className="flex gap-1.5 text-[11px] text-red-400/80 leading-relaxed">
                          <span className="shrink-0">·</span>
                          <span>{a}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}

                <div className="text-[11px] text-muted-foreground/50 text-center">
                  素材库版本 {PROMOTION_MATERIALS_VERSION} · 不要承诺收益或收入，只需如实描述你自己的使用体验
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Withdraw */}
        <div className="bg-muted/40 border border-border rounded-2xl p-4 flex flex-col gap-4">
          <div className="flex items-center justify-between">
            <span className="font-medium">申请提现</span>
            <button onClick={() => setDetailPanel("withdrawals")} className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors">
              提现记录 <ChevronRight className="h-3 w-3" />
            </button>
          </div>

          {/*
            提现说明。**已经没有 ¥50 门槛了**（用户要求"无门槛提现"），
            但要区分两种不可提的状态，它们给用户的下一步完全不同：
              · 一分钱都还没有 → 说明佣金怎么来（好友付费后进 15 天冷静期）
              · 有余额但低于通道下限（¥0.10）→ 说明是微信单笔最低，不是我们设的门槛
            只把一个灰按钮摆在那里，赚了 ¥14.9 的推广员只会得出"这是骗人的"。
          */}
          {data.pendingConfirm && (
            <div className="bg-amber-500/10 border border-amber-500/20 rounded-xl p-3 text-xs text-amber-300 leading-relaxed">
              <div className="flex items-center justify-between gap-3">
                <span>有一笔 {fmt(data.pendingConfirm.amount)} 提现待确认收款。</span>
                <button
                  type="button"
                  onClick={handleConfirmTransfer}
                  disabled={confirming}
                  className="shrink-0 rounded-lg bg-amber-400 px-3 py-1.5 text-black font-medium disabled:opacity-50"
                >
                  {confirming ? "查询中…" : "确认收款"}
                </button>
              </div>
              <p className="mt-1 text-amber-200/70">请在微信内打开本页完成确认；微信回调/查单确认后才会显示已到账。</p>
            </div>
          )}

          {data.debt > 0 && (
            <div className="bg-rose-500/10 border border-rose-500/20 rounded-xl p-3 text-xs text-rose-300 leading-relaxed">
              {progress.debtRemainingFen > 0 ? (
                <>
                  有 <b>{fmt(data.debt)}</b> 退款回扣待抵扣：可提现 {fmt(data.available)} 还不够抵，
                  还差 <b>{fmt(progress.debtRemainingFen)}</b> 佣金才能抵扣完。抵扣完之前无法提现。
                </>
              ) : (
                <>
                  本次提现将先抵扣 <b>{fmt(progress.offsetFen)}</b> 退款回扣（剩余欠款 {fmt(data.debt)} 里的一部分），
                  实际到账 <b>{fmt(progress.payableFen)}</b>。
                </>
              )}
            </div>
          )}

          {!progress.canWithdraw && progress.debtRemainingFen === 0 && (
            <div className="bg-sky-500/10 border border-sky-500/20 rounded-xl p-3 text-xs text-sky-400 leading-relaxed">
              {progress.hasBalance ? (
                <>
                  可提现 <b>{fmt(data.available)}</b>，再累计 <b>{fmt(progress.shortfallFen)}</b> 就能提
                  （微信单笔转账最低 {fmt(WITHDRAW_MIN_FEN)}）。提现不设门槛，不要求攒到固定金额。
                </>
              ) : (
                <>
                  暂无佣金可提。好友通过你的链接付费后佣金入账，{COMMISSION_COOLING_DAYS} 天冷静期结束即可提现，不设最低金额。
                </>
              )}
              {data.cooling > 0 && (
                <> 另有 {fmt(data.cooling)} 在 {COMMISSION_COOLING_DAYS} 天冷静期内，到期后自动转为可提现。</>
              )}
            </div>
          )}

          {!data.hasWechat && (
            <div className="bg-amber-500/10 border border-amber-500/20 rounded-xl p-3 text-xs text-amber-400 leading-relaxed">
              <div>请尽快绑定微信，避免影响佣金结算；提现将转入微信零钱。</div>
              <a href="/home/settings" className="inline-block mt-1.5 underline underline-offset-2">立即绑定微信</a>
            </div>
          )}
          <div className="flex gap-2">
            <div className="flex-1 flex items-center gap-2 bg-muted/60 border border-border rounded-xl py-2.5 px-3">
              <span className="text-muted-foreground text-sm">¥</span>
              <input
                inputMode="decimal"
                value={withdrawAmount}
                onChange={(e) => setWithdrawAmount(e.target.value)}
                placeholder={(maxThisTime / 100).toFixed(2)}
                aria-label="提现金额"
                className="min-w-0 flex-1 bg-transparent text-sm font-medium outline-none"
              />
              {/* 「全部」：佣金整笔占用，余额常常只有一两笔，
                  手动填小额会直接触发「不够整笔提取」。一键填满最省事。 */}
              <button
                type="button"
                onClick={() => setWithdrawAmount(allAmountText)}
                disabled={!allAmountText}
                className="shrink-0 text-[11px] text-muted-foreground hover:text-foreground underline underline-offset-2 disabled:opacity-40 disabled:no-underline transition-colors"
              >
                全部
              </button>
            </div>
            <button
              onClick={handleWithdraw}
              disabled={withdrawing || !data.hasWechat || !progress.canWithdraw || maxThisTime < WITHDRAW_MIN_FEN}
              className="px-5 py-3 rounded-xl bg-foreground text-background font-medium text-sm hover:bg-foreground/90 disabled:opacity-40 transition-colors whitespace-nowrap"
            >
              {withdrawing ? "处理中" : "提现"}
            </button>
          </div>
          <p className="text-xs text-muted-foreground/70">
            提现最低 {fmt(WITHDRAW_MIN_FEN)}；佣金按整笔占用、不能拆开提，余额不足一笔时请直接点「全部」。提交后 T+1 审核，1 个工作日内转账到微信零钱（单笔上限 {fmt(data.limits?.maxFen ?? 0)}、今日剩余 {fmt(data.limits?.remainingTodayFen ?? 0)}）。
          </p>
          {/* 第二个出口：不发钱、只加会员天数。额度不够或更想要会员时用它 */}
          {data.redeem && data.redeem.days > 0 && (
            <button
              onClick={handleRedeem}
              disabled={redeeming}
              className="self-start text-xs text-muted-foreground hover:text-foreground underline underline-offset-2 disabled:opacity-40 transition-colors"
            >
              {redeeming
                ? "兑换中…"
                : `或兑换 ${data.redeem.days} 天会员（按 ${fmt(data.redeem.fenPerDay)}/天折算，不扣手续费）`}
            </button>
          )}
        </div>

      </div>

      {/* Detail Panel — slide-over */}
      {detailPanel && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={() => setDetailPanel(null)} />
          <div className="relative w-full sm:w-[400px] h-full bg-card border-l border-border shadow-2xl overflow-y-auto animate-slidein">
            <div className="flex items-center justify-between px-4 py-3 border-b border-border sticky top-0 bg-card z-10">
              <button onClick={() => setDetailPanel(null)} className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
                <ArrowLeft className="h-4 w-4" />
                返回
              </button>
              <span className="text-sm font-semibold">
                {detailPanel === "withdrawals" ? "提现记录" : detailPanel === "commissions" ? "佣金明细" : "邀请记录"}
              </span>
              <div className="w-12" />
            </div>

            <div className="p-4">
              {detailPanel === "withdrawals" && (
                withdrawals.length === 0 ? (
                  <p className="text-sm text-muted-foreground text-center py-12">暂无提现记录</p>
                ) : (
                  <div className="flex flex-col gap-2">
                    {withdrawals.map((w) => {
                      const view = withdrawStatusView(w.status)
                      const open = openWithdrawal === w.id
                      return (
                        <div key={w.id} className="bg-muted/40 border border-border rounded-xl p-3">
                          <button
                            type="button"
                            onClick={() => setOpenWithdrawal(open ? null : w.id)}
                            className="w-full flex items-center justify-between text-left"
                            aria-expanded={open}
                          >
                            <div>
                              <span className="text-sm text-foreground/80">{fmt(w.amount)}</span>
                              <div className="text-xs text-muted-foreground/70 mt-0.5">
                                {new Date(w.createdAt).toLocaleDateString()}
                              </div>
                            </div>
                            <span className="flex items-center gap-1.5">
                              <span className={`text-xs px-2 py-0.5 rounded-full ${view.className}`}>
                                {view.label}
                              </span>
                              <ChevronRight
                                className={`h-3 w-3 text-muted-foreground/60 transition-transform ${open ? "rotate-90" : ""}`}
                              />
                            </span>
                          </button>
                          {view.hint ? (
                            <p className="text-[11px] text-muted-foreground/70 mt-1.5 leading-relaxed">
                              {view.hint}
                            </p>
                          ) : null}
                          {w.failReason ? (
                            <p className="text-[11px] text-rose-400/70 mt-1 leading-relaxed">
                              原因：{w.failReason}
                            </p>
                          ) : null}
                          {open ? (
                            <div className="mt-2 pt-2 border-t border-border/60 space-y-1.5">
                              <DetailRow label="申请时间" value={new Date(w.createdAt).toLocaleString()} />
                              {w.completedAt ? (
                                <DetailRow label="到账时间" value={new Date(w.completedAt).toLocaleString()} />
                              ) : null}
                              {w.partnerTradeNo ? <DetailRow label="商户单号" value={w.partnerTradeNo} /> : null}
                              {w.wxTransferId ? <DetailRow label="微信转账单号" value={w.wxTransferId} /> : null}
                              {w.handledAt ? (
                                <DetailRow
                                  label="人工核对"
                                  value={`${new Date(w.handledAt).toLocaleString()}${w.handledNote ? ` · ${w.handledNote}` : ""}`}
                                />
                              ) : null}
                            </div>
                          ) : null}
                        </div>
                      )
                    })}
                  </div>
                )
              )}

              {detailPanel === "commissions" && (
                commissions.length === 0 ? (
                  <p className="text-sm text-muted-foreground text-center py-12">暂无佣金记录</p>
                ) : (
                  <div className="flex flex-col gap-2">
                    {commissions.map((c) => (
                      <div key={c.id} className="bg-muted/40 border border-border rounded-xl p-3">
                        <div className="flex items-center justify-between">
                          <span className="text-sm text-foreground/80">
                            {c.referredUserPhone ?? "用户"} · {COMMISSION_TYPE_LABELS[c.commissionType]}
                          </span>
                          <span className="text-sm font-medium text-emerald-400">{fmt(c.commissionAmount)}</span>
                        </div>
                        <div className="flex items-center justify-between mt-1">
                          <span className="text-xs text-muted-foreground/70">{new Date(c.createdAt).toLocaleDateString()}</span>
                          <StatusBadge status={c.status} availableAt={c.availableAt} />
                        </div>
                      </div>
                    ))}
                  </div>
                )
              )}

              {detailPanel === "invites" && (
                <div className="flex flex-col gap-4">
                  <div className="grid grid-cols-3 gap-2">
                    <MiniStat label="邀请注册" value={inviteSummary?.total ?? data.referredCount} />
                    <MiniStat label="已付费" value={inviteSummary?.paidCount ?? data.paidCount} accent />
                    <MiniStat
                      label="待跟进"
                      value={inviteSummary?.pendingInWindow ?? 0}
                      hint="还赶得上"
                    />
                  </div>

                  {inviteSummary && inviteSummary.pendingInWindow > 0 && (
                    <p className="text-xs text-muted-foreground/70 leading-relaxed">
                      这 {inviteSummary.pendingInWindow} 位好友还没付费、而且归因窗口还没过 ——
                      现在跟进正是时候。窗口一过，他再付款你也不会拿到佣金。
                    </p>
                  )}

                  {invites.length === 0 ? (
                    <p className="text-sm text-muted-foreground text-center py-8">
                      还没有人通过你的链接注册
                    </p>
                  ) : (
                    <div className="flex flex-col gap-2">
                      {invites.map((v) => (
                        <div key={v.userId} className="bg-muted/40 border border-border rounded-xl p-3 flex flex-col gap-1.5">
                          <div className="flex items-center justify-between">
                            <span className="text-sm text-foreground/80">
                              {v.phone ?? v.name ?? "好友"}
                            </span>
                            {v.paid ? (
                              <span className="text-[11px] text-emerald-400">已付费</span>
                            ) : v.expired ? (
                              <span className="text-[11px] text-muted-foreground/50">窗口已过</span>
                            ) : (
                              <span className="text-[11px] text-amber-400">还剩 {v.daysLeft} 天</span>
                            )}
                          </div>
                          <div className="flex items-center gap-2 text-[11px] text-muted-foreground/60">
                            <span>{new Date(v.registeredAt).toLocaleDateString()} 注册</span>
                            <span>·</span>
                            <span>{v.practiced ? "已开始练习" : "还没开始练"}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  <p className="text-xs text-muted-foreground/50 text-center mt-2 leading-relaxed">
                    邀请好友注册并购买会员，即可获得佣金。畅学版首单 {commissionPercent(COMMISSION_RATE.subscription.first)} /
                    续签 {commissionPercent(COMMISSION_RATE.subscription.renewal)}，合伙人版固定{" "}
                    {commissionPercent(COMMISSION_RATE.partner.first)} · 归因窗口 {ATTRIBUTION_WINDOW_LABEL} ·
                    冷静期 {COMMISSION_COOLING_DAYS} 天
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      <Suspense fallback={null}>
        <PaymentSuccessModal />
      </Suspense>
    </div>
  )
}

function StatCard({ label, value, sub, accent, onClick, clickable }: { label: string; value: string; sub?: string; accent?: boolean; onClick?: () => void; clickable?: boolean }) {
  const Comp = clickable ? "button" : "div"
  return (
    <Comp onClick={onClick} className={`bg-muted/40 border border-border rounded-2xl p-3 text-left sm:p-4 ${clickable ? "hover:bg-muted/60 transition-colors active:scale-[0.98]" : ""}`}>
      <div className="flex items-center justify-between">
        <div className="text-xs text-muted-foreground mb-1">{label}</div>
        {clickable && <ChevronRight className="h-3.5 w-3.5 text-muted-foreground/50" />}
      </div>
      <div className={`text-lg font-bold sm:text-xl ${accent ? "text-emerald-400" : "text-foreground"}`}>{value}</div>
      {sub && <div className="text-xs text-muted-foreground/70 mt-0.5">{sub}</div>}
    </Comp>
  )
}

function MiniStat({ label, value, accent, hint }: { label: string; value: number; accent?: boolean; hint?: string }) {
  return (
    <div className="bg-muted/40 border border-border rounded-xl p-2.5 text-center sm:p-3">
      <div className={`text-lg font-bold sm:text-xl ${accent ? "text-emerald-400" : "text-foreground"}`}>{value}</div>
      <div className="text-[11px] text-muted-foreground mt-0.5">{label}</div>
      {hint && <div className="text-[10px] text-muted-foreground/50">{hint}</div>}
    </div>
  )
}

/**
 * 提现流水的状态展示。
 *
 * ⚠️ 这里**必须**把 `processing` 说清楚。它的语义是「转账请求发出去了、结果未知」
 * （超时/5xx/验签失败都算，见 lib/withdraw-safety.ts）—— 钱可能已经到了，也可能没有。
 * 以前直接把英文状态渲染成红字，用户看到 `processing` 只会以为钱丢了，然后反复申请。
 * 所以：给中文、给颜色、给一句"我们正在人工核对"的预期。
 */
function withdrawStatusView(status: string): {
  label: string
  className: string
  hint?: string
} {
  switch (status) {
    case "completed":
      return { label: "已到账", className: "bg-emerald-500/10 text-emerald-400" }
    case "processing":
      return {
        label: "核对中",
        className: "bg-amber-500/10 text-amber-400",
        hint: "转账结果尚未确认，我们会在人工核对完成后更新为「已到账」或「已失败」，请勿重复申请。",
      }
    case "failed":
      return {
        label: "已失败",
        className: "bg-rose-500/10 text-rose-400",
        hint: "本次未打款，可提现余额已退回，可重新申请。",
      }
    default:
      return { label: status, className: "bg-muted text-muted-foreground" }
  }
}

/** 提现详情里的一行「标签：值」（单号用 break-all 防溢出）。 */
function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-3 text-[11px]">
      <span className="text-muted-foreground/70 shrink-0">{label}</span>
      <span className="text-right text-foreground/70 break-all">{value}</span>
    </div>
  )
}

function StatusBadge({ status, availableAt }: { status: string; availableAt: string }) {
  const daysLeft = Math.ceil((new Date(availableAt).getTime() - Date.now()) / 86400000)
  const map: Record<string, { label: string; color: string }> = {
    cooling: { label: daysLeft > 0 ? `冷静期 ${daysLeft}天` : "待解冻", color: "text-amber-400" },
    available: { label: "可提现", color: "text-emerald-400" },
    withdrawn: { label: "已提现", color: "text-white/30" },
    clawed_back: { label: "已回扣", color: "text-red-400" },
  }
  const s = map[status] ?? { label: status, color: "text-muted-foreground/70" }
  return <span className={`text-[11px] ${s.color}`}>{s.label}</span>
}
