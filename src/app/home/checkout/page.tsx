import type { Metadata } from "next"
import { BRAND } from "@/lib/brand"
import { isPlanKey } from "@/lib/pricing"
import { CheckoutClient } from "./CheckoutClient"

/**
 * 订单收银台。
 *
 * 为什么从弹窗改成整页：
 *   · 弹窗要同时装下"选档位 → 确认金额 → 扫码 → 等回调"，手机上把二维码挤到
 *     200px 见方，用户在微信里扫自己的屏幕根本不现实（真机反馈）。整页可以
 *     把订单信息和二维码分成左右两栏，桌面端一眼对账、手机端自然堆叠；
 *   · 付款是需要"稳"的一步：弹窗随手点遮罩就关掉了，关掉之后单号、倒计时、
 *     支付结果全部丢失，客服也没法复现。整页可以被刷新、被书签、被回退。
 *
 * 档位仍从 `?plan=` 传（lib/pricing 白名单校验，脏值安静落到月卡），金额、
 * 单号一律以 `POST /api/payment/create-order` 返回为准 —— 本页只负责展示。
 */
export const metadata: Metadata = {
  title: `收银台 - ${BRAND.nameZh}`,
  // 收银台不该被搜索引擎收录：每个人打开都是"待支付"，对搜索流量毫无价值，
  // 却会把支付参数暴露给爬虫日志。
  robots: { index: false, follow: false },
}

// 每次进来都要新建订单（旧单可能已被 expireStaleOrders 标成过期）
export const dynamic = "force-dynamic"

export default async function CheckoutPage({
  searchParams,
}: {
  searchParams: Promise<{ plan?: string | string[] }>
}) {
  const { plan } = await searchParams
  const planKey = typeof plan === "string" && isPlanKey(plan) ? plan : "monthly"
  return <CheckoutClient plan={planKey} />
}
