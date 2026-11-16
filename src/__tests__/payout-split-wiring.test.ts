/**
 * 拆单 / 免确认授权的**接线断言**（源码级）。
 *
 * 为什么不只靠纯函数单测：拆分与聚合的逻辑已经测过了，但"有没有真的接上"是另一回事 ——
 * 纯函数写得再对，路由没调它、回调没按子单查，线上照样是错的。这一组守的就是接线点，
 * 和 `withdraw-safety.test.ts` 里的"出款接线"是同一类保护。
 *
 * 这几条一旦被改坏，后果都不是体验问题：
 *   · 回调按父单号查 → 拆单后的通知全部丢弃，钱到了单子永远挂着；
 *   · 提现总额还卡单笔 ¥200 → ¥344.5 的佣金又被卡死（本次要修的就是这个）；
 *   · ALREADY_EXISTS 换号重发 → 同一笔钱发两次。
 */
import { describe, expect, it } from "vitest"
import fs from "node:fs"
import path from "node:path"

const ROOT = process.cwd()
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), "utf8")
function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1")
}

describe("提现申请：额度语义从「单笔」换成「日额度」", () => {
  const src = stripComments(read("src/app/api/partner/withdraw/route.ts"))

  it("不再用单笔上限夹提现总额（否则 ¥344.5 永远提不出来）", () => {
    expect(src).not.toContain("Math.min(limits.maxFen")
    expect(src).toContain("withdrawHeadroom(")
  })

  it("占用佣金之前先验证拆得出来（避免锁钱发不出）", () => {
    const planIdx = src.indexOf("splitTransferPlan(payable")
    const claimIdx = src.indexOf('set({ status: "withdrawn" })')
    expect(planIdx).toBeGreaterThan(-1)
    expect(claimIdx).toBeGreaterThan(planIdx)
    expect(src).toContain("SPLIT_UNPLANNABLE")
  })

  it("商户日额度用尽与用户日额度用尽分开报", () => {
    expect(src).toContain("MERCHANT_LIMIT")
    expect(src).toContain("merchant_daily_limit")
  })
})

describe("出款执行：先落子单再发请求", () => {
  const src = stripComments(read("src/lib/payout/execute.ts"))

  it("子单号从父单号派生（可溯源、唯一）", () => {
    expect(src).toContain("splitOutBillNo(baseBillNo, i + 1)")
  })

  it("子单先落库，再逐笔发起", () => {
    const createIdx = src.indexOf("createTransferBills(")
    const sendIdx = src.indexOf("sendOneTransfer({")
    expect(createIdx).toBeGreaterThan(-1)
    expect(sendIdx).toBeGreaterThan(createIdx)
  })

  it("ALREADY_EXISTS 只查单、绝不换号重发", () => {
    const block = src.slice(src.indexOf("isTransferBillAlreadyExists(e)"))
    // 双通道后按子单自己的通道查单；换号重发依然是灾难
    expect(block.slice(0, 500)).toContain("adapter.query(bill.outBillNo)")
    // 换号重发的写法：newTransferOutBillNo() 出现在 catch 里就是灾难
    const catchBlock = src.slice(
      src.indexOf("isTransferBillAlreadyExists(e)"),
      src.indexOf("isTransferBillAlreadyExists(e)") + 1200,
    )
    expect(catchBlock).not.toContain("newTransferOutBillNo")
  })

  it("已终态的子单不再重复请求（幂等）", () => {
    expect(src).toContain("if (isSuccess(bill.state) || isTerminalFailure(bill.state)) continue")
  })

  it("只有全部子单成功才发到账通知", () => {
    const completedIdx = src.indexOf('agg.kind === "completed"')
    const notifyIdx = src.indexOf("await notifyPaid(")
    expect(completedIdx).toBeGreaterThan(-1)
    expect(notifyIdx).toBeGreaterThan(completedIdx)
    // 部分成功走人工，不发「已到账」
    const manualBlock = src.slice(src.indexOf('agg.kind === "needs_manual"'), src.indexOf('agg.kind === "needs_manual"') + 900)
    expect(manualBlock).not.toContain("notifyPaid(")
  })
})

describe("转账回调：必须按子单号先查", () => {
  const src = stripComments(read("src/app/api/wechat/transfer-notify/route.ts"))

  it("先查 withdrawal_transfers，再回退父单（兼容存量单笔单）", () => {
    const childIdx = src.indexOf("withdrawalTransfers.outBillNo")
    const parentIdx = src.indexOf("withdrawalRequests.outBillNo")
    expect(childIdx).toBeGreaterThan(-1)
    expect(parentIdx).toBeGreaterThan(childIdx)
  })

  it("子单的回调交给统一聚合收口，不在回调里直接回滚", () => {
    expect(src).toContain("settleWithdrawalById(child.withdrawalId)")
    // 注意：上面 stripComments 已经去掉注释，所以这里只能用**代码**做边界
    const childBlock = src.slice(
      src.indexOf("if (child) {"),
      src.indexOf("eq(withdrawalRequests.outBillNo, bill.out_bill_no)"),
    )
    expect(childBlock).not.toContain("partnerCommissions")
  })
})

