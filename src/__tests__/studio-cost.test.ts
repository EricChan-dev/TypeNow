import { describe, it, expect } from "vitest"
import {
  budgetState,
  DEFAULT_STUDIO_TOKEN_BUDGET,
  formatTokens,
  needsBudgetConfirm,
  remainingTokens,
  usageSummary,
} from "@/lib/studio-cost"

/**
 * 预算闸的口径。
 *
 * 这条闸算错的两个方向都很贵：
 *   · 永远判"没超" → 白烧钱（一次误点几十次调用没人拦）；
 *   · 永远判"超了" → 把正常用户挡在外面，还找不到原因。
 */
describe("budgetState", () => {
  it("三档：80% 起提示、100% 才算超", () => {
    expect(budgetState(0, 1000)).toBe("ok")
    expect(budgetState(799, 1000)).toBe("ok")
    expect(budgetState(800, 1000)).toBe("near")
    expect(budgetState(999, 1000)).toBe("near")
    expect(budgetState(1000, 1000)).toBe("exceeded")
    expect(budgetState(5000, 1000)).toBe("exceeded")
  })

  it("预算配成 0 视为不限，不会把所有人挡死", () => {
    expect(budgetState(999999, 0)).toBe("ok")
    expect(budgetState(1, -5)).toBe("ok")
  })
})

describe("formatTokens / usageSummary", () => {
  it("紧凑写法覆盖 k / M", () => {
    expect(formatTokens(0)).toBe("0")
    expect(formatTokens(999)).toBe("999")
    expect(formatTokens(1234)).toBe("1.2k")
    expect(formatTokens(12_400)).toBe("12k")
    expect(formatTokens(2_400_000)).toBe("2.4M")
  })

  it("摘要同时给出调用次数、token 与预算", () => {
    expect(usageSummary({ calls: 3, tokensIn: 8000, tokensOut: 4400 }, 200_000)).toBe(
      // 10k 以上按整 k 显示（12.4k 会写成 12k），与 formatTokens 的规则一致
      "AI 3 次 · 12k tokens · 预算 200k",
    )
  })
})

describe("remainingTokens", () => {
  it("不会为负；不限预算时是无穷", () => {
    expect(remainingTokens({ calls: 0, tokensIn: 100, tokensOut: 20 }, 1000)).toBe(880)
    expect(remainingTokens({ calls: 0, tokensIn: 2000, tokensOut: 0 }, 1000)).toBe(0)
    expect(remainingTokens({ calls: 0, tokensIn: 1, tokensOut: 1 }, 0)).toBe(Number.POSITIVE_INFINITY)
  })
})

describe("needsBudgetConfirm", () => {
  it("只有花钱的动作 + 已超预算才需要二次确认", () => {
    expect(needsBudgetConfirm("ai", "exceeded")).toBe(true)
    expect(needsBudgetConfirm("ai", "near")).toBe(false)
    // 免费动作永远不挡：它们不花 token
    for (const free of ["dictionary", "split", "merge"]) {
      expect(needsBudgetConfirm(free, "exceeded")).toBe(false)
    }
  })

  it("默认预算是 200k（够一整门 40 句课解析十几次）", () => {
    expect(DEFAULT_STUDIO_TOKEN_BUDGET).toBe(200_000)
  })
})
