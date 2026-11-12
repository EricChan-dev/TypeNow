import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextResponse } from "next/server"
const mocks = vi.hoisted(() => ({ auth: vi.fn(), select: vi.fn(), limit: vi.fn() }))
vi.mock("@/lib/admin-auth", () => ({ requireAdmin: mocks.auth }))
vi.mock("@/lib/db", () => ({ db: { select: mocks.select } }))
import { GET } from "@/app/api/admin/finance/alerts/route"
beforeEach(() => {
  vi.resetAllMocks()
  mocks.auth.mockResolvedValue({ userId: "admin" })
  mocks.select.mockReturnValue({ from: () => ({ leftJoin: () => ({ where: () => ({ orderBy: () => ({ limit: mocks.limit }) }) }) }) })
})
describe("只读财务异常扫描", () => {
  it("拒绝未授权扫描", async () => {
    mocks.auth.mockResolvedValue(NextResponse.json({}, { status: 401 }))
    expect((await GET()).status).toBe(401)
    expect(mocks.select).not.toHaveBeenCalled()
  })
  it("展示待查单和缺档案原因，不推断已打款", async () => {
    mocks.limit.mockResolvedValue([{ id: "1", status: "processing" }, { id: "2", status: "completed" }, { id: "3", status: "failed" }])
    const response = await GET()
    const body = await response.json()
    expect(body.data[0].reason).toContain("勿重复打款")
    expect(body.data[1].reason).toContain("未建立结算档案")
    expect(body.data[2].reason).toContain("人工处理")
    expect(response.headers.get("Cache-Control")).toBe("no-store")
  })
  it("超过200行显式告知未展示完", async () => {
    mocks.limit.mockResolvedValue(Array.from({ length: 201 }, (_, i) => ({ id: String(i), status: "processing" })))
    const body = await (await GET()).json()
    expect(body.data).toHaveLength(200)
    expect(body.truncated).toBe(true)
  })
})
