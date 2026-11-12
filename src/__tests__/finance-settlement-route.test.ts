import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextResponse } from "next/server"

const mocks = vi.hoisted(() => ({ auth: vi.fn(), select: vi.fn(), update: vi.fn(), insert: vi.fn(), transaction: vi.fn() }))
vi.mock("@/lib/admin-auth", () => ({ requireAdmin: mocks.auth }))
vi.mock("@/lib/db", () => ({ db: { transaction: mocks.transaction } }))
import { POST } from "@/app/api/admin/finance/settlements/route"
const base = { withdrawalId: "w1", recipientType: "individual", period: "2026-11", grossFen: 1000, taxFen: 0, netFen: 1000, evidenceRef: "DOC-1", status: "reviewed", revision: 0 }
function request(patch = {}) { return new Request("http://localhost/api/admin/finance/settlements", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...base, ...patch }) }) }
function setupRows(withdrawal: Record<string, unknown>, previous?: Record<string, unknown>) {
  let count = 0
  mocks.select.mockImplementation(() => ({ from: () => ({ where: () => {
    count += 1
    return count === 1 ? { for: async () => [withdrawal] } : Promise.resolve(previous ? [previous] : [])
  } }) }))
}
beforeEach(() => {
  vi.resetAllMocks()
  mocks.auth.mockResolvedValue({ userId: "admin-1" })
  mocks.insert.mockReturnValue({ values: vi.fn().mockResolvedValue(undefined) })
  mocks.update.mockReturnValue({ set: () => ({ where: vi.fn().mockResolvedValue(undefined) }) })
  mocks.transaction.mockImplementation(async (fn) => fn({ select: mocks.select, update: mocks.update, insert: mocks.insert }))
})
describe("结算档案保存安全边界", () => {
  it("无权限不得查询或写库", async () => {
    mocks.auth.mockResolvedValue(NextResponse.json({ error: "Unauthorized" }, { status: 401 }))
    expect((await POST(request())).status).toBe(401)
    expect(mocks.transaction).not.toHaveBeenCalled()
  })
  it("跨站请求不得进入事务", async () => {
    const req = request()
    req.headers.set("sec-fetch-site", "cross-site")
    expect((await POST(req)).status).toBe(403)
    expect(mocks.transaction).not.toHaveBeenCalled()
  })
  it("拒绝待支付提现标记复核", async () => {
    setupRows({ id: "w1", partnerId: "p1", amount: 1000, status: "processing" })
    expect((await POST(request())).status).toBe(409)
    expect(mocks.insert).not.toHaveBeenCalled()
  })
  it("拒绝与实际出款不符的净额", async () => {
    setupRows({ id: "w1", partnerId: "p1", amount: 1000, status: "completed" })
    expect((await POST(request({ taxFen: 100, netFen: 900 }))).status).toBe(409)
  })
  it("拒绝覆盖已申报档案", async () => {
    setupRows({ id: "w1", partnerId: "p1", amount: 1000, status: "completed" }, { id: "r1", status: "filed", revision: 1 })
    expect((await POST(request({ revision: 1 }))).status).toBe(409)
  })
  it("旧版本提交不覆盖新档案", async () => {
    setupRows({ id: "w1", partnerId: "p1", amount: 1000, status: "completed" }, { id: "r1", status: "draft", revision: 2 })
    expect((await POST(request({ revision: 1 }))).status).toBe(409)
  })
  it("合规新记录与审计同时写入，不改提现", async () => {
    setupRows({ id: "w1", partnerId: "p1", amount: 1000, status: "completed" })
    const response = await POST(request())
    expect(response.status).toBe(200)
    expect((await response.json()).data.revision).toBe(1)
    expect(mocks.insert).toHaveBeenCalledTimes(2)
    expect(mocks.update).not.toHaveBeenCalled()
  })
})
