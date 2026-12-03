import { randomUUID } from "crypto"
import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { aliveCourse, deletedCourse } from "@/lib/soft-delete"
import { deletedCondition, deletedScope } from "@/lib/soft-delete-view"
import { courses } from "@/lib/db/schema"
import { requireAdmin } from "@/lib/admin-auth"
import { logAdminAction } from "@/lib/admin-audit"
import { MAX_PAGE, toPositiveInt } from "@/lib/pagination"
import { invalidateCachedCount, STATS_KEYS } from "@/lib/stats-cache"
import { desc, eq, or, like, sql, getTableColumns, type SQL, and } from "drizzle-orm"

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (m) => `\\${m}`)
}

export async function GET(request: Request) {
  const auth = await requireAdmin()
  if (auth instanceof NextResponse) return auth
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const { searchParams } = new URL(request.url)
  const page = toPositiveInt(
    searchParams.get("current") ?? searchParams.get("page"),
    1,
    MAX_PAGE,
  )
  // 支持课时/教材选择下拉请求 pageSize=200
  const pageSize = toPositiveInt(
    searchParams.get("pageSize") ?? searchParams.get("size"),
    20,
    200,
  )
  const offset = (page - 1) * pageSize

  const q = (searchParams.get("q") ?? searchParams.get("search") ?? "").trim().slice(0, 64)
  const categoryKey = (searchParams.get("categoryKey") ?? "").trim()
  const isPublishedParam = (searchParams.get("isPublished") ?? "").trim()
  const sourceParam = (searchParams.get("source") ?? "").trim()

  // 删除视图：默认只看未删除的（normal），deleted=only 只看回收站，deleted=all 全部。
  const deletedView = deletedScope(searchParams.get("deleted"))
  const conds: SQL[] = [deletedCondition(deletedView, aliveCourse, deletedCourse)]

  if (q) {
    const escaped = escapeLike(q)
    const matched = or(
      like(courses.title, `%${escaped}%`),
      like(courses.description, `%${escaped}%`),
      like(courses.sourceName, `%${escaped}%`),
    )
    if (matched) conds.push(matched)
  }

  if (categoryKey && categoryKey !== "all") {
    conds.push(eq(courses.categoryKey, categoryKey))
  }

  if (isPublishedParam === "0" || isPublishedParam === "1") {
    conds.push(eq(courses.isPublished, Number(isPublishedParam)))
  }

  if (sourceParam === "official" || sourceParam === "user") {
    conds.push(eq(courses.source, sourceParam))
  }

  const where: SQL | undefined = and(...conds)

  const [rows, [{ total }]] = await Promise.all([
    db
      .select({
        ...getTableColumns(courses),
        lessonCount: sql<number>`(SELECT COUNT(*) FROM lessons WHERE lessons.course_id = ${courses.id} AND lessons.deleted_at IS NULL)`,
      })
      .from(courses)
      .where(where)
      .orderBy(desc(courses.createdAt))
      .limit(pageSize)
      .offset(offset),
    db.select({ total: sql<number>`count(*)` }).from(courses).where(where),
  ])

  const normalizedRows = rows.map((r) => ({
    ...r,
    lessonCount: Number(r.lessonCount ?? 0),
  }))

  return NextResponse.json({ data: normalizedRows, total: Number(total ?? 0) })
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

    const title = typeof body.title === "string" ? body.title.trim() : ""
    if (!title) {
      return NextResponse.json({ error: "课程标题不能为空" }, { status: 400 })
    }

    const description = body.description ?? null
    const coverUrl = body.coverUrl ?? null
    const source: "official" | "user" = body.source === "user" ? "user" : "official"
    const sourceName = (typeof body.sourceName === "string" && body.sourceName.trim()) || "官方"
    const sourceAvatar = body.sourceAvatar ?? null
    const categoryKey = body.categoryKey || null
    const subCategoryKey = body.subCategoryKey || null
    const textbookVersion = body.textbookVersion || null
    const editionTag = body.editionTag || null
    const contentType: "text" | "video" = body.contentType === "video" ? "video" : "text"
    const isPublished = body.isPublished == null ? 0 : Number(Boolean(body.isPublished))

    const id = randomUUID()
    await db.insert(courses).values({
      id,
      title,
      description,
      coverUrl,
      source,
      sourceName,
      sourceAvatar,
      categoryKey,
      subCategoryKey,
      textbookVersion,
      editionTag,
      contentType,
      isPublished,
      createdBy: auth.userId,
    })

    await invalidateCachedCount(STATS_KEYS.totalCourses)

    const [row] = await db.select().from(courses).where(eq(courses.id, id)).limit(1)
    await logAdminAction(auth, {
      action: "create",
      targetType: "course",
      targetId: id,
      targetLabel: title,
      detail: {
        title,
        source,
        sourceName,
        categoryKey,
        subCategoryKey,
        textbookVersion,
        editionTag,
        contentType,
        isPublished,
      },
    }, request)
    return NextResponse.json({ data: row }, { status: 201 })
  } catch (e) {
    console.error("[admin/courses POST]", e)
    return NextResponse.json({ error: "创建课程失败" }, { status: 500 })
  }
}
