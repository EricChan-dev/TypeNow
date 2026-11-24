import { NextResponse } from "next/server"
import { and, eq, isNull } from "drizzle-orm"
import { db } from "@/lib/db"
import { users } from "@/lib/db/schema"
import { getSession } from "@/lib/auth/session"
import { hashPassword, validatePassword } from "@/lib/auth/password"
import { checkRateLimit, getClientIP } from "@/lib/rate-limit"

export async function POST(request: Request) {
  const session = await getSession()
  if (!session) return NextResponse.json({ code: "unauthorized" }, { status: 401 })
  if (!db) return NextResponse.json({ code: "db_unavailable" }, { status: 503 })
  if (!checkRateLimit("set-password-ip", getClientIP(request), 20, 300_000).allowed ||
      !checkRateLimit("set-password-user", session.userId, 5, 300_000).allowed) {
    return NextResponse.json({ code: "rate_limited" }, { status: 429 })
  }
  let body: { password?: unknown; confirmPassword?: unknown }
  try { body = await request.json() } catch { return NextResponse.json({ code: "invalid_request" }, { status: 400 }) }
  if (!body || typeof body.password !== "string" || body.password !== body.confirmPassword || !validatePassword(body.password).ok) {
    return NextResponse.json({ code: "invalid_password" }, { status: 400 })
  }
  const passwordHash = await hashPassword(body.password)
  // 行锁使手机号检查和密码写入成为一个原子操作，避免并发解绑后仍设置密码。
  const outcome = await db.transaction(async (tx) => {
    const [user] = await tx.select({ phone: users.phone, passwordHash: users.passwordHash })
      .from(users).where(eq(users.id, session.userId)).limit(1).for("update")
    if (!user || !/^1[3-9]\d{9}$/.test(user.phone ?? "")) return "phone_binding_required" as const
    if (user.passwordHash !== null) return "password_already_set" as const
    const result = await tx.update(users).set({ passwordHash }).where(and(eq(users.id, session.userId), isNull(users.passwordHash)))
    return result[0].affectedRows ? "ok" as const : "password_already_set" as const
  })
  if (outcome === "phone_binding_required") return NextResponse.json({ code: outcome }, { status: 403 })
  if (outcome === "password_already_set") return NextResponse.json({ code: outcome }, { status: 409 })
  return NextResponse.json({ ok: true })
}
