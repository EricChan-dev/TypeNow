import { randomUUID } from "node:crypto"
import { NextResponse } from "next/server"
import { eq } from "drizzle-orm"
import { db } from "@/lib/db"
import { sessions, users } from "@/lib/db/schema"
import { verifyPassword } from "@/lib/auth/password"
import { setSessionCookie } from "@/lib/auth/session"
import { checkRateLimit, getClientIP } from "@/lib/rate-limit"

export async function POST(request: Request) {
  let body: { phone?: unknown; password?: unknown; nextPath?: unknown }
  try { body = await request.json() } catch { return NextResponse.json({ code: "invalid_request" }, { status: 400 }) }
  const phone = typeof body?.phone === "string" ? body.phone.trim() : ""
  if (!/^1[3-9]\d{9}$/.test(phone) || typeof body?.password !== "string" || !body.password || body.password.length > 128) {
    return NextResponse.json({ code: "invalid_request" }, { status: 400 })
  }
  if (!checkRateLimit("login-password-ip", getClientIP(request), 30, 300_000).allowed ||
      !checkRateLimit("login-password-phone", phone, 5, 300_000).allowed) {
    return NextResponse.json({ code: "rate_limited" }, { status: 429 })
  }
  if (!db) return NextResponse.json({ code: "db_unavailable" }, { status: 503 })
  const password = body.password
  const sessionId = randomUUID()
  const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)
  // 锁定用户行，避免密码在重置后旧密码仍能创建新会话。
  const outcome = await db.transaction(async (tx) => {
    const [user] = await tx.select({ id: users.id, passwordHash: users.passwordHash }).from(users).where(eq(users.phone, phone)).limit(1).for("update")
    if (!user) return "invalid_credentials" as const
    if (!user.passwordHash) return "password_not_set" as const
    if (!(await verifyPassword(password, user.passwordHash))) return "invalid_credentials" as const
    await tx.insert(sessions).values({ id: sessionId, userId: user.id, expiresAt })
    return "ok" as const
  })
  if (outcome !== "ok") return NextResponse.json({ code: outcome }, { status: 401 })
  await setSessionCookie(sessionId, expiresAt)
  const raw = typeof body.nextPath === "string" ? body.nextPath : ""
  const nextPath = raw.startsWith("/") && !raw.startsWith("//") && !raw.includes("\\") && !/[\u0000-\u001f]/.test(raw) && raw.length <= 300 ? raw : "/home"
  return NextResponse.json({ ok: true, nextPath })
}
