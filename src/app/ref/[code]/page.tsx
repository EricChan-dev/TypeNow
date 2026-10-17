import { db } from "@/lib/db"
import { users } from "@/lib/db/schema"
import { eq } from "drizzle-orm"
import { notFound } from "next/navigation"
import { getSession } from "@/lib/auth/session"
import RefLandingClient from "./RefLandingClient"

interface Props {
  params: Promise<{ code: string }>
}

export default async function RefPage({ params }: Props) {
  const { code } = await params
  const inviteCode = code.toUpperCase()

  let partner: { name: string | null; avatar: string | null } | null = null

  if (db) {
    const [row] = await db
      .select({ name: users.name, avatar: users.avatar })
      .from(users)
      .where(eq(users.inviteCode, inviteCode))
      .limit(1)
    partner = row ?? null
  }

  if (!partner) return notFound()

  /**
   * 是否已登录。
   *
   * 归因只发生在**注册那一刻**（见 /api/auth/verify-code 与 wechat/callback），
   * 所以老用户点开邀请链接时，这个码对他毫无作用 —— 以前页面照旧写"立即注册"，
   * 用户点进去被登录页直接弹回 /home，两头都得不到解释。这里把状态传给客户端，
   * 换成"你已登录"的说明 + 直接进学习的入口。
   */
  const session = await getSession()

  return (
    <RefLandingClient
      inviteCode={inviteCode}
      partnerName={partner.name}
      partnerAvatar={partner.avatar}
      isLoggedIn={!!session}
    />
  )
}
