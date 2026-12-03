import { createHash } from "node:crypto"
import { describe, expect, it, vi } from "vitest"
import { PARTNER_AGREEMENT_HTML } from "@/lib/partner-agreement-snapshot"
import { PARTNER_AGREEMENT_CONTENT_HASH, PARTNER_AGREEMENT_VERSION } from "@/lib/partner-agreement"
const mocks = vi.hoisted(() => ({ session: vi.fn(), insert: vi.fn(), values: vi.fn() }))
vi.mock("@/lib/auth/session", () => ({ getSession: mocks.session }))
vi.mock("@/lib/db", () => ({ db: { insert: mocks.insert } }))
import { POST } from "@/app/api/partner/agreement/route"
function request(body: unknown) { return new Request("http://localhost/api/partner/agreement", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }) }
describe("版本化协议同意", () => {
  it("hash确实对应完整展示正文", () => {
    expect(PARTNER_AGREEMENT_CONTENT_HASH).toBe(createHash("sha256").update(PARTNER_AGREEMENT_HTML).digest("hex"))
    expect(PARTNER_AGREEMENT_HTML).toContain("最低提现金额")
    expect(PARTNER_AGREEMENT_HTML).not.toContain("不设最低提现门槛")
    expect(PARTNER_AGREEMENT_HTML).toContain("第六条")
    expect(PARTNER_AGREEMENT_HTML).toContain(`协议版本：${PARTNER_AGREEMENT_VERSION}`)
    expect(PARTNER_AGREEMENT_HTML).toContain("合伙人版</strong>（终身买断、无续签）：佣金固定为订单实付金额的 <strong>60%</strong>")
  })
  it("没有登录不得签约", async () => {
    mocks.session.mockResolvedValue(null)
    expect((await POST(request({}))).status).toBe(401)
  })
  it("拒绝未明确同意或过期版本", async () => {
    mocks.session.mockResolvedValue({ userId: "u1" })
    expect((await POST(request({ accepted: false, version: PARTNER_AGREEMENT_VERSION, contentHash: PARTNER_AGREEMENT_CONTENT_HASH }))).status).toBe(409)
    expect((await POST(request({ accepted: true, version: "old", contentHash: PARTNER_AGREEMENT_CONTENT_HASH }))).status).toBe(409)
  })
  it("保存服务器版本与hash且不覆盖历史记录", async () => {
    mocks.session.mockResolvedValue({ userId: "u1" })
    mocks.insert.mockReturnValue({ ignore: () => ({ values: mocks.values }) })
    mocks.values.mockResolvedValue(undefined)
    expect((await POST(request({ accepted: true, version: PARTNER_AGREEMENT_VERSION, contentHash: PARTNER_AGREEMENT_CONTENT_HASH }))).status).toBe(200)
    expect(mocks.values).toHaveBeenCalledWith(expect.objectContaining({ userId: "u1", contentHash: PARTNER_AGREEMENT_CONTENT_HASH }))
  })
})
