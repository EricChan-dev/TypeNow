import { randomUUID } from "node:crypto"
import { NextResponse } from "next/server"
import { and, eq, gt } from "drizzle-orm"
import { db } from "@/lib/db"
import { sessions, users, verificationCodes } from "@/lib/db/schema"
import { hashPassword, validatePassword } from "@/lib/auth/password"
import { setSessionCookie } from "@/lib/auth/session"
import { checkRateLimit, getClientIP } from "@/lib/rate-limit"

export async function POST(request: Request) {
  let body: { phone?: unknown; code?: unknown; password?: unknown; confirmPassword?: unknown; nextPath?: unknown }
  try { body = await request.json() } catch { return NextResponse.json({ code: "invalid_request" }, { status: 400 }) }
  const phone = typeof body?.phone === "string" ? body.phone.trim() : ""
  const code = typeof body?.code === "string" ? body.code.trim() : ""
  if (!/^1[3-9]\d{9}$/.test(phone) || !/^\d{6}$/.test(code)) return NextResponse.json({ code: "invalid_request" }, { status: 400 })
  if (typeof body.password !== "string" || body.password !== body.confirmPassword || !validatePassword(body.password).ok) {
    return NextResponse.json({ code: "invalid_password" }, { status: 400 })
  }
  if (!checkRateLimit("reset-password-ip", getClientIP(request), 10, 60_000).allowed ||
      !checkRateLimit("reset-password-phone", phone, 5, 300_000).allowed) {
    return NextResponse.json({ code: "rate_limited" }, { status: 429 })
  }
  if (!db) return NextResponse.json({ code: "db_unavailable" }, { status: 503 })
  // 先做只读预检，避免任意无效验证码触发昂贵的 scrypt；事务内仍需重新原子认领。
  const [existingUser] = await db.select({ id: users.id }).from(users).where(eq(users.phone, phone)).limit(1)
  if (!existingUser) return NextResponse.json({ code: "invalid_code" }, { status: 400 })
  const [validCode] = await db.select({ id: verificationCodes.id }).from(verificationCodes).where(and(
    eq(verificationCodes.phone, phone), eq(verificationCodes.code, code),
    eq(verificationCodes.purpose, "reset_password"), eq(verificationCodes.used, 0), gt(verificationCodes.expiresAt, new Date()),
  )).limit(1)
  if (!validCode) return NextResponse.json({ code: "invalid_code" }, { status: 400 })
  const passwordHash = await hashPassword(body.password)
  const sessionId = randomUUID()
  const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)
  const success = await db.transaction(async (tx) => {
    const [user] = await tx.select({ id: users.id }).from(users).where(eq(users.phone, phone)).limit(1).for("update")
    if (!user) return false
    // 条件更新原子认领验证码，回滚时认领与密码和会话一起回滚。
    const claim = await tx.update(verificationCodes).set({ used: 1 }).where(and(
      eq(verificationCodes.phone, phone), eq(verificationCodes.code, code),
      eq(verificationCodes.purpose, "reset_password"), eq(verificationCodes.used, 0), gt(verificationCodes.expiresAt, new Date()),
    )).limit(1)
    if (!claim[0].affectedRows) return false
    await tx.update(users).set({ passwordHash }).where(eq(users.id, user.id))
    await tx.delete(sessions).where(eq(sessions.userId, user.id))
    await tx.insert(sessions).values({ id: sessionId, userId: user.id, expiresAt })
    return true
  })
  if (!success) return NextResponse.json({ code: "invalid_code" }, { status: 400 })
  await setSessionCookie(sessionId, expiresAt)
  const raw = typeof body.nextPath === "string" ? body.nextPath : ""
  const nextPath = raw.startsWith("/") && !raw.startsWith("//") && !raw.includes("\\") && !/[\u0000-\u001f]/.test(raw) && raw.length <= 300 ? raw : "/home"
  return NextResponse.json({ ok: true, nextPath })
}
