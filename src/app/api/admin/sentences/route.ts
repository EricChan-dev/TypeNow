import { randomUUID } from "crypto"
import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { aliveSentence, deletedSentence } from "@/lib/soft-delete"
import { deletedCondition, deletedScope } from "@/lib/soft-delete-view"
import { courses, lessons, sentences } from "@/lib/db/schema"
import { requireAdmin } from "@/lib/admin-auth"
import { logAdminAction, sentenceAuditLabel } from "@/lib/admin-audit"
import { parsePagination } from "@/lib/pagination"
import { getCachedCount, invalidateCachedCount, STATS_KEYS } from "@/lib/stats-cache"
import { eq, like, or, and, sql, asc, desc, getTableColumns, type SQL } from "drizzle-orm"
import { analyzeSearchTerm, rejectMessage, toBooleanPhrase } from "@/lib/sentence-search"
import { checkAdminAiQuota } from "@/lib/admin-ai-quota"
import { queueKnowledgePreburn } from "@/lib/knowledge-preburn"

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (m) => `\\${m}`)
}

export async function GET(request: Request) {
  const auth = await requireAdmin()
  if (auth instanceof NextResponse) return auth
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })
  const database = db

  const { searchParams } = new URL(request.url)
  const { pageSize, offset } = parsePagination(searchParams)
  const search = (
    searchParams.get("q") ??
    searchParams.get("chinese") ??
    searchParams.get("english") ??
    ""
  ).trim()
  const lessonId = (searchParams.get("lessonId") ?? "").trim()

  let fulltextTerm: string | null = null

  if (search && !lessonId) {
    const analysis = analyzeSearchTerm(search)
    if (!analysis.globalSearchable) {
      return NextResponse.json(
        { error: rejectMessage(analysis), code: `query_${analysis.reason}` },
        { status: 400 },
      )
    }
    fulltextTerm = analysis.term
  }

  const view = deletedScope(searchParams.get("deleted"))
  const conditions: SQL[] = [deletedCondition(view, aliveSentence, deletedSentence)]
  if (lessonId) conditions.push(eq(sentences.lessonId, lessonId))
  if (search) {
    if (fulltextTerm) {
      conditions.push(
        sql`MATCH(${sentences.searchText}) AGAINST(${toBooleanPhrase(fulltextTerm)} IN BOOLEAN MODE)`,
      )
    } else {
      const escaped = escapeLike(search)
      const matched = or(
        like(sentences.chinese, `%${escaped}%`),
        like(sentences.english, `%${escaped}%`),
      )
      if (matched) conditions.push(matched)
    }
  }
  const where = and(...conditions)

  const orderBy = lessonId
    ? [asc(sentences.sortOrder), asc(sentences.createdAt), asc(sentences.id)]
    : [desc(sentences.createdAt), desc(sentences.id)]

  const rows = await database
    .select({
      ...getTableColumns(sentences),
      lessonTitle: lessons.title,
      courseId: lessons.courseId,
      courseTitle: courses.title,
    })
    .from(sentences)
    .leftJoin(lessons, eq(sentences.lessonId, lessons.id))
    .leftJoin(courses, eq(lessons.courseId, courses.id))
    .where(where)
    .limit(pageSize)
    .offset(offset)
    .orderBy(...orderBy)

  let total: number
  if (lessonId || view !== "normal" || search) {
    const [row] = await database
      .select({ total: sql<number>`count(*)` })
      .from(sentences)
      .where(where)
    total = Number(row?.total ?? 0)
  } else {
    const cached = await getCachedCount(STATS_KEYS.totalSentences, async () => {
      const [row] = await database
        .select({ total: sql<number>`count(*)` })
        .from(sentences)
        .where(aliveSentence)
      return Number(row?.total ?? 0)
    })
    if (cached === null) {
      // 缓存不可用时退回真实计数，同样必须过滤已软删除的句子
      const [row] = await database
        .select({ total: sql<number>`count(*)` })
        .from(sentences)
        .where(aliveSentence)
      total = Number(row?.total ?? 0)
    } else {
      total = cached
    }
  }

  return NextResponse.json({
    data: rows,
    total,
    orderedBy: lessonId ? "sortOrder" : "createdAt",
    totalIsCached: !(lessonId || view !== "normal" || search),
  })
}

export async function POST(request: Request) {
  try {
    const auth = await requireAdmin()
    if (auth instanceof NextResponse) return auth
    if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let body: any
    try {
      body = await request.json()
    } catch {
      return NextResponse.json({ error: "请求格式错误" }, { status: 400 })
    }

    const chinese = typeof body.chinese === "string" ? body.chinese : ""
    const english = typeof body.english === "string" ? body.english.trim() : ""
    if (!english) {
      return NextResponse.json({ error: "英文句子不能为空" }, { status: 400 })
    }

    const computedWordsCount = english.split(/\s+/).filter(Boolean).length
    const wordsCount =
      Number.isFinite(Number(body.wordsCount)) && Number(body.wordsCount) > 0
        ? Number(body.wordsCount)
        : computedWordsCount
    const category = body.category || null
    const difficulty = Number.isFinite(Number(body.difficulty)) ? Number(body.difficulty) : 1
    const tags = body.tags ?? null
    const lessonId = body.lessonId || null
    const words = body.words ?? null
    const chunks = body.chunks ?? null
    const sortOrder = Number.isFinite(Number(body.sortOrder)) ? Number(body.sortOrder) : 0
    const dependencyAnalysis = body.dependencyAnalysis ?? null

    const id = randomUUID()
    await db.insert(sentences).values({
      id,
      chinese,
      english,
      wordsCount,
      category,
      difficulty,
      tags,
      lessonId,
      words,
      chunks,
      sortOrder,
      dependencyAnalysis,
    })

    await invalidateCachedCount(STATS_KEYS.totalSentences)
    const [row] = await db.select().from(sentences).where(eq(sentences.id, id)).limit(1)
    await logAdminAction(auth, {
      action: "create",
      targetType: "sentence",
      targetId: id,
      targetLabel: sentenceAuditLabel(chinese),
      detail: { chinese, english, lessonId, sortOrder },
    }, request)

    // 讲解预烧（同 materials/save）：fire-and-forget；配额超限只跳过预烧
    const preburnQuota = checkAdminAiQuota("knowledge-preburn", auth.userId)
    if (preburnQuota.allowed) {
      queueKnowledgePreburn([english])
    } else {
      console.warn("[knowledge-preburn] 配额超限，跳过预烧:", preburnQuota.message)
    }

    return NextResponse.json({ data: row }, { status: 201 })
  } catch (e) {
    console.error("[admin/sentences POST]", e)
    return NextResponse.json({ error: "创建句子失败" }, { status: 500 })
  }
}
