import type { Metadata } from "next"
import { ChatClient } from "@/components/home/ai-talk/ChatClient"
import type { TalkConfig } from "@/lib/ai-talk/types"
import "./chat.css"

export const metadata: Metadata = {
  title: "AI 对话 · 聊天室",
}

type ChatParams = {
  ctn?: string
  p?: string
  t?: string
  lv?: string
  spd?: string
  len?: string
  focus?: string
  ot?: string
  course?: string
  mistakes?: string
  input?: string
}

/**
 * 支持从入口页带参进来：?p=mia&t=cafe&len=short&focus=fluency&ot=pull&course=1&mistakes=0&input=voice。
 *
 * 入口页的场景卡如果只链到 /ai-talk/chat，用户点「咖啡店点单」进去还要
 * 在面板里再选一次，等于白点一次。参数在这里转成 initialConfig，
 * 由 useAiTalk 在首次挂载时合并（它只认第一次，不参与后续 diff）。
 *
 * 这里不做取值校验：`normalizeConfig` 在服务端收到配置时会再归一一次，
 * 页面这层只负责「把字符串翻成对的类型」，非法值交给下游兜底。
 */
export default async function AiTalkChatPage({
  searchParams,
}: {
  searchParams: Promise<ChatParams>
}) {
  const { p, t, lv, spd, len, focus, ot, course, mistakes, input, ctn } = await searchParams
  const initialConfig: Partial<TalkConfig> = {}

  if (p) initialConfig.personaId = p
  if (t) initialConfig.topicId = t as TalkConfig["topicId"]
  if (lv) initialConfig.levelId = lv as TalkConfig["levelId"]
  if (spd) {
    const n = Number(spd)
    if (Number.isFinite(n)) initialConfig.speed = Math.min(3, Math.max(0.5, n))
  }
  if (len) initialConfig.replyLength = len as TalkConfig["replyLength"]
  if (focus) initialConfig.focus = focus as TalkConfig["focus"]
  if (ot) initialConfig.offTopic = ot as TalkConfig["offTopic"]
  if (course) initialConfig.useCourse = course !== "0"
  if (mistakes) initialConfig.useMistakes = mistakes === "1"
  if (input) initialConfig.inputMode = input === "text" ? "text" : "voice"
  // 自定义场景：用户自己写的名字，长度与空白在 normalizeConfig 里再收一次
  if (ctn) initialConfig.customTopic = { name: ctn }

  return <ChatClient initialConfig={initialConfig} />
}
