"use client"

import { useState, useEffect, useRef } from "react"
import { toast } from "sonner"
import { ChevronRight } from "lucide-react"
import {
  COMMISSION_SETTLEMENT_LABEL,
  COMMISSION_SETTLEMENT_NOTE,
  WITHDRAW_MIN_FEN,
  fmtFen as fmt,
  withdrawProgress,
} from "@/lib/partner-rules"

/**
 * 申请提现页的客户端部分（2026-10-22 从 PartnerDashboard 整体迁移而来）。
 *
 * 2026-11 口径更新：佣金取消冷静期，**当日可提、即日结** ——
 *   额度内提现由服务端自动审核并在申请时发起转账；微信「商家转账到零钱」
 *   需要收款方确认，所以文案只说「当日发起/待确认收款」，不承诺「实时到账」。
 *
 * 迁移时同步做的三件事：
 *  1. 状态标签改口径 —— 商家侧的出款失败（运营账户余额 / IP 白名单等平台问题）
 *     用户永远看不到：`failed` 对用户显示为「已退回」（钱退回了可提现余额），
 *     `pending` 显示为「审核中」。原始错误串（failReason）只进管理员后台，
 *     本组件不请求、不渲染它 —— 用户端接口也不再下发这个字段。
 *  2. 文案改零门槛口径 —— 平台不再设最低提现金额，界面上唯一的下限是
 *     微信「商家转账到零钱」的单笔最低（WITHDRAW_MIN_FEN = ¥0.10），
 *     文案必须把「平台门槛」和「通道硬约束」区分开。
 *  3. 记录列表从 slide-over 面板改为页内分区（独立页面放得下，少一层交互）。
 */

/** 看板接口返回里本页用得到的字段（其余字段被忽略）。 */
interface DashboardData {
  available: number
  debt: number
  /** @deprecated 冷静期已取消，新佣金恒为 0；仅为历史数据保留 */
  cooling: number
  hasWechat: boolean
  limits?: { maxFen: number; remainingTodayFen: number } | null
  redeem?: { days: number; fenPerDay: number } | null
  pendingConfirm?: { amount: number } | null
}

/**
 * 提现流水（/api/partner/withdrawals 的行）。
 * ⚠️ 刻意没有 failReason：那是管理员侧的诊断字段，原始微信错误串
 * （如 NOT_ENOUGH / IP 白名单报文）一旦渲染到用户端，用户只会把它读成
 * 「平台在赖账」。用户端的口径只有一种：审核中 / 核对中 / 已到账 / 已退回。
 */
interface Withdrawal {
  id: string
  amount: number
  status: string
  createdAt: string
  completedAt?: string | null
  partnerTradeNo?: string | null
  wxTransferId?: string | null
  handledAt?: string | null
  handledNote?: string | null
}

