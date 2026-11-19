import { describe, expect, it, beforeEach, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  session: vi.fn(),
  select: vi.fn(),
  provider: vi.fn(),
  insert: vi.fn(),
  expire: vi.fn(),
  admin: vi.fn(),
}))

vi.mock("@/lib/auth/session", () => ({ getSession: mocks.session }))
vi.mock("@/lib/db", () => ({ db: { select: mocks.select, insert: mocks.insert } }))
vi.mock("@/lib/expiry-sweep", () => ({ expireStaleOrders: mocks.expire }))
vi.mock("@/lib/admin-identity", () => ({ isAdminUser: mocks.admin }))
vi.mock("@/lib/wechat-pay", () => ({
  createH5Order: mocks.provider,
  createJsapiOrder: mocks.provider,
  createNativeOrder: mocks.provider,
  generateOutTradeNo: () => "test-order",
  getPlanDescription: () => "test",
  isWechatPayAvailable: () => true,
  wechatPayAppId: () => "app",
}))
vi.mock("@/lib/alipay", () => ({
  AlipayNotConfiguredError: class extends Error {},
  createAlipayQrCode: mocks.provider,
  createPagePayUrl: mocks.provider,
  createWapPayUrl: mocks.provider,
}))
vi.mock("@/lib/alipay-mock", () => ({ isAlipayAvailable: () => false, isAlipayMockEnabled: () => false, mockOutTradeNo: (x: string) => x }))
vi.mock("@/lib/alipay-channel", () => ({ isAlipayChannelDisabled: () => false }))
vi.mock("@/lib/subscription", () => ({ getUpgradeBasis: mocks.provider }))

import { POST } from "@/app/api/payment/create-order/route"

function request(plan: string, channel: "wechat" | "alipay" = "wechat") {
  return new Request("http://localhost/api/payment/create-order", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ plan, channel }),
  })
}

describe("create-order invitation gate behavior", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.expire.mockResolvedValue(undefined)
    mocks.session.mockResolvedValue({ userId: "u1" })
    mocks.admin.mockReturnValue(false)
    const limit = vi.fn().mockResolvedValue([{ referredBy: null, isPartner: false, role: "user", phone: null, wechatOpenid: null, wechatOpenidAppId: null }])
    const where = vi.fn().mockReturnValue({ limit })
    mocks.select.mockReturnValue({ from: vi.fn().mockReturnValue({ where }) })
  })

  it.each(["monthly", "quarterly", "yearly", "partner"])("rejects unbound %s before payment provider", async (plan) => {
    const response = await POST(request(plan))
    expect(response.status).toBe(409)
    await expect(response.json()).resolves.toMatchObject({ code: "NEED_INVITE_CODE" })
    expect(mocks.provider).not.toHaveBeenCalled()
    expect(mocks.insert).not.toHaveBeenCalled()
  })

  it.each(["wechat", "alipay"] as const)("rejects unbound requests for %s before provider", async (channel) => {
    const response = await POST(request("monthly", channel))
    expect(response.status).toBe(409)
    await expect(response.json()).resolves.toMatchObject({ code: "NEED_INVITE_CODE" })
    expect(mocks.provider).not.toHaveBeenCalled()
  })

  it("bound ordinary user reaches post-gate pricing queries", async () => {
    const sentinel = new Error("stop after invitation gate")
    const payerLimit = vi.fn().mockResolvedValue([{ referredBy: "partner-1", isPartner: false, role: "user", phone: null, wechatOpenid: null, wechatOpenidAppId: null }])
    const afterGateLimit = vi.fn().mockRejectedValue(sentinel)
    const payerWhere = vi.fn().mockReturnValue({ limit: payerLimit })
    const afterGateWhere = vi.fn().mockReturnValue({ limit: afterGateLimit })
    const payerFrom = vi.fn().mockReturnValue({ where: payerWhere })
    const afterGateFrom = vi.fn().mockReturnValue({ where: afterGateWhere })
    mocks.select.mockReturnValueOnce({ from: payerFrom }).mockReturnValueOnce({ from: afterGateFrom })

    const response = await POST(request("monthly"))
    expect(response.status).toBe(500)
    expect(mocks.select).toHaveBeenCalledTimes(2)
    expect(response.status).not.toBe(409)
  })

  it("database admin bypasses the invitation gate", async () => {
    mocks.admin.mockReturnValue(true)
    const sentinel = new Error("stop after invitation gate")
    const payerLimit = vi.fn().mockResolvedValue([{ referredBy: null, isPartner: false, role: "admin", phone: null, wechatOpenid: null, wechatOpenidAppId: null }])
    const afterGateLimit = vi.fn().mockRejectedValue(sentinel)
    const chain = (limit: ReturnType<typeof vi.fn>) => ({ from: vi.fn().mockReturnValue({ where: vi.fn().mockReturnValue({ limit }) }) })
    mocks.select.mockReturnValueOnce(chain(payerLimit)).mockReturnValueOnce(chain(afterGateLimit))

    const response = await POST(request("monthly", "alipay"))
    expect(response.status).toBe(500)
    expect(mocks.select).toHaveBeenCalledTimes(2)
    expect(response.status).not.toBe(409)
  })

  it("rejects unauthenticated callers before database/payment work", async () => {
    mocks.session.mockResolvedValue(null)
    const response = await POST(request("monthly"))
    expect(response.status).toBe(401)
    expect(mocks.select).not.toHaveBeenCalled()
    expect(mocks.provider).not.toHaveBeenCalled()
  })
})
