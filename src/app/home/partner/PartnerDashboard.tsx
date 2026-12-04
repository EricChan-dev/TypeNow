"use client"

import { useState, useEffect, useRef, useCallback, Suspense } from "react"
import { useRouter } from "next/navigation"
import Link from "next/link"
import { toast } from "sonner"
import QRCode from "qrcode"
import { ChevronRight, ArrowLeft, AlertTriangle, Radio, Download, Copy } from "lucide-react"
import { PaymentSuccessReceipt } from "@/components/payment/PaymentReceipt"
import { PartnerAnalyticsEntry } from "@/components/home/partner-analytics/PartnerAnalyticsEntry"
import { BRAND } from "@/lib/brand"
import { INVITE_REGISTER_DAYS } from "@/lib/invite-rules"
import { cn } from "@/lib/utils"
import {
  PARTNER_PACK_INFO,
  PARTNER_POSTER_THEMES,
  getPartnerPosterTheme,
  type PartnerPosterThemeId,
} from "@/lib/partner-poster-themes"
import {
  ATTRIBUTION_LABEL,
  COMMISSION_RATE,
  COMMISSION_SETTLEMENT_LABEL,
  COMMISSION_TYPE_LABELS,
  commissionPercent,
  partnerPlanPercent,
  type PartnerTier,
  fmtFen as fmt,
  withdrawProgress,
} from "@/lib/partner-rules"
import {
  PROMOTION_MATERIALS_VERSION,
  PROMOTION_MATERIALS_VISIBLE,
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
  /** @deprecated 冷静期已取消，新佣金恒为 0；仅为历史数据保留 */
  cooling: number
  /** 历史累计已提现金额（分） */
  withdrawn: number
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
    /** 上面这个数被哪道闸口收窄：单笔上限 / 你自己的今日额度 / 平台今日出款额度 */
    limitedBy?: "single" | "user_daily" | "merchant_daily"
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
  /** 订单实付金额（分）：明细里展示「订单 ¥xx × 佣金比例」的计算方式 */
  grossAmount: number
  /** 佣金比例（drizzle decimal 序列化成字符串，如 "0.60"） */
  rate: string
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
}

interface InviteSummary {
  total: number
  paidCount: number
  /** 未付费人数。2026-11 取消归因窗口后，这批人「随时跟进都算业绩」。 */
  pendingCount: number
}

/**
 * 平台展示顺序：**微信排第一**。
 *
 * 微信是唯一可以自由放链接和二维码的场景，也就是唯一能把人直接带到产品的场景；
 * 小红书/抖音只能做"内容种草 + 让人自己去搜"。推广员的时间应该先花在转化率最高的地方，
 * 所以素材默认打开微信这一栏。
 */
const PLATFORM_ORDER: PromotionPlatform[] = ["微信", "小红书", "抖音"]



