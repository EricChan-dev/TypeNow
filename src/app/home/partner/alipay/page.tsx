import { getSession } from "@/lib/auth/session"
import { db } from "@/lib/db"
import { users } from "@/lib/db/schema"
import { eq } from "drizzle-orm"
import { redirect } from "next/navigation"
import { AlipayBindForm } from "./AlipayBindForm"
import { isAlipayChannelDisabled } from "@/lib/alipay-channel"
import { loadChannelConfig } from "@/lib/channel-config"
import "../partner-recruit.css"
import "./alipay-bind.css"

/**
 * 收款支付宝绑定页。
 *
 * 独立成页而不是塞进推广中心的弹窗：这是**涉及钱的设置**，用户需要一个
 * 稳定可回看的地址（客服也能直接发链接），而不是藏在一堆图表下面的弹窗。
 */
export default async function PartnerAlipayPage() {
  const session = await getSession()
  if (!session) redirect("/login")

  // 支付/分账侧的支付宝可以整体停用（PAYMENT_ALIPAY_DISABLED），
  // 但**出款**是另一条账：只要 `PAYOUT_MODE` 放开了支付宝通道（`alipay` 或 `both`），
  // 这一页就必须能进 ——
  // 否则用户永远绑不上收款支付宝，切换通道时只会得到一个「未绑定」的死路。
  const payoutEnabled = loadChannelConfig().payoutAlipayEnabled
  if (isAlipayChannelDisabled() && !payoutEnabled) redirect("/home/partner")

  if (db) {
    const [user] = await db
      .select({ isPartner: users.isPartner })
      .from(users)
      .where(eq(users.id, session.userId))
      .limit(1)
    if (!user?.isPartner) redirect("/home/partner")
  }

  return <AlipayBindForm />
}
