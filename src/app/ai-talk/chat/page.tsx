import type { Metadata } from "next"
import { ChatClient } from "@/components/home/ai-talk/ChatClient"
import type { TalkConfig } from "@/lib/ai-talk/types"
import "./chat.css"

export const metadata: Metadata = {
  title: "AI 对话 · 聊天室",
}

/**
 * 支持从入口页带参进来：?p=mia&t=cafe。
 *
 * 入口页的六张场景卡如果只链到 /ai-talk/chat，用户点「咖啡店点单」进去还要
 * 在面板里再选一次，等于白点一次。参数在这里转成 initialConfig，
 * 由 useAiTalk 在首次挂载时合并（它只认第一次，不参与后续 diff）。
 */
export default async function AiTalkChatPage({
  searchParams,
}: {
  searchParams: Promise<{ p?: string; t?: string }>
}) {
  const { p, t } = await searchParams
  const initialConfig: Partial<TalkConfig> = {}
  if (p) initialConfig.personaId = p
  if (t) initialConfig.topicId = t as TalkConfig["topicId"]

  return <ChatClient initialConfig={initialConfig} />
}
