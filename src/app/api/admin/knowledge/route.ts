import { randomUUID } from "crypto"
import { NextResponse } from "next/server"
import { and, asc, desc, eq, like, or, sql, type SQL } from "drizzle-orm"
import { db } from "@/lib/db"
import { knowledgeLessons } from "@/lib/db/schema"
import { requireAdmin } from "@/lib/admin-auth"
import { logAdminAction } from "@/lib/admin-audit"
import { parsePagination } from "@/lib/pagination"
import { isDbChannel, DB_CHANNEL_KEYS } from "@/lib/knowledge-channels"
import { validateKnowledgeContent } from "@/lib/knowledge-content"
import { normalizeSlug, parseKnowledgeTags } from "@/lib/knowledge-admin"

const STATUSES = ["draft", "published"] as const

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (m) => `\\${m}`)
}

export async function GET(request: Request) {
  const auth = await requireAdmin()
  if (auth instanceof NextResponse) return auth
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const { searchParams } = new URL(request.url)
  const { pageSize, offset } = parsePagination(searchParams)
  const channel = (searchParams.get("channel") ?? "").trim()
  const status = (searchParams.get("status") ?? "").trim()
  const q = (searchParams.get("q") ?? "").trim().slice(0, 64)

  const conds: SQL[] = []
  if (channel) conds.push(eq(knowledgeLessons.channelKey, channel))
  if (status && (STATUSES as readonly string[]).includes(status)) {
    conds.push(eq(knowledgeLessons.status, status as (typeof STATUSES)[number]))
  }
  if (q) {
    const escaped = escapeLike(q)
    const matched = or(
      like(knowledgeLessons.title, `%${escaped}%`),
      like(knowledgeLessons.slug, `%${escaped}%`),
    )
    if (matched) conds.push(matched)
  }
  const where: SQL | undefined = conds.length > 0 ? and(...conds) : undefined

  const [rows, [{ total }]] = await Promise.all([
    db
      .select()
      .from(knowledgeLessons)
      .where(where)
      .orderBy(
        asc(knowledgeLessons.channelKey),
        asc(knowledgeLessons.sortOrder),
        desc(knowledgeLessons.updatedAt),
      )
      .limit(pageSize)
      .offset(offset),
    db.select({ total: sql<number>`count(*)` }).from(knowledgeLessons).where(where),
  ])

  return NextResponse.json({ data: rows, total: Number(total ?? 0) })
}

interface CreateBody {
  channelKey?: unknown
  slug?: unknown
  title?: unknown
  summary?: unknown
  tags?: unknown
  minutes?: unknown
  sortOrder?: unknown
  status?: unknown
  content?: unknown
}

export async function POST(request: Request) {
  const auth = await requireAdmin()
  if (auth instanceof NextResponse) return auth
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  let body: CreateBody
  try {
    body = (await request.json()) as CreateBody
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 })
  }

  const channelKey = String(body.channelKey ?? "").trim()
  if (!isDbChannel(channelKey)) {
    return NextResponse.json(
      { error: `频道只能是 ${DB_CHANNEL_KEYS.join(" / ")}（音标与时态沿用既有页面）` },
      { status: 400 },
    )
  }

  const title = String(body.title ?? "").trim().slice(0, 255)
  if (!title) return NextResponse.json({ error: "标题不能为空" }, { status: 422 })

  const slug = normalizeSlug(String(body.slug ?? ""))
  if (!slug) {
    return NextResponse.json(
      { error: "slug 不能为空（只能用字母、数字、连字符）" },
      { status: 422 },
    )
  }

  const parsed = validateKnowledgeContent(body.content)
  if (!parsed.ok) {
    return NextResponse.json({ error: "invalid_content", message: parsed.error }, { status: 422 })
  }

  const status = (STATUSES as readonly string[]).includes(String(body.status ?? ""))
    ? (String(body.status) as (typeof STATUSES)[number])
    : "draft"

  const minutesRaw = Number(body.minutes)
  const minutes = Number.isFinite(minutesRaw)
    ? Math.min(120, Math.max(1, Math.round(minutesRaw)))
    : 5
  const sortRaw = Number(body.sortOrder)
  const sortOrder = Number.isFinite(sortRaw) ? Math.round(sortRaw) : 0
  const summary = String(body.summary ?? "").trim().slice(0, 500) || null
  const tags = parseKnowledgeTags(body.tags)

  const [dupe] = await db
    .select({ id: knowledgeLessons.id })
    .from(knowledgeLessons)
    .where(and(eq(knowledgeLessons.channelKey, channelKey), eq(knowledgeLessons.slug, slug)))
    .limit(1)
  if (dupe) {
    return NextResponse.json(
      { error: "同一频道内 slug 已存在，换一个或先编辑那篇" },
      { status: 409 },
    )
  }

  const id = randomUUID()
  try {
    await db.insert(knowledgeLessons).values({
      id,
      channelKey,
      slug,
      title,
      summary,
      tags,
      minutes,
      content: parsed.sections,
      sortOrder,
      status,
      // 后台人工创建一律记 human；脚本直接写库时自填模型名
      model: "human",
    })
  } catch (err) {
    const code = (err as { code?: string })?.code
    if (code === "ER_DUP_ENTRY") {
      return NextResponse.json({ error: "同一频道内 slug 已存在" }, { status: 409 })
    }
    console.error("[admin/knowledge POST]", err)
    return NextResponse.json({ error: "创建失败" }, { status: 500 })
  }

  const [row] = await db.select().from(knowledgeLessons).where(eq(knowledgeLessons.id, id)).limit(1)

  await logAdminAction(
    auth,
    {
      action: "create",
      targetType: "knowledge_lesson",
      targetId: id,
      targetLabel: `${channelKey}/${slug} ${title}`,
      detail: { channelKey, slug, status, minutes, sections: parsed.sections.length },
    },
    request,
  )

  return NextResponse.json({ data: row }, { status: 201 })
}
