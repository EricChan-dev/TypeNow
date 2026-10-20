export interface ReviewAttempt {
  index: number
  sentenceId: string
  mistakes: number
  grade: number
  mastered: boolean
}

// 每次尝试一个幂等凭证：重试重放同一请求体时带同一个 attemptId，
// 服务端（review/complete 的 lastAttemptId 守卫、practice/record 的唯一键）
// 据此把「响应丢失后的重放」变成 no-op。crypto.randomUUID 浏览器/Node 都有。
const newAttemptId = (): string => {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID()
  }
  // 极老的运行时兜底：仍保证 1-36 字符且单次会话内唯一。
  return `att-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

export function createReviewSubmission(
  attempt: ReviewAttempt,
  fetcher: typeof fetch = fetch,
) {
  const snapshot = { ...attempt, attemptId: newAttemptId() }
  let reviewSaved = false
  let recordSaved = false
  let advanced = false
  let inFlight: Promise<boolean> | null = null

  const submit = (): Promise<boolean> => {
    if (advanced) return Promise.resolve(false)
    if (inFlight) return Promise.resolve(false)
    inFlight = (async () => {
      if (!reviewSaved) {
        const response = await fetcher("/api/review/complete", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(snapshot.mastered
            ? { sentenceId: snapshot.sentenceId, mastered: true, attemptId: snapshot.attemptId }
            : { sentenceId: snapshot.sentenceId, grade: snapshot.grade, attemptId: snapshot.attemptId }),
        })
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        reviewSaved = true
      }
      if (!recordSaved) {
        const response = await fetcher("/api/practice/record", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sentenceId: snapshot.sentenceId, mistakes: snapshot.mistakes, isReview: true, attemptId: snapshot.attemptId }),
        })
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        recordSaved = true
      }
      advanced = true
      return true
    })().finally(() => { inFlight = null })
    return inFlight
  }

  return {
    submit,
    get busy() { return inFlight !== null },
    get index() { return snapshot.index },
  }
}
