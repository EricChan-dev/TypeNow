"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { PartnerInviteGateModal } from "@/components/home/PartnerInviteGateModal"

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
 *
 * 2026-11-12：开通合伙人必须先绑定邀请码（用户要求）。
 * 点击时先问一次 `GET /api/invite/bind`：已绑定就直接进收银台，未绑定就弹
 * `PartnerInviteGateModal` 让他填码，绑定成功后自动续跳到收银台。
 * 服务端 create-order 还有一道同样的硬闸，这里只负责把用户引导过去。
 */
export function PartnerCheckoutButton({
  className,
  children,
}: {
  className?: string
  children: React.ReactNode
}) {
  const router = useRouter()
  const [gateOpen, setGateOpen] = useState(false)
  const [checking, setChecking] = useState(false)

  const goCheckout = () => router.push("/home/checkout?plan=partner")

  const handleClick = async () => {
    if (checking) return
    setChecking(true)
    try {
      const res = await fetch("/api/invite/bind", { cache: "no-store" })
      // 接口异常时不挡路：真正的硬闸在服务端，这里失败就按"已绑定"处理，
      // 让用户进收银台 —— 否则网络抖动会变成"合伙人买不了"。
      if (res.ok) {
        const data = (await res.json()) as { bound?: boolean }
        if (data.bound === false) {
          setGateOpen(true)
          return
        }
      }
      goCheckout()
    } catch {
      goCheckout()
    } finally {
      setChecking(false)
    }
  }

  return (
    <>
      <button type="button" onClick={() => void handleClick()} className={className}>
        {children}
      </button>
      <PartnerInviteGateModal
        open={gateOpen}
        onClose={() => setGateOpen(false)}
        onBound={() => {
          setGateOpen(false)
          goCheckout()
        }}
      />
    </>
  )
}
