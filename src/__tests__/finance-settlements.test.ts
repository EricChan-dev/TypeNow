import { describe, expect, it } from "vitest"
import { parseSettlementInput } from "@/lib/finance-settlements"

const base = { withdrawalId: "withdrawal-1", recipientType: "individual", period: "2026-11", grossFen: 1000, taxFen: 0, netFen: 1000, evidenceRef: "ARCHIVE-001", filingRef: null, status: "draft", revision: 0 }
describe("会计结算档案输入", () => {
  it("允许会计核定整数金额，不猜测税率", () => {
    expect(parseSettlementInput(base).netFen).toBe(1000)
    expect(parseSettlementInput({ ...base, grossFen: 1100, taxFen: 100 }).taxFen).toBe(100)
  })
  it("拒绝金额不平、负数、小数及溢出", () => {
    for (const patch of [{ netFen: 999 }, { taxFen: -1 }, { grossFen: 1000.5 }, { grossFen: 2147483648 }]) expect(() => parseSettlementInput({ ...base, ...patch })).toThrow()
  })
  it("已申报必须有回执", () => {
    expect(() => parseSettlementInput({ ...base, status: "filed" })).toThrow("回执")
    expect(parseSettlementInput({ ...base, status: "filed", filingRef: "FILING-001" }).status).toBe("filed")
  })
  it("拒绝无效月份和身份类型", () => {
    expect(() => parseSettlementInput({ ...base, period: "2026-13" })).toThrow()
    expect(() => parseSettlementInput({ ...base, recipientType: "unknown" })).toThrow()
  })
  it("不接受资料引用中的证件号与外链", () => {
    expect(() => parseSettlementInput({ ...base, evidenceRef: "110101199001011234" })).toThrow()
    expect(() => parseSettlementInput({ ...base, evidenceRef: "https://example.com/private" })).toThrow()
  })
})
