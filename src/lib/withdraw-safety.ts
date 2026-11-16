/**
 * 提现转账失败时的处置判定（纯函数，便于单测）。
 *
 * ── 要防的是什么 ────────────────────────────────────────────────────────────
 *
 * 提现的流程是：先原子占用佣金（status → withdrawn），再调微信转账，最后记账。
 * 如果转账抛异常就把佣金退回 available，会出现这样一个窗口：
 *
 *   1. 转账请求发出去了，但**超时**（微信可能已经受理）；
 *   2. 我们把它当成失败 → 佣金退回 available；
 *   3. 用户看到"可提现余额"又回来了，再点一次提现；
 *   4. 第二次用**新的批次号**发起 —— 微信那边是两笔独立的转账。
 *
 * 结果是同一笔佣金被打款两次，而且不可逆。
 *
 * ── 判定规则：只有能确定"钱没动"才允许回滚 ──────────────────────────────────
 *
 *   safe_to_rollback —— 请求没发出去，或微信**明确拒绝**（4xx）。钱一定没动。
 *   uncertain        —— 其余一切，包括超时、网络中断、5xx、429、应答验签失败、
 *                       2xx 但响应读不出来。请求可能已被处理。
 *
 * uncertain 时的处置是**不回滚**：佣金保持 withdrawn，落一条待人工核对的流水。
 * 代价是这笔钱暂时卡住、需要人来确认；相对"可能重复打款且不可逆"，这个代价是值得的。
 *
 * ── 一个刻意没做的选择 ──────────────────────────────────────────────────────
 *
 * 新版商家转账已经提供按商户单号查单与终态回调，因此现在采用稳定的 out_bill_no
 * 并由查单/回调收口；旧版批次接口没有这条能力，旧注释不能继续指导新版实现。
 *
 * 明确失败（FAIL/CANCELLED）后才允许回滚；ACCEPTED、PROCESSING、WAIT_USER_CONFIRM、
 * TRANSFERING、CANCELING 以及未知枚举都必须保持 processing。这样即使网络异常或回调
 * 丢失，也不会把可能已到账的佣金重新释放，造成重复打款。
 */

import { WechatPayError } from "@/lib/wechat-pay"
import { AlipayPayoutError } from "@/lib/alipay"

export type TransferFailureVerdict = "safe_to_rollback" | "uncertain"

/**
 * 这次转账失败能否安全地回滚本地状态。
 *
 * **默认是不安全**：只有明确知道"钱没动"才返回 safe_to_rollback。
 * 任何未识别的异常（含我们自己代码里的意外错误）都按"结果未知"处理 ——
 * 在资金链路上，未知必须偏向"可能已经发生"。
 */
export function classifyTransferFailure(err: unknown): TransferFailureVerdict {
  if (err instanceof WechatPayError) {
    return err.kind === "not_sent" || err.kind === "rejected" ? "safe_to_rollback" : "uncertain"
  }
  // 支付宝同一套语义：duplicate 说明上一笔已被受理，只能查单；uncertain 保持待核对
  if (err instanceof AlipayPayoutError) {
    return err.kind === "not_sent" || err.kind === "rejected" ? "safe_to_rollback" : "uncertain"
  }
  return "uncertain"
}

/** 结果未知时写给用户的话。不承诺"失败"，因为确实还不知道。 */
export const UNCERTAIN_WITHDRAW_MESSAGE = "提现状态待确认，请联系客服核对到账情况"

/** 结果未知时落进 withdrawal_requests.fail_reason 的说明（供人工核对）。 */
export const UNCERTAIN_WITHDRAW_REASON =
  "转账结果未知（网络/超时/5xx/验签失败），佣金保持已提取，待人工核对"

export type TransferBatchVerdict = "completed" | "awaiting_confirmation"

/**
 * 转账请求被微信受理（2xx）后，按返回的批次状态决定本地处置。
 *
 * 受理 ≠ 到账：`batch_status` 常见值里只有 FINISHED（含兼容旧枚举 SUCCESS）
 * 是"整批打款完成"的终态；ACCEPTED / PROCESSING 以及任何未来新增的未知枚举，
 * 都只说明"微信收单了，结果还没定"。此前只要请求 2xx 就把提现单写成
 * completed 并通知"已到账"，等于把受理当成了到账。
 *
 * 未知新枚举一律按"待确认"处理（宁可不说到账，也不能假说到账）。
 */
