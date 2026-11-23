export interface HomeReviewTaskFacts {
  dueCount: number
  reviewedToday: number
}

export type HomeReviewTaskStatus = "loading" | "error" | "due" | "empty" | "completed"

export interface HomeReviewTaskView {
  status: HomeReviewTaskStatus
  count: number | null
  label: string
}

export function hasHomeReviewFacts(value: unknown): value is { reviewDueCount: number; reviewedToday: number } {
  if (!value || typeof value !== "object") return false
  const facts = value as Record<string, unknown>
  return typeof facts.reviewDueCount === "number" && Number.isFinite(facts.reviewDueCount) && facts.reviewDueCount >= 0
    && typeof facts.reviewedToday === "number" && Number.isFinite(facts.reviewedToday) && facts.reviewedToday >= 0
}

export function homeReviewTaskView(input: { phase: "loading" | "error" | "ready"; dueCount?: number; reviewedToday?: number }): HomeReviewTaskView {
  if (input.phase === "loading") return { status: "loading", count: null, label: "加载中…" }
  if (input.phase === "error") return { status: "error", count: null, label: "数据暂不可用" }
  if (!hasHomeReviewFacts({ reviewDueCount: input.dueCount, reviewedToday: input.reviewedToday })) {
    return { status: "error", count: null, label: "数据暂不可用" }
  }
  const due = input.dueCount as number
  const reviewed = input.reviewedToday as number
  if (due > 0) return { status: "due", count: due, label: `待练 ${due} 题` }
  if (reviewed > 0) return { status: "completed", count: 0, label: "已完成" }
  return { status: "empty", count: 0, label: "暂无错题" }
}
