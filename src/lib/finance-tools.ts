import { shanghaiDayStart } from "@/lib/practice-stats"

/** 手工财务工具的保护上限：超过后明确提示分月导出，不做静默截断。 */
export const FINANCE_EXPORT_MAX_ROWS = 5000
export const FINANCE_UPLOAD_MAX_BYTES = 8 * 1024 * 1024
export const FINANCE_PERIOD_RE = /^\d{4}-(0[1-9]|1[0-2])$/

export interface MonthWindow {
  period: string
  start: Date
  /** 半开区间上界：查询应使用 column < end，避免 DATETIME 月末精度问题。 */
  end: Date
}

export interface ExportRow {
  [key: string]: string | number | null | undefined
}

export interface WechatBillRow {
  transactionId: string
  outTradeNo: string
  status: string
  amountFen: number | null
  raw: Record<string, string>
}

export class UnsupportedWechatBillError extends Error {
  constructor(message = "无法识别微信账单格式，请上传商户平台解密后的 CSV") {
    super(message)
    this.name = "UnsupportedWechatBillError"
  }
}

export type ReconcileResult =
  | "matched"
  | "amount_mismatch"
  | "status_mismatch"
  | "local_missing"
  | "official_missing"
  | "unsupported_refund_row"
  | "transaction_mismatch"

export interface ReconcileItem {
  outTradeNo: string
  transactionId: string | null
  localAmountFen: number | null
  officialAmountFen: number | null
  localStatus: string | null
  officialStatus: string | null
  result: ReconcileResult
}

export function monthWindow(period: string): MonthWindow | null {
  if (!FINANCE_PERIOD_RE.test(period)) return null
  const [year, month] = period.split("-").map(Number)
  const start = shanghaiDayStart(`${period}-01`)
  const nextMonth = month === 12
    ? `${year + 1}-01-01`
    : `${year}-${String(month + 1).padStart(2, "0")}-01`
  // 半开区间 [start, end)：查询使用 >= start AND < end，避免 DATETIME 精度漏掉月末。
  return { period, start, end: shanghaiDayStart(nextMonth) }
}

/** Excel 会执行以 =、+、-、@ 开头的单元格，导出时加单引号避免公式注入。 */
export function csvCell(value: unknown): string {
  const text = value == null ? "" : String(value)
  const safe = /^[=+\-@]/.test(text.trimStart()) ? `'${text}` : text
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe
}

export function toCsv(headers: readonly string[], rows: readonly ExportRow[]): string {
  return [headers.map(csvCell).join(","), ...rows.map((row) => headers.map((h) => csvCell(row[h])).join(","))].join("\r\n") + "\r\n"
}

/** CSV 记录解析器，支持带逗号、引号及换行的字段。 */
function parseCsvRecords(input: string): string[][] {
  const text = input.replace(/^\uFEFF/, "")
  const records: string[][] = []
  let row: string[] = []
  let value = ""
  let quoted = false
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i]
    if (c === '"') {
      if (quoted && text[i + 1] === '"') { value += '"'; i += 1 }
      else quoted = !quoted
    } else if (c === "," && !quoted) { row.push(value); value = "" }
    else if ((c === "\n" || c === "\r") && !quoted) {
      if (c === "\r" && text[i + 1] === "\n") i += 1
      row.push(value); value = ""
      if (row.some((cell) => cell !== "")) records.push(row)
      row = []
    } else value += c
  }
  if (quoted) throw new UnsupportedWechatBillError("CSV 引号未闭合，请重新下载账单")
  if (value !== "" || row.length > 0) {
    row.push(value)
    if (row.some((cell) => cell !== "")) records.push(row)
  }
  return records
}

