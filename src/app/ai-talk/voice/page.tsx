import type { Metadata } from "next"
import { VoiceClient } from "@/components/home/ai-talk/VoiceClient"
import "./voice.css"

export const metadata: Metadata = {
  title: "语音对练 · AI 口语对练",
}

export default function AiTalkVoicePage() {
  return <VoiceClient initialConfig={{}} />
}
