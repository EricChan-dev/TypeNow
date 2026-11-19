import type { PartnerAnalyticsResponse } from "@/lib/partner-analytics"

interface Props { summary: PartnerAnalyticsResponse["summary"] }
export function AnalyticsSummary({ summary }: Props) {
  const money = (fen: number) => (fen / 100).toLocaleString("zh-CN", { style: "currency", currency: "CNY" })
  const cards = [
    ["推广收入", money(summary.incomeFen), "有效推广佣金，非订单流水或提现金额"],
    ["有效交易", summary.orderCount.toLocaleString("zh-CN"), "产生有效佣金的交易笔数"],
    ["已回扣佣金", money(summary.clawedBackFen), "期内创建、当前已回扣的佣金"],
    ["新增邀请", summary.inviteCount.toLocaleString("zh-CN"), "所选日期内绑定的邀请人数"],
    ["已付费邀请", summary.paidInviteCount.toLocaleString("zh-CN"), "该批邀请中当前有效首购人数"],
    ["付费转化率", summary.inviteCount ? `${(summary.conversionRate * 100).toFixed(1)}%` : "—", summary.inviteCount ? "已付费邀请 ÷ 新增邀请" : "暂无邀请，暂不计算转化率"],
  ]
  return <dl className="grid grid-cols-2 gap-3 lg:grid-cols-3">{cards.map(([label, value, note]) => <div key={label} className="rounded-2xl border border-border bg-card p-4"><dt className="text-xs text-muted-foreground">{label}</dt><dd className="mt-2 break-words text-xl font-semibold tabular-nums sm:text-2xl">{value}</dd><p className="mt-2 text-xs leading-relaxed text-muted-foreground">{note}</p></div>)}</dl>
}
