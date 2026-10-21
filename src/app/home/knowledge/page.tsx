import { redirect } from "next/navigation"
import { getCurrentUser } from "@/lib/auth/user"
import { countPublishedByChannel } from "@/lib/knowledge-lessons"
import { KnowledgeHubClient } from "@/components/home/knowledge/KnowledgeHubClient"

export default async function KnowledgeHubPage() {
  const user = await getCurrentUser()
  if (!user) redirect("/login")

  // 「N 篇」用已发布篇数现查（草稿不算），四个落库频道一次查回
  const counts = await countPublishedByChannel()

  return <KnowledgeHubClient counts={counts} />
}
