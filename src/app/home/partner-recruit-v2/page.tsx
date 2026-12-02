import type { Metadata } from "next"
import Link from "next/link"
import { ArrowLeft } from "lucide-react"
import { eq } from "drizzle-orm"
import { getSession } from "@/lib/auth/session"
import { db } from "@/lib/db"
import { users } from "@/lib/db/schema"
import { getPartnerSeatsSold } from "@/lib/partner-seats"
import { PartnerRecruitV2 } from "./PartnerRecruitV2"

/** 招募页是登录后才能看的站内页，不进搜索结果；但分享链接仍需要一份像样的标题。 */
export const metadata: Metadata = {
  title: "合伙人招募 · 喵学未来",
  description:
    "一次买断开通合伙人版，获得全站终身学习权益与推广资格。仅单级推广，佣金按实际成交金额计算，当日结算，累计满 10 元可申请提现。",
  robots: { index: false, follow: false },
}

/**
 * 合伙人招募（新页，2026-11）。
 *
 * 与旧页 /home/partner-recruit 并存，方便对照验收；两者读同一份事实：
 *   · 已开通（users.is_partner）的用户不再看到 ¥699 下单入口，改为直达推广中心；
 *   · 席位数字由 getPartnerSeatsSold() 统一提供，不在页面里写死。
 *
 * 鉴权与旧页一致：/home 布局已做登录与手机号硬闸，这里再取一次会话用于
 * 判断身份 —— 布局与页面都会调用 getSession，命中缓存不额外压库。
 */
export default async function PartnerRecruitV2Page() {
  const session = await getSession()

  let isPartner = false
  if (session && db) {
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
      <div className="prv2-back">
        <Link href="/home" className="prv2-back__link">
          <ArrowLeft aria-hidden="true" />
          返回首页
        </Link>
      </div>
      <PartnerRecruitV2 alreadyPartner={isPartner} seatsSold={seatsSold} />
    </>
  )
}
