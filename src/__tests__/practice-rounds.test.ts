import { describe, expect, it } from "vitest"
import { nextPracticeRound } from "@/lib/practice-rounds"

const prev = (over: Partial<{ completedAt: Date | null; completedRounds: number; lastRoundId: string | null }> = {}) => ({
  completedAt: null as Date | null,
  completedRounds: 0,
  lastRoundId: null as string | null,
  ...over,
})

describe("「已练 N 次」计数规则", () => {
  it("第一次练完：0 → 1，并记下本轮凭证", () => {
    const r = nextPracticeRound(null, "completed", "round-1")
    expect(r).toEqual({ completedRounds: 1, lastRoundId: "round-1", counted: true })
  })

  it("中途上报（active）不计数，也不动凭证", () => {
    const r = nextPracticeRound(prev({ completedRounds: 2, lastRoundId: "round-a" }), "active", "round-b")
    expect(r).toEqual({ completedRounds: 2, lastRoundId: "round-a", counted: false })
  })

  it("同一轮重复上报完成（网络重放 / 学习模式连发两次）只算一次", () => {
    const first = nextPracticeRound(prev({ completedRounds: 1, lastRoundId: "round-a" }), "completed", "round-b")
    expect(first).toEqual({ completedRounds: 2, lastRoundId: "round-b", counted: true })
    const replay = nextPracticeRound(
      prev({ completedAt: new Date(), completedRounds: 2, lastRoundId: "round-b" }),
      "completed",
      "round-b",
    )
    expect(replay).toEqual({ completedRounds: 2, lastRoundId: "round-b", counted: false })
  })

  it("重练一轮（新凭证）再 +1", () => {
    const r = nextPracticeRound(
      prev({ completedAt: new Date(), completedRounds: 2, lastRoundId: "round-b" }),
      "completed",
      "round-c",
    )
    expect(r).toEqual({ completedRounds: 3, lastRoundId: "round-c", counted: true })
  })

  it("单句课节：上一轮 completed_at 非空、但凭证是新的 → 必须计数（00058 的洞）", () => {
    const r = nextPracticeRound(
      prev({ completedAt: new Date(), completedRounds: 1, lastRoundId: "round-x" }),
      "completed",
      "round-y",
    )
    expect(r.completedRounds).toBe(2)
    expect(r.counted).toBe(true)
  })

  it("老客户端（不带凭证）回退到 completed_at 闸门", () => {
    expect(nextPracticeRound(null, "completed", "").completedRounds).toBe(1)
    const alreadyCompleted = nextPracticeRound(
      prev({ completedAt: new Date(), completedRounds: 1, lastRoundId: null }),
      "completed",
      "",
    )
    expect(alreadyCompleted.completedRounds).toBe(1)
    expect(alreadyCompleted.counted).toBe(false)
  })

  it("脏数据（负轮次 / 空值）不会把计数带偏", () => {
    expect(nextPracticeRound(prev({ completedRounds: -3 }), "completed", "r").completedRounds).toBe(1)
    expect(nextPracticeRound(prev({ completedRounds: null as unknown as number }), "completed", "r").completedRounds).toBe(1)
  })
})
