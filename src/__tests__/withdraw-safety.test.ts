/**
 * 提现失败处置的判定（src/lib/withdraw-safety.ts）。
 *
 * 这一处守的是**不可逆的资金损失**：转账超时（结果未知）时如果回滚佣金，
 * 佣金会重新变成"可提现"，用户一次重试就是重复打款 —— 而钱已经打出去了。
 *
 * 所以测试的重点不是"分类准不准"，而是**默认值必须是安全的那一侧**：
 * 任何未识别的异常都要落到 uncertain，绝不能落到 safe_to_rollback。
 */
import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"
import { WechatPayError } from "@/lib/wechat-pay"
import {
  classifyTransferFailure,
  classifyTransferBatchStatus,
  deriveWithdrawBatchState,
  UNCERTAIN_WITHDRAW_REASON,
} from "@/lib/withdraw-safety"

const ROOT = process.cwd()
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), "utf8")
function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1")
}

describe("classifyTransferFailure", () => {
  it("请求没发出去（配置/签名头构建失败）→ 可以安全回滚", () => {
    expect(classifyTransferFailure(new WechatPayError("未配置", "not_sent"))).toBe(
      "safe_to_rollback",
    )
  })

  it("微信明确拒绝（4xx）→ 可以安全回滚", () => {
    const err = new WechatPayError("WeChat Pay error 400: PARAM_ERROR", "rejected", 400)
    expect(classifyTransferFailure(err)).toBe("safe_to_rollback")
  })

  it("结果未知（超时 / 5xx / 429 / 验签失败 / 响应读不出）→ 绝不回滚", () => {
    for (const message of [
      "微信支付请求未获得响应：fetch failed",
      "WeChat Pay error 500: internal",
      "WeChat Pay error 429: rate limited",
      "微信支付应答验签失败：serial 不匹配",
      "读取微信支付应答失败：terminated",
      "微信支付应答不是合法 JSON：Unexpected token",
    ]) {
      expect(classifyTransferFailure(new WechatPayError(message, "uncertain"))).toBe("uncertain")
    }
  })

  it("默认值是安全的那一侧：任何未识别的异常都算结果未知", () => {
    // 这一条是整份测试里最重要的：宁可让一笔钱停在"待人工核对"，
    // 也不能因为"我们没认出这个错误"就把它变回可提现。
    for (const err of [
      new Error("普通错误"),
      new TypeError("fetch failed"),
      "字符串异常",
      null,
      undefined,
      { code: "ECONNRESET" },
    ]) {
      expect(classifyTransferFailure(err)).toBe("uncertain")
    }
  })
})

describe("classifyTransferBatchStatus：受理 ≠ 到账", () => {
  it("只有终态成功（FINISHED / 兼容旧 SUCCESS）才算 completed", () => {
    expect(classifyTransferBatchStatus("FINISHED")).toBe("completed")
    expect(classifyTransferBatchStatus("SUCCESS")).toBe("completed")
    expect(classifyTransferBatchStatus("finished")).toBe("completed")
    expect(classifyTransferBatchStatus(" success ")).toBe("completed")
  })

  it("已受理但未到终态（ACCEPTED / PROCESSING）→ 待确认，绝不说到账", () => {
    expect(classifyTransferBatchStatus("ACCEPTED")).toBe("awaiting_confirmation")
    expect(classifyTransferBatchStatus("PROCESSING")).toBe("awaiting_confirmation")
  })

  it("未知/缺失枚举一律待确认（默认值偏向安全的一侧）", () => {
    for (const status of [null, undefined, "", "WAIT_PAY", "REJECTED?"]) {
      expect(classifyTransferBatchStatus(status)).toBe("awaiting_confirmation")
    }
  })
})

