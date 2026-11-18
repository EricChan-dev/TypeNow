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
import {
  WITHDRAW_CONFIRM_NOTE,
  WITHDRAW_CUTOFF_LABEL,
  estimateWithdrawEta,
  type WithdrawEta,
} from "@/lib/withdraw-settlement"
import { BindAccountDialog } from "./BindAccountDialog"

/**
 * 申请提现页的客户端部分（2026-10-22 从 PartnerDashboard 整体迁移而来）。
 *
 * 2026-11 口径更新：佣金取消冷静期，**提交后进入次日/后日批次审核** ——
 *   额度内提现由服务端自动审核并在申请时发起转账；微信「商家转账到零钱」
 *   需要收款方确认，所以文案只说「当日发起/待确认收款」，不承诺「实时到账」。
 *
 * 2026-11 出款窗口：款项进公司对公账户，对公出款**上海时间每日 23:00 截止** ——
 *   23:00 前提交进入次日批次，23:00 后提交进入后日批次。截止判断在
 *   `@/lib/withdraw-settlement`（纯函数、按上海时区），本页只负责展示：
 *   截止时刻随时间流逝会翻转，所以不能写死「今日到账」，也不能在 SSR
 *   阶段算（服务端与用户时钟可能不同）—— 挂载后计算并每分钟刷新一次。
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

interface LimitView {
  maxFen: number
  remainingTodayFen: number
  limitedBy?: "single" | "user_daily" | "merchant_daily"
}

/** 看板接口返回里本页用得到的字段（其余字段被忽略）。 */
interface DashboardData {
  available: number
  debt: number
  /** @deprecated 冷静期已取消，新佣金恒为 0；仅为历史数据保留 */
  cooling: number
  hasWechat: boolean
  hasAlipay?: boolean
  /** 通道开关与模式（PAYOUT_*_ENABLED / PAYOUT_MODE），决定选择器显示什么 */
  payoutChannels?: {
    wechat: { enabled: boolean; bound: boolean }
    alipay: { enabled: boolean; bound: boolean }
    mode: string
  }
  limitsByProvider?: Record<"wechat" | "alipay", LimitView>
  limits?: {
    maxFen: number
    remainingTodayFen: number
    /** 额度被哪道闸口收窄：单笔上限 / 自己的今日额度 / 平台今日出款额度 */
    limitedBy?: "single" | "user_daily" | "merchant_daily"
  } | null
  /** 是否已开通「免确认收款」（开通后提现不再逐笔确认） */
  autoReceive?: boolean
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
  /** 拆单后的每一笔（未拆单为空数组）。只含金额与状态，不含失败原因 */
  transfers?: Array<{ seq: number; amount: number; state: string | null }>
}

/** 通道优先级：两个都可用时默认选支付宝（历史默认，用户可以再切）。 */
const PROVIDER_ORDER = ["alipay", "wechat"] as const

/**
 * 服务端说「这个通道现在可用」的判断口径：开关打开 **且** 用户绑了收款账号。
 *
 * 只用 `enabled` 会放出「点了才告诉我没绑定」的选项；只用 `bound` 会绕过运营开关。
 * 两者都得满足，这也是唯一一处定义 —— 提交前的禁用态、切换按钮是否出现、
 * 默认通道取哪个，全部走这个函数，避免三处各写一遍再各自漂移。
 */
function usableChannelsOf(d: DashboardData): Array<"wechat" | "alipay"> {
  return PROVIDER_ORDER.filter((p) => d.payoutChannels?.[p]?.enabled && d.payoutChannels?.[p]?.bound)
}

