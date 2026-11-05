import type { Metadata } from "next"
import { RadioClient } from "@/components/home/ai-talk/RadioClient"
import "./radio.css"

export const metadata: Metadata = {
  title: "AI 对话 · 播客电台",
}

export default function AiTalkRadioPage() {
  return <RadioClient initialConfig={{}} />
}