describe("出款接线（只写判定不接线等于没做）", () => {
  // 单笔发起的逻辑抽到了 lib/payout/execute.ts：批量任务（cron 兜底）与管理员
  // 「审核通过」（当场发起）共用同一份，避免两条资金路径各写一套判定。
  const execute = stripComments(read("src/lib/payout/execute.ts"))
  const batch = stripComments(read("src/app/api/internal/payout-batch/route.ts"))
  const decision = stripComments(read("src/app/api/admin/withdrawals/[id]/decision/route.ts"))

  it("批量任务只处理已审核（handled_by 非空）的 pending 单", () => {
    const claim = stripComments(read("src/lib/payout/batch.ts"))
    expect(claim).toContain('eq(withdrawalRequests.status, "pending")')
    expect(claim).toContain("isNotNull(withdrawalRequests.handledBy)")
    expect(claim).toContain("lte(withdrawalRequests.payoutBatchDate, batchDate)")
    expect(claim).toContain("isNull(withdrawalRequests.payoutBatchId)")
  })

  it("审核通过与批量出款走同一个发起函数", () => {
    expect(execute).toContain("export async function executePendingWithdrawal(")
    expect(batch).toContain("runPayoutBatch(claimed)")
    expect(batch).toContain("claimDueBatch(todayShanghai, provider)")
    expect(stripComments(read("src/lib/payout/batch.ts"))).toContain("executePendingWithdrawal(row)")
    expect(decision).toContain("executePendingWithdrawal({ ...full, payoutProvider: provider })")
  })

  it("用了 classifyTransferFailure", () => {
    expect(execute).toContain("classifyTransferFailure(e)")
  })

  it("新版商家转账按转账单状态判定，不把受理误记为到账", () => {
    // 双通道后发起统一走 adapter.create（内部仍是 createTransferBill/createAlipayTransfer）
    expect(execute).toContain("getPayoutProviderAdapter(provider)")
    expect(execute).toContain("classifyTransferBatchStatus(result.state)")
    // 「只有 SUCCESS 算到账」现在由聚合纯函数保证（ACCEPTED/PROCESSING 都不算）
    expect(execute).toContain("aggregateTransferBills(")
    expect(execute).toContain('status: "processing"')
    expect(execute).toContain("AWAITING_USER_CONFIRM_NOTICE")
    // 查单收口留在批量任务里（它才是定时扫 processing 的那一方）
    expect(batch).toContain("queryTransferBill(")
  })

  it("结果未知保持 processing；明确失败保持 pending 待重试，回滚只发生在查单终态", () => {
    // uncertain：结果未知（超时/5xx/验签失败）—— 钱可能已经到了，
    // 保持 processing 等批量任务的查单收口，绝不能标 failed
    const uncertainIdx = execute.indexOf('classifyTransferFailure(e) === "uncertain"')
    expect(uncertainIdx).toBeGreaterThan(-1)
    const uncertainBlock = execute.slice(uncertainIdx, uncertainIdx + 800)
    expect(uncertainBlock).toContain("UNCERTAIN_WITHDRAW_REASON")
    expect(uncertainBlock).not.toContain('status: "failed"')
    // 明确失败（4xx：NOT_ENOUGH 余额不足 / INVALID_REQUEST IP 白名单）：
    // 转账单没有创建，原单号重试安全 —— 保持 pending + fail_reason 等重试，
    // 不回滚（佣金保持占用）也不通知用户（平台运维问题不给用户看原始报错）。
    expect(execute).toContain("保持待出款待重试")
    expect(execute).toMatch(/failReason: `出款失败：\$\{reason\}`\.slice\(0, 500\)/)
    // catch 路径（明确失败 / 结果未知）绝不回滚：钱可能已经出去了
    const catchBlock = execute.slice(execute.indexOf('classifyTransferFailure(e) === "uncertain"'), execute.indexOf('classifyTransferFailure(e) === "uncertain"') + 900)
    expect(catchBlock).not.toContain("rollbackWithdrawal")
    // 回滚只发生在"所有子单都终态失败、一分钱没出去"之后
    expect(execute).toContain("rollbackWithdrawal(")
    expect(execute).toContain("agg.failedSeqs.length === bills.length")
  })

  it("review模式禁止新出款但保留已有转账查单", () => {
    // 双通道后按 provider 逐个判断：渠道开关 + 模式 + 通道配置缺一不可
    expect(batch).toContain("payoutModeAllows(provider)")
    expect(batch).toContain("payoutChannelReady(provider)")
    expect(batch).toContain('channelConfig.payoutWechatEnabled : channelConfig.payoutAlipayEnabled')
    expect(batch).toContain("queryTransferBill(bill.outBillNo)")
    // 审核路由同理：review 模式（或该通道未开放）下只签字，不发起转账
    expect(decision).toContain("payoutModeAllows(provider)")
    expect(decision).toContain("payoutChannelReady(provider)")
  })
})