/** 解析手工下载、解密后的微信商户平台 CSV；不接受 zip/encrypted blob。 */
export function parseWechatBillCsv(input: string): WechatBillRow[] {
  const records = parseCsvRecords(input)
  const headerIndex = records.findIndex((row) => row.some((h) => h.replace(/^`/, "").trim() === "微信支付订单号") && row.some((h) => h.replace(/^`/, "").trim() === "商户订单号"))
  if (headerIndex < 0) throw new UnsupportedWechatBillError()
  const headers = records[headerIndex].map((h) => h.replace(/^`/, "").trim())
  const idx = (names: string[]) => headers.findIndex((h) => names.includes(h))
  const tx = idx(["微信支付订单号"])
  const out = idx(["商户订单号"])
  const status = idx(["交易状态"])
  // 优先原订单总额；应结金额可能受优惠影响，差异只提示人工核对，不改账。
  const total = ["订单金额(元)", "总金额", "总金额(元)", "应结订单金额(元)", "应结订单金额"].map((name) => idx([name])).find((i) => i >= 0) ?? -1
  if (tx < 0 || out < 0 || status < 0) throw new UnsupportedWechatBillError("账单缺少交易号或状态列")
  if (total < 0) throw new UnsupportedWechatBillError("账单缺少金额列，不能安全对账")
  const details = records.slice(headerIndex + 1)
  const summaryIndex = details.findIndex((cells) => cells.some((cell) => /^(总交易单数|总交易笔数|总交易额|交易总笔数)$/.test(cell.replace(/^`/, "").trim())))
  return (summaryIndex < 0 ? details : details.slice(0, summaryIndex)).map((cells) => {
    const amountText = cells[total]?.replace(/^`/, "").trim() ?? ""
    const validAmount = /^\d+(?:\.\d{1,2})?$/.test(amountText)
    const [yuan, fraction = ""] = amountText.split(".")
    const amountFen = validAmount ? Number(yuan) * 100 + Number(fraction.padEnd(2, "0")) : NaN
    return {
      transactionId: cells[tx]?.replace(/^`/, "").trim() ?? "",
      outTradeNo: cells[out]?.replace(/^`/, "").trim() ?? "",
      status: status >= 0 ? cells[status]?.replace(/^`/, "").trim() ?? "" : "",
      amountFen: Number.isSafeInteger(amountFen) && amountFen >= 0 ? amountFen : null,
      raw: Object.fromEntries(headers.map((h, i) => [h, cells[i] ?? ""])),
    }
  }).filter((row) => row.outTradeNo || row.transactionId)
  // 汇总行没有商户订单号/交易号，已在上面的 filter 排除；退款订单可有多行，不能当成重复支付。

}

export function reconcileWechatBills(
  local: readonly { outTradeNo: string; transactionId: string | null; amountFen: number; status: string }[],
  official: readonly WechatBillRow[],
): ReconcileItem[] {
  const localByOut = new Map(local.map((row) => [row.outTradeNo, row]))
  const officialByOut = new Map(official.filter((row) => row.outTradeNo).map((row) => [row.outTradeNo, row]))
  const result: ReconcileItem[] = []
  for (const row of official) {
    const found = localByOut.get(row.outTradeNo)
    if (!found) {
      result.push({ outTradeNo: row.outTradeNo, transactionId: row.transactionId || null, localAmountFen: null, officialAmountFen: row.amountFen, localStatus: null, officialStatus: row.status || null, result: "local_missing" })
      continue
    }
    const amountMismatch = row.amountFen == null || found.amountFen !== row.amountFen
    const transactionMismatch = !row.transactionId || !found.transactionId || row.transactionId !== found.transactionId
    const refundRow = /退款|REFUND/i.test(row.status)
    const officialPaid = /^(支付成功|SUCCESS|已支付)$/.test(row.status)
    const officialClosed = /^(已关闭|已撤销|CLOSED|CANCELLED)$/.test(row.status)
    const statusMismatch = officialPaid ? found.status !== "paid" : officialClosed ? !["cancelled", "expired"].includes(found.status) : true
    result.push({ outTradeNo: row.outTradeNo, transactionId: row.transactionId || found.transactionId, localAmountFen: found.amountFen, officialAmountFen: row.amountFen, localStatus: found.status, officialStatus: row.status || null, result: refundRow ? "unsupported_refund_row" : transactionMismatch ? "transaction_mismatch" : amountMismatch ? "amount_mismatch" : statusMismatch ? "status_mismatch" : "matched" })
  }
  for (const row of local) if (!officialByOut.has(row.outTradeNo)) result.push({ outTradeNo: row.outTradeNo, transactionId: row.transactionId, localAmountFen: row.amountFen, officialAmountFen: null, localStatus: row.status, officialStatus: null, result: "official_missing" })
  return result
}
