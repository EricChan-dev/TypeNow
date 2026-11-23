import { describe, expect, it, vi } from "vitest"
import { createReviewSubmission } from "@/lib/review-submission"
import { homeReviewTaskView } from "@/lib/home-review-task"
import { readFileSync } from "node:fs"

describe("home review progress through a review submission", () => {
  it("connects all real practice modes and isolates normal writes", () => {
    const source = readFileSync("src/components/home/learn/DictationPractice.tsx", "utf8")
    expect(source.match(/await submitReviewAttempt\(/g)).toHaveLength(4)
    expect(source).toContain("if (reviewMode) return")
    expect(source).toContain("!reviewMode &&\n          !mistakeRecordedRef.current")
    const speaking = source.slice(source.indexOf("const markSpeakingComplete"), source.indexOf("const handleSpeakingScore"))
    expect(speaking).toContain("await submitReviewAttempt(parentId, 0)")
    expect(speaking).toContain("if (reviewMode) return true")
    expect(speaking).toContain("if (!reviewMode && parentId)")
  })
  it("does not show completed until the review record succeeds; retry records only once", async () => {
    let due = 1
    let reviewed = 0
    let failRecord = true
    const seenAttempts = new Set<string>()
    const fetcher = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { attemptId: string; isReview?: boolean }
      if (url === "/api/review/complete") {
        due = 0
        return new Response(null, { status: 200 })
      }
      expect(url).toBe("/api/practice/record")
      expect(body.isReview).toBe(true)
      if (failRecord) return new Response(null, { status: 500 })
      if (!seenAttempts.has(body.attemptId)) {
        seenAttempts.add(body.attemptId)
        reviewed += 1
      }
      return new Response(null, { status: 200 })
    }) as unknown as typeof fetch
    const task = () => homeReviewTaskView({ phase: "ready", dueCount: due, reviewedToday: reviewed }).status
    const submission = createReviewSubmission({ index: 0, sentenceId: "sentence", mistakes: 1, grade: 4, mastered: false }, fetcher)
    expect(task()).toBe("due")
    await expect(submission.submit()).rejects.toThrow("HTTP 500")
    expect(task()).toBe("empty")
    failRecord = false
    expect(await submission.submit()).toBe(true)
    expect(task()).toBe("completed")
    expect(await submission.submit()).toBe(false)
    expect(reviewed).toBe(1)
  })
})
