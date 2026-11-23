/**
 * 收款 / 出款渠道的统一口径（微信 · 支付宝）。
 *
 * 为什么单开一个模块：渠道名要在四个地方出现 —— 支付订单列表、提现流水、
 * 经营看板的分渠道统计、以及接口返回里的 `byProvider` 键。中文名或颜色
 * 各写一份，迟早会出现「列表写微信、看板写微信支付、筛选器写 wechat」。
 * 这里只管**展示口径**（名字 / 颜色 / 到账账户说法），不碰任何业务判定。
 *
 * `wechat` / `alipay` 与库里的 `payment_orders.provider`、
 * `withdrawal_requests.payout_provider` 完全同值 —— 不做二次映射。
 */

export type ChannelProvider = "wechat" | "alipay"

export interface ProviderMeta {
  /** 简名，用于表格 Tag 与筛选器 */
  label: string
  /** antd Tag color */
  color: string
  /** 到账/付款账户的说法，用在提现详情里 */
  accountLabel: string
}

export const PROVIDER_META: Record<ChannelProvider, ProviderMeta> = {
  // 存量提现几乎都是微信零钱（2026-11 之前只支持微信）；新单固定支付宝。
  wechat: { label: "微信", color: "green", accountLabel: "微信零钱" },
  alipay: { label: "支付宝", color: "blue", accountLabel: "支付宝" },
}

export const PROVIDER_PROVIDERS: readonly ChannelProvider[] = ["wechat", "alipay"]

/** 把任意输入收敛成合法渠道；认不出来返回 null（调用方自己决定回落到什么）。 */
export function normalizeProvider(value: unknown): ChannelProvider | null {
  return value === "wechat" || value === "alipay" ? value : null
}

/** 展示名。未知渠道如实说「未知」，不冒充微信。 */
export function providerLabel(value: unknown): string {
  const p = normalizeProvider(value)
  return p ? PROVIDER_META[p].label : "未知"
}

export function providerColor(value: unknown): string {
  const p = normalizeProvider(value)
  return p ? PROVIDER_META[p].color : "default"
}

export function providerAccountLabel(value: unknown): string {
  const p = normalizeProvider(value)
  return p ? PROVIDER_META[p].accountLabel : "未知账户"
}
