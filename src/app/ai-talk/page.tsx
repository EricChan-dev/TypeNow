import { redirect } from "next/navigation"

/**
 * 旧入口：/ai-talk 曾经是站外独立页（没有侧边栏）。
 *
 * 现在口语对练是站内功能的一员，落在 /home/ai-talk —— 打开时侧边栏还在，
 * 用户不用为了说两句话离开整个应用。这里只做重定向，保留老书签与外部链接。
 */
export default function LegacyAiTalkPage() {
  redirect("/home/ai-talk")
}
