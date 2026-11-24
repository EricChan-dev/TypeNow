import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  session: vi.fn(),
  hash: vi.fn(),
  verify: vi.fn(),
  create: vi.fn(),
  cookie: vi.fn(),
  limit: vi.fn(),
  select: vi.fn(),
  update: vi.fn(),
  transaction: vi.fn(),
}))

vi.mock("@/lib/db", () => ({
  db: { select: mocks.select, update: mocks.update, transaction: mocks.transaction },
}))
vi.mock("@/lib/auth/session", () => ({
  getSession: mocks.session,
  createSession: mocks.create,
  setSessionCookie: mocks.cookie,
}))
vi.mock("@/lib/auth/password", () => ({
  validatePassword: () => ({ ok: true }),
  hashPassword: mocks.hash,
  verifyPassword: mocks.verify,
}))
vi.mock("@/lib/rate-limit", () => ({
  checkRateLimit: mocks.limit,
  getClientIP: () => "203.0.113.10",
}))

const PHONE = "13800138000"
const PASSWORD = "Password123"

const request = (body: unknown) => new Request("http://localhost/api/auth", {
  method: "POST",
  body: JSON.stringify(body),
})

function selectUser(rows: Array<{ id: string; passwordHash?: string | null }>) {
  return {
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        where: vi.fn(() => ({
          limit: vi.fn(() => ({ for: vi.fn(async () => rows) })),
        })),
      })),
    })),
  }
}

function resetTransaction(rows: Array<{ id: string; passwordHash?: string | null }>, claimRows = [{ affectedRows: 1 }]) {
  const tx = selectUser(rows) as ReturnType<typeof selectUser> & {
    update: (...args: unknown[]) => unknown
    delete: (...args: unknown[]) => unknown
    insert: (...args: unknown[]) => unknown
  }
  // Drizzle's update chain is update().set().where(); the verification-code
  // claim also appends limit(1), while the user update stops after where().
  const update = vi.fn()
    .mockImplementationOnce(() => ({
      set: vi.fn(() => ({
        where: vi.fn(() => ({ limit: vi.fn(async () => claimRows) })),
      })),
    }))
    .mockImplementationOnce(() => ({
      set: vi.fn(() => ({ where: vi.fn(async () => [{ affectedRows: 1 }]) })),
    }))
  tx.update = update
  tx.delete = vi.fn(() => ({ where: vi.fn(async () => undefined) })) as (...args: unknown[]) => unknown
  tx.insert = vi.fn(() => ({ values: vi.fn(async () => undefined) })) as (...args: unknown[]) => unknown
  return tx
}

function allowRateLimits() {
  mocks.limit.mockReturnValue({ allowed: true })
}

function preflightReset(rows: [Array<{ id: string }>, Array<{ id: string }>]) {
  mocks.select
    .mockImplementationOnce(() => ({
      from: vi.fn(() => ({
        where: vi.fn(() => ({ limit: vi.fn(async () => rows[0]) })),
      })),
    }))
    .mockImplementationOnce(() => ({
      from: vi.fn(() => ({
        where: vi.fn(() => ({ limit: vi.fn(async () => rows[1]) })),
      })),
    }))
}

