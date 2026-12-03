import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { restoreSentence, softDeleteSentence } from "@/lib/soft-delete"
import { sentences } from "@/lib/db/schema"
import { requireAdmin } from "@/lib/admin-auth"
import { diffAuditFields, logAdminAction, sentenceAuditLabel } from "@/lib/admin-audit"
import { eq } from "drizzle-orm"

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin()
  if (auth instanceof NextResponse) return auth
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const { id } = await params
  const [row] = await db.select().from(sentences).where(eq(sentences.id, id)).limit(1)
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

    const [before] = await db.select().from(sentences).where(eq(sentences.id, id)).limit(1)
    if (!before) return NextResponse.json({ error: "Not found" }, { status: 404 })

    const updates: Record<string, unknown> = {}
    if (body.chinese !== undefined) updates.chinese = body.chinese
    if (body.english !== undefined) updates.english = body.english
    if (body.wordsCount !== undefined) updates.wordsCount = body.wordsCount
    if (body.category !== undefined) updates.category = body.category || null
    if (body.difficulty !== undefined) updates.difficulty = body.difficulty
    if (body.tags !== undefined) updates.tags = body.tags
    if (body.lessonId !== undefined) updates.lessonId = body.lessonId || null
    if (body.words !== undefined) updates.words = body.words
    if (body.chunks !== undefined) updates.chunks = body.chunks
    if (body.sortOrder !== undefined) updates.sortOrder = body.sortOrder
    if (body.dependencyAnalysis !== undefined) updates.dependencyAnalysis = body.dependencyAnalysis

    if (Object.keys(updates).length === 0) {
      return NextResponse.json({ error: "没有可更新的字段" }, { status: 400 })
    }

    await db.update(sentences).set(updates).where(eq(sentences.id, id))
    const [row] = await db.select().from(sentences).where(eq(sentences.id, id)).limit(1)

    await logAdminAction(auth, {
      action: "update",
      targetType: "sentence",
      targetId: id,
      targetLabel: sentenceAuditLabel(row?.chinese ?? before.chinese),
      detail: diffAuditFields(before, row, [
        "chinese",
        "english",
        "wordsCount",
        "category",
        "difficulty",
        "tags",
        "lessonId",
        "sortOrder",
        "dependencyAnalysis",
      ]),
    }, request)

    return NextResponse.json({ data: row })
  } catch (e) {
    console.error("[admin/sentences/[id] PUT]", e)
    return NextResponse.json({ error: "更新句子失败" }, { status: 500 })
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin()
  if (auth instanceof NextResponse) return auth
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const { id } = await params
  const [before] = await db.select().from(sentences).where(eq(sentences.id, id)).limit(1)
  const ok = await softDeleteSentence(id)
  if (!ok) return NextResponse.json({ error: "句子不存在或已在回收站" }, { status: 404 })
  await logAdminAction(auth, {
    action: "delete",
    targetType: "sentence",
    targetId: id,
    targetLabel: sentenceAuditLabel(before?.chinese),
  }, request)
  return NextResponse.json({ data: { id, deleted: true } })
}

/** 从回收站恢复句子。 */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin()
  if (auth instanceof NextResponse) return auth
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const { id } = await params
  const [before] = await db.select().from(sentences).where(eq(sentences.id, id)).limit(1)
  const ok = await restoreSentence(id)
  if (!ok) return NextResponse.json({ error: "句子不存在或未被删除" }, { status: 404 })
  await logAdminAction(auth, {
    action: "restore",
    targetType: "sentence",
    targetId: id,
    targetLabel: sentenceAuditLabel(before?.chinese),
  }, request)
  return NextResponse.json({ data: { id, restored: true } })
}
