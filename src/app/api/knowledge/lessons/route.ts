// 知识库公开列表：某频道下已发布文章（title/summary/tags/minutes）。
// 频道不在注册表 → 404；external 频道（音标/时态）没有 DB 文章，返回空列表。
import { NextRequest, NextResponse } from "next/server"
import { findChannel, isDbChannel } from "@/lib/knowledge-channels"
import { listPublishedLessons } from "@/lib/knowledge-lessons"

export async function GET(request: NextRequest) {
  const channel = (request.nextUrl.searchParams.get("channel") ?? "").trim()
  if (!channel) return NextResponse.json({ error: "missing_channel" }, { status: 400 })

  const meta = findChannel(channel)
  if (!meta) return NextResponse.json({ error: "unknown_channel" }, { status: 404 })

  // external 频道没有落库文章，明确返回空列表而不是 404，前端据此走跳转
  const items = isDbChannel(channel) ? await listPublishedLessons(channel) : []
  return NextResponse.json({ channel, kind: meta.kind, items })
}
