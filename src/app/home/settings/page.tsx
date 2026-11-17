import { Suspense } from "react"
import { redirect } from "next/navigation"
import { getCurrentUser } from "@/lib/auth/user"
import { getActiveSubscription } from "@/lib/subscription"
import { SettingsClient } from "@/components/home/SettingsClient"
// 收款支付宝卡（合伙人可见）复用推广中心那套表单样式，两处入口共用一份 CSS。
import "../partner/alipay/alipay-bind.css"

export default async function SettingsPage() {
  const user = await getCurrentUser()
  if (!user) redirect("/login")

  let memberTier: "trial" | "monthly" | "quarterly" | "yearly" | "partner" | "free" = "free"
  if (user.isPartner) {
    memberTier = "partner"
  } else if (user.isPro) {
    const sub = await getActiveSubscription(user.id)
    memberTier = (sub?.plan as "monthly" | "quarterly" | "yearly") ?? "trial"
  }

  return (
    <Suspense>
      <SettingsClient
        initialUser={{
          name: user.name ?? null,
          avatar: user.avatar ?? null,
          phone: user.phone ?? null,
          hasWechat: !!user.wechatOpenid,
          isPro: !!user.isPro,
          isPartner: !!user.isPartner,
          proExpires: user.proExpires?.toISOString() ?? null,
          memberTier,
          // 退订状态：隐私政策 §2.1 承诺「可在设置中关闭服务通知」，
          // 这个开关的状态必须来自真实数据，不能在前端假造
          notifyOptedOut: user.notifyOptOutAt != null,
        }}
      />
    </Suspense>
  )
}
