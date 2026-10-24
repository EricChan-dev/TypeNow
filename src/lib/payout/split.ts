/**
 * 一笔提现 → 多笔转账单的拆分规则（纯函数，便于单测）。
 *
 * 为什么需要拆分：微信「商家转账」的单笔限额固定 ¥200，可调范围 0.1–200，
 * **没有提额途径**。而佣金行是整行占用的，一笔 ¥344.5 的合伙人佣金只能拆成
 * 200 + 144.5 两笔发出去。
 *
 * 拆分策略：**满额优先**（先尽力给 200，最后一笔是余数）。
 *   · 为什么不是平均分：笔数越少越好 —— 每笔都要一次微信请求、一次查单、一条
 *     子账本记录；平均分只会在余数略大于 200 时多出一笔（如 410 → 205+205 越界，
 *     平均分反而要 3 笔）。
 *   · 顺序有意义：发送时按此顺序逐笔发起，任何一笔明确失败就记录原因继续下一笔，
 *     失败笔由 payout-batch 用**同一个 out_bill_no** 重试（换号会重复打款）。
 */

/** 单笔转账的通道上限（分）。微信固定 ¥200，与主体类型无关。 */
export const TRANSFER_BILL_MAX_FEN = 20000

/**
 * 一笔提现最多拆几笔。
 *
 * 上限来自「单用户单日 ¥2,000 ÷ 单笔 ¥200 = 10 笔」：超过 10 笔的提现，
 * 即使拆开也发不完（单日额度先耗尽），所以直接拒绝，不生成注定失败的子单。
 */
export const MAX_SPLIT_BILLS = 10

/**
 * 把 `totalFen` 拆成若干笔，每笔 ≤ `maxPerBillFen`，合计等于 `totalFen`。
 *
 * 非法输入（非正整数、上限 ≤ 0）返回空数组 —— 调用方必须当成"不能发"处理，
 * 不要当成 0 元。金额一律用**分**做整数运算，避免浮点尾差。
 */
export function splitTransferAmounts(totalFen: number, maxPerBillFen: number): number[] {
  if (!Number.isInteger(totalFen) || totalFen <= 0) return []
  if (!Number.isInteger(maxPerBillFen) || maxPerBillFen <= 0) return []

  const out: number[] = []
  let rest = totalFen
  while (rest > 0) {
    const chunk = Math.min(maxPerBillFen, rest)
    out.push(chunk)
    rest -= chunk
  }
  return out
}

/** 拆单结果：宁可显式 ok 判别，也不要用可选字段（调用方漏判就是资金 bug）。 */
export type TransferSplitPlan =
  | { ok: true; amounts: number[] }
  | { ok: false; error: string }

/**
 * 校验一笔提现能否拆成可发送的转账计划；不能拆时返回给用户看的原因。
 *
 * 为什么单独一个函数：`splitTransferAmounts` 只管算，不管"合不合法"。
 * 笔数超限、拆出来是 0 笔都属于「不该落单」的情况，必须在**占用佣金之前**判定，
 * 否则会留下"锁了钱、发不出去"的悬挂单。
 */
export function splitTransferPlan(
  totalFen: number,
  options: { maxPerBillFen?: number; maxBills?: number } = {}
): TransferSplitPlan {
  const maxPerBillFen = options.maxPerBillFen ?? TRANSFER_BILL_MAX_FEN
  const maxBills = options.maxBills ?? MAX_SPLIT_BILLS
  const amounts = splitTransferAmounts(totalFen, maxPerBillFen)

  if (amounts.length === 0) {
    return { ok: false, error: "提现金额无效，无法生成转账计划" }
  }
  if (amounts.length > maxBills) {
    return {
      ok: false,
      error: `本次提现需要拆成 ${amounts.length} 笔，超过单日可发的 ${maxBills} 笔上限，请调小金额`,
    }
  }
  return { ok: true, amounts }
}
