import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextResponse } from "next/server"
const mocks = vi.hoisted(() => ({ auth: vi.fn(), read: vi.fn(), remove: vi.fn() }))
vi.mock("@/lib/admin-auth", () => ({ requireAdmin: mocks.auth }))
vi.mock("@/lib/partner-apply-identity", () => ({ readApplicationIdentity: mocks.read, deleteApplicationIdentity: mocks.remove }))
import { GET, DELETE } from "@/app/api/admin/partner-apply-identity/[ref]/route"
const request = new Request("http://localhost/api/admin/partner-apply-identity/ref")
const params = { params: Promise.resolve({ ref: "ref" }) }
beforeEach(() => { vi.clearAllMocks(); vi.stubEnv("PARTNER_APPLY_IDENTITY_REVIEWERS", "reviewer"); mocks.auth.mockResolvedValue({ userId: "reviewer" }); mocks.remove.mockResolvedValue(undefined) })
describe("身份资料审核授权", () => {
  it("未登录拒绝且不读文件", async () => {
    mocks.auth.mockResolvedValue(NextResponse.json({}, { status: 401 }))
    expect((await GET(request, params)).status).toBe(401)
    expect(mocks.read).not.toHaveBeenCalled()
  })
  it("普通管理员和开发旁路不在授权名单时拒绝", async () => {
    for (const userId of ["admin", "dev-admin"]) {
      mocks.auth.mockResolvedValue({ userId })
      expect((await GET(request, params)).status).toBe(403)
      expect((await DELETE(request, params)).status).toBe(403)
    }
    expect(mocks.remove).not.toHaveBeenCalled()
  })
  it("授权查看不允许缓存", async () => {
    mocks.read.mockResolvedValue({ realName: "测试", idNumber: "masked-test" })
    const res = await GET(request, params)
    expect(res.status).toBe(200)
    expect(res.headers.get("cache-control")).toContain("no-store")
  })
  it("过期或不存在返回404", async () => {
    mocks.read.mockResolvedValue(null)
    expect((await GET(request, params)).status).toBe(404)
  })
  it("授权删除调用真实删除边界", async () => {
    expect((await DELETE(request, params)).status).toBe(200)
    expect(mocks.remove).toHaveBeenCalledWith("ref")
  })
})
