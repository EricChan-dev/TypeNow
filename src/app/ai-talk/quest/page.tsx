import type { Metadata } from "next"
import { QuestClient } from "@/components/home/ai-talk/QuestClient"
import "./quest.css"

export const metadata: Metadata = {
  title: "AI 对话 · 任务闯关",
}

export default function AiTalkQuestPage() {
  return <QuestClient initialConfig={{}} />
}
