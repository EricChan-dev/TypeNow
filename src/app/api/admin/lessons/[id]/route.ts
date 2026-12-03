import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { restoreLesson, softDeleteLesson } from "@/lib/soft-delete"
import { lessons } from "@/lib/db/schema"
import { requireAdmin } from "@/lib/admin-auth"
import { diffAuditFields, logAdminAction } from "@/lib/admin-audit"
import { eq } from "drizzle-orm"

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin()
  if (auth instanceof NextResponse) return auth
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const { id } = await params
  const [row] = await db.select().from(lessons).where(eq(lessons.id, id)).limit(1)
  if (!row) return NextResponse.json({ error: "Not found" }, { status: 404 })

  return NextResponse.json({ data: row })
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

    const [before] = await db.select().from(lessons).where(eq(lessons.id, id)).limit(1)
    if (!before) return NextResponse.json({ error: "Not found" }, { status: 404 })

    const updates: Record<string, unknown> = {}
    if (body.courseId !== undefined) {
      const cid = String(body.courseId ?? "").trim()
      if (!cid) return NextResponse.json({ error: "所属课程不能为空" }, { status: 400 })
      updates.courseId = cid
    }
    if (body.title !== undefined) {
      const trimmed = String(body.title ?? "").trim()
      if (!trimmed) return NextResponse.json({ error: "课时名称不能为空" }, { status: 400 })
      updates.title = trimmed
    }
    if (body.titleZh !== undefined) {
      updates.titleZh = typeof body.titleZh === "string" ? body.titleZh.trim() || null : null
    }
    if (body.summary !== undefined) {
      updates.summary = body.summary ?? null
    }
    if (body.sortOrder !== undefined) {
      updates.sortOrder = Number.isFinite(Number(body.sortOrder)) ? Number(body.sortOrder) : 0
    }

    if (Object.keys(updates).length === 0) {
      return NextResponse.json({ error: "没有可更新的字段" }, { status: 400 })
    }

    await db.update(lessons).set(updates).where(eq(lessons.id, id))
    const [row] = await db.select().from(lessons).where(eq(lessons.id, id)).limit(1)

    await logAdminAction(auth, {
      action: "update",
      targetType: "lesson",
      targetId: id,
      targetLabel: row?.title ?? before.title,
      detail: diffAuditFields(before, row, ["courseId", "title", "titleZh", "summary", "sortOrder"]),
    }, request)

    return NextResponse.json({ data: row })
  } catch (e) {
    console.error("[admin/lessons/[id] PUT]", e)
    return NextResponse.json({ error: "更新课时失败" }, { status: 500 })
  }
}

/** 软删除课时并级联标记它的句子，见 lib/soft-delete。恢复走 PATCH。 */
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin()
  if (auth instanceof NextResponse) return auth
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const { id } = await params
  const [before] = await db.select().from(lessons).where(eq(lessons.id, id)).limit(1)
  const impact = await softDeleteLesson(id)
  if (!impact) return NextResponse.json({ error: "课时不存在或已在回收站" }, { status: 404 })
  await logAdminAction(auth, {
    action: "delete",
    targetType: "lesson",
    targetId: id,
    targetLabel: before?.title ?? null,
    detail: { impact },
  }, request)
  return NextResponse.json({ data: { id, deleted: true, impact } })
}

/** 从回收站恢复课时（连同同批次的句子）。 */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin()
  if (auth instanceof NextResponse) return auth
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const { id } = await params
  const [before] = await db.select().from(lessons).where(eq(lessons.id, id)).limit(1)
  const impact = await restoreLesson(id)
  if (!impact) return NextResponse.json({ error: "课时不存在或未被删除" }, { status: 404 })
  await logAdminAction(auth, {
    action: "restore",
    targetType: "lesson",
    targetId: id,
    targetLabel: before?.title ?? null,
    detail: { impact },
  }, request)
  return NextResponse.json({ data: { id, restored: true, impact } })
}
