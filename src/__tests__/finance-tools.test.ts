import { describe, expect, it } from "vitest"
import { monthWindow, parseWechatBillCsv, reconcileWechatBills, csvCell } from "@/lib/finance-tools"
const header = "微信支付订单号,商户订单号,交易状态,订单金额(元)"
const local = [{ outTradeNo: "o1", transactionId: "tx1", amountFen: 1000, status: "paid" }]
describe("财务对账安全边界", () => {
  it("中国月份使用半开区间，包含跨年", () => {
    expect(monthWindow("2026-12")?.start.toISOString()).toBe("2026-11-30T16:00:00.000Z")
    expect(monthWindow("2026-12")?.end.toISOString()).toBe("2026-12-31T16:00:00.000Z")
    expect(monthWindow("2026-13")).toBeNull()
  })
  it("防止Excel公式注入", () => { expect(csvCell(" =1+1")).toBe("' =1+1") })
  it("解析反引号并排除尾部汇总", () => {
    const rows = parseWechatBillCsv(`${header}\n\`tx1,\`o1,\`SUCCESS,\`10.00\n总交易单数,总交易额,总退款金额\n1,10,0`)
    expect(rows).toHaveLength(1)
    expect(rows[0].amountFen).toBe(1000)
    expect(reconcileWechatBills(local, rows)[0].result).toBe("matched")
  })
  it("金额缺失、科学计数和多余小数不能匹配", () => {
    for (const amount of ["", "1e1", "10.001"]) {
      const rows = parseWechatBillCsv(`${header}\ntx1,o1,SUCCESS,${amount}`)
      expect(reconcileWechatBills(local, rows)[0].result).toBe("amount_mismatch")
    }
  })
  it("缺交易号、错交易号及未知状态不能匹配", () => {
    expect(reconcileWechatBills(local, parseWechatBillCsv(`${header}\nwrong,o1,SUCCESS,10`))[0].result).toBe("transaction_mismatch")
    expect(reconcileWechatBills(local, parseWechatBillCsv(`${header}\n,o1,SUCCESS,10`))[0].result).toBe("transaction_mismatch")
    expect(reconcileWechatBills(local, parseWechatBillCsv(`${header}\ntx1,o1,NOT_SUCCESS,10`))[0].result).toBe("status_mismatch")
  })
  it("退款需另核退款明细，不冒充支付匹配", () => {
    expect(reconcileWechatBills(local, parseWechatBillCsv(`${header}\ntx1,o1,REFUND,10`))[0].result).toBe("unsupported_refund_row")
  })
  it("双向报告缺单，不把单边记录当作匹配", () => {
    const official = parseWechatBillCsv(`${header}\ntx2,o2,SUCCESS,20`)
    expect(reconcileWechatBills(local, official).map((row) => [row.outTradeNo, row.result])).toEqual([
      ["o2", "local_missing"],
      ["o1", "official_missing"],
    ])
    expect(reconcileWechatBills([], [])).toEqual([])
  })
  it("同一订单支付与退款多行均保留，退款不能被支付行覆盖", () => {
    const official = parseWechatBillCsv(`${header}\ntx1,o1,SUCCESS,10\ntx1,o1,REFUND,10`)
    expect(reconcileWechatBills(local, official).map((row) => row.result)).toEqual([
      "matched", "unsupported_refund_row",
    ])
  })
  it("核对不修改输入订单或官方账单", () => {
    const official = parseWechatBillCsv(`${header}\ntx1,o1,SUCCESS,11`)
    const frozenLocal = Object.freeze(local.map((row) => Object.freeze({ ...row })))
    const frozenOfficial = Object.freeze(official.map((row) => Object.freeze({ ...row })))
    const before = JSON.stringify({ frozenLocal, frozenOfficial })
    expect(reconcileWechatBills(frozenLocal, frozenOfficial)[0].result).toBe("amount_mismatch")
    expect(JSON.stringify({ frozenLocal, frozenOfficial })).toBe(before)
  })
  it("拒绝不支持格式和未闭合引号", () => {
    expect(() => parseWechatBillCsv("随便的文件")).toThrow()
    expect(() => parseWechatBillCsv(`${header}\n\"abc`)).toThrow()
  })
})
