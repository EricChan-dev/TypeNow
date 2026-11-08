/**
 * AI 口语「先听再看」：
 *   AI 英文默认是星号，必须先听或点「提示」，避免一上来就读到答案。
 */
import { describe, expect, it } from "vitest"
import fs from "node:fs"
import path from "node:path"

const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), "utf8")

describe("AI 口语先听再看", () => {
  const src = read("src/components/home/ai-talk/ChatClient.tsx")
  const css = read("src/app/home/ai-talk/chat/chat.css")

  it("AI 文本默认走 mask，点提示才揭开", () => {
    expect(src).toContain("maskEnglishForListening")
    expect(src).toContain("peekedIds")
    expect(src).toContain("peekMessage")
    expect(src).toContain("提示")
    expect(src).toContain("英文已隐藏")
    expect(src).toContain("先听一遍")
  })

  it("历史消息按句独立揭开，不是一开全开", () => {
    expect(src).toContain("new Set(prev)")
    expect(src).toContain("next.add(id)")
    expect(src).toContain("next.delete(id)")
  })

  it("未揭开时不展示纠错和贴士，避免提前泄题", () => {
    expect(src).toContain("revealed && m.correction")
    expect(src).toContain("revealed && m.tip")
  })

  it("星号态有独立样式，提示按钮是主操作", () => {
    expect(css).toContain(".chat-hero-line.is-masked")
    expect(css).toContain(".at-bubble .at-masked")
    expect(css).toContain(".chat-tool-primary")
    expect(css).toContain(".chat-mini-hint")
  })
})
