import type { Metadata } from "next"
import { StageClient } from "@/components/home/ai-talk/StageClient"
import "./stage.css"

export const metadata: Metadata = {
  title: "AI 对话 · 情景剧场",
}

export default function AiTalkStagePage() {
  return <StageClient initialConfig={{}} />
}
