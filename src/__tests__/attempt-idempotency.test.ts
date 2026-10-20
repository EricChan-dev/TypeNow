/**
 * attemptId 持久幂等（下一批修复）。
 *
 * 背景：前端检查点（review-submission.ts）重试时重放同一请求体，但服务端没有
 * 任何持久化的「这次尝试已经记过账」凭证 —— 响应丢失后重放会让
 *   · /api/practice/record 重复 INSERT（练习量翻倍）；
 *   · /api/review/complete 重复推进 SM2（reviewCount 翻倍、间隔多顺延一次）。
 *
 * 修法：客户端每次尝试生成一个 attemptId（UUID），两个接口都带上；
 * 服务端用唯一键 / 条件更新把它变成 exactly-once 语义。
 */
import fs from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { normalizeAttemptId } from "@/lib/attempt-id"
import { createReviewSubmission } from "@/lib/review-submission"
import { recordPracticeOnce } from "@/lib/practice-record"

const ROOT = process.cwd()
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), "utf8")

describe("normalizeAttemptId", () => {
  it("接受 36 位 UUID 原样返回", () => {
    const id = "3f2504e0-4f89-11d3-9a0c-0305e82c3301"
    expect(normalizeAttemptId(id)).toBe(id)
  })

  it("接受任意非空短字符串（客户端生成的 id 不必是 UUID）", () => {
    expect(normalizeAttemptId("attempt-1")).toBe("attempt-1")
  })

  it("去除首尾空白", () => {
    expect(normalizeAttemptId("  abc  ")).toBe("abc")
  })

  it("拒绝非字符串输入", () => {
    expect(normalizeAttemptId(undefined)).toBeNull()
    expect(normalizeAttemptId(null)).toBeNull()
    expect(normalizeAttemptId(123)).toBeNull()
    expect(normalizeAttemptId({ id: "x" })).toBeNull()
  })

  it("拒绝空串与纯空白", () => {
    expect(normalizeAttemptId("")).toBeNull()
    expect(normalizeAttemptId("   ")).toBeNull()
  })

  it("拒绝超过 36 字符的值（防滥用列宽）", () => {
    expect(normalizeAttemptId("a".repeat(37))).toBeNull()
    expect(normalizeAttemptId("a".repeat(36))).toBe("a".repeat(36))
  })
})

describe("review-submission 的 attemptId 传播", () => {
  interface Captured {
    url: string
    body: Record<string, unknown>
  }

  function makeFetcher(failFirstCall: string[] = []) {
    const calls: Captured[] = []
    const fetcher = (async (url: string, init?: RequestInit) => {
      const isFirst = !calls.some((c) => c.url === url)
      calls.push({
        url,
        body: JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>,
      })
      if (isFirst && failFirstCall.includes(url)) {
        return new Response("boom", { status: 500 })
      }
      return new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    }) as unknown as typeof fetch
    return { calls, fetcher }
  }

  it("两个接口的请求体都携带同一个 attemptId", async () => {
    const { calls, fetcher } = makeFetcher()
    const submission = createReviewSubmission(
      { index: 0, sentenceId: "s1", mistakes: 1, grade: 3, mastered: false },
      fetcher,
    )
    await expect(submission.submit()).resolves.toBe(true)

    const review = calls.find((c) => c.url === "/api/review/complete")
    const record = calls.find((c) => c.url === "/api/practice/record")
    expect(review?.body.attemptId).toEqual(record?.body.attemptId)
    expect(typeof review?.body.attemptId).toBe("string")
    expect(String(review?.body.attemptId).length).toBeGreaterThan(0)
    expect(String(review?.body.attemptId).length).toBeLessThanOrEqual(36)
  })

  it("重试（第一次保存失败）重放同一 attemptId，不会生成新 id", async () => {
    const { calls, fetcher } = makeFetcher(["/api/review/complete"])
    const submission = createReviewSubmission(
      { index: 0, sentenceId: "s1", mistakes: 0, grade: 4, mastered: false },
      fetcher,
    )
    await expect(submission.submit()).rejects.toThrow("HTTP 500")

    await expect(submission.submit()).resolves.toBe(true)

    const reviewCalls = calls.filter((c) => c.url === "/api/review/complete")
    expect(reviewCalls.length).toBe(2)
    expect(reviewCalls[0]!.body.attemptId).toBe(reviewCalls[1]!.body.attemptId)
    const recordCall = calls.find((c) => c.url === "/api/practice/record")
    expect(recordCall?.body.attemptId).toBe(reviewCalls[0]!.body.attemptId)
  })
})

