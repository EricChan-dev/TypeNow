import { NextResponse } from 'next/server'
import { and, eq, gte, lt, sql } from 'drizzle-orm'
import { db } from '@/lib/db'
import { analyticsEvents, courses, lessons, practiceRecords, sentences, users } from '@/lib/db/schema'
import { requireAdmin } from '@/lib/admin-auth'
import { internalScopeWhere } from '@/lib/analytics-internal'
import { isAnalyticsDate, naturalDateRange, optionalAnalytics } from '@/lib/admin-content-analytics'
import { shanghaiDayStart, shiftShanghaiDate } from '@/lib/practice-stats'

export async function GET(request: Request) {
  const auth = await requireAdmin()
  if (auth instanceof Response) return auth
  if (!db) return NextResponse.json({ error: 'DB not configured' }, { status: 500 })
  const q = new URL(request.url).searchParams
  const section = q.get('section')
  if (!['course', 'module', 'users'].includes(section ?? '')) return NextResponse.json({ error: '无效分析类型' }, {status: 400})
  const fallback = naturalDateRange(30)
  const from = q.get('from') ?? fallback.from
  const to = q.get('to') ?? fallback.to
  if (!isAnalyticsDate(from) || !isAnalyticsDate(to) || from > to) return NextResponse.json({error:'无效日期范围'}, {status:400})
  const start = shanghaiDayStart(from), end = shanghaiDayStart(shiftShanghaiDate(to, 1))
  if (end.getTime() - start.getTime() > 366 * 86400000) return NextResponse.json({error:'日期范围最多 366 天'}, {status:400})
  const time = and(gte(practiceRecords.createdAt, start), lt(practiceRecords.createdAt, end))
  const external = sql`(${users.role} <> 'admin' AND (${users.signupChannel} IS NULL OR ${users.signupChannel} <> 'dev'))`
  if (section === 'course') {
    const where = and(time, q.get('includeReview') === '0' ? eq(practiceRecords.isReview, 0) : undefined, external)
    const base = () => db!.select({ id: courses.id, title: courses.title, deletedAt: courses.deletedAt, people: sql<number>`count(distinct ${practiceRecords.userId})`, count: sql<number>`count(*)` }).from(practiceRecords).innerJoin(users, eq(practiceRecords.userId, users.id)).leftJoin(sentences, eq(practiceRecords.sentenceId, sentences.id)).leftJoin(lessons, eq(sentences.lessonId, lessons.id)).leftJoin(courses, eq(lessons.courseId, courses.id)).where(where).groupBy(courses.id, courses.title, courses.deletedAt).orderBy(sql`count(distinct ${practiceRecords.userId}) desc`)
    const courseId = q.get('courseId')
    if (courseId) {
      const filter = and(where, eq(courses.id, courseId))
      const [daily, lessonRows] = await Promise.all([
        optionalAnalytics(db.select({date:sql<string>`date_format(${practiceRecords.createdAt}, '%Y-%m-%d')`,people:sql<number>`count(distinct ${practiceRecords.userId})`}).from(practiceRecords).innerJoin(users,eq(practiceRecords.userId,users.id)).leftJoin(sentences,eq(practiceRecords.sentenceId,sentences.id)).leftJoin(lessons,eq(sentences.lessonId,lessons.id)).leftJoin(courses,eq(lessons.courseId,courses.id)).where(filter).groupBy(sql`date_format(${practiceRecords.createdAt}, '%Y-%m-%d')`).orderBy(sql`date_format(${practiceRecords.createdAt}, '%Y-%m-%d')`)),
        optionalAnalytics(db.select({id:lessons.id,title:lessons.title,people:sql<number>`count(distinct ${practiceRecords.userId})`,count:sql<number>`count(*)`}).from(practiceRecords).innerJoin(users,eq(practiceRecords.userId,users.id)).leftJoin(sentences,eq(practiceRecords.sentenceId,sentences.id)).leftJoin(lessons,eq(sentences.lessonId,lessons.id)).leftJoin(courses,eq(lessons.courseId,courses.id)).where(filter).groupBy(lessons.id,lessons.title).orderBy(sql`count(distinct ${practiceRecords.userId}) desc`)),
      ])
      return NextResponse.json({from,to,daily:daily.data?.map(r=>({...r,people:Number(r.people)})) ?? null,lessons:lessonRows.data?.map(r=>({...r,people:Number(r.people),count:Number(r.count)})) ?? null})
    }
    const courseIdExpr = sql<string>`json_unquote(json_extract(${analyticsEvents.properties}, '$.courseId'))`
    const [rows, opens] = await Promise.all([
      optionalAnalytics(base()),
      optionalAnalytics(db.select({ id: courseIdExpr, title: courses.title, people: sql<number>`count(distinct coalesce(concat('v:', ${analyticsEvents.visitorId}), concat('u:', ${analyticsEvents.userId}), concat('s:', ${analyticsEvents.sessionId})))` }).from(analyticsEvents).leftJoin(courses, eq(courses.id, courseIdExpr)).where(and(eq(analyticsEvents.eventType, 'course_open'), gte(analyticsEvents.createdAt,start), lt(analyticsEvents.createdAt,end), internalScopeWhere('hide'))).groupBy(courseIdExpr, courses.title)),
    ])
    const openMap = new Map((opens.data ?? []).map(row => [row.id, Number(row.people)]))
    return NextResponse.json({from,to,practiceError:rows.error,openError:opens.error,opens:opens.data?.filter(row => row.id && row.id !== 'null').map(row => (row.title !== undefined ? {id:row.id,title:row.title,people:Number(row.people)} : {id:row.id,people:Number(row.people)})).sort((a,b)=>b.people-a.people) ?? null,rows:rows.data?.map(r => ({...r,people:Number(r.people),count:Number(r.count),openPeople:r.id && !opens.error ? (openMap.get(r.id) ?? 0) : null})) ?? null})
  }
  if (section === 'module') {
    // Keep SQL classification aligned with normalizePageModule for query/hash URLs.
    const normalizedPage = sql`regexp_replace(coalesce(${analyticsEvents.pageUrl}, ''), '[?#].*$', '')`
    const moduleExpr = sql<string>`CASE
      WHEN ${normalizedPage} = '/home/animation' OR ${normalizedPage} LIKE '/home/animation/%' THEN '视频跟练'
      WHEN ${normalizedPage} = '/home/learn' OR ${normalizedPage} LIKE '/home/learn/%' OR ${normalizedPage} = '/home/courses' OR ${normalizedPage} LIKE '/home/courses/%' THEN '课程学习'
      WHEN ${normalizedPage} = '/home/wordbook' OR ${normalizedPage} LIKE '/home/wordbook/%' THEN '单词本'
      WHEN ${normalizedPage} = '/home/study-plan' OR ${normalizedPage} LIKE '/home/study-plan/%' THEN '学习计划'
      WHEN ${normalizedPage} = '/home/ai-talk' OR ${normalizedPage} LIKE '/home/ai-talk/%' THEN 'AI 对话'
      ELSE '其他' END`
    const identity = sql`coalesce(concat('v:', ${analyticsEvents.visitorId}), concat('u:', ${analyticsEvents.userId}), concat('s:', ${analyticsEvents.sessionId}))`
    const filter = and(eq(analyticsEvents.eventType,'page_view'),gte(analyticsEvents.createdAt,start),lt(analyticsEvents.createdAt,end),internalScopeWhere('hide'))
    const [rows, trend] = await Promise.all([
      optionalAnalytics(db.select({module:moduleExpr, views:sql<number>`count(*)`, people:sql<number>`count(distinct ${identity})`, missing:sql<number>`sum(${identity} is null)`}).from(analyticsEvents).where(filter).groupBy(moduleExpr)),
      optionalAnalytics(db.select({module:moduleExpr, date:sql<string>`date_format(${analyticsEvents.createdAt}, '%Y-%m-%d')`,views:sql<number>`count(*)`}).from(analyticsEvents).where(filter).groupBy(moduleExpr,sql`date_format(${analyticsEvents.createdAt}, '%Y-%m-%d')`).orderBy(sql`date_format(${analyticsEvents.createdAt}, '%Y-%m-%d')`)),
    ])
    return NextResponse.json({from,to,trend:trend.data?.map(r=>({...r,views:Number(r.views)})) ?? null,rows:rows.data?.map(r=>({...r,views:Number(r.views),people:Number(r.people),missing:Number(r.missing)})).sort((a,b)=>b.people-a.people) ?? null})
  }
  const [activity, frequencies, identities, sources] = await Promise.all([
    optionalAnalytics(db.select({ date: sql<string>`date_format(${practiceRecords.createdAt}, '%Y-%m-%d')`, newUsers: sql<number>`count(distinct case when ${users.createdAt} >= ${start} then ${practiceRecords.userId} end)`, oldUsers: sql<number>`count(distinct case when ${users.createdAt} < ${start} then ${practiceRecords.userId} end)` }).from(practiceRecords).innerJoin(users,eq(practiceRecords.userId,users.id)).where(and(time,external)).groupBy(sql`date_format(${practiceRecords.createdAt}, '%Y-%m-%d')`)),
    optionalAnalytics(db.select({ user: practiceRecords.userId, days: sql<number>`count(distinct date(${practiceRecords.createdAt}))` }).from(practiceRecords).innerJoin(users,eq(practiceRecords.userId,users.id)).where(and(time,external)).groupBy(practiceRecords.userId)),
    optionalAnalytics(db.select({ member:users.isPro, expiry:users.proExpires, partner:users.isPartner, count:sql<number>`count(*)` }).from(users).where(external).groupBy(users.isPro,users.proExpires,users.isPartner)),
    optionalAnalytics(db.select({ channel:users.signupChannel,count:sql<number>`count(*)` }).from(users).where(external).groupBy(users.signupChannel)),
  ])
  const frequency = frequencies.data ? [0,0,0,0] : null
  for (const row of frequencies.data ?? []) {
    const days = Number(row.days)
    frequency![days === 1 ? 0 : days <= 3 ? 1 : days <= 6 ? 2 : 3]++
  }
  let members=0, partners=0, total=0
  for (const row of identities.data ?? []) { const n=Number(row.count); total+=n; if (row.partner) partners+=n; if (row.member && (!row.expiry || row.expiry > new Date())) members+=n }
  const sourceCounts = new Map<string, number>()
  for (const row of sources.data ?? []) {
    const channel = row.channel || '未知'
    sourceCounts.set(channel, (sourceCounts.get(channel) ?? 0) + Number(row.count))
  }
  return NextResponse.json({from,to,trend:activity.data?.map(row=>({date:row.date,newUsers:Number(row.newUsers),oldUsers:Number(row.oldUsers)})).sort((a,b)=>a.date.localeCompare(b.date)) ?? null,frequency,members:identities.error ? null : members,partners:identities.error ? null : partners,total:identities.error ? null : total,sources:sources.error ? null : Array.from(sourceCounts, ([channel,count]) => ({channel,count}))})
}
