import { getSession } from "@/lib/auth/session"
import { db } from "@/lib/db"
import { users } from "@/lib/db/schema"
import { eq } from "drizzle-orm"
import { redirect } from "next/navigation"
import { AlipayBindForm } from "./AlipayBindForm"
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
