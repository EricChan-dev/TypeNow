import type { Metadata } from "next"
import { FocusClient } from "@/components/home/ai-talk/FocusClient"
import "./focus.css"

export const metadata: Metadata = {
  title: "AI 对话 · 专注分栏",
}

export default function AiTalkFocusPage() {
  return <FocusClient initialConfig={{}} />
}
