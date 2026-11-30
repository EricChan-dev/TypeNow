import { getSession } from "@/lib/auth/session"
import { db } from "@/lib/db"
import { users } from "@/lib/db/schema"
import { eq } from "drizzle-orm"
import { redirect } from "next/navigation"
import Link from "next/link"
import { ArrowLeft } from "lucide-react"
import PartnerJoin from "../partner/PartnerJoin"
import { getPartnerSeatsSold } from "@/lib/partner-seats"

// 招募页版式与推广中心同一套作用域样式（规则挂在 .home-ref-shell 下，不外溢其它页面）
import "../partner/partner-recruit.css"

/**
 * 合伙人招募（侧边栏菜单入口，2026-10-23）。
 *
 * 与 /home/partner（推广中心）的分工：
 *   · 推广中心：按身份分流 —— 未开通看计划介绍，已开通看推广工作台；
 *   · 本页：**始终**展示合伙人计划介绍（佣金比例 / 规则 / FAQ），已开通的用户
 *     也能从侧边栏直接回顾计划内容。
 *
 * 已开通的用户看到本页时，购买入口会被隐藏（PartnerJoin 的 alreadyPartner），
 * 顶部给一条直达推广中心的回路 —— 避免对已是合伙人的人重复展示 ¥699 下单。
 */
export default async function PartnerRecruitPage() {
  const session = await getSession()
  if (!session) redirect("/login")

  let isPartner = false
  if (db) {
    const [user] = await db
      .select({ isPartner: users.isPartner })
      .from(users)
      .where(eq(users.id, session.userId))
      .limit(1)
    isPartner = !!user?.isPartner
  }

  // 席位对所有人（含已开通合伙人）都查真实数字：旧写法对合伙人显示冻结的基线
  // 378，「剩余 122」永远不动（2026-11-30 用户实测发现）。alreadyPartner 只影响
  // 渲染话术，不影响数字本身。
  const seatsSold = await getPartnerSeatsSold()

  return (
    <>
      {/* 返回条：本页可从侧边栏任意页面进入，给一条回首页的明确回路 */}
      <div className="partner-back-bar">
        <Link href="/home" className="partner-back-link">
          <ArrowLeft aria-hidden="true" />
          返回首页
        </Link>
      </div>
      <PartnerJoin alreadyPartner={isPartner} seatsSold={seatsSold} />
    </>
  )
}
