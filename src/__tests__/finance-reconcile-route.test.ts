import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextResponse } from "next/server"

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  select: vi.fn(),
}))

vi.mock("@/lib/admin-auth", () => ({ requireAdmin: mocks.auth }))
vi.mock("@/lib/db", () => ({ db: { select: mocks.select } }))

import { POST } from "@/app/api/admin/finance-tools/reconcile/route"
import { FINANCE_EXPORT_MAX_ROWS, FINANCE_UPLOAD_MAX_BYTES } from "@/lib/finance-tools"

const validCsv = [
  "微信支付订单号,商户订单号,交易状态,订单金额(元)",
  "tx-1,out-1,SUCCESS,10.00",
].join("\n")

function requestWithoutFile() {
  const form = new FormData()
  form.set("period", "2026-11")
  return new Request("http://localhost/api/admin/finance-tools/reconcile", { method: "POST", body: form })
}

function uploadRequest(period = "2026-11", csv = validCsv) {
  const form = new FormData()
  form.set("period", period)
  form.set("file", new File([csv], "wechat.csv", { type: "text/csv" }))
  return new Request("http://localhost/api/admin/finance-tools/reconcile", { method: "POST", body: form })
}

beforeEach(() => {
  vi.resetAllMocks()
  mocks.auth.mockResolvedValue({ userId: "admin-1" })
  mocks.select.mockReturnValue({
    from: () => ({
      where: () => ({
        limit: vi.fn().mockResolvedValue([
          { outTradeNo: "out-1", transactionId: "tx-1", amountFen: 1000, status: "paid" },
        ]),
      }),
    }),
  })
})

describe("微信只读对账接口", () => {
  it("无管理员权限时不读取数据库", async () => {
    mocks.auth.mockResolvedValue(NextResponse.json({ error: "Unauthorized" }, { status: 401 }))
    const response = await POST(uploadRequest())
    expect(response.status).toBe(401)
    expect(mocks.select).not.toHaveBeenCalled()
  })

  it("拒绝无效月份和缺失账单", async () => {
    expect((await POST(uploadRequest("2026-13"))).status).toBe(400)
    expect((await POST(requestWithoutFile())).status).toBe(400)
    expect(mocks.select).not.toHaveBeenCalled()
  })

  it("返回只读匹配报告，不提供写库入口", async () => {
    const response = await POST(uploadRequest())
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.note).toContain("不会修改支付订单状态")
    expect(body.counts.matched).toBe(1)
    expect(body.data[0]).toMatchObject({ outTradeNo: "out-1", result: "matched" })
  })

  it("超过上传字节限制时拒绝，不查询数据库", async () => {
    const response = await POST(uploadRequest("2026-11", "x".repeat(FINANCE_UPLOAD_MAX_BYTES + 1)))
    expect(response.status).toBe(413)
    expect(mocks.select).not.toHaveBeenCalled()
  })

  it("只有表头的空账单不能形成一致报告", async () => {
    const response = await POST(uploadRequest("2026-11", validCsv.split("\n")[0]))
    expect(response.status).toBe(400)
    expect(mocks.select).not.toHaveBeenCalled()
  })

  it("官方交易行超限时拒绝而非截断", async () => {
    const csv = [validCsv.split("\n")[0], ...Array.from(
      { length: FINANCE_EXPORT_MAX_ROWS + 1 },
      (_, i) => `tx-${i},out-${i},SUCCESS,10.00`,
    )].join("\n")
    expect((await POST(uploadRequest("2026-11", csv))).status).toBe(413)
    expect(mocks.select).not.toHaveBeenCalled()
  })

  it("本地订单超限时拒绝返回部分对账报告", async () => {
    const limit = vi.fn().mockResolvedValue(Array.from(
      { length: FINANCE_EXPORT_MAX_ROWS + 1 },
      (_, i) => ({ outTradeNo: `out-${i}`, transactionId: `tx-${i}`, amountFen: 1000, status: "paid" }),
    ))
    mocks.select.mockReturnValue({ from: () => ({ where: () => ({ limit }) }) })
    const response = await POST(uploadRequest())
    expect(limit).toHaveBeenCalledWith(FINANCE_EXPORT_MAX_ROWS + 1)
    expect(response.status).toBe(413)
    expect(await response.json()).not.toHaveProperty("data")
  })

  it("账单格式错误时在查询本地订单前失败", async () => {
    const response = await POST(uploadRequest("2026-11", "not a wechat csv"))
    expect(response.status).toBe(400)
    expect(mocks.select).not.toHaveBeenCalled()
  })
})
