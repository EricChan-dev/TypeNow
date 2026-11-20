/**
 * 后台「素材库」单条修改与删除。
 *
 * 删除是**软删**（写 deleted_at），不是物理删除：外链可能已经被某个页面引用，
 * 留一行才能回答"这条是谁什么时候加的、为什么删的"。
 * 所以查询一律 `deleted_at is null`，重复删除直接 404。
 */
import { NextResponse } from "next/server"
import { and, eq, isNull } from "drizzle-orm"
import { db } from "@/lib/db"
import { mediaLinks } from "@/lib/db/schema"
import { requireAdmin } from "@/lib/admin-auth"
import { logAdminAction } from "@/lib/admin-audit"
import { validateMediaLinkInput } from "@/lib/media-links"

type Ctx = { params: Promise<{ id: string }> }

export async function PATCH(request: Request, ctx: Ctx) {
  const auth = await requireAdmin()
  if (auth instanceof NextResponse) return auth
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const { id } = await ctx.params

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: "请求体不是合法 JSON" }, { status: 400 })
  }

  const parsed = validateMediaLinkInput(body, true)
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 })

  const raw = body as Record<string, unknown>
  const has = (k: string) => Object.prototype.hasOwnProperty.call(raw, k)

  const patch: Partial<typeof mediaLinks.$inferInsert> = { updatedAt: new Date() }
  if (has("kind")) patch.kind = parsed.value.kind
  if (has("url")) patch.url = parsed.value.url
  if (has("title")) patch.title = parsed.value.title
  if (has("note")) patch.note = parsed.value.note
  if (has("sortOrder")) patch.sortOrder = parsed.value.sortOrder

  if (Object.keys(patch).length === 1) {
    return NextResponse.json({ error: "没有需要更新的字段" }, { status: 400 })
  }

  const result = await db
    .update(mediaLinks)
    .set(patch)
    .where(and(eq(mediaLinks.id, id), isNull(mediaLinks.deletedAt)))

  if (!result[0].affectedRows) {
    return NextResponse.json({ error: "素材不存在或已删除" }, { status: 404 })
  }

  await logAdminAction(
    { userId: auth.userId },
    {
      action: "update",
      targetType: "media_link",
      targetId: id,
      targetLabel: has("title") ? parsed.value.title : undefined,
      detail: { fields: Object.keys(patch).filter((k) => k !== "updatedAt") },
    },
    request,
  )

  const [row] = await db.select().from(mediaLinks).where(eq(mediaLinks.id, id)).limit(1)
  return NextResponse.json({ data: row })
}

export async function DELETE(request: Request, ctx: Ctx) {
  const auth = await requireAdmin()
  if (auth instanceof NextResponse) return auth
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const { id } = await ctx.params

  const result = await db
    .update(mediaLinks)
    .set({ deletedAt: new Date(), updatedAt: new Date() })
    .where(and(eq(mediaLinks.id, id), isNull(mediaLinks.deletedAt)))

  if (!result[0].affectedRows) {
    return NextResponse.json({ error: "素材不存在或已删除" }, { status: 404 })
  }

  await logAdminAction(
    { userId: auth.userId },
    { action: "delete", targetType: "media_link", targetId: id },
    request,
  )

  return NextResponse.json({ success: true })
}
