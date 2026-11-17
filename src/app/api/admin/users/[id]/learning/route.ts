import { NextResponse } from 'next/server'
import { and, eq, gte, lt, sql } from 'drizzle-orm'
import { db } from '@/lib/db'
import { courses, lessons, practiceRecords, sentences, users } from '@/lib/db/schema'
import { requireAdmin } from '@/lib/admin-auth'
import { parseLearningYear } from '@/lib/admin-learning-stats'
import { optionalAnalytics } from '@/lib/admin-content-analytics'
import { shanghaiDayStart, toShanghaiDateStr } from '@/lib/practice-stats'

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin()
  if (auth instanceof Response) return auth
  if (!db) return NextResponse.json({ error: 'DB not configured' }, { status: 500 })
  const { id } = await params
  const currentYear = Number(toShanghaiDateStr(new Date()).slice(0, 4))
  const year = parseLearningYear(new URL(request.url).searchParams.get('year'), currentYear)
  if (year === null) return NextResponse.json({ error: '无效年份' }, { status: 400 })
  const [user] = await db.select({ id: users.id }).from(users).where(eq(users.id, id)).limit(1)
  if (!user) return NextResponse.json({ error: '用户不存在' }, { status: 404 })
  const [totals, daily, courseRows] = await Promise.all([
    optionalAnalytics(db.select({ practiceCount: sql<number>`count(*)`, sentenceCount: sql<number>`count(distinct ${practiceRecords.sentenceId})`, learningDays: sql<number>`count(distinct date(${practiceRecords.createdAt}))`, lastPracticedAt: sql<string | null>`max(${practiceRecords.createdAt})` }).from(practiceRecords).where(eq(practiceRecords.userId, id))),
    optionalAnalytics(db.select({ date: sql<string>`date_format(${practiceRecords.createdAt}, '%Y-%m-%d')`, count: sql<number>`count(*)` }).from(practiceRecords).where(and(eq(practiceRecords.userId, id), gte(practiceRecords.createdAt, shanghaiDayStart(`${year}-01-01`)), lt(practiceRecords.createdAt, shanghaiDayStart(`${year + 1}-01-01`)))).groupBy(sql`date_format(${practiceRecords.createdAt}, '%Y-%m-%d')`).orderBy(sql`date_format(${practiceRecords.createdAt}, '%Y-%m-%d')`)),
    optionalAnalytics(db.select({ id: courses.id, title: courses.title, deletedAt: courses.deletedAt, count: sql<number>`count(*)`, lastPracticedAt: sql<string | null>`max(${practiceRecords.createdAt})` }).from(practiceRecords).leftJoin(sentences, eq(practiceRecords.sentenceId, sentences.id)).leftJoin(lessons, eq(sentences.lessonId, lessons.id)).leftJoin(courses, eq(lessons.courseId, courses.id)).where(eq(practiceRecords.userId, id)).groupBy(courses.id, courses.title, courses.deletedAt).orderBy(sql`max(${practiceRecords.createdAt}) desc`)),
  ])
  const total = totals.data?.[0]
  const courseCount = courseRows.data ? courseRows.data.filter(row => row.id !== null).length : null
  return NextResponse.json({ year, courseCount, stats: total ? { practiceCount: Number(total.practiceCount), sentenceCount: Number(total.sentenceCount), learningDays: Number(total.learningDays), courseCount, lastPracticedAt: total.lastPracticedAt ?? null } : null, daily: daily.data?.map(row => ({ date: row.date, count: Number(row.count) })) ?? null, courses: courseRows.data?.map(row => ({ ...row, count: Number(row.count) })) ?? null })
}
