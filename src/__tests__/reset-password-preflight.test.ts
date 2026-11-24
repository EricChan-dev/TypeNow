import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({ select: vi.fn(), transaction: vi.fn(), hash: vi.fn(), cookie: vi.fn() }))
vi.mock("@/lib/db", () => ({ db: { select: mocks.select, transaction: mocks.transaction } }))
vi.mock("@/lib/auth/password", () => ({ validatePassword: () => ({ ok: true }), hashPassword: mocks.hash }))
vi.mock("@/lib/auth/session", () => ({ setSessionCookie: mocks.cookie }))
vi.mock("@/lib/rate-limit", () => ({ checkRateLimit: () => ({ allowed: true }), getClientIP: () => "ip" }))

const request = (nextPath?: unknown) => new Request("http://localhost/api/auth/reset-password", { method: "POST", body: JSON.stringify({ phone: "13800138000", code: "123456", password: "Password123", confirmPassword: "Password123", nextPath }) })
const query = (rows: unknown[]) => ({ from: () => ({ where: () => ({ limit: async () => rows }) }) })

describe("reset password preflight", () => {
  beforeEach(() => { vi.resetAllMocks(); mocks.hash.mockResolvedValue("hash") })
  it.each([[[ ], []], [[{ id: "user" }], []]])("rejects an absent user or code before hashing", async (user, code) => {
    mocks.select.mockReturnValueOnce(query(user)).mockReturnValueOnce(query(code))
    const { POST } = await import("@/app/api/auth/reset-password/route")
    const response = await POST(request())
    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({ code: "invalid_code" })
    expect(mocks.hash).not.toHaveBeenCalled()
    expect(mocks.transaction).not.toHaveBeenCalled()
  })
  it.each([
    ["/home/course?lesson=1", "/home/course?lesson=1"],
    [undefined, "/home"],
    ["//evil.example", "/home"],
    ["/\\evil.example", "/home"],
    ["/home\nunsafe", "/home"],
    ["/" + "a".repeat(300), "/home"],
    [42, "/home"],
  ])("returns a safe next path for %s", async (input, expected) => {
    mocks.select.mockReturnValueOnce(query([{ id: "user" }])).mockReturnValueOnce(query([{ id: "code" }]))
    mocks.transaction.mockResolvedValue(true)
    const { POST } = await import("@/app/api/auth/reset-password/route")
    const response = await POST(request(input))
    expect(await response.json()).toEqual({ ok: true, nextPath: expected })
  })
  it("rechecks the code transactionally after preflight", async () => {
    mocks.select.mockReturnValueOnce(query([{ id: "user" }])).mockReturnValueOnce(query([{ id: "code" }]))
    mocks.transaction.mockResolvedValue(false)
    const { POST } = await import("@/app/api/auth/reset-password/route")
    const response = await POST(request())
    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({ code: "invalid_code" })
    expect(mocks.hash).toHaveBeenCalledOnce()
    expect(mocks.transaction).toHaveBeenCalledOnce()
    expect(mocks.cookie).not.toHaveBeenCalled()
  })
})
