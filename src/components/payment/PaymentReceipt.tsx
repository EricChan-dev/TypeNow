"use client"

import { useState } from "react"
import Link from "next/link"
import { useSearchParams } from "next/navigation"
import { Check, X } from "lucide-react"
import { cn } from "@/lib/utils"
import { findPlan, formatYuan, memberTierLabel } from "@/lib/pricing"

/**
 * 支付成功后的「小条」。
 *
 * 为什么是「条」而不是弹窗：付款弹窗（原 CheckoutModal）在支付成功那一瞬间
 * 变成一整屏的绿色对勾，用户拿不到任何可以留存的凭证 —— 单号、金额、时间
 * 全在关掉之后就没了。收银台改成整页之后，成功态需要的是一个**凭证**：
 * 窄、短、信息密度高，像实体小票那样撕下来就能对账。
 *
 * 两种落法，共用同一份数据和同一个视觉：
 *   · <PaymentReceipt />        —— 收银台页内联，支付完成后原地替换支付区；
 *   · <PaymentSuccessReceipt /> —— 其它页面（首页 / 推广中心）带
 *     `?payment_success=` 进来时，底部浮一条，替代原先的大弹窗。
 */

export interface PaymentReceiptData {
  /** 微信商户单号，对账时唯一能用的东西 */
  outTradeNo: string
  /** 档位 key，文案由 lib/pricing 推导，不在这里写死 */
  plan: string
  /** 实付金额（分）——服务端返回的金额，不是卡面标价 */
  amountFen: number
  paidAt: Date
  /** 升级抵扣时才出现，用于把「原价 / 已抵扣」摊开 */
  originalAmountFen?: number
  creditAmountFen?: number
}

function pad2(n: number): string {
  return String(n).padStart(2, "0")
}

/** 本地时间，精确到分 —— 秒级差异对小票没有意义，反而更难念给客服听。 */
function formatPaidAt(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`
}

function planLabelOf(plan: string): string {
  return findPlan(plan)?.label ?? memberTierLabel(plan) ?? "会员"
}

function Row({
  label,
  value,
  mono,
}: {
  label: string
  value: string
  mono?: boolean
}) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <dt className="shrink-0 text-muted-foreground">{label}</dt>
      <dd
        className={cn(
          "min-w-0 truncate text-right text-card-foreground",
          mono && "font-mono text-[11px] tabular-nums",
        )}
        title={value}
      >
        {value}
      </dd>
    </div>
  )
}

/** 小票中缝：一条虚线 + 两侧半圆缺口，做出「可以撕下来」的形状语言。 */
function Perforation() {
  return (
    <div className="relative h-px">
      <span className="absolute inset-x-4 top-0 border-t border-dashed border-border" />
      <span
        aria-hidden
        className="absolute -left-2.5 -top-2.5 h-5 w-5 rounded-full bg-background"
      />
      <span
        aria-hidden
        className="absolute -right-2.5 -top-2.5 h-5 w-5 rounded-full bg-background"
      />
    </div>
  )
}

export function PaymentReceipt({
  data,
  className,
}: {
  data: PaymentReceiptData
  className?: string
}) {
  const planLabel = planLabelOf(data.plan)
  return (
    <section
      aria-label="支付凭证"
      className={cn(
        "relative w-full max-w-[360px] overflow-hidden rounded-2xl border border-border bg-card shadow-sm",
        className,
      )}
    >
      <div className="flex flex-col items-center gap-1.5 px-6 pb-5 pt-7 text-center">
        <span className="flex h-11 w-11 items-center justify-center rounded-full bg-success/10">
          <Check className="h-6 w-6 text-success" strokeWidth={3} />
        </span>
        <p className="mt-1 text-sm font-semibold text-card-foreground">支付成功</p>
        <p className="text-3xl font-extrabold tracking-tight text-card-foreground tabular-nums">
          {formatYuan(data.amountFen)}
        </p>
        {data.creditAmountFen ? (
          <p className="text-[11px] text-muted-foreground">
            原价 {formatYuan(data.originalAmountFen ?? 0)} · 已抵扣{" "}
            {formatYuan(data.creditAmountFen)}
          </p>
        ) : null}
      </div>

      <Perforation />

      <dl className="space-y-2 px-6 py-4 text-xs">
        <Row label="商品" value={planLabel} />
        <Row label="单号" value={data.outTradeNo} mono />
        <Row label="支付时间" value={formatPaidAt(data.paidAt)} />
      </dl>

      <div className="flex gap-2 px-6 pb-6">
        <Link
          href="/home/courses"
          className="flex-1 rounded-xl bg-primary px-4 py-2.5 text-center text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90"
        >
          开始学习
        </Link>
        <Link
          href="/home/membership"
          className="rounded-xl border border-border px-4 py-2.5 text-center text-sm font-medium text-foreground transition-colors hover:bg-muted"
        >
          会员中心
        </Link>
      </div>
    </section>
  )
}

/**
 * 其它页面带 `?payment_success=<plan>` 落地时的那一条。
 *
 * 替换掉原先整屏的「支付成功」大弹窗：用户此刻最想干的是继续学习，而不是
 * 被一块遮罩拦住再点一次「开始学习」。所以做成底部浮条，可关，不拦交互。
 *
 * 参数里只有档位名、没有单号，所以这条只报"开通了什么"，凭证仍留给收银台页。
 */
export function PaymentSuccessReceipt() {
  const params = useSearchParams()
  const plan = params.get("payment_success")
  const [dismissed, setDismissed] = useState(false)

  if (!plan || dismissed) return null

  const dismiss = () => {
    setDismissed(true)
    // 抹掉 URL 上的参数：否则刷新会再弹一次，分享出去的链接也会带着它
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href)
      url.searchParams.delete("payment_success")
      window.history.replaceState({}, "", url.toString())
    }
  }

  return (
    <div
      role="status"
      className="fixed bottom-6 left-1/2 z-50 w-[calc(100%-2rem)] max-w-[380px] -translate-x-1/2 rounded-2xl border border-border bg-card px-4 py-3 shadow-lg"
    >
      <div className="flex items-start gap-3">
        <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-success/10">
          <Check className="h-4 w-4 text-success" strokeWidth={3} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-card-foreground">
            支付成功 · 已开通{planLabelOf(plan)}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            权益已生效，可以去我的课程挑一项开始练了。
          </p>
          <div className="mt-2 flex gap-3 text-xs font-medium">
            <Link href="/home/courses" className="text-primary hover:underline">
              开始学习
            </Link>
            <Link href="/home/membership" className="text-muted-foreground hover:underline">
              查看有效期
            </Link>
          </div>
        </div>
        <button
          type="button"
          onClick={dismiss}
          aria-label="关闭"
          className="-mr-1 -mt-1 rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  )
}
