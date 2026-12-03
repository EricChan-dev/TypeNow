import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"
import {
  ArrowLeft,
  ArrowRight,
  AlertCircle,
  CheckCircle2,
  Zap,
  Wallet,
  UserCheck,
  ShieldCheck,
  Smartphone,
  Timer,
} from "lucide-react"
import { getSession } from "@/lib/auth/session"
import { db } from "@/lib/db"
import { users } from "@/lib/db/schema"
import { eq } from "drizzle-orm"
import {
  ATTRIBUTION_LABEL,
  COMMISSION_RATE,
  COMMISSION_SETTLEMENT_LABEL,
  COMMISSION_SETTLEMENT_NOTE,
  WITHDRAW_MIN_FEN,
  commissionPercent,
  fmtFen,
  partnerPlanPercent,
  type PartnerTier,
} from "@/lib/partner-rules"
import { withdrawLimits } from "@/lib/payout/config"
import { loadChannelConfig } from "@/lib/channel-config"
import { WITHDRAW_CONFIRM_NOTE, WITHDRAW_CUTOFF_LABEL } from "@/lib/withdraw-settlement"

export const metadata: Metadata = {
  title: "提现步骤说明",
}

/**
 * 提现步骤引导（静态说明页，2026-10-23）。
 *
 * 为什么要这一页：提现页（withdraw/WithdrawClient）把「能提多少、怎么提」
 * 摊在一屏里，但**整条链路的先后顺序**没有地方讲 —— 用户看不到
 * 「佣金当日入账 → 当日可提 → 授权微信 → 申请 → 自动审核 → 当日发起转账 → 确认收款」，
 * 于是最常见的三种问法都变成了客诉：
 *   · 累计佣金有 ¥80，可提现余额却是 0（以前是冷静期；现在只剩退款回扣这一种原因）；
 *   · 填了 10 元提示「不够整笔提取」（佣金按行整笔占用，不能拆零）；
 *   · 显示「待确认收款」一直不到账（还得在微信里点一次确认）。
 *
 * 这一页只做一件事：把顺序和卡点讲清楚，并给每一步的下一步行动。
 *
 * ── 实现约定 ────────────────────────────────────────────────────────────────
 * · **纯静态**：服务端组件，无 "use client"、无状态、无请求；FAQ 用原生
 *   `<details>` 折叠，不引入任何 JS。
 * · **数字不手写**：归因窗口 / 佣金比例 / 通道下限取自
 *   `lib/partner-rules`，单笔与单日上限取自 `lib/payout/config` 的
 *   `withdrawLimits()`（服务端专用模块，在服务端组件里读是安全的）。
 *   手写数字迟早和接口漂移，而这页恰恰是用来解释「为什么提不出来」的，
 *   数字错一次就没有可信度了。
 * · **样式**：与 withdraw 页一致，只用 Tailwind 原子类 —— 不 import
 *   `partner-recruit.css`（那份样式只在推广中心/招募页路由加载）。
 * · **门禁**：与提现页完全一致（未登录 → 登录；非合伙人 → 推广中心），
 *   避免出现「说明页能进、提现页被弹回」的割裂。
 */
