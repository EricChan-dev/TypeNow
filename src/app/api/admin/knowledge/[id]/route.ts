import { NextResponse } from "next/server"
import { and, eq, ne } from "drizzle-orm"
import { db } from "@/lib/db"
import { knowledgeLessons } from "@/lib/db/schema"
import { requireAdmin } from "@/lib/admin-auth"
import { logAdminAction } from "@/lib/admin-audit"
import { isDbChannel, DB_CHANNEL_KEYS } from "@/lib/knowledge-channels"
import { validateKnowledgeContent } from "@/lib/knowledge-content"
import { normalizeSlug, parseKnowledgeTags } from "@/lib/knowledge-admin"

/**
 * 后台「知识库文章」单条读写。
 *
 * PUT 是全量覆盖（表单一次性提交所有字段），不接受局部 patch：
 * content 是 JSON 结构，局部合并只会制造出"改了一半"的畸形正文。
 * 任一次人工保存都把 model 覆盖成 "human" —— 内容一旦被人改过，
 * 再标成 AI 生成的就是错的（成本报表会跟着失真）。
 */

const STATUSES = ["draft", "published"] as const

type Params = { params: Promise<{ id: string }> }


export async function GET(_request: Request, { params }: Params) {
  const auth = await requireAdmin()
  if (auth instanceof NextResponse) return auth
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const { id } = await params
  const [row] = await db.select().from(knowledgeLessons).where(eq(knowledgeLessons.id, id)).limit(1)
  if (!row) return NextResponse.json({ error: "not_found" }, { status: 404 })
  return NextResponse.json({ data: row })
}

interface PutBody {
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

export async function PUT(request: Request, { params }: Params) {
  const auth = await requireAdmin()
  if (auth instanceof NextResponse) return auth
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const { id } = await params
  const [existing] = await db.select().from(knowledgeLessons).where(eq(knowledgeLessons.id, id)).limit(1)
  if (!existing) return NextResponse.json({ error: "not_found" }, { status: 404 })

  let body: PutBody
  try {
    body = (await request.json()) as PutBody
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 })
  }

  const channelKey = String(body.channelKey ?? "").trim() || existing.channelKey
  if (!isDbChannel(channelKey)) {
    return NextResponse.json(
      { error: `频道只能是 ${DB_CHANNEL_KEYS.join(" / ")}（音标与时态沿用既有页面）` },
      { status: 400 }
    )
  }

  const title = String(body.title ?? "").trim().slice(0, 255)
  if (!title) return NextResponse.json({ error: "标题不能为空" }, { status: 422 })

  const slug = normalizeSlug(String(body.slug ?? "")) || existing.slug

  // content 省略或为 null 时沿用库里的正文。
  // 这样「列表里一键发布」只改状态，不必把整篇正文搬来搬去，也不会因为
  // 漏传 content 就把正文清空；但沿用前仍要重新校验 —— 历史脏数据不能靠
  // "不去改它"绕过门禁混进 published。
  const parsed = validateKnowledgeContent(body.content ?? existing.content)
  if (!parsed.ok) {
    return NextResponse.json({ error: "invalid_content", message: parsed.error }, { status: 422 })
  }

  const status = (STATUSES as readonly string[]).includes(String(body.status ?? ""))
    ? (String(body.status) as (typeof STATUSES)[number])
    : existing.status

  const minutesRaw = Number(body.minutes)
  const minutes = Number.isFinite(minutesRaw)
    ? Math.min(120, Math.max(1, Math.round(minutesRaw)))
    : existing.minutes
  const sortRaw = Number(body.sortOrder)
  const sortOrder = Number.isFinite(sortRaw) ? Math.round(sortRaw) : existing.sortOrder
  const summary = String(body.summary ?? "").trim().slice(0, 500) || null
  const tags = parseKnowledgeTags(body.tags)

  // 换频道/改 slug 都可能撞同频道的另一篇
  const [dupe] = await db
    .select({ id: knowledgeLessons.id })
    .from(knowledgeLessons)
    .where(
      and(
        eq(knowledgeLessons.channelKey, channelKey),
        eq(knowledgeLessons.slug, slug),
        ne(knowledgeLessons.id, id)
      )
    )
    .limit(1)
  if (dupe) {
    return NextResponse.json({ error: "同一频道内 slug 已存在，换一个或先编辑那篇" }, { status: 409 })
  }

  try {
    await db
      .update(knowledgeLessons)
      .set({
        channelKey,
        slug,
        title,
        summary,
        tags,
        minutes,
        content: parsed.sections,
        sortOrder,
        status,
        model: "human",
      })
      .where(eq(knowledgeLessons.id, id))
  } catch (err) {
    const code = (err as { code?: string })?.code
    if (code === "ER_DUP_ENTRY") {
      return NextResponse.json({ error: "同一频道内 slug 已存在" }, { status: 409 })
    }
    console.error("[admin/knowledge PUT]", err)
    return NextResponse.json({ error: "保存失败" }, { status: 500 })
  }

  const [row] = await db.select().from(knowledgeLessons).where(eq(knowledgeLessons.id, id)).limit(1)

  await logAdminAction(
    auth,
    {
      action: "update",
      targetType: "knowledge_lesson",
      targetId: id,
      targetLabel: `${channelKey}/${slug} ${title}`,
      detail: {
        status: { from: existing.status, to: status },
        slug: { from: existing.slug, to: slug },
        sections: parsed.sections.length,
      },
    },
    request
  )

  return NextResponse.json({ data: row })
}

export async function DELETE(request: Request, { params }: Params) {
  const auth = await requireAdmin()
  if (auth instanceof NextResponse) return auth
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const { id } = await params
  const [existing] = await db.select().from(knowledgeLessons).where(eq(knowledgeLessons.id, id)).limit(1)
  if (!existing) return NextResponse.json({ error: "not_found" }, { status: 404 })

  await db.delete(knowledgeLessons).where(eq(knowledgeLessons.id, id))

  await logAdminAction(
    auth,
    {
      action: "delete",
      targetType: "knowledge_lesson",
      targetId: id,
      targetLabel: `${existing.channelKey}/${existing.slug} ${existing.title}`,
      detail: { channelKey: existing.channelKey, slug: existing.slug, status: existing.status },
    },
    request
  )

  return NextResponse.json({ ok: true })
}
