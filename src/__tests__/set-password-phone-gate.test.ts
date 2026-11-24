import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({ session: vi.fn(), hash: vi.fn(), transaction: vi.fn(), update: vi.fn() }))
vi.mock("@/lib/db", () => ({ db: { transaction: mocks.transaction, update: mocks.update } }))
vi.mock("@/lib/auth/session", () => ({ getSession: mocks.session }))
vi.mock("@/lib/auth/password", () => ({ validatePassword: () => ({ ok: true }), hashPassword: mocks.hash }))
vi.mock("@/lib/rate-limit", () => ({ checkRateLimit: () => ({ allowed: true }), getClientIP: () => "ip" }))

const request = () => new Request("http://localhost/api/auth/set-password", { method: "POST", body: JSON.stringify({ password: "Password123", confirmPassword: "Password123" }) })
function transactionUser(phone: string | null, passwordHash: string | null = null) {
  const update = vi.fn(() => ({ set: () => ({ where: async () => [{ affectedRows: 1 }] }) }))
  const tx = { select: () => ({ from: () => ({ where: () => ({ limit: () => ({ for: async () => [{ phone, passwordHash }] }) }) }) }), update }
  mocks.transaction.mockImplementation(async callback => callback(tx))
  return tx
}

describe("initial password phone binding gate", () => {
  beforeEach(() => { vi.resetAllMocks(); mocks.session.mockResolvedValue({ userId: "u" }); mocks.hash.mockResolvedValue("hash") })
  it.each([null, "", "  ", "invalid"])("rejects unbound or invalid phone %s", async (phone) => {
    const tx = transactionUser(phone)
    const { POST } = await import("@/app/api/auth/set-password/route")
    const response = await POST(request())
    expect(response.status).toBe(403)
    expect(await response.json()).toEqual({ code: "phone_binding_required" })
    expect(tx.update).not.toHaveBeenCalled()
  })
  it("allows a bound account without a password", async () => {
    const tx = transactionUser("13800138000")
    const { POST } = await import("@/app/api/auth/set-password/route")
    expect((await POST(request())).status).toBe(200)
    expect(tx.update).toHaveBeenCalledOnce()
  })
  it("rejects an existing password for a bound account", async () => {
    const tx = transactionUser("13800138000", "old-hash")
    const { POST } = await import("@/app/api/auth/set-password/route")
    const response = await POST(request())
    expect(response.status).toBe(409)
    expect(await response.json()).toEqual({ code: "password_already_set" })
    expect(tx.update).not.toHaveBeenCalled()
  })
})
