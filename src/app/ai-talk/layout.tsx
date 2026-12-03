/**
 * AI 口语对练 —— 独立 app shell。
 *
 * 为什么不在 /home 下：这套功能是全屏沉浸式对话（尤其语音方案），
 * 抱着首页侧栏和底部 tab bar 会挤掉对话区；而 /home 的 layout 还会对内容区做
 * 移动端 92% 缩放，对话气泡和输入框跟着缩会显得局促。
 * 这里给一条干净的画布，返回首页的入口放在每个方案的顶栏里。
 */

import type { Metadata, Viewport } from "next"
import "./ai-talk.css"
import { BRAND } from "@/lib/brand"

export const metadata: Metadata = {
  title: `AI 口语对练 · ${BRAND.nameZh}`,
  description: "选一个助教、一个场景，立刻开始用英语对话。",
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  interactiveWidget: "resizes-visual",
  themeColor: "#f6f7fb",
}

export default function AiTalkLayout({ children }: { children: React.ReactNode }) {
  return <div className="at-root">{children}</div>
}
