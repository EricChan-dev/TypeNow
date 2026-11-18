import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

const route = readFileSync("src/app/api/home/stats/route.ts", "utf8")
const home = readFileSync("src/components/home/HomeClientA.tsx", "utf8")

describe("daily review integration contracts", () => {
  it("counts the same due, usable, alive sentences as the review queue", () => {
    expect(route).toContain('eq(reviewQueue.status, "pending")')
    expect(route).toContain("lte(reviewQueue.nextReviewAt, now)")
    expect(route).toContain(".innerJoin(sentences, eq(reviewQueue.sentenceId, sentences.id))")
    expect(route).toContain("usableSentenceSql(sentences.chinese, sentences.english)")
    expect(route).toContain("aliveSentence")
  })
  it("counts recorded reviews within the Shanghai day, excluding ordinary practice", () => {
    expect(route).toContain("shiftShanghaiDate(today, 1)")
    expect(route).toContain("eq(practiceRecords.isReview, 1)")
    expect(route).toContain("${practiceRecords.createdAt} >= ${todayStart}")
    expect(route).toContain("${practiceRecords.createdAt} < ${tomorrowStart}")
    expect(route).toContain("reviewDueCount:")
    expect(route).toContain("reviewedToday:")
  })
  it("links the actual home task and rejects outdated responses", () => {
    expect(home).toContain('href="/home/review"')
    expect(home).toContain("hasHomeReviewFacts(d)")
    expect(home).toContain("homeReviewTaskView(")
    expect(home).not.toContain("done: pendingReviews === 0")
  })
})
