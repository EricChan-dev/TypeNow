import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { aliveSentence, aliveCourse, aliveLesson } from "@/lib/soft-delete"
import { reviewQueue, sentences, lessons, courses } from "@/lib/db/schema"
import { and, eq, inArray, lte, sql } from "drizzle-orm"
import { getSession } from "@/app/actions/auth"
import { usableSentenceSql } from "@/lib/sentence-quality"
import { alignWordsWithEnglish } from "@/lib/word-align"

export async function GET(request: Request) {
  const session = await getSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })
  const now = new Date()
  const { searchParams } = new URL(request.url)
  const courseId = searchParams.get("courseId")
  const lessonId = searchParams.get("lessonId")
  /**
   * 显式点选（错题本多选后「复习选中」）：逗号分隔的原句 id。
   *
   * 与「今日到期」是两条不同的取数逻辑：到点复习按 next_review_at 排队，
   * 点选是**用户指定**，所以不看到期时间、不看 status、也不受 20 条上限约束。
   * 只做数量上限（50）与去重，避免 URL 被刷爆。
   */
  const explicitIds = Array.from(
    new Set(
      (searchParams.get("sentences") ?? "")
        .split(",")
        .map((s) => s.trim())
        .filter((s) => s.length > 0 && s.length <= 64),
    ),
  ).slice(0, 50)
  const scoped = Boolean(courseId || lessonId)
  // 列表和总数共用范围；无筛选时保留没有课节的句子。
  const where = and(
    eq(reviewQueue.userId, session.userId),
    eq(reviewQueue.status, "pending"),
    lte(reviewQueue.nextReviewAt, now),
    usableSentenceSql(sentences.chinese, sentences.english),
    aliveSentence,
    courseId ? eq(courses.id, courseId) : undefined,
    lessonId ? eq(lessons.id, lessonId) : undefined,
    scoped ? aliveLesson : undefined,
    scoped ? aliveCourse : undefined,
  )
  const base = db.select({
    reviewId: reviewQueue.id,
    sentenceId: reviewQueue.sentenceId,
    reviewCount: reviewQueue.reviewCount,
    consecutiveOk: reviewQueue.consecutiveOk,
    intervalDays: reviewQueue.intervalDays,
    english: sentences.english,
    chinese: sentences.chinese,
    words: sentences.words,
    chunks: sentences.chunks,
  }).from(reviewQueue).innerJoin(sentences, eq(reviewQueue.sentenceId, sentences.id))
  // 点选模式下先补齐 review_queue 行：收藏句子/收藏单词未必进过队列，
  // 缺行会让 /api/review/complete 直接 404。冲突时不动原有调度进度（no-op 更新）。
  if (explicitIds.length > 0) {
    await db
      .insert(reviewQueue)
      .values(explicitIds.map((sentenceId) => ({ userId: session.userId, sentenceId })))
      .onDuplicateKeyUpdate({ set: { nextReviewAt: sql`${reviewQueue.nextReviewAt}` } })
    const picked = await db
      .select({
        reviewId: reviewQueue.id,
        sentenceId: reviewQueue.sentenceId,
        reviewCount: reviewQueue.reviewCount,
        consecutiveOk: reviewQueue.consecutiveOk,
        intervalDays: reviewQueue.intervalDays,
        english: sentences.english,
        chinese: sentences.chinese,
        words: sentences.words,
        chunks: sentences.chunks,
      })
      .from(reviewQueue)
      .innerJoin(sentences, eq(reviewQueue.sentenceId, sentences.id))
      .where(
        and(
          eq(reviewQueue.userId, session.userId),
          inArray(reviewQueue.sentenceId, explicitIds),
          aliveSentence,
        ),
      )
      // 按点选顺序返回（FIELD 是 MySQL 的函数，参数顺序即优先级）
      .orderBy(sql`FIELD(${reviewQueue.sentenceId}, ${sql.join(explicitIds.map((id) => sql`${id}`), sql`, `)})`)
    return NextResponse.json({
      items: picked.map((r) => ({ ...r, words: alignWordsWithEnglish(r.english, r.words) })),
      total: picked.length,
      explicit: true,
    })
  }

  const rows = await (scoped
    ? base.innerJoin(lessons, eq(sentences.lessonId, lessons.id)).innerJoin(courses, eq(lessons.courseId, courses.id)).where(where)
    : base.where(where))
    .orderBy(sql`${reviewQueue.nextReviewAt} ASC`).limit(20)
  const items = rows.map((r) => ({ ...r, words: alignWordsWithEnglish(r.english, r.words) }))
  const countBase = db.select({ total: sql<number>`COUNT(*)` })
    .from(reviewQueue).innerJoin(sentences, eq(reviewQueue.sentenceId, sentences.id))
  const [{ total }] = await (scoped
    ? countBase.innerJoin(lessons, eq(sentences.lessonId, lessons.id)).innerJoin(courses, eq(lessons.courseId, courses.id)).where(where)
    : countBase.where(where))
  return NextResponse.json({ items, total: Number(total) })
}
