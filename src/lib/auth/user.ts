import { db } from "@/lib/db"
import { users } from "@/lib/db/schema"
import { eq, getTableColumns } from "drizzle-orm"
import { getSession } from "./session"
import type { User } from "@/lib/db/schema"

/**
 * 用户行会流经 Server Components、Server Actions 和少量边界代码，不能把
 * password_hash 或微信 OAuth token 带出数据库查询。认证/刷新流程需要这些
 * 凭据时必须显式选择对应列，而不是扩大这里的通用用户查询。
 */
export type SafeUser = Omit<
  User,
  "passwordHash" | "wechatAccessToken" | "wechatRefreshToken" | "wechatTokenExpiresAt"
>

const { passwordHash: _passwordHash, wechatAccessToken: _wechatAccessToken,
  wechatRefreshToken: _wechatRefreshToken, wechatTokenExpiresAt: _wechatTokenExpiresAt,
  ...safeUserColumns } = getTableColumns(users)

export async function getCurrentUser(): Promise<SafeUser | null> {
  if (!db) return null
  const session = await getSession()
  if (!session) return null

  const [user] = await db
    .select(safeUserColumns)
    .from(users)
    .where(eq(users.id, session.userId))
    .limit(1)

  return (user ?? null) as SafeUser | null
}

export async function getUserById(id: string): Promise<SafeUser | null> {
  if (!db) return null
  const [user] = await db.select(safeUserColumns).from(users).where(eq(users.id, id)).limit(1)
  return (user ?? null) as SafeUser | null
}

export async function getUserByPhone(phone: string): Promise<SafeUser | null> {
  if (!db) return null
  const [user] = await db
    .select(safeUserColumns)
    .from(users)
    .where(eq(users.phone, phone))
    .limit(1)
  return (user ?? null) as SafeUser | null
}

export async function getUserByWechatOpenid(openid: string): Promise<SafeUser | null> {
  if (!db) return null
  const [user] = await db
    .select(safeUserColumns)
    .from(users)
    .where(eq(users.wechatOpenid, openid))
    .limit(1)
  return (user ?? null) as SafeUser | null
}

export async function getUserByWechatUnionid(unionid: string): Promise<SafeUser | null> {
  if (!db) return null
  const [user] = await db
    .select(safeUserColumns)
    .from(users)
    .where(eq(users.wechatUnionid, unionid))
    .limit(1)
  return (user ?? null) as SafeUser | null
}
