import { describe, expect, it } from "vitest"
import { homeReviewTaskView, hasHomeReviewFacts } from "@/lib/home-review-task"

describe("homeReviewTaskView", () => {
  it("does not complete while loading", () => expect(homeReviewTaskView({ phase: "loading" })).toEqual({ status: "loading", count: null, label: "加载中…" }))
  it("shows unknown on error", () => expect(homeReviewTaskView({ phase: "error" })).toEqual({ status: "error", count: null, label: "数据暂不可用" }))
  it("shows due count", () => expect(homeReviewTaskView({ phase: "ready", dueCount: 3, reviewedToday: 0 })).toEqual({ status: "due", count: 3, label: "待练 3 题" }))
  it("does not complete an empty queue without review", () => expect(homeReviewTaskView({ phase: "ready", dueCount: 0, reviewedToday: 0 })).toEqual({ status: "empty", count: 0, label: "暂无错题" }))
  it("completes only after review and clearing due items", () => expect(homeReviewTaskView({ phase: "ready", dueCount: 0, reviewedToday: 2 })).toEqual({ status: "completed", count: 0, label: "已完成" }))
  it("prioritizes remaining due items", () => expect(homeReviewTaskView({ phase: "ready", dueCount: 1, reviewedToday: 9 })).toMatchObject({ status: "due", count: 1 }))
  it("treats invalid or missing ready facts as unavailable", () => {
    expect(homeReviewTaskView({ phase: "ready", dueCount: NaN, reviewedToday: Infinity })).toEqual({ status: "error", count: null, label: "数据暂不可用" })
    expect(homeReviewTaskView({ phase: "ready" })).toEqual({ status: "error", count: null, label: "数据暂不可用" })
  })
  it("rejects missing or nonnumeric response facts", () => {
    expect(hasHomeReviewFacts({})).toBe(false)
    expect(hasHomeReviewFacts({ reviewDueCount: 0, reviewedToday: null })).toBe(false)
    expect(hasHomeReviewFacts({ reviewDueCount: 0, reviewedToday: 1 })).toBe(true)
    expect(hasHomeReviewFacts({ reviewDueCount: NaN, reviewedToday: 1 })).toBe(false)
    expect(hasHomeReviewFacts({ reviewDueCount: 0, reviewedToday: Infinity })).toBe(false)
    expect(hasHomeReviewFacts({ reviewDueCount: -1, reviewedToday: 1 })).toBe(false)
  })
})
