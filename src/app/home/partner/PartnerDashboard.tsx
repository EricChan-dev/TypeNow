"use client"

import { useState, useEffect, useRef, useCallback, Suspense } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import QRCode from "qrcode"
import { ChevronRight, ArrowLeft, AlertTriangle } from "lucide-react"
import { PaymentSuccessReceipt } from "@/components/payment/PaymentReceipt"
import { BRAND } from "@/lib/brand"
import { cn } from "@/lib/utils"
import { pickInvitePosterBackground } from "@/lib/invite-poster"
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
  /** 订单实付金额（分）：明细里展示「订单 ¥xx × 50%」的计算方式 */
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
   * 合伙人等级只影响「合伙人版」这一档的佣金比例（普通 50% / 高级 60%）。
   * 会员卡两档一致：首单 50% / 续费 30%。
   * 等级本身对用户不可见，所以页面上不出现「高级合伙人」字样 ——
   * 只让当事人看到自己实际能拿的比例，其他人打开看到的仍是 50%。
   */
  partnerTier?: PartnerTier
}) {
  const partnerPct = partnerPlanPercent(partnerTier)
  const router = useRouter()
  const [data, setData] = useState<DashboardData | null>(null)
  const [commissions, setCommissions] = useState<Commission[]>([])
  const [invites, setInvites] = useState<Invite[]>([])
  const [inviteSummary, setInviteSummary] = useState<InviteSummary | null>(null)
  const [tab, setTab] = useState<"link" | "poster" | "scripts">("link")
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

      // 背景：5 张高清风景随机一张（cover 裁切），失败回落纯渐变。
      // 先铺渐变打底，图片加载失败时海报仍然可用。
      const grad = ctx.createLinearGradient(0, 0, 0, 1334)
      grad.addColorStop(0, "#0a0a0a")
      grad.addColorStop(1, "#1a0a00")
      ctx.fillStyle = grad
      ctx.fillRect(0, 0, 750, 1334)

      try {
        const bgSrc = pickInvitePosterBackground()
        const bg = new Image()
        await new Promise<void>((resolve, reject) => {
          bg.onload = () => resolve()
          bg.onerror = () => reject(new Error(`poster background failed: ${bgSrc}`))
          bg.src = bgSrc
        })
        const scale = Math.max(750 / bg.naturalWidth, 1334 / bg.naturalHeight)
        const drawW = bg.naturalWidth * scale
        const drawH = bg.naturalHeight * scale
        ctx.drawImage(bg, (750 - drawW) / 2, (1334 - drawH) / 2, drawW, drawH)

        // 暗色蒙版：上方稍深保住品牌名，底部更深托住二维码与功能列表。
        const overlay = ctx.createLinearGradient(0, 0, 0, 1334)
        overlay.addColorStop(0, "rgba(0,0,0,0.55)")
        overlay.addColorStop(0.45, "rgba(0,0,0,0.32)")
        overlay.addColorStop(1, "rgba(0,0,0,0.75)")
        ctx.fillStyle = overlay
        ctx.fillRect(0, 0, 750, 1334)
      } catch (e) {
        // 图片缺失/加载失败不是致命错误：留渐变底继续画完海报
        console.warn("[Poster] 背景图加载失败，使用渐变:", e)
      }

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
        <header>
          <p className="partner-dashboard-eyebrow">合伙人工作台</p>
          <h1 className="partner-dashboard-title">推广中心</h1>
          <p className="partner-dashboard-subtitle">查看推广数据与佣金，管理你的邀请。</p>
        </header>

        {/* 待确认收款横幅。提现表单与提现记录已迁到独立页
            /home/partner/withdraw（可提现余额卡片可点击直达）；
            这里只保留「有一笔提现待确认收款」的横幅 —— 模板消息落地
            /home/partner?confirm=1 时会自动拉起确认页（见上方 auto-confirm）。 */}
        {data.pendingConfirm && (
          <div className="partner-dashboard__focus">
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
          </div>
        )}

        <div className="partner-dashboard__overview">
          <section className="partner-dashboard__metrics" aria-labelledby="partner-overview-title">
            <div className="partner-dashboard__section-heading">
              <h2 id="partner-overview-title">数据概览</h2>
              <span className="partner-dashboard-status">累计数据</span>
            </div>
        <div className="partner-dashboard__summary-grid">
          <StatCard label="累计佣金" value={fmt(data.totalEarned)} onClick={() => setDetailPanel("commissions")} clickable />
          {/* 有退款回扣时，"可提现"要给真正能拿到手的数，否则用户按毛利去提会被扣。
              申请提现已移到独立页：点这张卡进入（提现表单、欠款提示与提现记录都在那里）。 */}
          <StatCard
            label="可提现余额"
            value={fmt(data.debt > 0 ? Math.max(0, data.available - progress.offsetFen) : data.available)}
            sub={
              data.debt > 0
                ? `另有 ${fmt(data.debt)} 退款回扣待抵扣`
                : data.available > 0
                  ? "点击提现"
                  : "暂无待提现佣金"
            }
            accent
            onClick={() => router.push("/home/partner/withdraw")}
            clickable
          />
          {/* 2026-11 取消冷静期后不再有「待生效」；这张卡改成「已提现」，
              让推广员一眼看到累计已结算金额，而不是一个恒为 ¥0.00 的占位。 */}
          <StatCard label="已提现" value={fmt(data.withdrawn)} sub="累计已发起提现的佣金" />
          <StatCard
            label="邀请注册"
            value={String(data.referredCount)}
            sub={`付费 ${data.paidCount} 人 · 转化 ${conversionRate}%`}
            onClick={() => setDetailPanel("invites")}
            clickable
          />
        </div>

          </section>

          <aside className="partner-dashboard__sidebar">
            <section className="partner-dashboard-card partner-dashboard__tasks" aria-labelledby="partner-tasks-title">
              <h2 id="partner-tasks-title">今日任务</h2>
              <p className="partner-dashboard__note">从已有邀请开始，分享真实的使用体验。</p>
              <button className="partner-dashboard__task" onClick={() => setDetailPanel("invites")}>
                <span><strong>跟进邀请好友</strong><small>{inviteSummary ? `还有 ${inviteSummary.pendingCount} 位好友未付费，随时可跟进` : "查看邀请记录与好友练习进度"}</small></span>
                <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0" />
              </button>
              <button className="partner-dashboard__task" onClick={() => router.push("/home/partner/withdraw")}>
                <span><strong>查看提现进度</strong><small>{progress.canWithdraw ? "已有可提现佣金，前往查看" : data.debt > 0 ? "退款回扣抵扣情况可在提现页查看" : "继续积累佣金，查看提现条件"}</small></span>
                <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0" />
              </button>
            </section>
            <section className="partner-dashboard-card partner-dashboard__quick-actions" aria-labelledby="partner-actions-title">
              <h2 id="partner-actions-title">快捷操作</h2>
              <button onClick={copyLink} className="partner-dashboard-action">复制邀请链接</button>
              <div className="partner-dashboard__action-pair">
                <button className="partner-dashboard__secondary-action" onClick={() => { setTab("poster"); document.getElementById("partner-material-tools")?.scrollIntoView({ behavior: "smooth" }) }}>生成分享海报</button>
                <button className="partner-dashboard__secondary-action" onClick={() => { setTab("scripts"); document.getElementById("partner-material-tools")?.scrollIntoView({ behavior: "smooth" }) }}>推广素材</button>
              </div>
            </section>
          </aside>
        </div>

        <div className="partner-dashboard__details">
          <section className="partner-dashboard-card" aria-labelledby="partner-invites-title">
            <div className="partner-dashboard__section-heading">
              <h2 id="partner-invites-title">邀请概况</h2>
              <button className="partner-dashboard__text-action" onClick={() => setDetailPanel("invites")}>查看全部</button>
            </div>
            <dl className="partner-dashboard__invite-counts">
              <div><dt>邀请注册</dt><dd>{inviteSummary?.total ?? data.referredCount}</dd></div>
              <div><dt>已付费</dt><dd>{inviteSummary?.paidCount ?? data.paidCount}</dd></div>
              <div><dt>未付费</dt><dd>{inviteSummary?.pendingCount ?? Math.max(0, data.referredCount - data.paidCount)}</dd></div>
            </dl>
            {invites.length === 0 ? (
              <p className="partner-dashboard__empty">暂无邀请记录，分享链接邀请第一位好友。</p>
            ) : (
              <ul className="partner-dashboard__records">
                {invites.slice(0, 3).map((v) => (
                  <li key={v.userId}>
                    <div><strong>{v.phone ?? v.name ?? "好友"}</strong><small>{new Date(v.registeredAt).toLocaleDateString()} 注册 · {v.practiced ? "已开始练习" : "还没开始练"}</small></div>
                    <span className="partner-dashboard-status">{v.paid ? "已付费" : "未付费"}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section className="partner-dashboard-card" aria-labelledby="partner-commissions-title">
            <div className="partner-dashboard__section-heading">
              <h2 id="partner-commissions-title">最近佣金</h2>
              <button className="partner-dashboard__text-action" onClick={() => setDetailPanel("commissions")}>查看全部</button>
            </div>
            {commissions.length === 0 ? (
              <p className="partner-dashboard__empty">从第一笔佣金开始记录</p>
            ) : (
              <ul className="partner-dashboard__records">
                {commissions.slice(0, 3).map((c) => (
                  <li key={c.id}>
                    <div><strong>{c.referredUserPhone ?? "用户"} · {COMMISSION_TYPE_LABELS[c.commissionType]}</strong><small>{new Date(c.createdAt).toLocaleDateString()} · 订单 {fmt(c.grossAmount)} × {commissionPercent(Number(c.rate))}</small></div>
                    <div className="partner-dashboard__record-amount"><strong>{fmt(c.commissionAmount)}</strong><StatusBadge status={c.status} /></div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        {/* 素材入口保留同一份 tab 与生成逻辑，快捷操作只负责定位。 */}
        <section id="partner-material-tools" className="partner-dashboard__tools" aria-labelledby="partner-tools-title">
          <div className="partner-dashboard__section-heading"><h2 id="partner-tools-title">分享工具</h2><span className="partner-dashboard__note">按平台选择合适的素材</span></div>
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
                <details className="text-xs text-muted-foreground leading-relaxed">
                  <summary className="cursor-pointer">邀请与佣金规则</summary>
                  <p className="mt-2">邀请关系{ATTRIBUTION_LABEL}：好友注册（或补绑）即绑定，续费继续算你的业绩 ——
                  推荐会员卡，首单拿订单实付金额的{" "}
                  {commissionPercent(COMMISSION_RATE.subscription.first)}、续签拿{" "}
                  {commissionPercent(COMMISSION_RATE.subscription.renewal)}；推荐合伙人版，固定拿{" "}
                  {partnerPct}。</p>
                </details>
              </div>
            )}

            {tab === "poster" && (
              <div className="flex flex-col gap-3">
                {posterUrl ? (
                  <>
                    <img src={posterUrl} alt="分享海报" className="partner-dashboard__poster rounded-xl" />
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

        </section>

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

            <div className="p-4">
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
                              <span className="text-[11px] text-emerald-400">已付费</span>
                            ) : (
                              <span className="text-[11px] text-amber-400">未付费</span>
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
      <div className={`text-lg font-bold sm:text-xl ${accent ? "text-emerald-400" : "text-foreground"}`}>{value}</div>
      <div className="text-[11px] text-muted-foreground mt-0.5">{label}</div>
      {hint && <div className="text-[10px] text-muted-foreground/50">{hint}</div>}
    </div>
  )
}

function StatusBadge({ status }: { status: string }) {
  // 2026-11 取消冷静期后 cooling 只剩历史行；不再显示「还剩 N 天」，
  // 否则用户会以为平台仍在冻结。
  const map: Record<string, { label: string; color: string }> = {
    cooling: { label: "待生效（历史）", color: "text-amber-400" },
    available: { label: "可提现", color: "text-emerald-400" },
    withdrawn: { label: "已提现", color: "text-white/30" },
    clawed_back: { label: "已回扣", color: "text-red-400" },
    redeemed: { label: "已兑换会员", color: "text-white/30" },
  }
  const s = map[status] ?? { label: status, color: "text-muted-foreground/70" }
  return <span className={`text-[11px] ${s.color}`}>{s.label}</span>
}
