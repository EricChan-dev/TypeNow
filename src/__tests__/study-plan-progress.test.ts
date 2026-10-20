import { describe, expect, it } from "vitest"
import { countUnitProgress, type StudyPlanProgressRow } from "@/lib/study-plan"

describe("countUnitProgress", () => {
  it("按词在单元词表中的出现统计，而不是按首次归属 lessonId 统计", () => {
    const rows: StudyPlanProgressRow[] = [
      { word: "hello", lessonId: "lesson-a", status: "learning", correctCount: 1, wrongCount: 1 },
      { word: "world", lessonId: "lesson-b", status: "mastered", correctCount: 3, wrongCount: 0 },
    ]
    const result = countUnitProgress(
      new Map([
        ["lesson-a", ["hello", "world"]],
        ["lesson-b", ["world"]],
      ]),
      rows
    )

    expect(result.get("lesson-a")).toEqual({ touched: 2, mastered: 1, correct: 4, wrong: 1 })
    expect(result.get("lesson-b")).toEqual({ touched: 1, mastered: 1, correct: 3, wrong: 0 })
  })
})
