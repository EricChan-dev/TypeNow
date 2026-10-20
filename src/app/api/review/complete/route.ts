import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { reviewQueue } from "@/lib/db/schema"
import { and, eq, isNull, ne, or } from "drizzle-orm"
import { getSession } from "@/app/actions/auth"
import { sm2 } from "@/lib/spaced-repetition"
import { parseReviewCompletion } from "@/lib/review-rules"
import { normalizeAttemptId } from "@/lib/attempt-id"
import { affectedRows } from "@/lib/db/affected-rows"

export async function POST(request: Request) {
  const session = await getSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 })
  }

  // 入参规则统一在 lib/review-rules 里定义（含 mastered/grade 的类型陷阱），
  // 这里只负责把失败结果翻成 HTTP 响应。attemptId 是可选的幂等凭证，单独归一化：
  // 非法/缺失 → null，接口退回老客户端行为，绝不因垃圾凭证报 400。
  const raw = (body ?? {}) as {
    sentenceId?: unknown
    grade?: unknown
    mastered?: unknown
    attemptId?: unknown
  }
  const parsed = parseReviewCompletion(raw)
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: 400 })
  }
  const { sentenceId, mastered: masteredFlag, grade: gradeNum } = parsed
  const attemptId = normalizeAttemptId(raw.attemptId)

  // 重放守卫（attemptId 存在时）：last_attempt_id 已等于本次 attemptId 的行
  // 不会被再次更新 —— MySQL 条件更新是原子的，并发重放也只有一次能命中，
  // 受影响 0 行即「这次尝试已经记过账」。
  const replayGuard = attemptId
    ? [or(isNull(reviewQueue.lastAttemptId), ne(reviewQueue.lastAttemptId, attemptId))]
    : []

  const [item] = await db
    .select({
      id: reviewQueue.id,
      intervalDays: reviewQueue.intervalDays,
      easeFactor: reviewQueue.easeFactor,
      consecutiveOk: reviewQueue.consecutiveOk,
      reviewCount: reviewQueue.reviewCount,
    })
    .from(reviewQueue)
    .where(
      and(eq(reviewQueue.userId, session.userId), eq(reviewQueue.sentenceId, sentenceId))
    )
    .limit(1)

  if (!item) return NextResponse.json({ error: "Review item not found" }, { status: 404 })

  if (masteredFlag) {
    const result = await db
      .update(reviewQueue)
      .set({
        reviewCount: item.reviewCount + 1,
        status: "done",
        // 只在有凭证时写：老客户端不带 attemptId，行为保持不变
        ...(attemptId ? { lastAttemptId: attemptId } : {}),
      })
      .where(and(eq(reviewQueue.id, item.id), ...replayGuard))
    if (affectedRows(result) === 0 && attemptId) {
      // 受影响 0 行 = 重放（或并发已处理）：回读现状返回成功，绝不重复 +1。
      const [current] = await db
        .select({ status: reviewQueue.status })
        .from(reviewQueue)
        .where(eq(reviewQueue.id, item.id))
        .limit(1)
      if (!current) return NextResponse.json({ error: "Review item not found" }, { status: 404 })
      return NextResponse.json({ success: true, status: current.status, replay: true })
    }
    return NextResponse.json({ success: true, status: "done" })
  }

  const { intervalDays, easeFactor, consecutiveOk } = sm2(
    item.intervalDays,
    parseFloat(String(item.easeFactor)),
    item.consecutiveOk,
    gradeNum!
  )

  const nextReviewAt = new Date(Date.now() + intervalDays * 24 * 60 * 60 * 1000)

  const result = await db
    .update(reviewQueue)
    .set({
      intervalDays,
      easeFactor: String(easeFactor.toFixed(2)),
      consecutiveOk,
      reviewCount: item.reviewCount + 1,
      nextReviewAt,
      status: "pending",
      ...(attemptId ? { lastAttemptId: attemptId } : {}),
    })
    .where(and(eq(reviewQueue.id, item.id), ...replayGuard))

  if (affectedRows(result) === 0 && attemptId) {
    // 受影响 0 行 = 重放：回读已推进过的现状返回，SM2 不再重复顺延一次。
    const [current] = await db
      .select({
        intervalDays: reviewQueue.intervalDays,
        nextReviewAt: reviewQueue.nextReviewAt,
        status: reviewQueue.status,
      })
      .from(reviewQueue)
      .where(eq(reviewQueue.id, item.id))
      .limit(1)
    if (!current) return NextResponse.json({ error: "Review item not found" }, { status: 404 })
    return NextResponse.json({
      success: true,
      intervalDays: current.intervalDays,
      status: current.status,
      nextReviewAt: current.nextReviewAt,
      replay: true,
    })
  }

  return NextResponse.json({ success: true, intervalDays, status: "pending", nextReviewAt })
}
