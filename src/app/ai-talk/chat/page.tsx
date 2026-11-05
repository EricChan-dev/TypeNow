import type { Metadata } from "next"
import { ChatClient } from "@/components/home/ai-talk/ChatClient"
import "./chat.css"

export const metadata: Metadata = {
  title: "AI 对话 · 聊天室",
}

export default function AiTalkChatPage() {
  return <ChatClient initialConfig={{}} />
}