describe("提现路由：部分提现与额度", () => {
  const src = stripComments(read("src/app/api/partner/withdraw/route.ts"))

  it("不再同步打款（只落 pending）", () => {
    expect(src).not.toContain("wechatTransferBatch(")
    expect(src).toContain('status: "pending"')
  })

  it("按用户输入目标整行选取（0/1 背包，lib/withdraw-amount），不超过单笔上限", () => {
    // 选取逻辑已抽到 selectCommissionRows（0/1 背包，earliest 优先），
    // 路由侧只负责 target = min(用户输入, 当日上限)，不再内联贪心。
    expect(src).toContain("selectCommissionRows(")
    expect(src).toContain("Math.min(requestedFen, cap)")
    expect(src).toContain("inArray(partnerCommissions.id, picked)")
  })

  it("单日额度按当天 pending/processing/completed 累计（用户侧 + 商户侧两个口径）", () => {
    // 用户侧：自己的今日已提，决定单人 ¥2,000
    expect(src).toContain('inArray(withdrawalRequests.status, ["pending", "processing", "completed"])')
    // 商户侧：所有用户共享的 ¥50,000，同一段条件但不带 partner_id 过滤
    expect(src).toContain("merchantTodayFen")
    // 三道闸口取最小、并给出归因（纯逻辑单测见 withdraw-limits.test.ts）
    expect(src).toContain("withdrawHeadroom(")
    expect(src).toContain("MERCHANT_LIMIT")
  })

  it("选不出整笔时按原因分开报错：额度不够 vs 申请金额小于最小一笔", () => {
    expect(src).toContain("ROW_TOO_LARGE")
    // 额度不足（单笔上限/今日剩余 < 最小一笔）
    expect(src).toContain("超过当前可提额度")
    expect(src).toContain('code: "row_too_large"')
    // 申请金额小于最小一笔 —— 必须提示按整笔填，而不是说「17.40 超过 200」
    expect(src).toContain("不够整笔提取")
    expect(src).toContain('code: "below_smallest_row"')
    expect(src).toContain("cap >= minRow && requested < minRow")
  })
})

describe("deriveWithdrawBatchState：processing 的两种子状态", () => {
  it("processing + 有微信流水号 + 无 failReason → 待微信确认", () => {
    expect(deriveWithdrawBatchState("processing", "1000540001202610200", null)).toBe(
      "awaiting_confirm",
    )
    // 空串原因同样视为「没有」——不阻断待确认判定
    expect(deriveWithdrawBatchState("processing", "1000540001202610200", "")).toBe(
      "awaiting_confirm",
    )
  })

  it("processing + UNCERTAIN 原因 → 结果未知（带不带流水号都是）", () => {
    expect(deriveWithdrawBatchState("processing", null, UNCERTAIN_WITHDRAW_REASON)).toBe(
      "uncertain",
    )
    expect(deriveWithdrawBatchState("processing", "1000540001202610200", UNCERTAIN_WITHDRAW_REASON)).toBe(
      "uncertain",
    )
  })

  it("processing + 无单号无原因（遗留单）→ 结果未知（保守归侧）", () => {
    expect(deriveWithdrawBatchState("processing", null, null)).toBe("uncertain")
    expect(deriveWithdrawBatchState("processing", undefined, undefined)).toBe("uncertain")
    // 空串/空白串视为「没有」
    expect(deriveWithdrawBatchState("processing", "", "   ")).toBe("uncertain")
  })

  it("processing + 其他任意失败原因 → 结果未知（不匹配原因字面量，判据是结构性的）", () => {
    expect(deriveWithdrawBatchState("processing", null, "余额不足")).toBe("uncertain")
  })

  it("终态/待发起 → null（无需子状态）", () => {
    expect(deriveWithdrawBatchState("completed", "1000540001202610200", null)).toBe(null)
    expect(deriveWithdrawBatchState("failed", null, "余额不足")).toBe(null)
    expect(deriveWithdrawBatchState("pending", null, null)).toBe(null)
    // status 是 DB enum（schema 里取值域固定小写），严格匹配小写 "processing"
    // 是刻意的——大写输入只能来自脏数据，视为非 processing。别把这条当 bug「修」掉。
    expect(deriveWithdrawBatchState("PROCESSING", "1000540001202610200", null)).toBe(null)
  })
})