describe("password routes", () => {
  beforeEach(() => {
    vi.resetAllMocks()
    allowRateLimits()
    mocks.hash.mockResolvedValue("scrypt$1$test$hash")
    mocks.cookie.mockResolvedValue(undefined)
  })

  describe("login-password", () => {
    it("rejects invalid password login inputs", async () => {
      const { POST } = await import("@/app/api/auth/login-password/route")
      expect((await POST(request({ phone: "bad", password: "abc" }))).status).toBe(400)
    })

    it("returns invalid credentials for an unknown account", async () => {
      const tx = selectUser([])
      mocks.transaction.mockImplementation(async (callback) => callback(tx))
      const { POST } = await import("@/app/api/auth/login-password/route")

      const response = await POST(request({ phone: PHONE, password: PASSWORD }))

      expect(response.status).toBe(401)
      expect(await response.json()).toEqual({ code: "invalid_credentials" })
      expect(mocks.verify).not.toHaveBeenCalled()
      expect(mocks.cookie).not.toHaveBeenCalled()
    })

    it("rejects an account that has no password", async () => {
      const tx = selectUser([{ id: "user-1", passwordHash: null }])
      mocks.transaction.mockImplementation(async (callback) => callback(tx))
      const { POST } = await import("@/app/api/auth/login-password/route")

      const response = await POST(request({ phone: PHONE, password: PASSWORD }))

      expect(response.status).toBe(401)
      expect(await response.json()).toEqual({ code: "password_not_set" })
      expect(mocks.verify).not.toHaveBeenCalled()
      expect(mocks.cookie).not.toHaveBeenCalled()
    })

    it("rejects a wrong password without creating a session", async () => {
      const tx = selectUser([{ id: "user-1", passwordHash: "stored-hash" }])
      mocks.transaction.mockImplementation(async (callback) => callback(tx))
      mocks.verify.mockResolvedValue(false)
      const { POST } = await import("@/app/api/auth/login-password/route")

      const response = await POST(request({ phone: PHONE, password: PASSWORD }))

      expect(response.status).toBe(401)
      expect(await response.json()).toEqual({ code: "invalid_credentials" })
      expect(mocks.verify).toHaveBeenCalledWith(PASSWORD, "stored-hash")
      expect(mocks.cookie).not.toHaveBeenCalled()
    })

    it("throttles login requests before touching the database", async () => {
      mocks.limit.mockReturnValue({ allowed: false })
      const { POST } = await import("@/app/api/auth/login-password/route")

      const response = await POST(request({ phone: PHONE, password: PASSWORD }))

      expect(response.status).toBe(429)
      expect(await response.json()).toEqual({ code: "rate_limited" })
      expect(mocks.transaction).not.toHaveBeenCalled()
    })

    it("throttles when the phone limit is exhausted", async () => {
      mocks.limit
        .mockReturnValueOnce({ allowed: true })
        .mockReturnValueOnce({ allowed: false })
      const { POST } = await import("@/app/api/auth/login-password/route")

      const response = await POST(request({ phone: PHONE, password: PASSWORD }))

      expect(response.status).toBe(429)
      expect(await response.json()).toEqual({ code: "rate_limited" })
      expect(mocks.transaction).not.toHaveBeenCalled()
      expect(mocks.limit).toHaveBeenCalledTimes(2)
    })

    it("creates a session and sets a cookie without exposing the password hash", async () => {
      const tx = selectUser([{ id: "user-1", passwordHash: "stored-hash" }]) as ReturnType<typeof selectUser> & { insert: (...args: unknown[]) => unknown }
      const insert = vi.fn<[unknown], unknown>(() => ({ values: vi.fn(async () => undefined) }))
      tx.insert = insert as (...args: unknown[]) => unknown
      mocks.transaction.mockImplementation(async (callback) => callback(tx))
      mocks.verify.mockResolvedValue(true)
      const { POST } = await import("@/app/api/auth/login-password/route")

      const response = await POST(request({ phone: PHONE, password: PASSWORD, nextPath: "/home?from=password" }))

      expect(response.status).toBe(200)
      expect(await response.json()).toEqual({ ok: true, nextPath: "/home?from=password" })
      expect(insert).toHaveBeenCalledOnce()
      expect(insert.mock.calls[0][0]).not.toHaveProperty("passwordHash")
      expect(mocks.cookie).toHaveBeenCalledOnce()
      expect(mocks.cookie.mock.calls[0][0]).toEqual(expect.any(String))
      expect(mocks.cookie.mock.calls[0][1]).toEqual(expect.any(Date))
    })
  })

  describe("reset-password", () => {
    it("rejects a wrong or expired verification code without changing the account", async () => {
      const tx = resetTransaction([{ id: "user-1" }], [{ affectedRows: 0 }])
      preflightReset([[{ id: "user-1" }], []])
      mocks.transaction.mockImplementation(async (callback) => callback(tx))
      const { POST } = await import("@/app/api/auth/reset-password/route")

      const response = await POST(request({ phone: PHONE, code: "123456", password: PASSWORD, confirmPassword: PASSWORD }))

      expect(response.status).toBe(400)
      expect(await response.json()).toEqual({ code: "invalid_code" })
      expect(mocks.hash).not.toHaveBeenCalled()
      expect(tx.delete).not.toHaveBeenCalled()
      expect(tx.insert).not.toHaveBeenCalled()
      expect(mocks.cookie).not.toHaveBeenCalled()
    })

    it("resets the password, invalidates old sessions, and creates a new session", async () => {
      const tx = resetTransaction([{ id: "user-1" }])
      preflightReset([[{ id: "user-1" }], [{ id: "code-1" }]])
      mocks.transaction.mockImplementation(async (callback) => callback(tx))
      const { POST } = await import("@/app/api/auth/reset-password/route")

      const response = await POST(request({ phone: PHONE, code: "123456", password: PASSWORD, confirmPassword: PASSWORD }))

      expect(response.status).toBe(200)
      expect(await response.json()).toEqual({ ok: true, nextPath: "/home" })
      expect(mocks.hash).toHaveBeenCalledWith(PASSWORD)
      expect(tx.delete).toHaveBeenCalledOnce()
      expect(tx.insert).toHaveBeenCalledOnce()
      expect(mocks.cookie).toHaveBeenCalledOnce()
      expect(mocks.cookie.mock.calls[0][0]).toEqual(expect.any(String))
      expect(mocks.cookie.mock.calls[0][1]).toEqual(expect.any(Date))
    })
  })

  describe("set-password", () => {
    it("requires a session to set a password", async () => {
      mocks.session.mockResolvedValue(null)
      const { POST } = await import("@/app/api/auth/set-password/route")
      const response = await POST(request({ password: PASSWORD, confirmPassword: PASSWORD }))
      expect(response.status).toBe(401)
      expect(await response.json()).toEqual({ code: "unauthorized" })
    })

    it("sets a password for a logged-in account", async () => {
      mocks.session.mockResolvedValue({ userId: "user-1" })
      mocks.transaction.mockImplementation(async (callback) => callback({
        select: vi.fn(() => ({ from: vi.fn(() => ({ where: vi.fn(() => ({ limit: vi.fn(() => ({ for: vi.fn(async () => [{ phone: PHONE, passwordHash: null }]) })) })) })) })),
        update: vi.fn(() => ({ set: vi.fn(() => ({ where: vi.fn(async () => [{ affectedRows: 1 }]) })) })),
      }))
      const { POST } = await import("@/app/api/auth/set-password/route")

      const response = await POST(request({ password: PASSWORD, confirmPassword: PASSWORD }))

      expect(response.status).toBe(200)
      expect(await response.json()).toEqual({ ok: true })
      expect(mocks.hash).toHaveBeenCalledWith(PASSWORD)
      expect(mocks.cookie).not.toHaveBeenCalled()
    })

    it("does not overwrite an existing password", async () => {
      mocks.session.mockResolvedValue({ userId: "user-1" })
      mocks.transaction.mockImplementation(async (callback) => callback({
        select: vi.fn(() => ({ from: vi.fn(() => ({ where: vi.fn(() => ({ limit: vi.fn(() => ({ for: vi.fn(async () => [{ phone: PHONE, passwordHash: "stored-hash" }]) })) })) })) })),
        update: vi.fn(() => ({ set: vi.fn(() => ({ where: vi.fn(async () => [{ affectedRows: 0 }]) })) })),
      }))
      const { POST } = await import("@/app/api/auth/set-password/route")

      const response = await POST(request({ password: PASSWORD, confirmPassword: PASSWORD }))

      expect(response.status).toBe(409)
      expect(await response.json()).toEqual({ code: "password_already_set" })
      expect(mocks.hash).toHaveBeenCalledWith(PASSWORD)
      expect(mocks.cookie).not.toHaveBeenCalled()
    })
  })
})
