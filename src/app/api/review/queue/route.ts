import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { aliveSentence, aliveCourse, aliveLesson } from "@/lib/soft-delete"
import { reviewQueue, sentences, lessons, courses } from "@/lib/db/schema"
import { and, eq, lte, sql } from "drizzle-orm"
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
