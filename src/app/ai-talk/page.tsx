import type { Metadata } from "next"
import { TalkLauncher } from "@/components/home/ai-talk/TalkLauncher"
import "./launcher.css"

export const metadata: Metadata = {
  title: "AI 口语对练",
}

/**
 * 口语对练入口。
 *
 * 这里以前是「六套方案选一个」：聊天室 / 剧场 / 闯关 / 电台 / 专注 / 语音。
 * 那套结构是给成人自学者做功能对比用的——六个模式摆在同一屏，用户要先读六段
 * 说明才能决定点哪个，对宝妈和孩子等于劝退。
 *
 * 现在收成一个入口：选老师、选场景、五个开关，点进去直接开口。
 * 交互状态（选谁、怎么练）放在客户端组件里，偏好写 localStorage；
 * 这个文件只负责 metadata 和样式引入，保持服务端可缓存。
 *
 * 其余五套的页面与引擎仍在（/ai-talk/stage 等），只是不再从任何地方链过去；
 * 等这版跑出数据，再决定删还是留。
 */
export default function AiTalkPage() {
  return <TalkLauncher />
}