export default function PartnerDashboard({
  partnerTier = "standard",
}: {
  /**
   * 合伙人等级只影响「合伙人版」这一档的佣金比例（普通 60% / 资深 70% / 战略 80%）。
   * 会员卡各档一致：首单 60% / 续费 50%。
   * 等级本身对用户不可见，所以页面上不出现等级头衔字样 ——
   * 只让当事人看到自己实际能拿的比例，新开通普通合伙人看到的是 60%。
   */
  partnerTier?: PartnerTier
}) {
  const partnerPct = partnerPlanPercent(partnerTier)
  const router = useRouter()
  const [data, setData] = useState<DashboardData | null>(null)
  const [commissions, setCommissions] = useState<Commission[]>([])
  const [invites, setInvites] = useState<Invite[]>([])
  const [inviteSummary, setInviteSummary] = useState<InviteSummary | null>(null)
  const [tab, setTab] = useState<"link" | "poster" | "scripts" | "pack">("link")
  const [posterThemeId, setPosterThemeId] = useState<PartnerPosterThemeId>("general")
  // 主区 Tab：明细表是页面的主体，素材是其中一格而不是页脚的一块
  const [mainTab, setMainTab] = useState<"invites" | "commissions" | "materials">("invites")
  const [materialPlatform, setMaterialPlatform] = useState<PromotionPlatform>("微信")
  // 提现表单与提现记录已移到独立页（withdraw/WithdrawClient）——
  // 推广中心回归「看数据」，动钱的交互集中在 /home/partner/withdraw。
  const [detailPanel, setDetailPanel] = useState<"commissions" | "invites" | null>(null)
  // 从「提现待确认」模板消息跳进来时（?confirm=1），只自动拉起一次确认页
  const autoConfirmRef = useRef(false)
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

    // 待付费邀请记录 —— 推广员唯一能自己动手做转化的抓手（见 invites 路由的注释）
    fetch("/api/partner/invites")
      .then((r) => r.json())
      .then((d) => { setInvites(d.data ?? []); setInviteSummary(d.summary ?? null) })
      .catch(() => { /* 列表拿不到不影响主流程，不打断 */ })
  }, [])

  /** 收下看板数据。金额预填等提现交互已移到独立页 withdraw/WithdrawClient。 */
  function applyDashboard(d: DashboardData) {
    setData(d)
  }

  const inviteLink = data?.inviteCode
    ? `${typeof window !== "undefined" ? window.location.origin : ""}/ref/${data.inviteCode}`
    : ""

  function copyLink() {
    if (!inviteLink) return
    navigator.clipboard.writeText(inviteLink).then(() => toast.success("邀请链接已复制"))
  }

  function copyPackUrl() {
    navigator.clipboard.writeText(PARTNER_PACK_INFO.downloadUrl).then(() => {
      toast.success("素材包下载链接已复制，可在手机浏览器或电脑端打开下载")
    })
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

  const generatePoster = useCallback(async (overrideThemeId?: PartnerPosterThemeId | unknown) => {
    if (!data?.inviteCode || !canvasRef.current) return
    const explicitTheme = typeof overrideThemeId === "string" ? (overrideThemeId as PartnerPosterThemeId) : undefined
    const theme = getPartnerPosterTheme(explicitTheme ?? posterThemeId)
    setGeneratingPoster(true)
    try {
      const canvas = canvasRef.current
      const ctx = canvas.getContext("2d")!
      canvas.width = 750
      canvas.height = 1334

      // 先铺主题专属渐变打底，弱网下底图加载失败时海报依然完整可用
      const grad = ctx.createLinearGradient(0, 0, 0, 1334)
      grad.addColorStop(0, theme.fallbackStops[0])
      grad.addColorStop(1, theme.fallbackStops[1])
      ctx.fillStyle = grad
      ctx.fillRect(0, 0, 750, 1334)

      let bgLoaded = false
      try {
        const bg = new Image()
        await new Promise<void>((resolve, reject) => {
          bg.onload = () => resolve()
          bg.onerror = () => reject(new Error(`poster theme failed: ${theme.bgSrc}`))
          bg.src = theme.bgSrc
        })
        ctx.drawImage(bg, 0, 0, 750, 1334)
        bgLoaded = true
      } catch (e) {
        console.warn("[Poster] 主题底图加载失败，回退渐变绘制:", e)
      }

      if (!bgLoaded) {
        await document.fonts.load("60px 'TypeNow Brand'", BRAND.lockup)
        ctx.fillStyle = "#ffffff"
        ctx.textAlign = "left"
        ctx.font = "56px 'TypeNow Brand', system-ui"
        ctx.fillText(BRAND.lockup, 56, 130)

        ctx.font = "bold 46px system-ui"
        ctx.fillText(theme.headline, 56, 236)

        ctx.fillStyle = "rgba(255,255,255,0.82)"
        ctx.font = "24px system-ui"
        ctx.fillText(theme.subheadline, 56, 294)

        theme.features.forEach((f, i) => {
          ctx.fillStyle = "rgba(255,255,255,0.14)"
          ctx.beginPath()
          ctx.roundRect(56, 360 + i * 92, 638, 72, 16)
          ctx.fill()
          ctx.fillStyle = "#ffffff"
          ctx.font = "bold 26px system-ui"
          ctx.fillText(`✓  ${f}`, 84, 405 + i * 92)
        })
      }

      // 下半区纯白圆角专属邀请名片卡（x=48, y=818, w=654, h=438）
      ctx.save()
      ctx.shadowColor = "rgba(15, 23, 42, 0.30)"
      ctx.shadowBlur = 32
      ctx.shadowOffsetY = 12
      ctx.fillStyle = "#ffffff"
      ctx.beginPath()
      ctx.roundRect(48, 818, 654, 438, 28)
      ctx.fill()
      ctx.restore()

      // 左侧高纠错二维码框
      ctx.fillStyle = "#f8fafc"
      ctx.strokeStyle = "#e2e8f0"
      ctx.lineWidth = 1.5
      ctx.beginPath()
      ctx.roundRect(76, 856, 308, 308, 18)
      ctx.fill()
      ctx.stroke()

      const qrDataUrl = await QRCode.toDataURL(inviteLink, {
        errorCorrectionLevel: "H",
        width: 280,
        margin: 1,
        color: { dark: "#0f172a", light: "#ffffff" },
      })
      const qrImg = new Image()
      await new Promise<void>((res) => { qrImg.onload = () => res(); qrImg.src = qrDataUrl })
      ctx.drawImage(qrImg, 90, 870, 280, 280)

      ctx.fillStyle = "#475569"
      ctx.font = "600 20px system-ui"
      ctx.textAlign = "center"
      ctx.fillText("微信长按识别或扫码", 230, 1204)

      // 右侧专属邀请说明与邀请码
      ctx.textAlign = "left"
      ctx.fillStyle = theme.badgeColor
      ctx.font = "bold 20px system-ui"
      ctx.fillText(`● ${theme.tabLabel}`, 412, 886)

      ctx.fillStyle = "#0f172a"
      ctx.font = "bold 30px system-ui"
      ctx.fillText("好友专属学习邀请", 412, 938)

      ctx.fillStyle = "#475569"
      ctx.font = "21px system-ui"
      ctx.fillText("每天免费练 30 分钟", 412, 984)
      ctx.fillText(`注册送 ${INVITE_REGISTER_DAYS} 天完整体验会员`, 412, 1018)

      ctx.fillStyle = "#e2e8f0"
      ctx.fillRect(412, 1046, 258, 1.5)

      ctx.fillStyle = "#64748b"
      ctx.font = "19px system-ui"
      ctx.fillText("专属邀请码", 412, 1084)

      ctx.fillStyle = "#0f172a"
      ctx.beginPath()
      ctx.roundRect(412, 1102, 258, 60, 14)
      ctx.fill()

      ctx.fillStyle = "#ffffff"
      ctx.font = "bold 28px monospace"
      ctx.textAlign = "center"
      ctx.fillText(data.inviteCode, 541, 1142)

      ctx.fillStyle = "#64748b"
      ctx.font = "19px system-ui"
      ctx.textAlign = "left"
      ctx.fillText("扫码注册自动绑定关系", 412, 1204)

      setPosterUrl(canvas.toDataURL("image/png"))
    } catch (e) {
      toast.error("海报生成失败")
      console.error(e)
    } finally {
      setGeneratingPoster(false)
    }
  }, [data?.inviteCode, inviteLink, posterThemeId])

  // 首次切到「专属海报」子栏时自动生成当前主题海报，免去多点一次按钮
  useEffect(() => {
    if (mainTab === "materials" && tab === "poster" && !posterUrl && !generatingPoster && data?.inviteCode) {
      void generatePoster(posterThemeId)
    }
  }, [mainTab, tab, posterUrl, generatingPoster, data?.inviteCode, posterThemeId, generatePoster])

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
  const platformMaterials = materialsForPlatform(materialPlatform)
  const platformRule = ruleForPlatform(materialPlatform)

  return (
    // min-h-full 而不是 min-h-screen：页面现在住在 `.ref-mainbox` 里，
    // 那个盒子本身已经比视口矮（要减去外框的 margin 与内边距），
    // 再撑一个 100vh 会固定多出一条滚动条。
    <div className="partner-dashboard min-h-full text-foreground pb-20">
      <canvas ref={canvasRef} className="hidden" />

      <div className="partner-dashboard-track partner-dashboard__layout">
        <header className="pd-header">
          <div className="pd-header__info">
            <p className="partner-dashboard-eyebrow">合伙人工作台 · 邀请码 {data.inviteCode}</p>
            <h1 className="partner-dashboard-title">推广中心</h1>
            <p className="partner-dashboard-subtitle">查看推广数据与佣金明细，管理你的邀请与提现。</p>
          </div>
          <div className="pd-header__tools">
            <PartnerAnalyticsEntry />
            <Link
              href="/home/partner/livebot"
              className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-brand/30 bg-brand/10 px-3.5 py-2 text-sm font-medium text-brand hover:bg-brand/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
            >
              <Radio aria-hidden="true" className="h-4 w-4" />
              抖音直播助播
            </Link>
          </div>
        </header>

        {/* 待确认收款横幅。提现表单与提现记录已迁到独立页
            /home/partner/withdraw（可提现余额卡片可点击直达）；
            这里只保留「有一笔提现待确认收款」的横幅 —— 模板消息落地
            /home/partner?confirm=1 时会自动拉起确认页（见上方 auto-confirm）。 */}
        {data.pendingConfirm && (
          <div className="partner-dashboard__focus">
            <div className="bg-amber-500/10 border border-amber-500/25 rounded-xl p-3 text-xs text-amber-800 dark:text-amber-300 leading-relaxed">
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
              <p className="mt-1 text-amber-700/80 dark:text-amber-200/70">请在微信内打开本页完成确认；微信回调/查单确认后才会显示已到账。</p>
            </div>
          </div>
        )}

        {/*
          方案 B：一整条横幅，把「我这有多少钱」和「我现在该做什么」压成同一个视觉块。
          四个数字不再各占一张大卡（旧版四张 360×160 的卡片加起来 700 多像素高，
          前两屏全被数字吃掉了），改成主数字 + 一行明细。
        */}
        <section className="pd-hero" aria-labelledby="partner-overview-title">
          <div className="pd-hero__main">
            <span className="pd-hero__label" id="partner-overview-title">可提现余额</span>
            <strong className="pd-hero__amount">
              {fmt(data.debt > 0 ? Math.max(0, data.available - progress.offsetFen) : data.available)}
            </strong>
            <span className="pd-hero__hint">
              {data.debt > 0
                ? `另有 ${fmt(data.debt)} 退款回扣待抵扣`
                : data.available > 0
                  ? "可随时全额提现 · 0 手续费"
                  : "暂无待提现佣金"}
            </span>
          </div>

          <dl className="pd-hero__stats">
            <div>
              <dt>累计佣金</dt>
              <dd><button type="button" onClick={() => setMainTab("commissions")}>{fmt(data.totalEarned)}</button></dd>
            </div>
            <div>
              <dt>已提现</dt>
              <dd><button type="button" onClick={() => router.push("/home/partner/withdraw")}>{fmt(data.withdrawn)}</button></dd>
            </div>
            <div>
              <dt>邀请注册</dt>
              <dd><button type="button" onClick={() => setMainTab("invites")}>{data.referredCount}</button></dd>
            </div>
            <div>
              <dt>付费转化</dt>
              <dd><button type="button" onClick={() => setMainTab("invites")}>{data.paidCount} 人 · {conversionRate}%</button></dd>
            </div>
          </dl>

          <div className="pd-hero__actions">
            <button type="button" className="pd-hero__cta" onClick={copyLink}>复制邀请链接</button>
            <button
              type="button"
              className="pd-hero__ghost pd-hero__ghost--poster"
              onClick={() => { setMainTab("materials"); setTab("poster") }}
            >
              生成分享海报
            </button>
            <button type="button" className="pd-hero__ghost" onClick={() => router.push("/home/partner/withdraw")}>
              去提现
            </button>
          </div>
        </section>

        {/*
          方案 C：左主区用 Tab + 表格承载明细，右栏 264 只放「今天该做什么」和规则。
          表格是唯一不会随着邀请人数增长而崩掉的载体 —— 旧版三张卡片各塞 3 条记录，
          第 4 个人开始就只能「查看全部」。
        */}
        <div className="pd-body">
          <section className="pd-main" aria-label="推广明细">
            <div className="pd-tabs" role="tablist" aria-label="推广明细">
              {([
                ["invites", "邀请明细", inviteSummary?.total ?? data.referredCount],
                ["commissions", "佣金流水", commissions.length],
                ["materials", "分享工具", null],
              ] as const).map(([key, label, count]) => (
                <button
                  key={key}
                  role="tab"
                  aria-selected={mainTab === key}
                  className={mainTab === key ? "pd-tab pd-tab--on" : "pd-tab"}
                  onClick={() => setMainTab(key)}
                >
                  {label}
                  {count !== null && count > 0 && <span className="pd-tab__count">{count}</span>}
                </button>
              ))}
            </div>

            {mainTab === "invites" && (
              <div className="pd-panel">
                {/* 邀请记录旁边就是邀请链接：看记录的人九成是想再拉一个，不该让他
                    先切到素材中心（2026-11 用户要求，链接为主、二维码补位）。 */}
                <InviteLinkStrip
                  link={inviteLink}
                  onCopy={copyLink}
                  note="发给好友或群里，点开注册即归属你名下，永久有效。"
                  className="mb-3"
                />
                {inviteSummary && inviteSummary.pendingCount > 0 && (
                  <p className="mb-3 rounded-lg bg-muted/50 px-3 py-2 text-xs text-muted-foreground md:hidden">
                    还有 <strong className="text-foreground">{inviteSummary.pendingCount}</strong> 位已注册好友暂未付费，分享真实练习体验可随时跟进。
                  </p>
                )}
                {invites.length === 0 ? (
                  <p className="pd-empty">还没有邀请记录 —— 复制链接发给第一个好友，注册后自动归到你名下。</p>
                ) : (
                  <div className="pd-table-wrap">
                    <table className="pd-table">
                      <thead>
                        <tr><th>好友</th><th>注册时间</th><th>状态</th></tr>
                      </thead>
                      <tbody>
                        {invites.map((v) => (
                          <tr key={v.userId}>
                            <td>{v.phone ?? v.name ?? "好友"}</td>
                            <td className="pd-table__muted">
                              {new Date(v.registeredAt).toLocaleDateString()} · {v.practiced ? "已开始练习" : "还没开始练"}
                            </td>
                            <td>
                              <span className={v.paid ? "pd-pill pd-pill--ok" : "pd-pill"}>{v.paid ? "已付费" : "未付费"}</span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                {/* 一条记录都没有时，这行统计是四个 0，而「查看全部」打开的抽屉里
                    也是同一句空态 —— 只在真有数据时给页脚。 */}
                {invites.length > 0 && (
                  <div className="pd-panel__foot">
                    <span className="pd-panel__note">
                      邀请注册 {inviteSummary?.total ?? data.referredCount} · 已付费 {inviteSummary?.paidCount ?? data.paidCount} ·
                      未付费 {inviteSummary?.pendingCount ?? Math.max(0, data.referredCount - data.paidCount)} · 转化 {conversionRate}%
                    </span>
                    <button type="button" className="pd-link" onClick={() => setDetailPanel("invites")}>查看全部 →</button>
                  </div>
                )}
              </div>
            )}

            {mainTab === "commissions" && (
              <div className="pd-panel">
                {commissions.length === 0 ? (
                  <p className="pd-empty">从第一笔佣金开始记录 —— 好友付费后，这里会出现每一笔的金额与状态。</p>
                ) : (
                  <>
                    {/* 手机端用紧凑卡片替代 5 列横向滚动表格 */}
                    <div className="flex flex-col gap-2 md:hidden">
                      {commissions.map((c) => (
                        <div key={c.id} className="rounded-xl border border-border bg-muted/30 p-3">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-sm font-medium text-foreground">
                              {c.referredUserPhone ?? "用户"} · {COMMISSION_TYPE_LABELS[c.commissionType]}
                            </span>
                            <strong className="text-sm font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                              {fmt(c.commissionAmount)}
                            </strong>
                          </div>
                          <div className="mt-1 flex items-center justify-between gap-2 text-xs text-muted-foreground">
                            <span>
                              {new Date(c.createdAt).toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit' })} · 订单 {fmt(c.grossAmount)} × {commissionPercent(Number(c.rate))}
                            </span>
                            <StatusBadge status={c.status} />
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="pd-table-wrap hidden md:block">
                      <table className="pd-table pd-table--comm">
                        <thead>
                          <tr><th>时间</th><th>来源</th><th>订单</th><th>金额</th><th>状态</th></tr>
                        </thead>
                        <tbody>
                          {commissions.map((c) => (
                            <tr key={c.id}>
                              <td className="pd-table__muted" title={new Date(c.createdAt).toLocaleDateString()}>
                                {new Date(c.createdAt).toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit' })}
                              </td>
                              <td>{c.referredUserPhone ?? "用户"} · {COMMISSION_TYPE_LABELS[c.commissionType]}</td>
                              <td className="pd-table__muted">{fmt(c.grossAmount)} × {commissionPercent(Number(c.rate))}</td>
                              <td><strong>{fmt(c.commissionAmount)}</strong></td>
                              <td><StatusBadge status={c.status} /></td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
                {commissions.length > 0 && (
                  <div className="pd-panel__foot">
                    <span className="pd-panel__note">累计佣金 {fmt(data.totalEarned)} · 可提现 {fmt(data.available)}</span>
                    <button type="button" className="pd-link" onClick={() => setDetailPanel("commissions")}>查看全部 →</button>
                  </div>
                )}
              </div>
            )}

            {mainTab === "materials" && (
              <div className="pd-panel pd-panel--materials" id="partner-material-tools">
                <div className="bg-muted/40 border border-border rounded-2xl overflow-hidden">
                  <div className="flex border-b border-border overflow-x-auto">
                    {([["link", "邀请链接"], ["poster", "分享海报"], ...(PROMOTION_MATERIALS_VISIBLE ? [["scripts", "推广话术"] as const] : []), ["pack", "高清素材包"]] as const).map(([key, label]) => (
                      <button
                        key={key}
                        onClick={() => setTab(key)}
                        className={`flex-1 py-2.5 text-[13px] whitespace-nowrap px-2 font-medium transition-colors sm:py-3 sm:text-sm ${tab === key ? "text-foreground border-b-2 border-foreground" : "text-muted-foreground"}`}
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
                      </div>
                    )}

                    {tab === "poster" && (
                      <div className="flex flex-col gap-3">
                        {/* 链接在前、海报在后：海报带二维码，只能发朋友圈/私聊；
                            链接不限场景，才是主路径。 */}
                        <InviteLinkStrip
                          link={inviteLink}
                          onCopy={copyLink}
                          note="优先发链接：微信、短信、私信都能直接点开。海报带二维码，只适合朋友圈 / 私聊。"
                        />

                        <div className="flex flex-col gap-2">
                          <span className="text-xs font-medium text-muted-foreground">选择推广人群主题（自动嵌入你的专属二维码）：</span>
                          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                            {PARTNER_POSTER_THEMES.map((t) => {
                              const active = posterThemeId === t.id
                              return (
                                <button
                                  key={t.id}
                                  type="button"
                                  disabled={generatingPoster}
                                  onClick={() => {
                                    setPosterThemeId(t.id)
                                    void generatePoster(t.id)
                                  }}
                                  className={cn(
                                    "rounded-xl border px-3 py-2 text-center text-xs font-medium transition-colors disabled:opacity-50",
                                    active
                                      ? "border-brand bg-brand/10 text-brand"
                                      : "border-border bg-background/60 text-muted-foreground hover:text-foreground",
                                  )}
                                >
                                  {t.tabLabel}
                                </button>
                              )
                            })}
                          </div>
                          <p className="text-[11px] text-muted-foreground/80">
                            {getPartnerPosterTheme(posterThemeId).audienceHint}
                          </p>
                        </div>

                        {posterUrl ? (
                          <div className="flex flex-col items-center gap-2">
                            <img src={posterUrl} alt="分享海报" className="partner-dashboard__poster max-w-[320px] w-full rounded-xl shadow-md" />
                            <div className="flex items-center justify-center gap-4 text-xs">
                              <span className="text-muted-foreground">手机长按或电脑右键保存图片</span>
                              <a
                                href={posterUrl}
                                download={`miaoxue-invite-${posterThemeId}-${data.inviteCode}.png`}
                                className="font-medium text-brand hover:underline"
                              >
                                下载原图
                              </a>
                            </div>
                          </div>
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
                        <div className="bg-amber-500/10 border border-amber-500/25 rounded-xl p-3 text-xs text-amber-800 dark:text-amber-300 leading-relaxed">
                          这张海报<b>带二维码</b>，只能用在<b>微信朋友圈 / 私聊</b>。
                          小红书明令禁止二维码、水印与站外链接，发在那里会被限流甚至封号 ——
                          小红书请切到右侧「高清素材包」下载无码无水印套图。
                        </div>
                      </div>
                    )}

                    {PROMOTION_MATERIALS_VISIBLE && tab === "scripts" && (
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
                                ? "bg-emerald-500/10 border-emerald-500/25 text-emerald-700 dark:text-emerald-400"
                                : "bg-amber-500/10 border-amber-500/25 text-amber-800 dark:text-amber-300"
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
                                className="inline-flex min-h-9 items-center rounded-lg px-2.5 text-xs font-medium text-sky-600 hover:bg-sky-500/10 dark:text-sky-400"
                              >
                                复制示例
                              </button>
                            </div>

                            {/* 骨架：告诉推广员"按什么顺序说"，不是让他抄 */}
                            <div className="flex flex-col gap-1.5">
                              <span className="text-[11px] text-muted-foreground/70">按这个结构用自己的话写：</span>
                              {m.skeleton.map((sk, i) => (
                                <div key={i} className="flex gap-2 text-xs text-foreground/70 leading-relaxed">
                                  <span className="text-muted-foreground/50 shrink-0">{i + 1}.</span>
                                  <span>{sk}</span>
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

                            <div className="bg-red-500/5 border border-red-500/20 rounded-lg p-2.5 flex flex-col gap-1">
                              {m.avoid.map((a, i) => (
                                <div key={i} className="flex gap-1.5 text-[11px] text-red-600 dark:text-red-400/90 leading-relaxed">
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

                    {tab === "pack" && (
                      <div className="flex flex-col gap-3">
                        <div className="rounded-xl border border-brand/25 bg-brand/5 p-3.5">
                          <div>
                            <h3 className="text-sm font-semibold text-foreground">
                              合伙人全渠道高清推广素材包（{PARTNER_PACK_INFO.version}）
                            </h3>
                            <p className="mt-0.5 text-xs text-muted-foreground">
                              {PARTNER_PACK_INFO.sizeHint}
                            </p>
                          </div>
                          <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                            <a
                              href={PARTNER_PACK_INFO.downloadUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex min-h-10 flex-1 items-center justify-center gap-2 rounded-xl bg-brand px-4 py-2.5 text-xs font-semibold text-white transition-opacity hover:opacity-90 sm:text-sm"
                            >
                              <Download className="h-4 w-4" aria-hidden="true" />
                              下载完整素材包 (ZIP)
                            </a>
                            <button
                              type="button"
                              onClick={copyPackUrl}
                              className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl border border-border bg-background px-3.5 py-2.5 text-xs font-medium text-foreground transition-colors hover:bg-muted/60 sm:text-sm"
                            >
                              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                              复制下载链接
                            </button>
                          </div>
                          <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
                            提示：若在微信内置浏览器点下载无反应（微信常拦截压缩包），请点「复制下载链接」粘贴到手机系统浏览器或电脑端打开。
                          </p>
                        </div>

                        <div className="grid grid-cols-1 gap-2">
                          {PARTNER_PACK_INFO.highlights.map((item) => (
                            <div
                              key={item.tag}
                              className="rounded-xl border border-border bg-background/60 p-3"
                            >
                              <div className="flex items-center gap-2">
                                <span className="shrink-0 whitespace-nowrap rounded-md bg-brand/10 px-2 py-0.5 text-[11px] font-semibold text-brand">
                                  {item.tag}
                                </span>
                                <span className="text-xs font-semibold text-foreground sm:text-[13px]">
                                  {item.title}
                                </span>
                              </div>
                              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                                {item.desc}
                              </p>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}
          </section>

          <aside className="pd-rail">
            <section className="partner-dashboard-card partner-dashboard__tasks pd-tasks" aria-labelledby="partner-tasks-title">
              <h2 id="partner-tasks-title">今日任务</h2>
              <p className="partner-dashboard__note">从已有邀请开始，分享真实的使用体验。</p>
              <button className="partner-dashboard__task" onClick={() => setMainTab("invites")}>
                <span><strong>跟进邀请好友</strong><small>{inviteSummary ? `还有 ${inviteSummary.pendingCount} 位好友未付费，随时可跟进` : "查看邀请记录与好友练习进度"}</small></span>
                <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0" />
              </button>
              <button className="partner-dashboard__task" onClick={() => router.push("/home/partner/withdraw")}>
                <span><strong>查看提现进度</strong><small>{progress.canWithdraw ? "已有可提现佣金，前往查看" : data.debt > 0 ? "退款回扣抵扣情况可在提现页查看" : "继续积累佣金，查看提现条件"}</small></span>
                <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0" />
              </button>
              <button
                type="button"
                className="partner-dashboard__task"
                onClick={() => { setMainTab("materials"); setTab("pack") }}
              >
                <span><strong>领取高清推广素材包</strong><small>含小红书无码套图、抖音竖屏切片与防封号话术</small></span>
                <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0" />
              </button>
            </section>

            <section className="partner-dashboard-card pd-rule" aria-labelledby="partner-rule-title">
              <h2 id="partner-rule-title">邀请与佣金规则</h2>
              {/* 手机上这段规则占掉小半屏，压成一行比例就够用了；完整表述留给宽屏。 */}
              <p className="pd-rule__brief">
                会员卡首单 {commissionPercent(COMMISSION_RATE.subscription.first)}、续费{" "}
                {commissionPercent(COMMISSION_RATE.subscription.renewal)}，合伙人版 {partnerPct}
              </p>
              <p className="pd-rule__full">
                邀请关系{ATTRIBUTION_LABEL}：好友注册（或补绑）即绑定，续费继续算你的业绩 ——
                推荐会员卡，首单拿订单实付金额的 {commissionPercent(COMMISSION_RATE.subscription.first)}、
                续费拿 {commissionPercent(COMMISSION_RATE.subscription.renewal)}；推荐合伙人版，固定拿 {partnerPct}。
              </p>
              <p className="pd-rule__meta">邀请码 {data.inviteCode}</p>
            </section>
          </aside>

          {/* 手机上两个分享动作落到页面最下方：横幅里只留数字和「去提现」，
              不用为了点「复制链接」先把余额顶下去。宽屏这块不显示。 */}
          <div className="pd-mobile-actions">
            <button type="button" className="pd-mobile-actions__primary" onClick={copyLink}>复制邀请链接</button>
            <button
              type="button"
              className="pd-mobile-actions__ghost"
              onClick={() => { setMainTab("materials"); setTab("poster") }}
            >
              生成分享海报
            </button>
          </div>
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
                {detailPanel === "commissions" ? "佣金明细" : "邀请记录"}
              </span>
              <div className="w-12" />
            </div>

            <div className="p-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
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
                          <span className="text-sm font-medium text-emerald-600 dark:text-emerald-400">{fmt(c.commissionAmount)}</span>
                        </div>
                        {/* 计算方式透明：让推广员一眼看到「这钱是怎么算出来的」，
                            比只给一个结果更能建立信任（订单实付 × 比例）。 */}
                        <div className="text-[11px] text-muted-foreground/60 mt-1">
                          订单 {fmt(c.grossAmount)} × {commissionPercent(Number(c.rate))}
                        </div>
                        <div className="flex items-center justify-between mt-1">
                          <span className="text-xs text-muted-foreground/70">{new Date(c.createdAt).toLocaleDateString()}</span>
                          <StatusBadge status={c.status} />
                        </div>
                      </div>
                    ))}
                  </div>
                )
              )}

              {detailPanel === "invites" && (
                <div className="flex flex-col gap-4">
                  {/* 这里是「邀请记录」抽屉本身，链接必须在顶上：看完 0 位好友的空态，
                      下一步动作就是「复制链接发给第一个」。 */}
                  <InviteLinkStrip link={inviteLink} onCopy={copyLink} />

                  <div className="grid grid-cols-3 gap-2">
                    <MiniStat label="邀请注册" value={inviteSummary?.total ?? data.referredCount} />
                    <MiniStat label="已付费" value={inviteSummary?.paidCount ?? data.paidCount} accent />
                    <MiniStat label="未付费" value={inviteSummary?.pendingCount ?? 0} hint="随时可跟进" />
                  </div>

                  {inviteSummary && inviteSummary.pendingCount > 0 && (
                    <p className="text-xs text-muted-foreground/70 leading-relaxed">
                      这 {inviteSummary.pendingCount} 位好友还没付费。
                      关系长期有效 —— 他们之后任何时候首次购买，佣金都算你的。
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
                              <span className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400">已付费</span>
                            ) : (
                              <span className="text-[11px] font-medium text-amber-600 dark:text-amber-400">未付费</span>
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
                    邀请好友注册并购买会员，即可获得佣金。会员卡首单 {commissionPercent(COMMISSION_RATE.subscription.first)} /
                    续签 {commissionPercent(COMMISSION_RATE.subscription.renewal)}，合伙人版固定{" "}
                    {partnerPct} · 邀请关系{ATTRIBUTION_LABEL} ·{" "}
                    {COMMISSION_SETTLEMENT_LABEL}
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      <Suspense fallback={null}>
        <PaymentSuccessReceipt />
      </Suspense>
    </div>
  )
}

function StatCard({ label, value, sub, accent, onClick, clickable }: { label: string; value: string; sub?: string; accent?: boolean; onClick?: () => void; clickable?: boolean }) {
  const Comp = clickable ? "button" : "div"
  return (
    <Comp onClick={onClick} className={cn("partner-dashboard__stat", clickable && "partner-dashboard__stat--clickable", accent && "partner-dashboard__stat--accent")}>
      <div className="flex items-center justify-between">
        <div className="text-xs text-muted-foreground mb-1">{label}</div>
        {clickable && <ChevronRight className="h-3.5 w-3.5 text-muted-foreground/50" />}
      </div>
      <div className={cn("text-lg font-bold sm:text-xl", accent ? "text-brand" : "text-foreground")}>{value}</div>
      {sub && <div className="text-xs text-muted-foreground/70 mt-0.5">{sub}</div>}
    </Comp>
  )
}

function MiniStat({ label, value, accent, hint }: { label: string; value: number; accent?: boolean; hint?: string }) {
  return (
    <div className="bg-muted/40 border border-border rounded-xl p-2.5 text-center sm:p-3">
      <div className={`text-lg font-bold sm:text-xl ${accent ? "text-emerald-600 dark:text-emerald-400" : "text-foreground"}`}>{value}</div>
      <div className="text-[11px] text-muted-foreground mt-0.5">{label}</div>
      {hint && <div className="text-[10px] text-muted-foreground/70">{hint}</div>}
    </div>
  )
}

/**
 * 邀请链接条 —— 邀请记录、邀请二维码/海报旁边都要有。
 *
 * 2026-11 用户口径：「邀请记录，邀请二维码旁边都要有邀请链接，且以邀请链接为主」。
 * 理由是场景决定的：二维码只能贴在微信朋友圈/私聊（小红书等平台明令禁止二维码），
 * 而链接几乎哪里都能发，还能被好友转发、保存、稍后打开 —— 所以链接是主路径，
 * 二维码/海报只是它的补位。这里统一成「标签 + 复制按钮 + 整行链接 + 说明」，
 * 三处（邀请明细、分享海报、邀请记录抽屉）共用一份，避免各写一套样式。
 */
function InviteLinkStrip({
  link,
  onCopy,
  note,
  className,
}: {
  link: string
  onCopy: () => void
  note?: string
  className?: string
}) {
  return (
    <div className={cn("flex flex-col gap-2 rounded-xl border border-border bg-background/60 p-3", className)}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-medium text-muted-foreground">你的专属邀请链接</span>
        <button
          type="button"
          onClick={onCopy}
          disabled={!link}
          className="inline-flex min-h-9 shrink-0 items-center rounded-lg bg-foreground px-3 py-1.5 text-xs font-medium text-background transition-colors hover:bg-foreground/90 disabled:opacity-40"
        >
          复制链接
        </button>
      </div>
      <code className="break-all font-mono text-[12px] leading-relaxed text-foreground/80">
        {link || "生成中…"}
      </code>
      {note && <p className="text-[11px] leading-relaxed text-muted-foreground/70">{note}</p>}
    </div>
  )
}

function StatusBadge({ status }: { status: string }) {
  // 2026-11 取消冷静期后 cooling 只剩历史行；不再显示「还剩 N 天」，
  // 否则用户会以为平台仍在冻结。
  const map: Record<string, { label: string; color: string }> = {
    cooling: { label: "待生效（历史）", color: "text-amber-600 dark:text-amber-400" },
    available: { label: "可提现", color: "text-emerald-600 dark:text-emerald-400" },
    withdrawn: { label: "已提现", color: "text-muted-foreground" },
    clawed_back: { label: "已回扣", color: "text-red-600 dark:text-red-400" },
    redeemed: { label: "已兑换会员", color: "text-muted-foreground" },
  }
  const s = map[status] ?? { label: status, color: "text-muted-foreground" }
  return <span className={`text-[11px] font-medium ${s.color}`}>{s.label}</span>
}