export function classifyTransferBatchStatus(
  batchStatus: string | null | undefined
): TransferBatchVerdict {
  const s = (batchStatus ?? "").trim().toUpperCase()
  return s === "FINISHED" || s === "SUCCESS" ? "completed" : "awaiting_confirmation"
}

/** 受理成功但批次状态未到终态时，写给用户的通知文案。 */
export const AWAITING_CONFIRM_WITHDRAW_MESSAGE = "提现已受理，平台确认到账后提现记录会更新，请勿重复申请"

/** admin 资金处置动作（批次 B）：对 processing 单子给出的两种人工结论。 */
export type DisposeAction = "confirm_paid" | "confirm_unpaid"

export interface DisposeCheck {
  ok: boolean
  /** 0 表示放行；否则是对应的 HTTP 状态码（409 / 422）。 */
  code: 0 | 409 | 422
  message: string
}

/**
 * 解析提现单上落库的佣金占用 id JSON（00045 claimed_commission_ids）。
 *
 * 只认「非空字符串组成的 JSON 数组」；任何畸形输入（null、坏 JSON、
 * 非数组、元素非字符串）一律返回 []，绝不抛错 —— 调用方靠 [] 触发
 * 「历史数据缺占用记录」的人工分支，而不是让处置接口 500。
 */
export function parseClaimedCommissionIds(raw: string | null): string[] {
  if (!raw) return []
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter((v): v is string => typeof v === "string" && v.trim() !== "")
  } catch {
    return []
  }
}

/**
 * 处置前置校验（纯函数，供 dispose 接口在查行之后、开事务之前调用）。
 *
 * · 非 processing：单子已被处置或状态流转，让管理员刷新 —— 409；
 * · confirm_unpaid：备注是处置依据，必填 —— 422；
 * · confirm_unpaid：没有佣金占用记录的是 00045 之前的历史单，自动回滚会把
 *   历史已打款批次也退回，必须人工在佣金表处理 —— 422；
 * · confirm_paid：两条都不要求（到账不需要动佣金）。
 */
export function canDispose(
  // status 用 string 与 deriveWithdrawBatchState 同口径：DB 枚举直接传入，
  // 脏数据（大小写/未知值）一律走 409 兜底，不在类型层假装能穷举
  status: string,
  action: DisposeAction,
  note: string,
  claimedIds: string[],
): DisposeCheck {
  if (status !== "processing") {
    return { ok: false, code: 409, message: "该单已被处置或状态已流转，请刷新后重试" }
  }
  if (action === "confirm_unpaid") {
    if (!note.trim()) {
      return { ok: false, code: 422, message: "请填写未打款的处理依据（备注必填）" }
    }
    // 与 parseClaimedCommissionIds 同口径：空串 id 不算占用记录，
    // 全空串/空数组都走「缺占用记录」的人工分支，绝不放行自动回滚
    if (claimedIds.filter((id) => id.trim() !== "").length === 0) {
      return {
        ok: false,
        code: 422,
        message: "历史数据缺少佣金占用记录，无法自动回滚，请人工在佣金表处理后更新本单",
      }
    }
  }
  return { ok: true, code: 0, message: "" }
}

export type WithdrawBatchState = "awaiting_confirm" | "uncertain" | null

/**
 * 提现单据在 processing 下的子状态（纯展示派生，不参与任何资金判断）。
 *
 * 数据库里「批次已受理待确认」与「转账结果未知」都表现为 status='processing'，
 * 只能靠 wx_transfer_id / fail_reason 区分：
 *   · awaiting_confirm —— 转账接口 2xx 且已写回微信流水号、没有失败原因：
 *     微信已受理批次，等打款结果。大概率到账，但我们不说话（没有查单 API/回调）。
 *   · uncertain        —— 其余一切 processing：落了失败原因的（含 UNCERTAIN），
 *     以及连流水号都没有的遗留单。结果真的未知，需要登商户平台核对。
 *
 * 判据刻意是**结构性**的（有无单号、有无原因），不比对任何文案字面量——
 * fail_reason 的文案可编辑，结构判据不漂移；uncertain 永远是兜底桶。
 * 非 processing 返回 null：completed/failed/pending 不需要子状态。
 */
