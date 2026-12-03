import { randomUUID } from "crypto"
import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { aliveLesson, deletedLesson } from "@/lib/soft-delete"
import { deletedCondition, deletedScope } from "@/lib/soft-delete-view"
import { courses, lessons } from "@/lib/db/schema"
import { requireAdmin } from "@/lib/admin-auth"
import { logAdminAction } from "@/lib/admin-audit"
import { parsePagination } from "@/lib/pagination"
import { invalidateCachedCount, STATS_KEYS } from "@/lib/stats-cache"
import { and, asc, desc, eq, or, like, sql, getTableColumns, type SQL } from "drizzle-orm"

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (m) => `\\${m}`)
}

export async function GET(request: Request) {
  const auth = await requireAdmin()
  if (auth instanceof NextResponse) return auth
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const { searchParams } = new URL(request.url)
  const courseId = (searchParams.get("courseId") ?? "").trim()
  const { pageSize, offset } = parsePagination(searchParams, 50)

  const q = (searchParams.get("q") ?? "").trim().slice(0, 64)

  const deletedView = deletedScope(searchParams.get("deleted"))
  const conds: SQL[] = [deletedCondition(deletedView, aliveLesson, deletedLesson)]
  if (courseId) conds.push(eq(lessons.courseId, courseId))
  if (q) {
    const escaped = escapeLike(q)
    const matched = or(like(lessons.title, `%${escaped}%`), like(lessons.summary, `%${escaped}%`))
    if (matched) conds.push(matched)
  }
  const where: SQL | undefined =
    conds.length === 0 ? undefined : conds.length === 1 ? conds[0] : and(...conds)

  // 传了 courseId 时按课内顺序排列；未传 courseId 时按最新创建排（避免把全库所有第 1 课混在一起）
  const orderBy = courseId
    ? [asc(lessons.sortOrder), asc(lessons.id)]
    : [desc(lessons.createdAt), desc(lessons.id)]

  const [rows, [{ total }]] = await Promise.all([
    db
      .select({ ...getTableColumns(lessons), courseTitle: courses.title })
      .from(lessons)
      .leftJoin(courses, eq(lessons.courseId, courses.id))
      .where(where)
      .orderBy(...orderBy)
      .limit(pageSize)
      .offset(offset),
    db.select({ total: sql<number>`count(*)` }).from(lessons).where(where),
  ])

  return NextResponse.json({ data: rows, total: Number(total ?? 0) })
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

    const courseId = typeof body.courseId === "string" ? body.courseId.trim() : ""
    const title = typeof body.title === "string" ? body.title.trim() : ""
    if (!courseId) {
      return NextResponse.json({ error: "请选择所属课程" }, { status: 400 })
    }
    if (!title) {
      return NextResponse.json({ error: "课时名称不能为空" }, { status: 400 })
    }

    const titleZh = typeof body.titleZh === "string" ? body.titleZh.trim() || null : null
    const summary = body.summary ?? null
    const sortOrder = Number.isFinite(Number(body.sortOrder)) ? Number(body.sortOrder) : 0

    const id = randomUUID()
    await db.insert(lessons).values({ id, courseId, title, titleZh, summary, sortOrder })
    await invalidateCachedCount(STATS_KEYS.totalLessons)

    const [row] = await db.select().from(lessons).where(eq(lessons.id, id)).limit(1)
    await logAdminAction(auth, {
      action: "create",
      targetType: "lesson",
      targetId: id,
      targetLabel: title,
      detail: { courseId, title, titleZh, sortOrder },
    }, request)
    return NextResponse.json({ data: row }, { status: 201 })
  } catch (e) {
    console.error("[admin/lessons POST]", e)
    return NextResponse.json({ error: "创建课时失败" }, { status: 500 })
  }
}