describe("recordPracticeOnce（唯一键当幂等锁）", () => {
  const row = {
    userId: "u1",
    sentenceId: "s1",
    userInput: null,
    score: 10,
    mistakes: 0,
    isReview: 1,
    attemptId: "attempt-1",
  }

  function makeDb(insertImpl: (values: unknown) => Promise<unknown>) {
    const seen: unknown[] = []
    return {
      seen,
      executor: {
        insert() {
          return {
            values(values: unknown) {
              seen.push(values)
              return insertImpl(values)
            },
          }
        },
      },
    }
  }

  it("首次插入成功 → inserted，且 values 原样透传", async () => {
    const { executor, seen } = makeDb(() => Promise.resolve([{ affectedRows: 1 }]))
    await expect(recordPracticeOnce(executor, row)).resolves.toBe("inserted")
    expect(seen[0]).toEqual(row)
  })

  it("唯一键冲突（ER_DUP_ENTRY）→ duplicate 而不是抛错", async () => {
    const { executor } = makeDb(() => Promise.reject({ code: "ER_DUP_ENTRY" }))
    await expect(recordPracticeOnce(executor, row)).resolves.toBe("duplicate")
  })

  it("drizzle 包装层（cause.errno=1062）也识别为 duplicate", async () => {
    const { executor } = makeDb(() =>
      Promise.reject({ message: "wrapped", cause: { errno: 1062 } }),
    )
    await expect(recordPracticeOnce(executor, row)).resolves.toBe("duplicate")
  })

  it("其它数据库错误原样抛出，绝不冒充已记过", async () => {
    const { executor } = makeDb(() => Promise.reject({ code: "ER_BAD_FIELD_ERROR" }))
    await expect(recordPracticeOnce(executor, row)).rejects.toEqual({
      code: "ER_BAD_FIELD_ERROR",
    })
  })
})

describe("attemptId 幂等的路由与 schema 接线", () => {
  it("/api/practice/record 使用 attemptId + 唯一键幂等", () => {
    const src = read("src/app/api/practice/record/route.ts")
    expect(src).toContain("normalizeAttemptId(")
    expect(src).toContain("recordPracticeOnce(")
    expect(src).toContain('replay: outcome === "duplicate"')
  })

  it("/api/review/complete 用条件更新挡重放（lastAttemptId 守卫）", () => {
    const src = read("src/app/api/review/complete/route.ts")
    expect(src).toContain("normalizeAttemptId(")
    expect(src).toContain("lastAttemptId: attemptId")
    expect(src).toContain("isNull(reviewQueue.lastAttemptId)")
    expect(src).toContain("ne(reviewQueue.lastAttemptId")
    expect(src).toContain("affectedRows(")
    expect(src).toContain("replay: true")
  })

  it("schema：practice_records.attemptId 唯一键 + review_queue.lastAttemptId + subscriptions.paymentOrderId 唯一索引", () => {
    const schema = read("src/lib/db/schema.ts")
    expect(schema).toContain(`attemptId: varchar("attempt_id", { length: 36 })`)
    expect(schema).toContain(`lastAttemptId: varchar("last_attempt_id", { length: 36 })`)
    expect(schema).toContain("uq_practice_records_user_attempt")
    expect(schema).toContain("uq_subscriptions_payment_order")
  })
})
