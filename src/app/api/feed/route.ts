import { NextResponse } from "next/server"
import { getSession } from "@/lib/auth/session"
import { db } from "@/lib/db"
import { posts, users } from "@/lib/db/schema"
import { eq, lt, desc, and } from "drizzle-orm"

/**
 * 发帖总开关。2026-11 合规整改：UGC 需要敏感词过滤、审核与举报通道，
 * 这些还没做齐，先把写入关掉；读取与点赞不受影响。
 * 重新开放前请先补齐内容审核与「通知—删除」流程，再改回 true。
 */
const POSTING_ENABLED = false

export async function GET(request: Request) {
  if (!db) return NextResponse.json({ data: [], nextCursor: null })

  const { searchParams } = new URL(request.url)
  const cursor = searchParams.get("cursor")
  const pageSize = 20

  const where = and(
    eq(posts.status, "published"),
    cursor ? lt(posts.createdAt, new Date(cursor)) : undefined
  )

  const rows = await db
    .select({
      id: posts.id,
      content: posts.content,
      likeCount: posts.likeCount,
      commentCount: posts.commentCount,
      createdAt: posts.createdAt,
      userId: posts.userId,
      userName: users.name,
      userAvatar: users.avatar,
    })
    .from(posts)
    .leftJoin(users, eq(posts.userId, users.id))
    .where(where)
    .orderBy(desc(posts.createdAt))
    .limit(pageSize + 1)

  const hasMore = rows.length > pageSize
  const data = rows.slice(0, pageSize)
  const nextCursor = hasMore ? data[data.length - 1]?.createdAt?.toISOString() ?? null : null

  return NextResponse.json({ data, nextCursor })
}

export async function POST(request: Request) {
  if (!POSTING_ENABLED) {
    return NextResponse.json({ error: "发帖功能暂时关闭" }, { status: 403 })
  }
  const session = await getSession()
  if (!session) return NextResponse.json({ error: "请先登录" }, { status: 401 })
  if (!db) return NextResponse.json({ error: "服务未配置" }, { status: 500 })

  const { content } = await request.json()
  if (!content || typeof content !== "string" || content.trim().length === 0) {
    return NextResponse.json({ error: "内容不能为空" }, { status: 400 })
  }
  if (content.length > 500) {
    return NextResponse.json({ error: "内容不能超过 500 字" }, { status: 400 })
  }

  await db.insert(posts).values({ userId: session.userId, content: content.trim() })
  return NextResponse.json({ success: true })
}
