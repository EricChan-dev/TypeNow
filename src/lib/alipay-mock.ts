import { isAlipayConfigured } from "@/lib/alipay"

/**
 * 本地「模拟支付宝」开关。
 *
 * 起因（2026-11）：生产的收款方式要从微信切到支付宝，但支付宝商户号还没下来，
 * `ALIPAY_*` 全空 —— 于是本地打开收银台只会看到微信扫码，支付页这条线根本
 * 没法预览，改一版文案都得真机扫码才能看到。
 *
 * 所以给一个**只改界面、不碰钱**的 mock：
 *   · 收银台照常展示订单信息、金额、倒计时；
 *   · 「支付成功」是本地模拟，既不落库、不开通会员，也不发起任何外部请求。
 *
 * 为什么 mock 不真的改库：
 *   本地 `.env.local` 的 `DATABASE_URL` 指向**生产库**（typenow.cn:3306）。
 *   如果 mock 也去写 payment_orders、调 activateSubscription，点一下「模拟支付」
 *   就等于给自己账号白送一份会员 —— 这不是「预览」，是污染真实数据。
 *   要看真实开通链路，应该用真支付宝（沙箱或 1 分钱实付），而不是 mock。
 *
 * 两道闸（现为三道）：
 *   ① 必须显式 `ALIPAY_MOCK=true`（默认关，避免有人误开）；
 *   ② `NODE_ENV === "production"` 时永远 false —— 线上部署即使带着这个变量，
 *      也不会出现「不付钱就能看到支付成功」的假象；
 *   ③ 真实密钥（ALIPAY_APP_ID/PRIVATE_KEY/PUBLIC_KEY）一旦配齐，mock **自动让位**：
 *      本地这时应该走真支付宝（沙箱或 1 分钱实付），继续用假收银台只会挡住联调。
 *      要看 mock 就把这三个变量临时注释掉。
 */
export function isAlipayMockEnabled(): boolean {
  if (process.env.ALIPAY_MOCK !== "true") return false
  if (process.env.NODE_ENV === "production") return false
  return !isAlipayConfigured()
}

/** 收银台实际可用的支付宝渠道：真实配置或本地 mock，两者都算「能给出支付宝」。 */
export function isAlipayAvailable(): boolean {
  return isAlipayConfigured() || isAlipayMockEnabled()
}

/**
 * 给 mock 订单生成一个可读的单号。
 *
 * 刻意加 `MOCK` 前缀：翻日志、看库、对账时一眼能分辨「这是本地预览的单」，
 * 不会和真实商户单号混在一起（真实单号由 lib/wechat-pay 的
 * generateOutTradeNo 生成，全数字）。
 */
export function mockOutTradeNo(base: string): string {
  return `MOCK${base.replace(/^MOCK/, "")}`.slice(0, 32)
}
