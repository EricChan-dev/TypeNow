// 知识库单篇公开接口：频道 + slug → 全文（含 KnowledgeSection[]）。
// 频道不在注册表 / external 频道 / 未发布 / 内容校验失败 → 一律 404
// （不区分原因，避免通过状态码探测草稿是否存在）。
import { NextResponse } from "next/server"
import { findChannel, isDbChannel } from "@/lib/knowledge-channels"
import { getPublishedLesson } from "@/lib/knowledge-lessons"

const notFound = () => NextResponse.json({ error: "not_found" }, { status: 404 })

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ channel: string; slug: string }> }
) {
  const { channel, slug } = await params
  if (!findChannel(channel) || !isDbChannel(channel)) return notFound()
  const lesson = await getPublishedLesson(channel, decodeURIComponent(slug))
  if (!lesson) return notFound()
  return NextResponse.json(lesson)
}
