/** 财务录入校验不推断税率；金额由会计核定，全部使用整数分。 */
export interface SettlementInput {
  withdrawalId: string
  recipientType: "individual" | "business"
  period: string
  grossFen: number
  taxFen: number
  netFen: number
  evidenceRef: string
  filingRef: string | null
  status: "draft" | "reviewed" | "filed"
  revision: number
}

export function parseSettlementInput(value: unknown): SettlementInput {
  if (!value || typeof value !== "object") throw new Error("请求格式错误")
  const b = value as Record<string, unknown>
  const text = (key: string, max: number) => {
    if (typeof b[key] !== "string" || !b[key].trim() || b[key].length > max) throw new Error(`${key} 无效`)
    const v = b[key].trim()
    // 这里只收内部资料编号，避免把身份证号、带密钥的下载链接写入审计库。
    if (/\d{17}[\dXx]/.test(v) || /https?:\/\//i.test(v)) throw new Error("请填写资料编号，不要填写身份证号或外部链接")
    return v
  }
  const withdrawalId = text("withdrawalId", 36)
  const period = text("period", 7)
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) throw new Error("期间格式必须为 YYYY-MM")
  const amount = (key: string) => {
    const n = b[key]
    if (typeof n !== "number" || !Number.isSafeInteger(n) || n < 0 || n > 2147483647) throw new Error(`${key} 必须为非负整数分`)
    return n
  }
  const grossFen = amount("grossFen"), taxFen = amount("taxFen"), netFen = amount("netFen")
  if (grossFen <= 0 || grossFen - taxFen !== netFen) throw new Error("税前金额必须等于税额加实付金额")
  if (b.recipientType !== "individual" && b.recipientType !== "business") throw new Error("收款主体类型无效")
  if (b.status !== "draft" && b.status !== "reviewed" && b.status !== "filed") throw new Error("档案状态无效")
  const evidenceRef = text("evidenceRef", 191)
  const filingRef = b.filingRef ? text("filingRef", 191) : null
  if (b.status === "filed" && !filingRef) throw new Error("已申报必须提供申报回执编号")
  const revision = amount("revision")
  return { withdrawalId, recipientType: b.recipientType, period, grossFen, taxFen, netFen, evidenceRef, filingRef, status: b.status, revision }
}
