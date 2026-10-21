import { notFound, redirect } from "next/navigation"
import { getCurrentUser } from "@/lib/auth/user"
import { channelMeta, listPublishedLessons } from "@/lib/knowledge-lessons"
import { findChannel } from "@/lib/knowledge-channels"
import { KnowledgeChannelClient } from "@/components/home/knowledge/KnowledgeChannelClient"

export default async function KnowledgeChannelPage({
  params,
}: {
  params: Promise<{ channel: string }>
}) {
  const user = await getCurrentUser()
  if (!user) redirect("/login")

  const { channel } = await params
  const meta = findChannel(channel)
  if (!meta) notFound()

  // 音标 / 16 时态 是既有独立页面，这里只做跳转，不重复实现
  if (meta.kind === "external") redirect(meta.href ?? "/home/knowledge")

  const lessons = await listPublishedLessons(channel)
  const channelInfo = channelMeta(channel)
  if (!channelInfo) notFound()

  return <KnowledgeChannelClient channel={channelInfo} lessons={lessons} />
}
