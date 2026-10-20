import { describe, expect, it, vi } from "vitest"
import { createReviewSubmission } from "@/lib/review-submission"

const input = { index: 0, sentenceId: "a", mistakes: 2, grade: 4, mastered: false }
const ok = () => new Response(null, { status: 200 })

describe("review submission checkpoint", () => {
  it("freezes the attempt, locks synchronously and completes only once", async () => {
    let resolve!: (r: Response) => void
    const fetcher = vi.fn().mockImplementationOnce(() => new Promise<Response>((r) => { resolve = r })).mockResolvedValue(ok())
    const snapshot = { ...input }
    const submission = createReviewSubmission(snapshot, fetcher)
    snapshot.mistakes = 99
    const first = submission.submit()
    expect(submission.busy).toBe(true)
    expect(await submission.submit()).toBe(false)
    expect(fetcher).toHaveBeenCalledTimes(1)
    resolve(ok())
    expect(await first).toBe(true)
    expect(JSON.parse(fetcher.mock.calls[1][1].body)).toEqual({ sentenceId: "a", mistakes: 2, isReview: true, attemptId: expect.any(String) })
    expect(await submission.submit()).toBe(false)
    expect(fetcher).toHaveBeenCalledTimes(2)
    expect(submission.index).toBe(0)
  })

  it.each([401, 404, 500])("does not record or advance after complete HTTP %i", async (status) => {
    const fetcher = vi.fn().mockResolvedValue(new Response(null, { status }))
    const submission = createReviewSubmission(input, fetcher)
    await expect(submission.submit()).rejects.toThrow(`HTTP ${status}`)
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(submission.busy).toBe(false)
  })

  it("retries only the record after complete succeeded", async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(ok()).mockResolvedValueOnce(new Response(null, { status: 500 })).mockResolvedValueOnce(ok())
    const submission = createReviewSubmission(input, fetcher)
    await expect(submission.submit()).rejects.toThrow("HTTP 500")
    expect(await submission.submit()).toBe(true)
    expect(fetcher.mock.calls.map((c) => c[0])).toEqual(["/api/review/complete", "/api/practice/record", "/api/practice/record"])
  })

  it("keeps the confirmed checkpoint on network rejection", async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(ok()).mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(ok())
    const submission = createReviewSubmission({ ...input, mastered: true }, fetcher)
    await expect(submission.submit()).rejects.toThrow("offline")
    expect(JSON.parse(fetcher.mock.calls[0][1].body)).toEqual({ sentenceId: "a", mastered: true, attemptId: expect.any(String) })
    expect(await submission.submit()).toBe(true)
    expect(fetcher).toHaveBeenCalledTimes(3)
  })
})
