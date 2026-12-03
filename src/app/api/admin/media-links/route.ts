/**
 * 后台「素材库」列表与新建。
 *
 * 素材本体不落这台机器（公网出口只有 3 Mbps，见 db/migrations/00079），
 * 这里只维护一份外链目录：谁在什么时候加了哪个地址、用来做什么。
 *
 * 两条边界：
 *   1. 只接受 http(s) 外链（`lib/media-links` 统一校验）。写进 <img src> / <a href>
 *      的 javascript: 就是存储型 XSS，data: 则会把库撑成二进制垃圾场。
 *   2. 列表一律带 `deleted_at is null`。删除是软删，留痕可追溯。
 */
import { randomUUID } from "crypto"
import { NextResponse } from "next/server"
import { and, asc, desc, eq, isNull, like, or, sql, type SQL } from "drizzle-orm"
import { db } from "@/lib/db"
import { mediaLinks } from "@/lib/db/schema"
import { requireAdmin } from "@/lib/admin-auth"
import { logAdminAction } from "@/lib/admin-audit"
import { parsePagination } from "@/lib/pagination"
import { isMediaKind, validateMediaLinkInput } from "@/lib/media-links"

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (m) => `\\${m}`)
}

export async function GET(request: Request) {
  const auth = await requireAdmin()
  if (auth instanceof NextResponse) return auth
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const { searchParams } = new URL(request.url)
  const { pageSize, offset } = parsePagination(searchParams)
  const kind = (searchParams.get("kind") ?? "").trim()
  const q = (searchParams.get("q") ?? "").trim().slice(0, 64)

  const conds: SQL[] = [isNull(mediaLinks.deletedAt)]
  if (isMediaKind(kind)) conds.push(eq(mediaLinks.kind, kind))
  if (q) {
    const escaped = escapeLike(q)
    const matched = or(like(mediaLinks.title, `%${escaped}%`), like(mediaLinks.url, `%${escaped}%`))
    if (matched) conds.push(matched)
  }
  const where = and(...conds)

  const [rows, [{ total }]] = await Promise.all([
    db
      .select()
      .from(mediaLinks)
      .where(where)
      .orderBy(asc(mediaLinks.sortOrder), desc(mediaLinks.createdAt))
      .limit(pageSize)
      .offset(offset),
    db.select({ total: sql<number>`count(*)` }).from(mediaLinks).where(where),
  ])

  return NextResponse.json({ data: rows, total: Number(total ?? 0) })
}

export async function POST(request: Request) {
  const auth = await requireAdmin()
  if (auth instanceof NextResponse) return auth
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: "请求体不是合法 JSON" }, { status: 400 })
  }

  const parsed = validateMediaLinkInput(body)
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 })

  const id = randomUUID()
  const { kind, url, title, note, sortOrder } = parsed.value
  await db.insert(mediaLinks).values({
    id,
    kind,
    url,
    title,
    note,
    sortOrder,
    createdBy: auth.userId,
  })

  await logAdminAction(
    { userId: auth.userId },
    {
      action: "create",
      targetType: "media_link",
      targetId: id,
      targetLabel: title,
      detail: { kind, url },
    },
    request,
  )

  const [row] = await db.select().from(mediaLinks).where(eq(mediaLinks.id, id)).limit(1)
  return NextResponse.json({ data: row }, { status: 201 })
}
