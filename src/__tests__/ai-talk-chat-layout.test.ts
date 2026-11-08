/**
 * 对话页桌面布局：左右两栏等宽，右侧空记录时要有占位说明。
 */
import { describe, expect, it } from "vitest"
import fs from "node:fs"
import path from "node:path"

const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), "utf8")

describe("AI 口语对话页桌面布局", () => {
  const css = read("src/app/home/ai-talk/chat/chat.css")
  const src = read("src/components/home/ai-talk/ChatClient.tsx")

  it("900px 以上左右两栏各占一半", () => {
    expect(css).toContain("grid-template-columns: minmax(0, 1fr) minmax(0, 1fr)")
    expect(css).not.toContain("grid-template-columns: 1fr 380px")
  })

  it("只有开场白时右侧记录区有占位说明", () => {
    expect(src).toContain("chat-history-empty")
    expect(src).toContain("对话记录会出现在这里")
  })
})