export default function WithdrawClient() {
  const [data, setData] = useState<DashboardData | null>(null)
  const [withdrawals, setWithdrawals] = useState<Withdrawal[]>([])
  const [withdrawing, setWithdrawing] = useState(false)
  const [withdrawAmount, setWithdrawAmount] = useState("")
  /**
   * 出款通道。真实值在 applyDashboard 里按服务端下发的开关重算，这里只是首帧占位。
   *
   * 占位给微信而不是支付宝：支付宝「商家转账」因产品准入被拒后微信是唯一能真正
   * 出款的通道，首帧选支付宝会闪一下必然 403 的选项。
   */
  const [provider, setProvider] = useState<"wechat" | "alipay">("wechat")
  /**
   * 用户手选过的通道。`null` = 从没选过，跟着服务端给的首选走。
   *
   * 为什么不能只靠 `provider` 状态：`applyDashboard` 在提交成功后会再跑一次
   * （重拉看板），若那里无条件按「alipay → wechat 取第一个」重算，用户刚切到
   * 微信就被弹回支付宝 —— 用 ref 记住选择，刷新时只要它仍可用就保留。
   */
  const chosenProviderRef = useRef<"wechat" | "alipay" | null>(null)
  // 记录「上一次自动填入」的值：用户没改过它时，余额变化后允许覆盖；
  // 用户手改过就绝不覆盖（否则填到一半的金额被刷掉，比不预填更糟）。
  const autoAmountRef = useRef("")
  const [confirming, setConfirming] = useState(false)
  const [authorizing, setAuthorizing] = useState(false)
  const [redeeming, setRedeeming] = useState(false)
  // 记录里展开看打款详情的那一条（微信转账单号 / 到账时间 / 人工核对）
  const [openWithdrawal, setOpenWithdrawal] = useState<string | null>(null)
  /**
   * 出款窗口（上海时间 23:00 截止）的判定结果。
   *
   * null = 还没挂载：此时页面显示中性的「口径」文案，不写「今日/明日」。
   * 不能在渲染期直接 estimateWithdrawEta() —— 服务端渲染时算一次、客户端水合
   * 时又算一次，恰好跨过 23:00 就会报水合不匹配；而且两个时钟本来就可能不同。
   */
  const [eta, setEta] = useState<WithdrawEta | null>(null)
  /**
   * 绑定收款账户的弹窗是否打开。
   *
   * 就地弹窗而不是跳 `/home/settings`：用户正填着金额，被弹去个人中心再回来，
   * 金额得重填一遍。弹窗里的表单还是同一份 `<AlipayBindForm embedded />`。
   */
  const [bindOpen, setBindOpen] = useState(false)

  /**
   * 重拉看板。首屏与「绑定成功」后都走这里 —— 绑完必须重算一次，
   * 否则黄条还在、提现按钮还是灰的，用户会以为没绑上。
   */
  function reloadDashboard() {
    fetch("/api/partner/dashboard")
      .then((r) => r.json())
      .then((d) => applyDashboard(d))
      .catch(() => toast.error("加载数据失败"))
  }

  useEffect(() => {
    reloadDashboard()

    fetch("/api/partner/withdrawals")
      .then((r) => r.json())
      .then((d) => setWithdrawals(d.data ?? []))
      .catch(() => {
        /* 记录列表拿不到不影响主流程 */
      })
  }, [])

  /**
   * 出款窗口每分钟重算一次：用户把页面开着跨过 23:00，文案要自己从
   * 「今日到账」翻成「明日到账」，不能等人刷新。
   */
  useEffect(() => {
    const tick = () => setEta(estimateWithdrawEta(new Date(), provider))
    tick()
    const timer = window.setInterval(tick, 60_000)
    return () => window.clearInterval(timer)
  }, [provider])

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
    /**
     * 出款通道完全由服务端下发的开关决定，而那个开关现在只由 `PAYOUT_MODE` 推导
     * （见 lib/channel-config）—— 一个变量切三档：只接微信 / 只接支付宝 / 两个都接。
     *
     * 2026-11-19 这里曾经硬编码成支付宝；2026-11 支付宝「商家转账」被产品准入拒绝后
     * 又改成写死微信。两次都是把通道判断塞进前端，结果每次切换通道都要改代码。
     * 现在前端只做一件事：**从服务端说可用的通道里挑一个**。
     *   · 只开一个 → 就用它，不给切换按钮（点了会被拒的选项只会制造客诉）；
     *   · 两个都开 → 保留用户手选的那个，没选过就按 alipay → wechat 取第一个。
     * 用户手选过的记录在 chosenProviderRef 里，看板刷新时不能被冲回默认值。
     */
    const usable = usableChannelsOf(d)
    /**
     * 通道开通了但用户还没绑收款账号时 `usable` 是空的。这时候不能一路回落成
     * "wechat" —— `PAYOUT_MODE=alipay` 下微信是关着的，回落过去只会得到一句
     * 「微信提现暂未开放」的 403，而用户真正该看到的是「先绑定支付宝」。
     * 第二顺位因此是**已开通**的通道，哪怕它还没绑定（绑定提示由下方黄条给）。
     */
    const opens = PROVIDER_ORDER.filter((p) => d.payoutChannels?.[p]?.enabled)
    const pinned = chosenProviderRef.current
    const nextProvider = pinned && opens.includes(pinned) ? pinned : (usable[0] ?? opens[0] ?? "wechat")
    setProvider(nextProvider)
    prefillAmount(d, nextProvider)
  }

  /**
   * 把「本次最多能提」预填进金额框。
   *
   * 为什么要按通道算：微信单笔上限 ¥200、支付宝 ¥2,000，是两本独立的额度账。
   * 换通道后必须用**新通道**的上限重算，否则会把支付宝的 ¥2,000 预填给微信，
   * 用户点提交才发现要拆成 10 笔。
   *
   * 只在用户没改过金额时覆盖（autoAmountRef 记住上一次自动值）：
   * 用户手填的数字不能被余额刷新冲掉。
   */
  function prefillAmount(d: DashboardData, target: "wechat" | "alipay") {
    const lim = d.limitsByProvider?.[target] ?? d.limits
    const p = withdrawProgress(d.available ?? 0, d.debt ?? 0)
    const max = Math.max(
      0,
      Math.min(
        p.payableFen,
        lim?.maxFen ?? p.payableFen,
        lim?.remainingTodayFen ?? p.payableFen,
      ),
    )
    const text = max >= WITHDRAW_MIN_FEN ? (max / 100).toFixed(2) : ""
    setWithdrawAmount((prev) => (prev === "" || prev === autoAmountRef.current ? text : prev))
    autoAmountRef.current = text
  }

  /**
   * 手动换通道。只有 `PAYOUT_MODE=both` 且两个都绑定时界面上才会出现按钮，
   * 所以这里不再重复校验，只做三件事：记住选择、切状态、按新通道重算预填。
   */
  function selectProvider(next: "wechat" | "alipay") {
    if (next === provider) return
    chosenProviderRef.current = next
    setProvider(next)
    // 看板还没到时只切状态：没有额度数据可算，预填交给随后的 applyDashboard。
    if (data) prefillAmount(data, next)
  }

  async function handleWithdraw() {
    if (!withdrawAmount.trim()) {
      toast.error("请输入提现金额")
      return
    }
    setWithdrawing(true)
    try {
      /**
       * 两次点击变一次：本次要拆成多笔、但还没开通自动到账时，**顺带**把授权办了。
       *
       * 顺序很重要 —— 必须先授权再提交提现：提交之后转账就已经发出去了，
       * 那时再授权只能省掉未来的确认，这一次仍然要点 N 次。
       *
       * 授权失败/取消**绝不阻断提现**：降级成逐笔确认继续走。
       * 用户的诉求是拿到钱，不是完成授权。
       */
      if (provider === "wechat" && billCount > 1 && !data?.autoReceive) {
        // 结果不在这里提示：提交后服务端会回 split/needsAuth，那里统一说
        // 「分 N 笔、需确认 N 次」——两处都说就是重复刷屏。
        await ensureAuthorized()
      }

      const res = await fetch("/api/partner/withdraw", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amount: withdrawAmount, payoutProvider: provider }),
      })
      const d = await res.json()
      if (!res.ok) throw new Error(d.error || "提现失败")
      // 即日结：额度内自动审核并当场发起转账。到账口径分通道：微信要用户在微信内
      // 确认收款（且 ¥200 上限会拆单、要确认 N 次），支付宝是即时入账、无确认环节。
      // 服务端 message 是最准确的状态描述（含 23:00 截止后的后日批次口径）；
      // 这里的兜底文案也要按当前窗口说，不能硬编码「当日」。
      const whenFallback = eta?.beforeCutoff ? "次日" : "后日"
      if (d.awaitingReview) {
        toast.info(
          d.message ||
            `提现已提交，平台审核后${whenFallback}批次转账到${provider === "wechat" ? "微信零钱" : "支付宝账户"}`,
        )
      } else {
        toast.success(d.message || `提现已提交 ${fmt(d.amount ?? 0)}，${whenFallback}批次发起转账`)
      }
      // 拆单必须当场说清：不提这一句，用户到账后看到"两笔"会以为被拆了钱，
      // 未开通自动到账时还得在微信里点 N 次确认 —— 那更要提前告知。
      if (d.split?.count > 1) {
        toast.info(
          d.needsAuth
            ? `本次分 ${d.split.count} 笔发放，需在微信内确认 ${d.split.count} 次收款；开通自动到账后可一次静默到账`
            : `本次分 ${d.split.count} 笔发放，均已提交`,
        )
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
   * 开通「免确认收款」：在微信里点一次授权，之后提现静默到账、不再逐笔确认。
   *
   * 为什么单独一步、而不是在提交提现时顺手拉起：授权是**长期状态**（一直有效，
   * 直到用户或我们在微信里解除），用户有权先知道自己在授权什么。这一步不动钱。
   *
   * 注意：拆单后没有这个授权，一笔 ¥344.5 的提现要用户点 2 次确认 —— 所以开通后
   * "分几笔到账都是静默的"，这才是「只操作一次」的关键。
   */
  /**
   * 在微信里拉起「免确认收款授权」页，等用户操作完再返回。
   *
   * 为什么必须等：JSAPI 回调 `requestMerchantTransfer:ok` 只代表**页面弹出成功**，
   * 授权结果要等微信异步回调落库（/api/wechat/auth-notify）。想在提现流程里
   * 顺带授权，就必须等到库里真的变成已授权，否则紧接着的转账仍然走确认模式。
   */
  function invokeAuthPage(payload: { packageInfo: string; mchId: string; appId: string }): Promise<"ok" | "cancel" | "fail"> {
    return new Promise((resolve) => {
      const invoke = () => {
        const bridge = (window as Window & { WeixinJSBridge?: { invoke: (name: string, args: Record<string, string>, cb: (result: { err_msg?: string }) => void) => void } }).WeixinJSBridge
        if (!bridge) {
          resolve("fail")
          return
        }
        // 与「确认收款」是同一个 JSAPI 方法，只是 package 来自免确认授权申请
        bridge.invoke("requestMerchantTransfer", {
          mchId: payload.mchId,
          appId: payload.appId,
          package: payload.packageInfo,
        }, (result) => {
          const msg = result.err_msg || ""
          if (msg === "requestMerchantTransfer:ok") resolve("ok")
          else if (msg === "requestMerchantTransfer:cancel") resolve("cancel")
          else resolve("fail")
        })
      }
      if ((window as Window & { WeixinJSBridge?: unknown }).WeixinJSBridge) invoke()
      else document.addEventListener("WeixinJSBridgeReady", invoke, { once: true })
    })
  }

  /** 轮询看授权是否已落库（回调可能比用户的"同意"晚一两秒）。 */
  async function waitForAutoReceive(timeoutMs = 8000): Promise<boolean> {
    const deadline = Date.now() + timeoutMs
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 1200))
      try {
        const refreshed = await fetch("/api/partner/dashboard").then((r) => r.json())
        applyDashboard(refreshed)
        if (refreshed?.autoReceive) return true
      } catch {
        // 网络抖动不致命，继续等到超时
      }
    }
    return false
  }

  /**
   * 发起授权并等到生效。返回是否已授权。
   *
   * 出错/取消一律返回 false 而不是抛异常：调用方（提现）要据此**降级为逐笔确认**
   * 继续走，绝不能因为授权失败就把用户的提现吞掉。
   */
  async function ensureAuthorized(): Promise<boolean> {
    // 非微信环境根本拉不起授权页。提前返回，别在服务端留一条永远等不到确认的授权单
    // （微信限制同一场景最多 5 个待确认/已生效授权单）。
    if (!/MicroMessenger/i.test(navigator.userAgent)) return false
    try {
      const res = await fetch("/api/partner/withdraw/authorize", { method: "POST" })
      const payload = await res.json()
      if (!res.ok) throw new Error(payload.error || "开通失败")
      if (payload.alreadyAuthorized) {
        const refreshed = await fetch("/api/partner/dashboard").then((r) => r.json())
        applyDashboard(refreshed)
        return true
      }
      if (!payload.packageInfo) return false

      const result = await invokeAuthPage(payload)
      if (result !== "ok") return false
      return await waitForAutoReceive()
    } catch (e) {
      console.error("[Withdraw] 开通自动到账失败，降级为逐笔确认:", e)
      return false
    }
  }

  /** 提现页上的「开通」按钮：主动开通，不发起提现。 */
  async function handleAuthorize() {
    if (!/MicroMessenger/i.test(navigator.userAgent)) {
      toast.info("请在微信内打开本页开通自动到账")
      return
    }
    setAuthorizing(true)
    try {
      const ok = await ensureAuthorized()
      if (ok) toast.success("自动到账已开通，之后提现无需逐笔确认")
      else toast.info("未完成授权，提现时仍需在微信里逐笔确认收款")
    } finally {
      setAuthorizing(false)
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
   * 当前通道的额度视图。微信是 ¥200/¥2,000，支付宝是另一本账（¥2,000/¥20,000），
   * 所以所有展示都必须跟着选中的通道走，否则会出现"选支付宝却按微信额度填"。
   */
  const limits = data.limitsByProvider?.[provider] ?? data.limits
  const isWechat = provider === "wechat"
  /** 当前通道的到账载体叫法：文案里别再写死「支付宝」（切通道只改 env）。 */
  const payLabel = isWechat ? "微信零钱" : "支付宝"
  const channel = data.payoutChannels?.[provider]
  const channelUsable = channel ? channel.enabled && channel.bound : true
  /**
   * 两个通道都可用时才给切换按钮（对应 `PAYOUT_MODE=both`）。
   * 只开一个还摆个按钮，点下去只会得到「暂未开放」——那正是客诉的来源。
   */
  const canSwitchChannel = usableChannelsOf(data).length > 1

  /**
   * 本次最多能提多少：三个上限取最小。
   *   · 抵扣欠款后的应付额（服务端口径）
   *   · 单笔上限（微信通道固定 ¥200，**无提额途径**）
   *   · 今日剩余额度（单日 ¥2,000/人，且受平台当日总额度约束）
   * 这只是展示值，真正的选取由服务端按佣金行做，前端不参与资金判断。
   */
  const maxThisTime = Math.max(
    0,
    Math.min(progress.payableFen, limits?.remainingTodayFen ?? progress.payableFen),
  )

  /**
   * 本次会拆成几笔：单笔上限 ¥200 是微信通道的硬约束，超过就要拆。
   * 必须在用户点之前就告诉他会分几笔到账 —— 到账后看到"两笔"才不慌。
   */
  const perBillMaxFen = limits?.maxFen ?? 0
  const filledFen = Math.round((Number(withdrawAmount) || 0) * 100)
  const billCount =
    perBillMaxFen > 0 && filledFen > perBillMaxFen ? Math.ceil(filledFen / perBillMaxFen) : 1
  // 输入框「全部」按钮要填的值；不足最低提现金额时为空
  const allAmountText = maxThisTime >= WITHDRAW_MIN_FEN ? (maxThisTime / 100).toFixed(2) : ""

  return (
    <div className="withdraw-dashboard__content">
      <div className="withdraw-dashboard__status">
      {/* 可提现余额（有退款回扣时给真正能拿到手的数，否则用户按毛利去提会被扣） */}
      <div className="withdraw-dashboard__balance bg-muted/40 border border-border rounded-2xl p-4">
        <div className="text-[13px] text-muted-foreground">可提现余额</div>
        <div className="text-2xl font-bold mt-1">
          {fmt(data.debt > 0 ? Math.max(0, data.available - progress.offsetFen) : data.available)}
        </div>
        <div className="text-[13px] text-muted-foreground/75 mt-1 leading-relaxed">
          {data.debt > 0
            ? `另有 ${fmt(data.debt)} 退款回扣待抵扣`
            : data.cooling > 0
              ? `另有 ${fmt(data.cooling)} 历史佣金待解冻（冷静期已取消）`
              : `${COMMISSION_SETTLEMENT_LABEL} · ${COMMISSION_SETTLEMENT_NOTE}`}
        </div>
        {/*
          出款窗口（上海时间每日 23:00 截止）。这一行是「我现在提交，
          钱什么时候到」的唯一答案，所以放在余额正下方 —— 藏进提交按钮附近的
          小字里，用户等钱时才去翻。
          未挂载（eta === null）时给中性口径，不写「今日/明日」。
        */}
        <div className="mt-2 flex items-start gap-1.5 text-[13px]">
          <span
            aria-hidden
            className={`mt-1.5 inline-block h-1.5 w-1.5 shrink-0 rounded-full ${
              eta && !eta.beforeCutoff ? "bg-amber-400" : "bg-emerald-400"
            }`}
          />
          <span className="text-muted-foreground/80 leading-relaxed">
            {eta
              ? eta.detail
              : `每日 ${WITHDRAW_CUTOFF_LABEL} 前提交进入次日批次，之后进入后日批次（${WITHDRAW_CONFIRM_NOTE}）`}
          </span>
        </div>
      </div>

      {/* 有一笔转账已在微信侧发起、等用户点「确认收款」（WAIT_USER_CONFIRM）。
          不确认钱不会到账，所以放在最顶上。 */}
      {data.pendingConfirm && (
        <div className="withdraw-dashboard__notice bg-amber-500/10 border border-amber-500/20 rounded-xl p-3 text-xs text-amber-800 leading-relaxed">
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
          <p className="mt-1 text-amber-700/80">请在微信内打开本页完成确认；微信回调/查单确认后才会显示已到账。</p>
        </div>
      )}

      {/*
        「自动到账」入口：拆单后没有这个授权，一笔 ¥344.5 要用户点 2 次确认收款。
        放在这里而不是藏进提现按钮里 —— 它是长期授权，用户得知道自己在授权什么。
      */}
      {!data.autoReceive && provider === "wechat" && (
        <div className="withdraw-dashboard__notice bg-muted/40 border border-border rounded-xl p-3.5 text-[13px] leading-relaxed">
          <div className="flex items-center justify-between gap-3">
            <span>
              <b className="text-foreground">开通自动到账</b>
              <span className="text-muted-foreground">：授权一次，之后提现不再逐笔确认收款</span>
            </span>
            <button
              type="button"
              onClick={handleAuthorize}
              disabled={authorizing || !data.hasWechat}
              className="shrink-0 rounded-lg bg-foreground text-background px-3 py-1.5 font-medium disabled:opacity-40"
            >
              {authorizing ? "处理中…" : "开通"}
            </button>
          </div>
          <p className="mt-1 text-muted-foreground/70">
            单笔上限 {fmt(limits?.maxFen ?? 0)} 由通道固定，超过会分多笔发放。
          </p>
        </div>
      )}

      {data.debt > 0 && (
        <div className="withdraw-dashboard__notice bg-rose-500/10 border border-rose-500/20 rounded-xl p-3.5 text-[13px] text-rose-300 leading-relaxed">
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
        推广员只会得出「这是骗人的」。达到最低提现金额前只剩两种不可提：
          · 一分钱都还没有 → 说明佣金怎么来（好友付费后当日入账、当日可提）
          · 有余额但低于平台最低提现金额 → 说明还需继续累计佣金
      */}
      {!progress.canWithdraw && progress.debtRemainingFen === 0 && (
        <div className="withdraw-dashboard__notice bg-sky-500/10 border border-sky-500/20 rounded-xl p-3.5 text-[13px] text-sky-400 leading-relaxed">
          {progress.hasBalance ? (
            <>
              可提现 <b>{fmt(data.available)}</b>，再累计 <b>{fmt(progress.shortfallFen)}</b> 就能提
              （最低提现金额 {fmt(WITHDRAW_MIN_FEN)}）。
            </>
          ) : (
            <>
              暂无佣金可提。好友通过你的链接付费后佣金当日入账，累计达到最低提现金额后即可申请。
            </>
          )}
          {data.cooling > 0 && (
            <> 另有 {fmt(data.cooling)} 为历史冷静期佣金，到期后自动转为可提现（新佣金不再有冷静期）。</>
          )}
        </div>
      )}

      {/*
        未绑定收款账户：**唯一的绑定入口**就在这条黄条里（2026-11-19 用户要求）。
        之前这里跳 /home/settings，而下方「到账账户」行还有一个「（未绑定）」字样，
        一页上两处都在说「去绑定」，还都指向不同的地方。现在只留这一个按钮，
        点开就地弹窗绑，绑完直接重拉看板。
      */}
      {!channel?.bound && (
        <div className="bg-amber-500/10 border border-amber-500/20 rounded-xl p-3.5 text-[13px] text-amber-800 leading-relaxed">
          <div>提现会打到{payLabel}，这个{payLabel}还没绑定。</div>
          <button
            type="button"
            onClick={() => setBindOpen(true)}
            className="mt-2.5 inline-flex items-center rounded-lg bg-amber-400 px-3.5 py-2 text-[13px] font-semibold text-black transition-opacity hover:opacity-90"
          >
            立即绑定{payLabel}
          </button>
        </div>
      )}

      {/*
        出款通道。两个都开（`PAYOUT_MODE=both`）时给切换按钮，只开一个就只显示名字。
        通道列表来自服务端下发的 `payoutChannels`，前端不写死任何一个 —— 切换
        「只接微信 / 只接支付宝 / 两个都接」只改 `PAYOUT_MODE` 这一个 env。
      */}
      <div className="flex items-center justify-between rounded-xl border border-border bg-muted/40 px-3 py-2 text-xs">
        <span className="text-muted-foreground">到账账户</span>
        {canSwitchChannel ? (
          <div className="flex gap-1" role="group" aria-label="选择到账账户">
            {usableChannelsOf(data).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => selectProvider(p)}
                aria-pressed={provider === p}
                className={`px-2.5 py-1 rounded-lg font-medium transition-colors ${
                  provider === p
                    ? "bg-foreground text-background"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {p === "wechat" ? "微信零钱" : "支付宝"}
              </button>
            ))}
          </div>
        ) : (
          /*
           * 这里只写通道名，不再跟「（未绑定）」——
           * 绑定入口只保留上面黄条那一个按钮，两处提示会让人不知道点哪个。
           */
          <span className="font-medium text-foreground">{payLabel}</span>
        )}
      </div>

      </div>

      {/* 表单：金额 + 全部 + 提交 */}
      <div className="withdraw-dashboard__form flex flex-col gap-3">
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
            disabled={withdrawing || !channelUsable || !progress.canWithdraw || maxThisTime < WITHDRAW_MIN_FEN}
            className="px-5 py-3 rounded-xl bg-foreground text-background font-medium text-sm hover:bg-foreground/90 disabled:opacity-40 transition-colors whitespace-nowrap"
          >
            {withdrawing ? "处理中" : "提现"}
          </button>
        </div>
        {billCount > 1 && (
          <p className="text-[13px] text-sky-400/90 leading-relaxed">
            本次将分 {billCount} 笔发放（单笔到账上限 {fmt(perBillMaxFen)}）——
            {!isWechat
              ? "支付宝转账即时入账，无需你确认。"
              : data.autoReceive
                ? "已开通自动到账，无需你逐笔确认。"
                : "未开通自动到账，需要在微信里逐笔确认收款。"}
          </p>
        )}
        {/* 一段话讲完「多少钱能提、什么时候到、最多能提多少」——
            原来是一整段带三个括号的长句，手机上挤成一片灰，看不清重点。 */}
        <p className="text-[13px] text-muted-foreground/80 leading-relaxed">
          最低提现 {fmt(WITHDRAW_MIN_FEN)}，佣金整笔占用、不能拆开提；余额不足一笔时点「全部」。
          {eta?.beforeCutoff ? "次日批次发起转账" : "后日批次发起转账"}
          {isWechat ? "，到账以微信收款确认为准" : "，支付宝转账即时入账"}。
        </p>
        <p className="text-[13px] text-muted-foreground/60 leading-relaxed">
          单笔上限 {fmt(limits?.maxFen ?? 0)} · 今日剩余 {fmt(limits?.remainingTodayFen ?? 0)}
        </p>
        {/*
          额度见底有两种原因，必须分开说：用户自己的额度用完了（等明天），
          还是平台当天的出款总额度撞了微信的上限（也不是他的问题）。
          混成一句「今日额度已用完」会让人以为是自己被限制了。
        */}
        {limits?.limitedBy === "merchant_daily" && (
          <div className="bg-amber-500/10 border border-amber-500/20 rounded-xl p-3.5 text-[13px] text-amber-800 leading-relaxed">
            平台今日的出款额度已用完（出款通道对单日总额度有限制）。
            你的佣金仍然有效、不会失效，明天即可继续提取。
          </div>
        )}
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
      <div className="withdraw-dashboard__timeline flex flex-col gap-2 pt-2">
        <div className="text-sm font-semibold">提现记录</div>
        {withdrawals.length === 0 ? (
          <p className="text-sm text-muted-foreground/70 text-center py-8">暂无提现记录</p>
        ) : (
          withdrawals.map((w) => {
            const view = withdrawStatusView(w.status)
            const open = openWithdrawal === w.id
            return (
              <div key={w.id} className="withdraw-dashboard__timeline-item bg-muted/40 border border-border rounded-xl p-3">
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
                {(w.transfers?.length ?? 0) > 1 ? (
                  <p className="text-[11px] text-muted-foreground/70 mt-1.5">
                    分 {w.transfers!.length} 笔发放，展开可看到账明细
                  </p>
                ) : null}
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
                    {/*
                      拆单后一笔提现对应多笔转账，微信会发多条入账消息。
                      明细必须逐笔对上，否则用户收到 ¥200 + ¥144.5 两条会以为平台算错了。
                    */}
                    {(w.transfers?.length ?? 0) > 1 ? (
                      <DetailRow
                        label={`到账明细（${w.transfers!.length} 笔）`}
                        value={w.transfers!
                          .map((t) => `${fmt(t.amount)} ${billStateText(t.state)}`)
                          .join(" · ")}
                      />
                    ) : null}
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

      {/* 就地绑定收款账户（fixed 定位，放在树的最后，不参与布局） */}
      <BindAccountDialog
        open={bindOpen}
        provider={provider}
        onClose={() => setBindOpen(false)}
        onBound={() => {
          setBindOpen(false)
          toast.success("收款账户已绑定")
          reloadDashboard()
        }}
      />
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
/** 单笔转账状态 → 用户口径（与父单一致：不暴露微信原始状态码） */
function billStateText(state: string | null): string {
  if (state === "SUCCESS") return "已到账"
  if (state === "FAIL" || state === "CANCELLED") return "未成功"
  return "处理中"
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-3 text-[11px]">
      <span className="text-muted-foreground/70 shrink-0">{label}</span>
      <span className="text-right text-foreground/70 break-all">{value}</span>
    </div>
  )
}
