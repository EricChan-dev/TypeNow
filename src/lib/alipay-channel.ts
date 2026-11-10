/**
 * 支付宝渠道总开关。
 *
 * 2026-11-10 用户口径原文：「为了管理方便，我们短期就支持微信支付、微信分销即可，
 * 先不用支付宝支付支付宝分账了」。
 *
 * 把「支付宝」整体下线，**不是**把它从代码里删掉：
 *   · 收款：`PAYMENT_ALIPAY_DISABLED=true` 时 channels 不返回支付宝、
 *     create-order 直接回 503 `ALIPAY_DISABLED`（前端还不还按钮都绕不过去）。
 *   · 分账：`settleAlipayCommission()` 直接 skipped，佣金一律走「入账 → 微信提现」。
 *   · 绑定页：`/home/partner/alipay` 与 `/api/partner/alipay` 一并关掉，
 *     否则用户会绑一个永远用不上的收款账号。
 *
 * 密钥仍然留在环境变量里。把 `PAYMENT_ALIPAY_DISABLED` 改回 false（或删掉这一行）
 * 就能原样开回来，不需要改代码 —— 这也是当初没删代码的原因。
 *
 * 三种状态要分清：
 *   ① 未配置 —— `ALIPAY_*` 为空，isAlipayConfigured() 为 false
 *   ② 已配置但停用 —— 本文件，密钥齐全但产品上不开这个渠道
 *   ③ 本地 mock —— 见 lib/alipay-mock
 */
export function isAlipayChannelDisabled(): boolean {
  return process.env.PAYMENT_ALIPAY_DISABLED === "true"
}
