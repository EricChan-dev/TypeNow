/**
 * 拆单后的状态聚合（纯函数，便于单测）。
 *
 * 一笔提现拆成 N 笔转账后，"这笔提现到底算成了没有"不再由单个 state 回答，
 * 而是由 N 个子单的组合决定。把这段判定抽成纯函数的原因和 withdraw-safety 一样：
 * 它直接决定「要不要回滚佣金」「要不要给用户发到账通知」，写错就是资金事故。
 *
 * 三条不变式（与单笔时代完全一致，不允许因为拆单而放松）：
 *   ① 全部 SUCCESS 才算到账；**部分成功绝不发"已到账"通知**。
 *   ② 出现终态失败（FAIL / CANCELLED）→ 必须人工处置，**不自动回滚**。
 *      理由见 lib/payout/execute.ts：钱可能已经出去了，自动回滚会导致重复打款。
 *   ③ 非终态（ACCEPTED/PROCESSING/TRANSFERING/未知）→ 交给查单 + 同单号重试。
 */

export type TransferBillState =
  | "ACCEPTED"
  | "PROCESSING"
  | "TRANSFERING"
  | "SUCCESS"
  | "FAIL"
  | "CANCELLED"
  | "UNKNOWN"
  | ""

export interface TransferBillRow {
  seq: number
  outBillNo: string
  amount: number
  state: TransferBillState | string | null
}

export type SplitAggregateKind = "completed" | "pending" | "needs_manual"

export interface SplitAggregate {
  kind: SplitAggregateKind
  /** 已确认到账的金额（分）。只有 kind=completed 时才等于提现总额 */
  paidFen: number
  /** 还没到终态的笔（含从未发出、state 为空的），需查单或同单号重试 */
  openSeqs: number[]
  /** 终态失败的笔（FAIL / CANCELLED），必须人工处置 */
  failedSeqs: number[]
  /** 终态失败的金额（分） */
  failedFen: number
}

/** 终态失败：钱没到用户手里（且不会再到），必须有人决定怎么办。 */
export function isTerminalFailure(state: string | null | undefined): boolean {
  return state === "FAIL" || state === "CANCELLED"
}

/** 终态成功。 */
export function isSuccess(state: string | null | undefined): boolean {
  return state === "SUCCESS"
}

/**
 * 是否还有"在飞"的笔（已被微信受理、还没到终态）。
 *
 * 与"未决"的区别很重要：
 *   · 在飞（ACCEPTED/PROCESSING/TRANSFERING/UNKNOWN/WAIT_USER_CONFIRM）→ 只能查单，
 *     重复发起会被 ALREADY_EXISTS 拒（而换号就是重复打款）；
 *   · 未决但**没在飞**（state 为空 = 明确 4xx 没发出去）→ 应该用原单号重试。
 *
 * state 为空串表示"从未被微信受理"，这里刻意不算在飞。
 */
export function hasInFlightBill(bills: TransferBillRow[]): boolean {
  return bills.some((b) => Boolean(b.state) && !isSuccess(b.state) && !isTerminalFailure(b.state))
}

/**
 * 聚合一笔提现下所有子单的状态。
 *
 * 优先级刻意是「失败 > 未决 > 完成」：
 *   · 只要有一笔终态失败就 `needs_manual`，哪怕其他笔都成功了 —— 这时用户拿到的是
 *     部分钱，账面上必须有人确认差额怎么补（重发 / 记账 / 退回），不能自动收尾；
 *   · 全部成功才 `completed`，且 paidFen 用于校验「到账金额 == 提现总额」；
 *   · 其余 `pending`，由 payout-batch 逐笔查单/重试。
 */
export function aggregateTransferBills(bills: TransferBillRow[]): SplitAggregate {
  let paidFen = 0
  let failedFen = 0
  const openSeqs: number[] = []
  const failedSeqs: number[] = []

  for (const bill of bills) {
    if (isSuccess(bill.state)) {
      paidFen += bill.amount
      continue
    }
    if (isTerminalFailure(bill.state)) {
      failedFen += bill.amount
      failedSeqs.push(bill.seq)
      continue
    }
    openSeqs.push(bill.seq)
  }

  const kind: SplitAggregateKind =
    failedSeqs.length > 0 ? "needs_manual" : openSeqs.length > 0 ? "pending" : "completed"

  return {
    kind,
    paidFen,
    openSeqs: openSeqs.sort((a, b) => a - b),
    failedSeqs: failedSeqs.sort((a, b) => a - b),
    failedFen,
  }
}

/**
 * 第 `seq` 笔转账的商户单号（≤32 位、仅数字与字母，微信硬要求）。
 *
 * 为什么从父单号派生而不是各自随机：出问题时能一眼看出"这几笔属于同一笔提现"，
 * 对账时不用再翻库。父单号本身已经在 19 位左右（WD + base36 时间戳 + 8 位随机），
 * 拼上两位序号仍然远小于 32。
 */
export function splitOutBillNo(parentOutBillNo: string, seq: number): string {
  const suffix = `S${String(seq).padStart(2, "0")}`
  const head = parentOutBillNo.replace(/[^A-Za-z0-9]/g, "").slice(0, 32 - suffix.length)
  return `${head}${suffix}`
}