describe("批量兜底：查单粒度下沉到子单", () => {
  const src = stripComments(read("src/app/api/internal/payout-batch/route.ts"))

  it("按 withdrawal_transfers 的在飞状态扫，而不是父单 out_bill_no", () => {
    expect(src).toContain("inArray(withdrawalTransfers.state, inFlightStates)")
    expect(src).toContain("queryTransferBill(bill.outBillNo)")
  })

  it("还有在飞的笔时本轮不下结论（避免半截到账被结案）", () => {
    expect(src).toContain("hasInFlightBill(bills)")
  })
})

describe("后台：拆单后能拿到子单号", () => {
  const api = stripComments(read("src/app/api/admin/withdrawals/route.ts"))
  const page = stripComments(read("src/app/admin/withdrawals/page.tsx"))

  it("列表接口批量返回每一笔（运营要拿失败笔的单号去微信平台查）", () => {
    expect(api).toContain("transfersByWithdrawal")
    expect(api).toContain("transfers:")
  })

  it("搜索能命中子单号（手里只有子单号时查得到）", () => {
    expect(api).toContain("withdrawal_transfers wt")
  })

  it("页面把失败笔优先展示", () => {
    expect(page).toContain("分笔（子单）")
    expect(page).toContain("笔失败")
  })
})

describe("到账通知：一笔提现只发一次", () => {
  const src = stripComments(read("src/lib/payout/execute.ts"))

  it("用受影响行数判定是否由本次调用完成，避免回调与兜底任务各发一条", () => {
    const updateIdx = src.indexOf('status: "completed"')
    const affectedIdx = src.indexOf("const affected =", updateIdx)
    const notifyIdx = src.indexOf("await notifyPaid(")
    expect(updateIdx).toBeGreaterThan(-1)
    expect(affectedIdx).toBeGreaterThan(updateIdx)
    expect(notifyIdx).toBeGreaterThan(affectedIdx)
    expect(src).toContain("if (affected > 0)")
  })

  it("不再用「先读状态再写」那种有竞态的写法", () => {
    expect(src).not.toContain("readWithdrawalStatus")
  })
})

describe("用户侧提现记录：能看出分了几笔", () => {
  const api = stripComments(read("src/app/api/partner/withdrawals/route.ts"))
  const page = stripComments(read("src/app/home/partner/withdraw/WithdrawClient.tsx"))

  it("接口带上每一笔的金额与状态", () => {
    expect(api).toContain("transfersByWithdrawal")
    expect(api).toContain("transfers:")
  })

  it("子单不向用户暴露 fail_reason（运营诊断字段）", () => {
    const childSelect = api.slice(api.indexOf("const children = await db"))
    expect(childSelect.slice(0, 600)).not.toContain("failReason")
  })

  it("页面展开后显示每一笔的到账明细", () => {
    expect(page).toContain("到账明细")
    expect(page).toContain("分 {")
  })
})

describe("两次点击变一次：提现时顺带授权", () => {
  const src = stripComments(read("src/app/home/partner/withdraw/WithdrawClient.tsx"))

  it("先授权、再提交提现（顺序反了就白授权）", () => {
    const authIdx = src.indexOf("await ensureAuthorized()")
    const postIdx = src.indexOf('fetch("/api/partner/withdraw"')
    expect(authIdx).toBeGreaterThan(-1)
    expect(postIdx).toBeGreaterThan(authIdx)
  })

  it("只在「要拆多笔且未授权」时触发，别的场景不打扰", () => {
    expect(src).toContain('if (provider === "wechat" && billCount > 1 && !data?.autoReceive)')
  })

  it("非微信环境直接放弃，避免留下永远等不到确认的授权单", () => {
    const fnIdx = src.indexOf("async function ensureAuthorized()")
    const block = src.slice(fnIdx, fnIdx + 400)
    expect(block).toContain("MicroMessenger")
    expect(block).toContain("return false")
  })

  it("授权失败不阻断提现（降级为逐笔确认，而不是把请求吞掉）", () => {
    expect(src).not.toContain("授权失败，已取消提现")
    // ensureAuthorized 内部 catch 返回 false，而不是 throw 给 handleWithdraw
    const fnIdx = src.indexOf("async function ensureAuthorized()")
    const block = src.slice(fnIdx, src.indexOf("async function handleAuthorize()"))
    expect(block).toContain("return false")
  })

  it("等授权落库再继续（回调是异步的，不能拿到 ok 就冲）", () => {
    expect(src).toContain("waitForAutoReceive")
    expect(src).toContain("if (refreshed?.autoReceive) return true")
  })
})

describe("出款明确失败：原因要写回父单（不然后台看不到）", () => {
  const src = stripComments(read("src/lib/payout/execute.ts"))

  it("没有子单在飞时，把 lastError 落成父单 fail_reason，同时保持 pending 待重试", () => {
    const idx = src.indexOf("if (!inFlight) {")
    expect(idx).toBeGreaterThan(-1)
    const block = src.slice(idx, idx + 700)
    expect(block).toContain("failReason:")
    expect(block).toContain("出款失败：")
    // 绝不能顺手改状态：状态仍由 batch 原单重试
    expect(block).not.toContain('status: "failed"')
  })
})
