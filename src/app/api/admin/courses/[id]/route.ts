import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { aliveLesson, restoreCourse, softDeleteCourse } from "@/lib/soft-delete"
import { courses, lessons } from "@/lib/db/schema"
import { requireAdmin } from "@/lib/admin-auth"
import { diffAuditFields, logAdminAction } from "@/lib/admin-audit"
import { invalidateCachedCount, STATS_KEYS } from "@/lib/stats-cache"
import { and, asc, eq } from "drizzle-orm"

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin()
  if (auth instanceof NextResponse) return auth
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const { id } = await params
  const [row] = await db.select().from(courses).where(eq(courses.id, id)).limit(1)
  if (!row) return NextResponse.json({ error: "Not found" }, { status: 404 })

  // 必须过滤掉已软删的课时（aliveLesson），否则课程详情里删掉的章节刷新后还会一直出现
  const courseLessons = await db
    .select()
    .from(lessons)
    .where(and(eq(lessons.courseId, id), aliveLesson))
    .orderBy(asc(lessons.sortOrder), asc(lessons.id))

  return NextResponse.json({ data: { ...row, lessons: courseLessons } })
}

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const auth = await requireAdmin()
    if (auth instanceof NextResponse) return auth
    if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

    const { id } = await params
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let body: any
    try {
      body = await request.json()
    } catch {
      return NextResponse.json({ error: "请求格式错误" }, { status: 400 })
    }

    const [before] = await db.select().from(courses).where(eq(courses.id, id)).limit(1)
    if (!before) return NextResponse.json({ error: "Not found" }, { status: 404 })

    const updates: Record<string, unknown> = {}
    if (body.title !== undefined) {
      const trimmed = String(body.title ?? "").trim()
      if (!trimmed) return NextResponse.json({ error: "课程标题不能为空" }, { status: 400 })
      updates.title = trimmed
    }
    if (body.description !== undefined) updates.description = body.description ?? null
    if (body.coverUrl !== undefined) updates.coverUrl = body.coverUrl ?? null
    if (body.source !== undefined) updates.source = body.source === "user" ? "user" : "official"
    if (body.sourceName !== undefined) updates.sourceName = body.sourceName || "官方"
    if (body.sourceAvatar !== undefined) updates.sourceAvatar = body.sourceAvatar ?? null
    if (body.categoryKey !== undefined) updates.categoryKey = body.categoryKey || null
    if (body.subCategoryKey !== undefined) updates.subCategoryKey = body.subCategoryKey || null
    if (body.textbookVersion !== undefined) updates.textbookVersion = body.textbookVersion || null
    if (body.editionTag !== undefined) updates.editionTag = body.editionTag || null
    if (body.contentType !== undefined) {
      updates.contentType = body.contentType === "video" ? "video" : "text"
    }
    if (body.isPublished !== undefined) {
      updates.isPublished = Number(Boolean(body.isPublished))
    }

    if (Object.keys(updates).length === 0) {
      return NextResponse.json({ error: "没有可更新的字段" }, { status: 400 })
    }

    await db.update(courses).set(updates).where(eq(courses.id, id))

    if (updates.isPublished !== undefined && updates.isPublished !== before.isPublished) {
      await invalidateCachedCount(STATS_KEYS.totalCourses)
    }

    const [row] = await db.select().from(courses).where(eq(courses.id, id)).limit(1)

    await logAdminAction(auth, {
      action: "update",
      targetType: "course",
      targetId: id,
      targetLabel: row?.title ?? before.title,
      detail: diffAuditFields(before, row, [
        "title",
        "description",
        "coverUrl",
        "source",
        "sourceName",
        "sourceAvatar",
        "categoryKey",
        "subCategoryKey",
        "textbookVersion",
        "editionTag",
        "contentType",
        "isPublished",
      ]),
    }, request)

    return NextResponse.json({ data: row })
  } catch (e) {
    console.error("[admin/courses/[id] PUT]", e)
    return NextResponse.json({ error: "更新课程失败" }, { status: 500 })
  }
}

/**
 * 软删除课程（**级联**标记它的课时与句子，见 lib/soft-delete）。
 */
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin()
  if (auth instanceof NextResponse) return auth
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const { id } = await params
  const [before] = await db.select().from(courses).where(eq(courses.id, id)).limit(1)
  const impact = await softDeleteCourse(id)
  if (!impact) {
    return NextResponse.json({ error: "课程不存在或已在回收站" }, { status: 404 })
  }
  await logAdminAction(auth, {
    action: "delete",
    targetType: "course",
    targetId: id,
    targetLabel: before?.title ?? null,
    detail: { impact },
  }, request)
  return NextResponse.json({ data: { id, deleted: true, impact } })
}

/** 从回收站恢复课程（连同同批次的课时与句子）。 */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin()
  if (auth instanceof NextResponse) return auth
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const { id } = await params
  const [before] = await db.select().from(courses).where(eq(courses.id, id)).limit(1)
  const impact = await restoreCourse(id)
  if (!impact) return NextResponse.json({ error: "课程不存在或未被删除" }, { status: 404 })
  await logAdminAction(auth, {
    action: "restore",
    targetType: "course",
    targetId: id,
    targetLabel: before?.title ?? null,
    detail: { impact },
  }, request)
  return NextResponse.json({ data: { id, restored: true, impact } })
}