export default function WithdrawClient() {
  const [data, setData] = useState<DashboardData | null>(null)
  const [withdrawals, setWithdrawals] = useState<Withdrawal[]>([])
  const [withdrawing, setWithdrawing] = useState(false)
  const [withdrawAmount, setWithdrawAmount] = useState("")
  // 记录「上一次自动填入」的值：用户没改过它时，余额变化后允许覆盖；
  // 用户手改过就绝不覆盖（否则填到一半的金额被刷掉，比不预填更糟）。
  const autoAmountRef = useRef("")
  const [confirming, setConfirming] = useState(false)
  const [redeeming, setRedeeming] = useState(false)
  // 记录里展开看打款详情的那一条（微信转账单号 / 到账时间 / 人工核对）
  const [openWithdrawal, setOpenWithdrawal] = useState<string | null>(null)

  useEffect(() => {
    fetch("/api/partner/dashboard")
      .then((r) => r.json())
      .then((d) => applyDashboard(d))
      .catch(() => toast.error("加载数据失败"))

    fetch("/api/partner/withdrawals")
      .then((r) => r.json())
      .then((d) => setWithdrawals(d.data ?? []))
      .catch(() => {
        /* 记录列表拿不到不影响主流程 */
      })
  }, [])

  /**
   * 收下看板数据，并顺手把「本次最多能提」预填到金额框。
   *
   * 为什么要预填：佣金是整笔占用的，只有一笔 ¥17.40 时手填 10 会直接报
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
      // 即日结：额度内自动审核并当场发起转账，但到账仍需微信收款确认。
      // 服务端 message 是最准确的状态描述；这里绝不自行谎报「已到账」。
      if (d.awaitingReview) {
        toast.info(d.message || "提现已提交，平台审核后当日转账到微信零钱")
      } else {
        toast.success(d.message || `提现已提交 ${fmt(d.amount ?? 0)}，当日发起转账`)
      }
      // 提交会同时改动两处数据，两个接口都得重新拉：
      //   dashboard   —— 可提现余额（佣金行被占用后归零）
      //   withdrawals —— 新落下的 pending 单。不重拉这一个，列表就一直停在进页面时的
      //                  快照，用户刚提交完看到的还是「暂无提现记录」。
      // 之前只重拉了 dashboard，于是「提现成功、记录里却查不到」。
      const [refreshed, withdrawalsRes] = await Promise.all([
        fetch("/api/partner/dashboard").then((r) => r.json()),
        fetch("/api/partner/withdrawals").then((r) => r.json()).catch(() => null),
      ])
      applyDashboard(refreshed)
      if (withdrawalsRes) setWithdrawals(withdrawalsRes.data ?? [])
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

  /**
   * 「待确认收款」的补票通道：转账已发起但用户没在微信里点确认
   * （WAIT_USER_CONFIRM），从模板消息或本页横幅手动调起确认页。
   */
  async function handleConfirmTransfer() {
    if (!data?.pendingConfirm) return
    if (!/MicroMessenger/i.test(navigator.userAgent)) {
      toast.info("请在微信内打开本页完成确认收款")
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

  if (!data) {
    return (
      <div className="flex items-center justify-center py-16">
        <div className="text-muted-foreground text-sm">加载中...</div>
      </div>
    )
  }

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
  // 输入框「全部」按钮要填的值；不足微信单笔最低（¥0.10）时为空
  const allAmountText = maxThisTime >= WITHDRAW_MIN_FEN ? (maxThisTime / 100).toFixed(2) : ""

  return (
    <div className="flex flex-col gap-4">
      {/* 可提现余额（有退款回扣时给真正能拿到手的数，否则用户按毛利去提会被扣） */}
      <div className="bg-muted/40 border border-border rounded-2xl p-4">
        <div className="text-xs text-muted-foreground">可提现余额</div>
        <div className="text-2xl font-bold mt-1">
          {fmt(data.debt > 0 ? Math.max(0, data.available - progress.offsetFen) : data.available)}
        </div>
        <div className="text-xs text-muted-foreground/70 mt-1">
          {data.debt > 0
            ? `另有 ${fmt(data.debt)} 退款回扣待抵扣`
            : data.cooling > 0
              ? `另有 ${fmt(data.cooling)} 历史佣金待解冻（冷静期已取消）`
              : `${COMMISSION_SETTLEMENT_LABEL} · ${COMMISSION_SETTLEMENT_NOTE}`}
        </div>
      </div>

      {/* 有一笔转账已在微信侧发起、等用户点「确认收款」（WAIT_USER_CONFIRM）。
          不确认钱不会到账，所以放在最顶上。 */}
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

      {/*
        不可提状态必须解释「为什么」，只把一个灰按钮摆在那里，赚了 ¥0.05 的
        推广员只会得出「这是骗人的」。零门槛之后只剩两种不可提：
          · 一分钱都还没有 → 说明佣金怎么来（好友付费后当日入账、当日可提）
          · 有余额但低于微信单笔最低（¥0.10）→ 说明是通道硬约束，不是我们设的门槛
      */}
      {!progress.canWithdraw && progress.debtRemainingFen === 0 && (
        <div className="bg-sky-500/10 border border-sky-500/20 rounded-xl p-3 text-xs text-sky-400 leading-relaxed">
          {progress.hasBalance ? (
            <>
              可提现 <b>{fmt(data.available)}</b>，再累计 <b>{fmt(progress.shortfallFen)}</b> 就能提
              （微信单笔转账最低 {fmt(WITHDRAW_MIN_FEN)}）。提现不设门槛，不要求攒到固定金额。
            </>
          ) : (
            <>
              暂无佣金可提。好友通过你的链接付费后佣金当日入账，当日即可提现，不设最低金额。
            </>
          )}
          {data.cooling > 0 && (
            <> 另有 {fmt(data.cooling)} 为历史冷静期佣金，到期后自动转为可提现（新佣金不再有冷静期）。</>
          )}
        </div>
      )}

      {!data.hasWechat && (
        <div className="bg-amber-500/10 border border-amber-500/20 rounded-xl p-3 text-xs text-amber-400 leading-relaxed">
          <div>请尽快绑定微信，避免影响佣金结算；提现将转入微信零钱。</div>
          <a href="/home/settings" className="inline-block mt-1.5 underline underline-offset-2">立即绑定微信</a>
        </div>
      )}

      {/* 表单：金额 + 全部 + 提交 */}
      <div className="flex flex-col gap-3">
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
          提现零门槛，不要求攒到固定金额（仅微信单笔转账最低 {fmt(WITHDRAW_MIN_FEN)}）；佣金按整笔占用、不能拆开提，余额不足一笔时请直接点「全部」。额度内自动审核、当日发起转账，到账以微信收款确认为准（单笔上限 {fmt(data.limits?.maxFen ?? 0)}、今日剩余 {fmt(data.limits?.remainingTodayFen ?? 0)}）。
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

      {/* 提现记录 */}
      <div className="flex flex-col gap-2 pt-2">
        <div className="text-sm font-semibold">提现记录</div>
        {withdrawals.length === 0 ? (
          <p className="text-sm text-muted-foreground/70 text-center py-8">暂无提现记录</p>
        ) : (
          withdrawals.map((w) => {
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
          })
        )}
      </div>
    </div>
  )
}

/**
 * 提现流水的状态展示（用户端口径）。
 *
 * ⚠️ 与管理员后台的状态语义刻意不一致：
 *   · `pending`（含商家侧出款失败待重试）→ 用户看「审核中」：出款失败是平台
 *     运营侧的问题（运营账户余额 / IP 白名单），平台会自动或人工重试，
 *     把微信的报错原文透给用户只会制造恐慌与客诉。
 *   · `processing` → 「核对中」：转账已发出但结果未知（超时/5xx/验签失败），
 *     钱可能到了也可能没到，必须给一句「我们正在人工核对」的预期，
 *     否则用户会反复申请。
 *   · `failed` → 「已退回」：不打款、钱退回可提现余额，可重新申请。
 */
function withdrawStatusView(status: string): {
  label: string
  className: string
  hint?: string
} {
  switch (status) {
    case "pending":
      return {
        label: "审核中",
        className: "bg-sky-500/10 text-sky-400",
        hint: "平台会当日完成审核并发起转账，到账后这里会变成「已到账」。",
      }
    case "completed":
      return { label: "已到账", className: "bg-emerald-500/10 text-emerald-400" }
    case "processing":
      return {
        label: "核对中",
        className: "bg-amber-500/10 text-amber-400",
        hint: "转账结果尚未确认，我们会在人工核对完成后更新为「已到账」或「已退回」，请勿重复申请。",
      }
    case "failed":
      return {
        label: "已退回",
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
