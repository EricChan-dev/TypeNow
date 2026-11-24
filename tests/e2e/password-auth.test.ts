import { beforeEach, describe, expect, it } from "vitest"
import { ApiClient } from "./helpers/api"
import { FIXTURE, one, q, seedFixtures } from "./helpers/db"
import { hashPassword } from "@/lib/auth/password"

const PHONE = "13800000001"

beforeEach(async () => {
  await seedFixtures()
  await q("UPDATE users SET phone=?, password_hash=? WHERE id=?", [PHONE, await hashPassword("Oldpass9"), FIXTURE.userFree])
})

describe("password APIs against isolated MySQL", () => {
  it("logs in, resets via purpose-scoped code, invalidates old session, and accepts new password", async () => {
    const oldLogin = ApiClient.anonymous()
    const login = await oldLogin.post("/api/auth/login-password", { phone: PHONE, password: "Oldpass9" })
    expect(login.status).toBe(200)
    const oldCookie = oldLogin.getCookie("typenow_session")
    expect(oldCookie).toBeTruthy()

    await q("INSERT INTO verification_codes (id, phone, code, purpose, used, expires_at) VALUES (UUID(), ?, ?, 'reset_password', 0, ?)", [PHONE, "654321", new Date(Date.now() + 300_000)])
    const reset = await ApiClient.anonymous().post("/api/auth/reset-password", {
      phone: PHONE, code: "654321", password: "Newpass9", confirmPassword: "Newpass9",
    })
    expect(reset.status).toBe(200)

    const oldSession = await one<{ n: number }>("SELECT COUNT(*) n FROM sessions WHERE id=? AND user_id=?", [oldCookie, FIXTURE.userFree])
    expect(Number(oldSession?.n)).toBe(0)
    const oldClient = ApiClient.anonymous()
    oldClient.setCookie("typenow_session", oldCookie!)
    const me = await oldClient.get<{ user: null }>("/api/auth/me")
    expect(me.body.user).toBeNull()

    const fresh = await ApiClient.anonymous().post("/api/auth/login-password", { phone: PHONE, password: "Newpass9" })
    expect(fresh.status).toBe(200)
    const active = await one<{ n: number }>("SELECT COUNT(*) n FROM sessions WHERE user_id=?", [FIXTURE.userFree])
    expect(Number(active?.n)).toBe(2)
  })
})