export function deriveWithdrawBatchState(
  status: string | null | undefined,
  wxTransferId: string | null | undefined,
  failReason: string | null | undefined,
): WithdrawBatchState {
  if ((status ?? "").trim() !== "processing") return null
  const hasTransferId = Boolean(wxTransferId && String(wxTransferId).trim())
  const hasFailReason = Boolean(failReason && String(failReason).trim())
  return hasTransferId && !hasFailReason ? "awaiting_confirm" : "uncertain"
}

// ── 新版商家转账（transfer-bills）状态机 ─────────────────────────────────────
//
// 新接口补齐了查单与终态回调，"结果未知"的单子从此有了权威收口通道。
// 微信单据共 8 态（无 CLOSED），这里归成本地三类：

export type TransferBillVerdict = "completed" | "in_flight" | "failed_terminal"

/**
 * 微信转账单状态 → 本地三分类（纯函数，便于单测）。
 *
 * · SUCCESS                 → completed：已到账，本地置 completed；
 * · FAIL / CANCELLED        → failed_terminal：明确没到账且资金已退回运营账户
 *                             （回调/查单给的权威结论），可以安全回滚佣金；
 * · 其余（ACCEPTED / PROCESSING / WAIT_USER_CONFIRM / TRANSFERING / CANCELING
 *   以及未来新增的未知枚举）→ in_flight：资金归属未定，**绝不回滚**。
 *
 * 未知新枚举一律按 in_flight 处理 —— 与"结果未知绝不回滚"同一原则。
 */
export function classifyTransferBillState(state: string | null | undefined): TransferBillVerdict {
  const s = (state ?? "").trim().toUpperCase()
  if (s === "SUCCESS") return "completed"
  if (s === "FAIL" || s === "CANCELLED") return "failed_terminal"
  return "in_flight"
}

/** 创建应答里只有 WAIT_USER_CONFIRM 才带 package_info，才能拉起确认页。 */
export function billAwaitingUserConfirm(state: string | null | undefined): boolean {
  return (state ?? "").trim().toUpperCase() === "WAIT_USER_CONFIRM"
}

/**
 * 微信"单号已存在"（ALREADY_EXISTS，HTTP 400）。
 *
 * 它虽然落在 4xx，但语义**不是**"钱没动"——而是上一笔同单号请求其实已被微信
 * 受理。此时必须查单取权威结果，绝不能按 rejected 回滚本地资金状态。
 */
export function isTransferBillAlreadyExists(err: unknown): boolean {
  if (err instanceof AlipayPayoutError) return err.kind === "duplicate"
  return (
    err instanceof WechatPayError &&
    err.status === 400 &&
    (err.code === "ALREADY_EXISTS" || /ALREADY_EXISTS/i.test(err.message))
  )
}

/**
 * 待确认收款的超时阈值。
 *
 * 微信对 WAIT_USER_CONFIRM 的单子 24h 后自动关单退资金（系统关单时间可能
 * 略超 24h），我们留 1 小时余量：25h 后仍未确认就主动调撤销接口收口，
 * 下一个对账周期查到 CANCELLED 即回滚佣金。
 */
export const BILL_CONFIRM_STALE_MS = 25 * 3600_000

export function isBillConfirmStale(createdAt: Date, now: number = Date.now()): boolean {
  return now - createdAt.getTime() > BILL_CONFIRM_STALE_MS
}

/** 待确认收款时写给用户的通知/页面文案（确认入口只在微信内的推广中心）。 */
export const AWAITING_USER_CONFIRM_NOTICE =
  "平台已发起转账，请在微信中打开「推广中心」完成确认收款（24 小时内）；超时未确认将自动退回可提现余额"
