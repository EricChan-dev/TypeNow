import { notFound, redirect } from "next/navigation"
import { getCurrentUser } from "@/lib/auth/user"
import { channelMeta, getLessonNeighbors, getPublishedLesson } from "@/lib/knowledge-lessons"
import { findChannel } from "@/lib/knowledge-channels"
import { KnowledgeLessonClient } from "@/components/home/knowledge/KnowledgeLessonClient"

export default async function KnowledgeLessonPage({
  params,
}: {
  params: Promise<{ channel: string; slug: string }>
}) {
  const user = await getCurrentUser()
  if (!user) redirect("/login")

  const { channel, slug } = await params
  const meta = findChannel(channel)
  if (!meta) notFound()
  if (meta.kind === "external") redirect(meta.href ?? "/home/knowledge")

  // 未发布 / 校验不通过 / 不存在，一律 notFound：不暴露草稿是否存在
  const lesson = await getPublishedLesson(channel, decodeURIComponent(slug))
  if (!lesson) notFound()

  const channelInfo = channelMeta(channel)
  if (!channelInfo) notFound()

  const neighbors = await getLessonNeighbors(channel, lesson.slug)

  return <KnowledgeLessonClient channel={channelInfo} lesson={lesson} neighbors={neighbors} />
}
