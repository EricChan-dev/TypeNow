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

  it("状态列区分「待微信确认」与「待核对」", () => {
    expect(page).toContain("batchState")
    expect(page).toContain("待微信确认")
    expect(page).toContain("待核对")
    // 子状态分支必须带 processing 门 + 落回 STATUS_META，不得给 uncertain
    // 另立分支复制金标（DRY 护栏，仿 API 块的负向断言）
    expect(page).toContain(
      'row.status === "processing" && row.batchState === "awaiting_confirm"',
    )
    expect(page).not.toContain('=== "uncertain"')
  })

  it("「待微信确认」带预期管理文案（不承诺不存在的自动回填）", () => {
    // 仓库没有查单 API/回调（withdraw-safety.ts 明示），awaiting_confirm 行
    // 不会「自动更新」——文案只能指向商户平台人工查单
    expect(page).toContain("微信已受理该批次，等待打款结果；结果以微信商户平台查单为准")
  })

  it("顶部 Alert 拆两数", () => {
    expect(page).toContain("summary.awaitingConfirm")
    expect(page).toContain("summary.uncertain")
  })
})
