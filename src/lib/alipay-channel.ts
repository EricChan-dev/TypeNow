import { parseBooleanEnv } from "./channel-config"

/**
 * 支付宝渠道总开关（**默认开**，2026-11-19 口径变更）。
 *
 * ── 现在的语义 ──────────────────────────────────────────────────────────────
 *
 * 默认开。要关掉支付宝收款，必须显式设 `PAYMENT_ALIPAY_ENABLED=false`，此时：
 *   · 收款：channels 不返回支付宝、create-order 回 503 `ALIPAY_DISABLED`
 *     （前端还不还按钮都绕不过去）。
 *   · 分账：`settleAlipayCommission()` 进函数就 skipped。
 *   · 绑定页：`/home/partner/alipay` 与 `/api/partner/alipay` 一并关掉，
 *     除非出款侧 `PAYOUT_ALIPAY_ENABLED` 开着（那是另一条账，见 page.tsx）。
 *
 * ── 为什么不再读 `PAYMENT_ALIPAY_DISABLED` ──────────────────────────────────
 *
 * 2026-11-10 曾用它把支付宝整体下线（当时口径：「短期就支持微信支付、微信分销」）。
 * 2026-11-19 用户口径变了：微信支付与支付宝支付**两条都打通了**，只有商家转账
 * 还没开通，所以收银台要同时给「微信支付 / 支付宝」两个选项，转账仍以支付宝为准。
 *
 * 旧变量名是**反义 + 默认开**（没写 = 开着），新变量是**正意 + 默认开**。继续
 * 读旧变量就会出现「线上 .env 里那行还在，代码怎么改都开不出来」而现场又没人能
 * 马上登上机器 —— 所以这里不再读它：线上留着那行不生效，运维顺手删掉即可。
 *
 * 三种状态要分清：
 *   ① 未配置 —— `ALIPAY_*` 为空，isAlipayConfigured() 为 false
 *   ② 已配置但停用 —— 本文件，密钥齐全但产品上不开这个渠道
 *   ③ 本地 mock —— 见 lib/alipay-mock
 */
export function isAlipayChannelDisabled(): boolean {
  const raw = process.env.PAYMENT_ALIPAY_ENABLED
  if (raw === undefined || raw.trim() === "") return false
  // 写错的值（比如 "off"）按「不关」处理：收不了钱的代价远大于多给一个渠道
  return !parseBooleanEnv(raw, true)
}

/**
 * 支付宝**分账**开关（`royalty.settle`：订单付完当场把佣金打到合伙人支付宝），
 * **默认关**，与上面的「收款能不能用」是两件事。
 *
 * 为什么要拆开（2026-11-19）：用户口径是「支付宝/微信收款都通了，**只有商家转账
 * 没打通**，转账等我自己测」。收款开放之后，支付宝付款的订单会走到这里 ——
 * 而分账能力（分账产品/分账关系）还没开通，硬跑只会每单打一条 CRITICAL 日志，
 * 而且合伙伴看着「已绑定支付宝」却一直不到账。
 *
 * 所以分账单独用 `PAYOUT_ALIPAY_SETTLE_ENABLED=true` 开启。没开时佣金**留在余额**
 * 走提现（`partnerCommissions.status` 保持 available），一分钱都不会丢：
 * 分账失败的分支本来就把钱留在可提现状态（见 lib/partner-settle.ts）。
 */
export function isAlipayRoyaltySettleEnabled(): boolean {
  return parseBooleanEnv(process.env.PAYOUT_ALIPAY_SETTLE_ENABLED, false)
}
