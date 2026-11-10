import { getSession } from "@/lib/auth/session"
import { db } from "@/lib/db"
import { users } from "@/lib/db/schema"
import { eq } from "drizzle-orm"
import { redirect } from "next/navigation"
import { AlipayBindForm } from "./AlipayBindForm"
import { isAlipayChannelDisabled } from "@/lib/alipay-channel"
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

  // 支付宝分账已整体停用（2026-11-10：短期只走微信支付 + 微信分销）。
  // 这一页留着没有任何可做的事，硬进来就送回推广中心 —— 绑了也用不上。
  if (isAlipayChannelDisabled()) redirect("/home/partner")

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