export default async function WithdrawGuidePage() {
  const session = await getSession()
  if (!session) redirect("/login")

  let isPartner = false
  let partnerTier: PartnerTier = "standard"
  if (db) {
    const [user] = await db
      .select({ isPartner: users.isPartner, partnerTier: users.partnerTier })
      .from(users)
      .where(eq(users.id, session.userId))
      .limit(1)
    isPartner = !!user?.isPartner
    partnerTier = (user?.partnerTier as PartnerTier | undefined) ?? "standard"
  }
  if (!isPartner) redirect("/home/partner")

  const limits = withdrawLimits("wechat")
  const alipayLimits = withdrawLimits("alipay")
  // 两个通道的文案都要能对上真实数字：微信 ¥200/¥2,000，支付宝 ¥5,000/¥10,000
  /**
   * 通道是否**真的能用**。`payout*Enabled` 现在由 `PAYOUT_MODE` 推导
   * （见 lib/channel-config），所以这两个值就已经和提现接口同口径 ——
   * 页面不会再教用户怎么提到一个接口必然 403 的通道。
   *
   * 2026-11 支付宝「商家转账」开通后生产切到 `PAYOUT_MODE=alipay`，这一页必须能
   * 只讲支付宝：`hasWechat` 为 false 时所有「微信要确认收款」「每笔上限 ¥200」
   * 的说法都要收起来，否则用户会去找一个页面上根本不存在的确认按钮。
   */
  const hasAlipay = loadChannelConfig().payoutAlipayEnabled
  const hasWechat = loadChannelConfig().payoutWechatEnabled
  // 合伙人版这一档的佣金：普通 60%、资深 70%、战略 80%。这里只显示数字，
  // 不出现等级头衔字样 —— 等级对用户不可见。
  const partnerPct = partnerPlanPercent(partnerTier)

  /** 流程的七步。文案只陈述代码里真实存在的环节（见 api/partner/withdraw）。 */
  const steps: {
    icon: typeof Wallet
    title: string
    body: React.ReactNode
    note?: React.ReactNode
  }[] = [
    {
      icon: UserCheck,
      title: "好友通过你的链接付费，佣金入账",
      body: (
        <>
          邀请关系<b>{ATTRIBUTION_LABEL}</b>：好友之后任何时候付款都计入你的佣金，
          没有窗口、也不会「过期作废」。
        </>
      ),
      note: (
        <>
          比例只由<strong>成交的产品</strong>决定：会员卡首单{" "}
          {commissionPercent(COMMISSION_RATE.subscription.first)}、续签{" "}
          {commissionPercent(COMMISSION_RATE.subscription.renewal)}；合伙人版固定{" "}
          {partnerPct}。
        </>
      ),
    },
    {
      icon: Zap,
      title: "佣金当日入账，当日可提",
      body: (
        <>
          好友付款成功后佣金即时入账，<strong>没有冷静期、没有冻结</strong>，
          入账金额直接计入「可提现余额」。不需要等够天数，也不需要手动「结算」。
        </>
      ),
      note: (
        <>
          退款仍会冲正：<strong>未提现</strong>的佣金直接撤销；已提现或已兑换会员的，
          平台记一笔退款回扣，从后续可提现佣金里抵扣（协议里写明）。
        </>
      ),
    },
    {
      icon: Smartphone,
      title: "先绑定收款账号，再提现",
      body: (
        <>
          {hasWechat && hasAlipay ? (
            <>
              提现可转入<strong>微信零钱</strong>或<strong>支付宝账户</strong>，
              绑定哪个通道就只能提到哪个。
            </>
          ) : hasAlipay ? (
            <>提现转入你绑定的<strong>支付宝账户</strong>。</>
          ) : (
            <>提现转入你绑定的<strong>微信零钱</strong>。</>
          )}
          未绑定的通道在提现页不可选，页面顶部会给出绑定入口。
        </>
      ),
      note: <>绑定的是收款账号，务必是本人的账号 —— 转账到别人账户无法撤回。支付宝还需要填与实名一致的姓名。</>,
    },
    {
      icon: Wallet,
      title: "填写金额并提交申请",
      body: (
        <>
          零门槛：不要求攒到固定金额，唯一的下限是<strong>提现通道的起付额</strong>{" "}
          <b>{fmtFen(WITHDRAW_MIN_FEN)}</b>。佣金按<strong>整笔占用、不能拆开提</strong>，
          余额不够一笔时直接点「全部」。
        </>
      ),
      note: (
        <>
          当前额度：
          {hasWechat ? (
            <>
              微信通道单日上限 <b>{fmtFen(limits.dailyMaxFen)}</b>、每笔到账上限{" "}
              <b>{fmtFen(limits.maxFen)}</b>
              {hasAlipay ? "；" : "。"}
            </>
          ) : null}
          {hasAlipay ? (
            <>
              支付宝通道单日上限 <b>{fmtFen(alipayLimits.dailyMaxFen)}</b>、每笔到账上限{" "}
              <b>{fmtFen(alipayLimits.maxFen)}</b>。
            </>
          ) : null}
          超过单笔上限的提现会由平台<strong>自动拆成多笔</strong>发放 —— 你仍然只需要申请一次。
          {hasWechat ? (
            <>
              微信的每笔上限是「商家转账」对所有商户统一固定的值、
              <strong>无法提额</strong>；微信通道开通「自动到账」后笔数静默到账、不用逐笔确认。
            </>
          ) : null}
          {hasAlipay ? "支付宝没有确认环节，发起即入账。" : ""}
          {hasWechat && hasAlipay ? "两个通道的额度各自独立，互不占用。" : ""}
        </>
      ),
    },
    {
      icon: ShieldCheck,
      title: "自动审核，当日出款",
      body: (
        <>
          额度内的提现由系统<strong>自动审核</strong>，不再逐笔排队等人工；
          超过自动审核阈值或命中风控的单子转人工，但仍在当日处理。
          提交成功不代表已经到账。
        </>
      ),
      note: (
        <>
          对公账户的出款窗口每天 <b>{WITHDRAW_CUTOFF_LABEL}</b> 截止：
          <b>{WITHDRAW_CUTOFF_LABEL} 前</b>提交的当天出款，<b>{WITHDRAW_CUTOFF_LABEL} 后</b>
          提交的顺延到次日，到账{WITHDRAW_CONFIRM_NOTE}。
          <b>每人每天限提 1 次</b>（出款失败退回的不占名额，可以当天重来），
          所以攒够了一起提更划算。
        </>
      ),
    },
    {
      icon: Zap,
      title: `${WITHDRAW_CUTOFF_LABEL} 前提交，当日发起转账`,
      body: (
        <>
          审核通过后<strong>当场发起</strong>转账：
          {hasWechat ? "微信走「商家转账到零钱」" : ""}
          {hasWechat && hasAlipay ? "，" : ""}
          {hasAlipay ? "支付宝走单笔转账到你的支付宝账户" : ""}。
          平台侧发起时间：{WITHDRAW_CUTOFF_LABEL} 前提交的就是当天，
          {WITHDRAW_CUTOFF_LABEL} 之后提交的排到次日 —— 提现页顶部会按当前时间
          直接告诉你这笔是「今日到账」还是「明日到账」。
        </>
      ),
      note: (
        <>
          转账需要商户运营账户有余额；平台侧失败会自动重试，不会让你重新申请一遍。
          {WITHDRAW_CUTOFF_LABEL} 是资金从对公账户出款的时间，不是你点按钮的时刻 ——
          过了 {WITHDRAW_CUTOFF_LABEL} 提交的单子当天出不去，第二天一早就走。
          每人每天只能提 1 次，请一次把想提的金额提完。
        </>
      ),
    },
    {
      icon: CheckCircle2,
      title: hasWechat ? "确认收款，到账" : "直接到账",
      body: (
        <>
          {hasWechat ? (
            <>
              微信通道如果要求收款确认，提现页顶部会出现「待确认收款」，
              <strong>需要在微信内打开本页点一次确认</strong>，不确认钱不会到账 ——
              这是微信的规则，不是平台卡款。
              {hasAlipay ? "支付宝通道发起即入账，没有这一步。" : ""}
            </>
          ) : (
            <>
              支付宝单笔转账<strong>发起即入账</strong>，没有「确认收款」这一步 ——
              审核通过后钱直接进你绑定的支付宝账户，不需要你任何操作。
            </>
          )}
        </>
      ),
      note: <>到账后提现记录里的状态变成「已到账」，可展开查看商户单号与通道流水号。</>,
    },
  ]

  /** 与 WithdrawClient 的 withdrawStatusView 一一对应（用户端口径，不是后台状态机）。 */
  const statuses = [
    {
      label: "审核中",
      className: "bg-sky-500/10 text-sky-400",
      hint: `已提交，等待审核/发起转账（额度内自动审核；${WITHDRAW_CUTOFF_LABEL} 前提交当日出款，之后次日）。此时钱已经从可提现余额里占用，不会重复扣除。`,
    },
    {
      label: "核对中",
      className: "bg-amber-500/10 text-amber-400",
      hint: "转账已发起但结果尚未确认，我们会在人工核对后更新为「已到账」或「已退回」，请勿重复申请。",
    },
    {
      label: "已到账",
      className: "bg-emerald-500/10 text-emerald-400",
      hint: "款项已转入你绑定的收款账号（微信零钱或支付宝），记录里可查看通道流水号。",
    },
    {
      label: "已退回",
      className: "bg-rose-500/10 text-rose-400",
      hint: "本次未打款，金额已退回可提现余额，可以直接重新申请。",
    },
  ]

  const faqs: { q: string; a: React.ReactNode }[] = [
    {
      q: "累计佣金有金额，可提现余额为什么是 0？",
      a: (
        <>
          现在只有一个原因：被推荐人退款产生了<strong>退款回扣</strong>，正在从余额里抵扣。
          佣金本身已经取消冷静期，好友付款当天就会计入可提现余额。
          {COMMISSION_SETTLEMENT_NOTE}。
        </>
      ),
    },
    {
      q: "提示「不够整笔提取」是什么意思？",
      a: (
        <>
          佣金按「一行 = 一笔佣金」整笔占用，不能拆零。举例：你只有一笔 ¥17.40 的佣金时，
          填 ¥10 就提不出来 —— 要么填 {fmtFen(1740)} 或更大，要么直接点「全部」。
          这条不是门槛，是账本口径。
        </>
      ),
    },
    {
      q: "提现要手续费吗？有最低金额要求吗？",
      a: (
        <>
          不收手续费，平台也不设最低提现金额（唯一下限是提现通道的{" "}
          {fmtFen(WITHDRAW_MIN_FEN)}）。用佣金兑换会员时，按你当前的日均价折算天数，同样不扣手续费。
        </>
      ),
    },
    {
      q: "一天能提几次？",
      a: (
        <>
          {hasWechat ? (
            <>
              微信通道受单日上限 {fmtFen(limits.dailyMaxFen)} 约束（按人按日），
              单笔到账上限 {fmtFen(limits.maxFen)}。
            </>
          ) : null}
          {hasAlipay ? (
            <>
              支付宝通道受单日上限 {fmtFen(alipayLimits.dailyMaxFen)} 约束（按人按日），
              单笔到账上限 {fmtFen(alipayLimits.maxFen)}。
            </>
          ) : null}
          超过单笔上限的部分平台会自动拆成多笔发放，你只需申请一次。
          {hasWechat ? "微信没有开通「自动到账」时，每一笔都需要你在微信里点一次确认收款。" : ""}
          另外接口按用户限流，一小时内多次提交会被暂拒 —— 正常使用碰不到。
        </>
      ),
    },
    ...(hasWechat
      ? [
          {
            q: "显示「待确认收款」一直没到账，怎么办？",
            a: (
              <>
                微信对该笔转账要求收款方确认。请在<strong>微信内</strong>打开提现页，点顶部横幅里的「确认收款」；
                浏览器里打开会提示你回到微信。确认后由微信完成到账。
              </>
            ),
          },
        ]
      : []),
    {
      q: "被推荐人退款了，佣金会被追回吗？",
      a: (
        <>
          已到账的钱不会被反向扣走。若退款发生在提现之后，平台记一笔退款回扣，
          从后续可提现佣金里抵扣；抵扣完之前无法提现。
        </>
      ),
    },
  ]

  return (
    <div className="min-h-full text-foreground pb-20">
      <div className="max-w-2xl mx-auto px-3 pt-5 flex flex-col gap-5 sm:px-4 sm:pt-8 sm:gap-7">
        {/* 返回条：入口在提现页，给一条明确回路，不依赖浏览器后退 */}
        <div className="flex items-center justify-between">
          <Link
            href="/home/partner/withdraw"
            className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            返回申请提现
          </Link>
        </div>

        <header className="flex flex-col gap-2">
          <h1 className="text-xl font-bold sm:text-2xl">提现步骤说明</h1>
          <p className="text-sm text-muted-foreground leading-relaxed">
            从好友付款到钱进你的账户，一共七步。看完这一页，提现页上每个提示你都能对上号。
          </p>
        </header>

        {/* 四个关键数字：被问到最多的就是这四个 */}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3">
          {[
            { label: "归因", value: ATTRIBUTION_LABEL, icon: Timer },
            { label: "出款", value: COMMISSION_SETTLEMENT_LABEL, icon: Zap },
            { label: "单笔上限", value: fmtFen(limits.maxFen), icon: Wallet },
            { label: "单日上限", value: fmtFen(limits.dailyMaxFen), icon: Wallet },
          ].map((item) => (
            <div
              key={item.label}
              className="bg-muted/40 border border-border rounded-xl px-3 py-2.5 flex flex-col gap-0.5"
            >
              <span className="flex items-center gap-1 text-[11px] text-muted-foreground">
                <item.icon className="h-3 w-3" aria-hidden="true" />
                {item.label}
              </span>
              <span className="text-sm font-bold tabular-nums">{item.value}</span>
            </div>
          ))}
        </div>

        {/* 主流程：时间轴。左侧编号 + 连接线，右侧标题/正文/注意 */}
        <section className="flex flex-col gap-3">
          <h2 className="text-sm font-semibold">完整流程</h2>
          <ol className="flex flex-col">
            {steps.map((step, i) => {
              const last = i === steps.length - 1
              return (
                <li key={step.title} className="flex gap-3">
                  {/* 左列：编号圆点 + 连接线（最后一步不画线） */}
                  <div className="flex flex-col items-center shrink-0">
                    <span
                      className="mt-0.5 flex h-6 w-6 items-center justify-center rounded-full bg-foreground text-[11px] font-bold text-background tabular-nums"
                      aria-hidden="true"
                    >
                      {i + 1}
                    </span>
                    {!last && <span className="w-px flex-1 bg-border my-1" aria-hidden="true" />}
                  </div>

                  <div className={`flex-1 ${last ? "" : "pb-5"}`}>
                    <div className="flex items-center gap-1.5">
                      <step.icon className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                      <h3 className="text-sm font-semibold leading-6">{step.title}</h3>
                    </div>
                    <p className="mt-1 text-[13px] text-muted-foreground leading-relaxed">{step.body}</p>
                    {step.note && (
                      <p className="mt-2 rounded-lg bg-muted/40 border border-border/60 px-2.5 py-2 text-[12px] text-muted-foreground leading-relaxed">
                        {step.note}
                      </p>
                    )}
                  </div>
                </li>
              )
            })}
          </ol>
        </section>

        {/* 状态对照：提现记录里只会出现这四个词，别让用户猜 */}
        <section className="flex flex-col gap-2">
          <h2 className="text-sm font-semibold">提现记录里的四种状态</h2>
          <div className="flex flex-col gap-2">
            {statuses.map((s) => (
              <div
                key={s.label}
                className="flex items-start gap-2.5 bg-muted/40 border border-border rounded-xl px-3 py-2.5"
              >
                <span className={`shrink-0 text-xs px-2 py-0.5 rounded-full mt-0.5 ${s.className}`}>
                  {s.label}
                </span>
                <p className="text-[12px] text-muted-foreground leading-relaxed">{s.hint}</p>
              </div>
            ))}
          </div>
          <p className="flex items-start gap-1.5 text-[11px] text-muted-foreground/70 leading-relaxed">
            <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-px" aria-hidden="true" />
            <span>
              提现失败时你看到的只有「已退回」——出款失败多半是平台侧的运营账户或通道问题，
              平台会自动重试或人工处理，不需要你做什么，金额也已退回余额。
            </span>
          </p>
        </section>

        {/* FAQ：原生 details，零 JS */}
        <section className="flex flex-col gap-2">
          <h2 className="text-sm font-semibold">常见问题</h2>
          <div className="flex flex-col gap-2">
            {faqs.map((f) => (
              <details
                key={f.q}
                className="group bg-muted/40 border border-border rounded-xl px-3 py-2.5 [&_summary::-webkit-details-marker]:hidden"
              >
                <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-[13px] font-medium">
                  {f.q}
                  <ArrowRight
                    className="h-3.5 w-3.5 shrink-0 text-muted-foreground/60 transition-transform group-open:rotate-90"
                    aria-hidden="true"
                  />
                </summary>
                <p className="mt-2 text-[12px] text-muted-foreground leading-relaxed">{f.a}</p>
              </details>
            ))}
          </div>
        </section>

        {/* 底部行动：说明页的唯一出口是提现 */}
        <div className="flex flex-col gap-2 sm:flex-row">
          <Link
            href="/home/partner/withdraw"
            className="flex items-center justify-center gap-1.5 rounded-xl bg-foreground px-5 py-3 text-sm font-medium text-background transition-colors hover:bg-foreground/90"
          >
            去申请提现
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
          <Link
            href="/home/partner"
            className="flex items-center justify-center rounded-xl border border-border px-5 py-3 text-sm font-medium transition-colors hover:bg-muted/60"
          >
            返回推广中心
          </Link>
        </div>
      </div>
    </div>
  )
}
