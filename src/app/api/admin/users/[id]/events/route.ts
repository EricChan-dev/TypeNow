import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { analyticsEvents, courses, lessons, sentences } from "@/lib/db/schema"
import { requireAdmin } from "@/lib/admin-auth"
import { parsePagination } from "@/lib/pagination"
import {
  ALLOWED_EVENTS,
  EVENT_CATEGORIES,
  EVENT_META,
  type EventCategory,
} from "@/lib/analytics-events"
import { and, asc, desc, eq, inArray, sql, type SQL } from "drizzle-orm"

interface EventEntityHints {
  courseId?: string
  lessonId?: string
  sentenceId?: string
  /** 0-based 句序（如 lesson_exit 的 properties.index） */
  sentenceIndex?: number
}

export interface ResolvedEventEntities {
  course?: { id: string; title: string }
  lesson?: { id: string; courseId: string; title: string; sortOrder: number }
  sentence?: { id: string; lessonId: string; sortOrder: number; english: string; chinese: string }
}

function asNonEmptyId(v: unknown): string | undefined {
  if (typeof v !== "string") return undefined
  const s = v.trim()
  if (!s || s.length > 64 || s === "checkout" || s === "session" || s === "workbench") return undefined
  return s
}

function asNonNegInt(v: unknown): number | undefined {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN
  if (!Number.isInteger(n) || n < 0) return undefined
  return n
}

/** 从 properties 与 pageUrl 双重提取课程 / 课时 / 句子线索。 */
function extractEntityHints(
  pageUrl: string | null | undefined,
  props: Record<string, unknown> | null | undefined,
): EventEntityHints {
  const hints: EventEntityHints = {}

  if (props) {
    hints.courseId = asNonEmptyId(props.courseId) ?? asNonEmptyId(props.course_id)
    hints.lessonId = asNonEmptyId(props.lessonId) ?? asNonEmptyId(props.lesson_id)
    hints.sentenceId = asNonEmptyId(props.sentenceId) ?? asNonEmptyId(props.sentence_id)
    hints.sentenceIndex = asNonNegInt(props.index) ?? asNonNegInt(props.sentenceIndex)
  }

  if (pageUrl) {
    let pathname = pageUrl
    let searchParams: URLSearchParams | null = null
    try {
      const u = pageUrl.startsWith("http")
        ? new URL(pageUrl)
        : new URL(pageUrl, "https://local.invalid")
      pathname = u.pathname
      searchParams = u.searchParams
    } catch {
      pathname = pageUrl.split("?")[0] ?? pageUrl
    }

    // /home/learn/:courseId/:lessonId 或 /home/animation/:courseId/:lessonId
    const learnMatch = pathname.match(/^\/home\/(?:learn|animation)\/([^/]+)(?:\/([^/]+))?/)
    if (learnMatch) {
      if (!hints.courseId) hints.courseId = asNonEmptyId(learnMatch[1])
      if (!hints.lessonId && learnMatch[2]) hints.lessonId = asNonEmptyId(learnMatch[2])
    } else {
      // /home/courses/:courseId 或 /home/store/:courseId
      const courseMatch = pathname.match(/^\/home\/(?:courses|store)\/([^/]+)/)
      if (courseMatch && !hints.courseId) {
        hints.courseId = asNonEmptyId(courseMatch[1])
      }
    }

    if (searchParams) {
      if (!hints.courseId) hints.courseId = asNonEmptyId(searchParams.get("courseId"))
      if (!hints.lessonId) hints.lessonId = asNonEmptyId(searchParams.get("lessonId"))
      if (!hints.sentenceId) hints.sentenceId = asNonEmptyId(searchParams.get("sentenceId"))
    }
  }

  return hints
}

