import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"
import {
  ArrowLeft,
  ArrowRight,
  AlertCircle,
  CheckCircle2,
  Clock,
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
  ATTRIBUTION_WINDOW_DAYS,
  COMMISSION_COOLING_DAYS,
  COMMISSION_RATE,
  WITHDRAW_MIN_FEN,
  commissionPercent,
  fmtFen,
} from "@/lib/partner-rules"
import { withdrawLimits } from "@/lib/payout/config"

export const metadata: Metadata = {
  title: "提现步骤说明",
}

/**
 * 提现步骤引导（静态说明页，2026-10-23）。
 *
 * 为什么要这一页：提现页（withdraw/WithdrawClient）把「能提多少、怎么提」
 * 摊在一屏里，但**整条链路的先后顺序**没有地方讲 —— 用户看不到
 * 「佣金先冷静 7 天 → 到期才变成可提现 → 授权微信 → 申请 → 审核 → 转账 → 到账」，
 * 于是最常见的三种问法都变成了客诉：
 *   · 累计佣金有 ¥80，可提现余额却是 0（钱在冷静期里，不是被吞了）；
 *   · 填了 10 元提示「不够整笔提取」（佣金按行整笔占用，不能拆零）；
 *   · 显示「待确认收款」一直不到账（还得在微信里点一次确认）。
 *
 * 这一页只做一件事：把顺序和卡点讲清楚，并给每一步的下一步行动。
 *
 * ── 实现约定 ────────────────────────────────────────────────────────────────
 * · **纯静态**：服务端组件，无 "use client"、无状态、无请求；FAQ 用原生
 *   `<details>` 折叠，不引入任何 JS。
 * · **数字不手写**：冷静期 / 归因窗口 / 佣金比例 / 通道下限取自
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
  if (db) {
    const [user] = await db
      .select({ isPartner: users.isPartner })
      .from(users)
      .where(eq(users.id, session.userId))
      .limit(1)
    isPartner = !!user?.isPartner
  }
  if (!isPartner) redirect("/home/partner")

  const limits = withdrawLimits()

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
          被推荐人注册后 <b>{ATTRIBUTION_WINDOW_DAYS} 天</b>内付款才计入你的佣金。
          超出这个窗口再付款，不会有佣金，也不会有任何提醒 —— 这是归因窗口，不是拖欠。
        </>
      ),
      note: (
        <>
          比例只由<strong>成交的产品</strong>决定，与你自己是什么会员无关：畅学版首单{" "}
          {commissionPercent(COMMISSION_RATE.subscription.first)}、续签{" "}
          {commissionPercent(COMMISSION_RATE.subscription.renewal)}；合伙人版固定{" "}
          {commissionPercent(COMMISSION_RATE.partner.first)}。
        </>
      ),
    },
    {
      icon: Clock,
      title: `冷静期 ${COMMISSION_COOLING_DAYS} 天`,
      body: (
        <>
          佣金入账后先进冷静期。这段时间里它会计入「累计佣金」，但<strong>不计入「可提现余额」</strong> ——
          这是「累计有 ¥80、可提现是 0」最常见的原因，钱没有被扣掉。
        </>
      ),
      note: <>冷静期是给退款留的缓冲：被推荐人在此期间退款，这笔佣金直接冲销，不涉及追回。</>,
    },
    {
      icon: Wallet,
      title: "冷静期满，自动转为可提现",
      body: (
        <>
          到期后佣金自动转为可提现，余额出现在提现页顶部。不需要你做任何操作，
          也不需要手动「结算」。
        </>
      ),
      note: (
        <>
          如果被推荐人在你<strong>提现之后</strong>才退款，平台会记一笔退款回扣：
          下次提现先抵扣回扣，抵扣完才能继续提（协议里写明从可提现余额中扣）。
        </>
      ),
    },
    {
      icon: Smartphone,
      title: "先绑定微信，再提现",
      body: (
        <>
          提现只能转到<strong>微信零钱</strong>，所以必须先绑定微信账号。
          未绑定时「提现」按钮不可用，提现页顶部会给出绑定入口。
        </>
      ),
      note: <>绑定的是收款账号，务必是本人的微信 —— 转账到别人零钱无法撤回。</>,
    },
    {
      icon: Wallet,
      title: "填写金额并提交申请",
      body: (
        <>
          零门槛：不要求攒到固定金额，唯一的下限是微信「商家转账到零钱」的通道约束{" "}
          <b>{fmtFen(WITHDRAW_MIN_FEN)}</b>。佣金按<strong>整笔占用、不能拆开提</strong>，
          余额不够一笔时直接点「全部」。
        </>
      ),
      note: (
        <>
          当前额度：单笔上限 <b>{fmtFen(limits.maxFen)}</b>、单日上限{" "}
          <b>{fmtFen(limits.dailyMaxFen)}</b>（微信对个体工商户的默认限额）。
          超出时提现页会显示今日剩余额度。
        </>
      ),
    },
    {
      icon: ShieldCheck,
      title: "平台审核",
      body: <>每笔提现都逐笔人工审核，确认款项与账号无误后再出款。提交成功不代表已经打款。</>,
      note: <>一分钟内连点多次不会多打款 —— 同一时间只允许一笔在途，且接口按用户限流。</>,
    },
    {
      icon: CheckCircle2,
      title: "转账到微信零钱，到账",
      body: (
        <>
          审核通过后 1 个工作日内转账到你的微信零钱。
          如果微信要求收款确认，提现页顶部会出现「待确认收款」，<strong>需要在微信内打开本页点一次确认</strong>，
          不确认钱不会到账。
        </>
      ),
      note: <>到账后提现记录里的状态变成「已到账」，可展开查看商户单号与微信转账单号。</>,
    },
  ]

  /** 与 WithdrawClient 的 withdrawStatusView 一一对应（用户端口径，不是后台状态机）。 */
  const statuses = [
    {
      label: "审核中",
      className: "bg-sky-500/10 text-sky-400",
      hint: "已提交，等待平台逐笔审核。此时钱已经从可提现余额里占用，不会重复扣除。",
    },
    {
      label: "核对中",
      className: "bg-amber-500/10 text-amber-400",
      hint: "转账已发起但结果尚未确认，我们会在人工核对后更新为「已到账」或「已退回」，请勿重复申请。",
    },
    {
      label: "已到账",
      className: "bg-emerald-500/10 text-emerald-400",
      hint: "款项已转入微信零钱，记录里可查看微信转账单号。",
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
          两个原因，提现页顶部都会写明：一是还在 {COMMISSION_COOLING_DAYS}{" "}
          天冷静期内（钱是有效的，只是还不能提）；二是被推荐人退款产生了回扣，正在抵扣。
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
          不收手续费，平台也不设最低提现金额（唯一下限是微信通道的{" "}
          {fmtFen(WITHDRAW_MIN_FEN)}）。用佣金兑换会员时，按你当前的日均价折算天数，同样不扣手续费。
        </>
      ),
    },
    {
      q: "一天能提几次？",
      a: (
        <>
          受单日上限 {fmtFen(limits.dailyMaxFen)} 约束，额度用完要等第二天。另外接口按用户限流，
          一小时内多次提交会被暂拒 —— 正常使用碰不到。
        </>
      ),
    },
    {
      q: "显示「待确认收款」一直没到账，怎么办？",
      a: (
        <>
          微信对该笔转账要求收款方确认。请在<strong>微信内</strong>打开提现页，点顶部横幅里的「确认收款」；
          浏览器里打开会提示你回到微信。确认后由微信完成到账。
        </>
      ),
    },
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
            从好友付款到钱进微信零钱，一共七步。看完这一页，提现页上每个提示你都能对上号。
          </p>
        </header>

        {/* 四个关键数字：被问到最多的就是这四个 */}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3">
          {[
            { label: "归因窗口", value: `${ATTRIBUTION_WINDOW_DAYS} 天`, icon: Timer },
            { label: "冷静期", value: `${COMMISSION_COOLING_DAYS} 天`, icon: Clock },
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
