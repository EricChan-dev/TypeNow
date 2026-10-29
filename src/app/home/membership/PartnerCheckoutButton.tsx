"use client"

import { useRouter } from "next/navigation"

/**
 * 会员中心里「合伙人版」的下单按钮。
 *
 * 为什么需要这个客户端组件：
 * `src/app/home/membership/page.tsx` 是 **server component**，不能持有导航状态；
 * 而合伙人版又必须走扫码下单（收银台 → `POST /api/payment/create-order`，
 * 后者用 `lib/pricing` 的 `isPlanKey` 白名单校验，partner 档本来就在白名单里，
 * 后端一直是能卖的）。
 *
 * ⚠️ 补这个按钮是在**修补 2026-10-10 反向改动漏掉的一环**：
 * `src/components/pricing/PricingClient.tsx` 的 `handleCheckout()` 对
 * `plan === "partner"` 直接 `router.push("/home/membership")`，注释写的是
 * 「购买入口在会员中心」—— 但会员中心当时并没有任何下单入口，
 * 于是「会员中心 → 价格页 → 会员中心」构成闭环，合伙人版无法下单。
 * 这个按钮就是那个缺失的入口。
 *
 * 2026-11：下单动作从弹出付款弹窗改为进收银台整页（/home/checkout?plan=partner）。
 * 定价与档位名一律由收银台 / create-order 从 lib/pricing 推导，这里不写死金额。
 */
export function PartnerCheckoutButton({
  className,
  children,
}: {
  className?: string
  children: React.ReactNode
}) {
  const router = useRouter()

  return (
    <button
      type="button"
      onClick={() => router.push("/home/checkout?plan=partner")}
      className={className}
    >
      {children}
    </button>
  )
}