/**
 * 某个用户的埋点记录（后台用户详情页的「他到底干了什么」）。
 *
 * 这是「从报表/列表钻取到具体人」的落点：支付订单与用户列表都能点进用户详情，
 * 详情页再把这个人产生过的埋点按时间倒序列出来。
 *
 * 支持按事件类型（`event`）或事件分类（`category`）过滤，并一并返回该用户
 * 全量事件分布（`eventCounts` / `categoryCounts`），供详情页渲染转化漏斗与分类分布。
 * 同时批量解析每条埋点关联的具体课程、课时与句子（`resolved`），支持后台一键直达。
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin()
  if (auth instanceof NextResponse) return auth
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const { id } = await params
  const { searchParams } = new URL(request.url)
  const { pageSize, offset } = parsePagination(searchParams, 20)
  const event = (searchParams.get("event") ?? "").trim().slice(0, 100)
  const category = (searchParams.get("category") ?? "").trim() as EventCategory | ""

  const conds: SQL[] = [eq(analyticsEvents.userId, id)]
  if (event) {
    conds.push(eq(analyticsEvents.eventType, event))
  } else if (category && (EVENT_CATEGORIES as readonly string[]).includes(category)) {
    const catEvents = ALLOWED_EVENTS.filter((ev) => EVENT_META[ev].category === category)
    if (catEvents.length > 0) {
      conds.push(inArray(analyticsEvents.eventType, [...catEvents]))
    }
  }
  const where: SQL = conds.length === 1 ? conds[0] : (and(...conds) as SQL)

  const [rows, [{ total }], grouped] = await Promise.all([
    db
      .select()
      .from(analyticsEvents)
      .where(where)
      .orderBy(desc(analyticsEvents.createdAt))
      .limit(pageSize)
      .offset(offset),
    db.select({ total: sql<number>`count(*)` }).from(analyticsEvents).where(where),
    db
      .select({
        eventType: analyticsEvents.eventType,
        n: sql<number>`count(*)`,
      })
      .from(analyticsEvents)
      .where(eq(analyticsEvents.userId, id))
      .groupBy(analyticsEvents.eventType),
  ])

  // ── 批量解析本页埋点关联的课程 / 课时 / 句子 ─────────────────────────────
  const rowHints = rows.map((r) =>
    extractEntityHints(r.pageUrl, r.properties as Record<string, unknown> | null),
  )

  const courseIds = new Set<string>()
  const lessonIds = new Set<string>()
  const sentenceIds = new Set<string>()
  const lessonIdsForSentenceLookup = new Set<string>()

  for (const h of rowHints) {
    if (h.courseId) courseIds.add(h.courseId)
    if (h.lessonId) lessonIds.add(h.lessonId)
    if (h.sentenceId) sentenceIds.add(h.sentenceId)
    if (!h.sentenceId && h.lessonId && h.sentenceIndex !== undefined) {
      lessonIdsForSentenceLookup.add(h.lessonId)
    }
  }

  // 先查句子（按 id + 按 lessonId）与课时
  const [directSentences, indexedSentences, lessonRows] = await Promise.all([
    sentenceIds.size > 0
      ? db
          .select({
            id: sentences.id,
            lessonId: sentences.lessonId,
            sortOrder: sentences.sortOrder,
            english: sentences.english,
            chinese: sentences.chinese,
          })
          .from(sentences)
          .where(inArray(sentences.id, [...sentenceIds]))
      : Promise.resolve([]),
    lessonIdsForSentenceLookup.size > 0
      ? db
          .select({
            id: sentences.id,
            lessonId: sentences.lessonId,
            sortOrder: sentences.sortOrder,
            english: sentences.english,
            chinese: sentences.chinese,
          })
          .from(sentences)
          .where(inArray(sentences.lessonId, [...lessonIdsForSentenceLookup]))
          .orderBy(asc(sentences.sortOrder))
      : Promise.resolve([]),
    lessonIds.size > 0
      ? db
          .select({
            id: lessons.id,
            courseId: lessons.courseId,
            title: lessons.title,
            titleZh: lessons.titleZh,
            sortOrder: lessons.sortOrder,
          })
          .from(lessons)
          .where(inArray(lessons.id, [...lessonIds]))
      : Promise.resolve([]),
  ])

  const sentenceById = new Map(directSentences.map((s) => [s.id, s]))
  const sentencesByLesson = new Map<string, typeof indexedSentences>()
  for (const s of indexedSentences) {
    if (!s.lessonId) continue
    const arr = sentencesByLesson.get(s.lessonId) ?? []
    arr.push(s)
    sentencesByLesson.set(s.lessonId, arr)
  }

  // 从已查到的直接句子里反补缺失的 lessonId
  const extraLessonIds = new Set<string>()
  for (const s of directSentences) {
    if (s.lessonId && !lessonIds.has(s.lessonId)) extraLessonIds.add(s.lessonId)
  }
  const extraLessonRows =
    extraLessonIds.size > 0
      ? await db
          .select({
            id: lessons.id,
            courseId: lessons.courseId,
            title: lessons.title,
            titleZh: lessons.titleZh,
            sortOrder: lessons.sortOrder,
          })
          .from(lessons)
          .where(inArray(lessons.id, [...extraLessonIds]))
      : []

  const lessonById = new Map([...lessonRows, ...extraLessonRows].map((l) => [l.id, l]))

  // 从课时反补缺失的 courseId，再一次查齐课程
  for (const l of lessonById.values()) {
    if (l.courseId) courseIds.add(l.courseId)
  }
  const courseRows =
    courseIds.size > 0
      ? await db
          .select({ id: courses.id, title: courses.title })
          .from(courses)
          .where(inArray(courses.id, [...courseIds]))
      : []
  const courseById = new Map(courseRows.map((c) => [c.id, c]))

  const enrichedRows = rows.map((r, i) => {
    const h = rowHints[i]
    const resolved: ResolvedEventEntities = {}

    let sentenceRow = h.sentenceId ? sentenceById.get(h.sentenceId) : undefined
    if (!sentenceRow && h.lessonId && h.sentenceIndex !== undefined) {
      const list = sentencesByLesson.get(h.lessonId)
      if (list && list.length > 0) {
        sentenceRow = list[h.sentenceIndex] ?? list.find((s) => s.sortOrder === h.sentenceIndex)
      }
    }

    const effectiveLessonId = h.lessonId ?? sentenceRow?.lessonId ?? undefined
    const lessonRow = effectiveLessonId ? lessonById.get(effectiveLessonId) : undefined
    const effectiveCourseId = h.courseId ?? lessonRow?.courseId ?? undefined
    const courseRow = effectiveCourseId ? courseById.get(effectiveCourseId) : undefined

    if (courseRow) {
      resolved.course = { id: courseRow.id, title: courseRow.title }
    }
    if (lessonRow) {
      resolved.lesson = {
        id: lessonRow.id,
        courseId: lessonRow.courseId,
        title: lessonRow.titleZh ? `${lessonRow.title}（${lessonRow.titleZh}）` : lessonRow.title,
        sortOrder: lessonRow.sortOrder,
      }
    }
    if (sentenceRow && sentenceRow.lessonId) {
      resolved.sentence = {
        id: sentenceRow.id,
        lessonId: sentenceRow.lessonId,
        sortOrder: sentenceRow.sortOrder,
        english: sentenceRow.english,
        chinese: sentenceRow.chinese,
      }
    }

    return Object.keys(resolved).length > 0 ? { ...r, resolved } : r
  })

  const eventCounts: Record<string, number> = {}
  const categoryCounts: Record<EventCategory, number> = {
    traffic: 0,
    account: 0,
    learning: 0,
    payment: 0,
  }
  for (const g of grouped) {
    const cnt = Number(g.n) || 0
    eventCounts[g.eventType] = cnt
    const meta = EVENT_META[g.eventType as keyof typeof EVENT_META]
    if (meta) {
      categoryCounts[meta.category] += cnt
    }
  }

  return NextResponse.json({
    data: enrichedRows,
    total: Number(total),
    eventCounts,
    categoryCounts,
  })
}
