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
import { classifyTransferFailure, classifyTransferBatchStatus } from "@/lib/withdraw-safety"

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

describe("提现路由的接线（只写判定不接线等于没做）", () => {
  const src = stripComments(read("src/app/api/partner/withdraw/route.ts"))

  it("用了 classifyTransferFailure", () => {
    expect(src).toContain("classifyTransferFailure(e)")
  })

  it("转账前先落 processing 提现单（防止『锁了佣金、查无此单』的崩溃窗口）", () => {
    const preInsertIdx = src.indexOf('status: "processing"')
    const transferIdx = src.indexOf("wechatTransferBatch(")
    expect(preInsertIdx).toBeGreaterThan(-1)
    expect(transferIdx).toBeGreaterThan(-1)
    // 先落单、后转账：转账前崩溃也留下一条可人工核对的流水
    expect(preInsertIdx).toBeLessThan(transferIdx)
    // 预落单失败必须回滚佣金并终止（绝不带着未落单的状态去转账）
    expect(src).toContain("rollbackClaim(")
  })

  it("受理后的批次状态要经过 classifyTransferBatchStatus，而不是直接记到账", () => {
    expect(src).toContain("classifyTransferBatchStatus(batchStatus)")
    // 待确认分支：状态保持 processing、响应带 awaitingConfirm 与固定文案
    expect(src).toContain("awaitingConfirm: true")
    expect(src).toContain("AWAITING_CONFIRM_WITHDRAW_MESSAGE")
  })

  it("「结果未知」分支排在回滚之前，且直接 return（不会走到回滚）", () => {
    const uncertainIdx = src.indexOf('=== "uncertain"')
    // 回滚已抽成 rollbackClaim 共用函数（预落单失败与转账失败两条路径共用），
    // Step 3 的调用点 `rollbackClaim(failReason)` 是它在 catch 尾部的唯一形态。
    const rollbackIdx = src.indexOf("rollbackClaim(failReason)")
    expect(uncertainIdx).toBeGreaterThan(-1)
    expect(rollbackIdx).toBeGreaterThan(-1)
    // 判定分支必须在前
    expect(uncertainIdx).toBeLessThan(rollbackIdx)

    // 且该分支内先 return，回滚代码在它之后
    const uncertainBlock = src.slice(uncertainIdx, rollbackIdx)
    expect(uncertainBlock).toContain("return NextResponse.json")
    expect(uncertainBlock).toContain("UNCERTAIN_WITHDRAW_MESSAGE")
    // 记成 processing 而不是 failed —— 我们确实还不知道结果
    expect(uncertainBlock).toContain('status: "processing"')
    expect(uncertainBlock).not.toContain('status: "failed"')
  })

  it("前置守卫用 not_sent 标记（而不是裸 Error，否则会被当成结果未知）", () => {
    expect(src).toContain('new WechatPayError("微信支付未配置，请联系管理员", "not_sent")')
  })
})
