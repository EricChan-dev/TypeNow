import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { userFeedback } from "@/lib/db/schema"
import { requireAdmin } from "@/lib/admin-auth"
import { logAdminAction } from "@/lib/admin-audit"
import { notifyFeedbackResolved } from "@/lib/oa-notify"
import { pushNotice } from "@/lib/notices"
import { trustedRequestOrigin } from "@/lib/request-origin"
import { isFeedbackStatus } from "@/lib/feedback"
import { eq } from "drizzle-orm"

const MAX_NOTE = 500

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin()
  if (auth instanceof NextResponse) return auth
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const { id } = await params
  const [row] = await db.select().from(userFeedback).where(eq(userFeedback.id, id)).limit(1)
  if (!row) return NextResponse.json({ error: "Not found" }, { status: 404 })
  return NextResponse.json({ data: row })
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin()
  if (auth instanceof NextResponse) return auth
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })
  const database = db

  const { id } = await params
  const body = await request.json().catch(() => ({}))
  const { status, adminNote } = body as { status?: unknown; adminNote?: unknown }

  if (status !== undefined && !isFeedbackStatus(status)) {
    return NextResponse.json({ error: "无效的状态" }, { status: 400 })
  }
  if (adminNote !== undefined && typeof adminNote !== "string") {
    return NextResponse.json({ error: "备注必须是文本" }, { status: 400 })
  }
  if (typeof adminNote === "string" && adminNote.length > MAX_NOTE) {
    return NextResponse.json({ error: `备注不能超过 ${MAX_NOTE} 字` }, { status: 400 })
  }
  if (status === undefined && adminNote === undefined) {
    return NextResponse.json({ error: "没有要更新的内容" }, { status: 400 })
  }

  const [existing] = await database
    .select({ id: userFeedback.id, status: userFeedback.status, source: userFeedback.source })
    .from(userFeedback)
    .where(eq(userFeedback.id, id))
    .limit(1)
  if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 })

  const nextStatus = status as string | undefined
  if (existing.source === "partner-apply" && nextStatus === "resolved") {
    return NextResponse.json(
      { error: "推广资格申请请前往「订阅管理 → 推广资格申请」审批，避免关闭申请却未开通推广资格" },
      { status: 400 },
    )
  }

  const patch: Record<string, unknown> = {}
  if (typeof adminNote === "string") patch.adminNote = adminNote.trim() || null

  if (nextStatus !== undefined && nextStatus !== existing.status) {
    patch.status = nextStatus
    if (nextStatus === "open") {
      patch.handledBy = null
      patch.handledAt = null
    } else {
      patch.handledBy = auth.userId
      patch.handledAt = new Date()
    }
  }

  if (Object.keys(patch).length === 0) {
    const [row] = await database.select().from(userFeedback).where(eq(userFeedback.id, id)).limit(1)
    return NextResponse.json({ data: row, unchanged: true })
  }

  await database.update(userFeedback).set(patch).where(eq(userFeedback.id, id))
  const [row] = await database.select().from(userFeedback).where(eq(userFeedback.id, id)).limit(1)

  await logAdminAction(
    auth,
    {
      action: "handle",
      targetType: "feedback",
      targetId: id,
      targetLabel: (row?.content ?? "").slice(0, 80) || null,
      detail: {
        status: nextStatus !== undefined ? { from: existing.status, to: nextStatus } : undefined,
        noteChanged: typeof adminNote === "string",
      },
    },
    request,
  )

  if (row && nextStatus === "resolved" && existing.status !== "resolved") {
    const handledAt = row.handledAt ?? new Date()
    await notifyFeedbackResolved(row.userId, "问题反馈", handledAt, trustedRequestOrigin(request))
    await pushNotice({
      userId: row.userId,
      kind: "feedback_resolved",
      title: "你的问题反馈已处理",
      body: row.adminNote?.trim()
        ? `处理说明：${row.adminNote.trim()}`
        : "感谢你的反馈，我们已完成处理。",
      link: "/home",
    })
  }

  return NextResponse.json({ data: row })
}
