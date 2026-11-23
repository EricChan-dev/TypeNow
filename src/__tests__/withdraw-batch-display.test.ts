/**
 * 批次三展示语义的接线标记（纯展示，不动资金状态）。
 *
 * vitest node 环境没有 jsdom，UI/路由的「接线了没有」用源码标记断言；
 * 真正的判定逻辑在 src/__tests__/withdraw-safety.test.ts 用真实函数调用覆盖。
 */
import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"

const ROOT = process.cwd()
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), "utf8")

// 启发式剥注释，不是词法器：字符串字面量里的 "a//b" 或 "/*" 也会被截断整行。
// 当前接线目标文件没有这类字面量；它是绊线（漏报可能），不是保证（误报不会）。
function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1")
}

describe("admin 提现列表 API：processing 子状态派生", () => {
  const api = stripComments(read("src/app/api/admin/withdrawals/route.ts"))

  it("每行输出 batchState（用共享派生函数，不在路由里重写判据）", () => {
    expect(api).toContain("deriveWithdrawBatchState(")
    expect(api).toContain("batchState:")
    // 判据单点：路由自己不得出现子状态字面量的比较
    expect(api).not.toContain('=== "awaiting_confirm"')
    expect(api).not.toContain('=== "uncertain"')
  })

  it("summary 拆出 awaitingConfirm / uncertain 两数", () => {
    // 断言完整 summary 输出行（Number 包装透传），防止只剩 SQL select 键、
    // 返回值漏透传时测试仍然绿
    expect(api).toContain("awaitingConfirm: Number(counts?.awaitingConfirm ?? 0)")
    expect(api).toContain("uncertain: Number(counts?.uncertain ?? 0)")
  })

  it("summary 子桶只数未核对的行（与 pendingReview 同口径，Alert 拆分才成立）", () => {
    const awaitingLine = api.split("\n").find((l) => l.includes("awaitingConfirm: sql"))
    const uncertainLine = api.split("\n").find((l) => l.includes("uncertain: sql"))
    // 页头 Alert 的「其中 N 笔…」是标题数的拆分，标题只数未核对行——
    // 两子桶漏掉 handledAt 谓词就会对不上账
    expect(awaitingLine).toContain("handledAt")
    expect(uncertainLine).toContain("handledAt")
  })

  it("pendingReview / needsReview 语义不变（两类最终都需人工核对）", () => {
    expect(api).toContain("pendingReview:")
    expect(api).toContain("needsReview:")
  })
})

describe("admin 提现页面：子状态渲染", () => {
  const page = stripComments(read("src/app/admin/withdrawals/page.tsx"))

  it("状态列区分「待渠道确认」与「待核对」", () => {
    expect(page).toContain("batchState")
    // 2026-11 起提现不再只有微信（存量微信、新单固定支付宝），
    // 子状态文案改成渠道中立的「待渠道确认」，具体后台在渠道列与 tooltip 里。
    expect(page).toContain("待渠道确认")
    expect(page).toContain("待核对")
    // 子状态分支必须带 processing 门 + 落回 STATUS_META，不得给 uncertain
    // 另立分支复制金标（DRY 护栏，仿 API 块的负向断言）。
    // 护栏只圈状态列自身：处置 Modal（批次 B，规格 §7）合法使用
    // disposeRow.batchState === "uncertain" 弹查单警示，不属于状态列。
    const colStart = page.indexOf('title="状态"')
    const colEnd = page.indexOf("<Table.Column", colStart)
    expect(colStart).toBeGreaterThan(0)
    expect(colEnd).toBeGreaterThan(colStart)
    const statusCol = page.slice(colStart, colEnd)
    expect(statusCol).toContain(
      'row.status === "processing" && row.batchState === "awaiting_confirm"',
    )
    expect(statusCol).not.toContain('=== "uncertain"')
  })

  it("「待渠道确认」带预期管理文案（不承诺不存在的自动回填）", () => {
    // 仓库没有查单 API/回调（withdraw-safety.ts 明示），awaiting_confirm 行
    // 不会「自动更新」——文案只能指向对应渠道后台人工查单。
    expect(page).toContain("渠道已受理该批次，等待打款结果")
    expect(page).toContain("微信商家转账 / 支付宝转账")
  })

  it("渠道列与筛选：能看出这一单走的是微信还是支付宝", () => {
    // 渠道是两个不同的出款后台，看不到渠道时「待核对」等于没说去哪查
    expect(page).toContain('title="渠道"')
    expect(page).toContain("providerLabel(")
    expect(page).toContain("applyFilter(\"provider\"")
    // 分渠道汇总（byProvider 由 API 的 summary 兄弟字段带出）
    expect(page).toContain("summary.byProvider")
  })

  it("顶部 Alert 拆两数", () => {
    expect(page).toContain("summary.awaitingConfirm")
    expect(page).toContain("summary.uncertain")
  })
})

describe("伙伴端提现 toast：即日结语义", () => {
  // 2026-10-22 提现表单迁到独立页 src/app/home/partner/withdraw/WithdrawClient.tsx
  const src = stripComments(read("src/app/home/partner/withdraw/WithdrawClient.tsx"))

  it("待审核时说服务端的话（d.message），不谎报到账", () => {
    expect(src).toContain("d.awaitingReview")
    expect(src).toContain("toast.info(")
    expect(src).toContain("d.message")
    // fallback 文案必须与服务端口径一致，防止有人改成「提现成功」一类谎报。
    // 2026-11 起兜底文案按上海 17:00 窗口说「当日/次日」。
    expect(src).toContain("提现已提交，平台审核后${whenFallback}转账到${provider === \"wechat\" ? \"微信零钱\" : \"支付宝账户\"}")
  })

  it("toast.success 只剩「已自动审核/已提交」分支可用（源码顺序：info 分支在前）", () => {
    const fnSrc = src.slice(src.indexOf("async function handleWithdraw"))
    const infoIdx = fnSrc.indexOf("toast.info(")
    const successIdx = fnSrc.indexOf("toast.success(")
    expect(infoIdx).toBeGreaterThan(-1)
    expect(successIdx).toBeGreaterThan(infoIdx)
  })

  it("静态文案不再承诺实时到账，并明确当日/次日到账", () => {
    expect(src).not.toContain("提现后将实时转入微信零钱")
    expect(src).not.toContain("T+1")
    expect(src).not.toContain("1 个工作日内转账到微信零钱")
    // 2026-11：当日发起转账，到账以微信收款确认为准（不能承诺「秒到」）
    expect(src).toContain("当日发起转账")
    expect(src).toContain("到账以微信收款确认为准")
  })
})
