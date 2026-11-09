/**
 * AI 口语「逐句显示 + 打字动画」：
 *   英文默认直接显示（可以读着跟），用户可逐句手动隐藏练听力；
 *   助教每次开口在左侧头像下方逐字打出，说完才落进右侧记录。
 */
import { describe, expect, it } from "vitest"
import fs from "node:fs"
import path from "node:path"

const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), "utf8")

describe("AI 口语逐句显示与打字动画", () => {
  const src = read("src/components/home/ai-talk/ChatClient.tsx")
  const css = read("src/app/home/ai-talk/chat/chat.css")
  const avatar = read("src/components/home/ai-talk/PersonaAvatar.tsx")
  const avatarCss = read("src/app/ai-talk/ai-talk.css")

  it("英文默认显示，只有手动藏起来的句子才走 mask", () => {
    expect(src).toContain("const revealed = !concealedIds.has(m.id)")
    expect(src).toContain("concealedIds")
    expect(src).toContain("showMessage")
    expect(src).toContain("hideMessage")
    expect(src).toContain("maskEnglishForListening")
    expect(src).toContain("英文已隐藏")
  })

  it("藏/显按句独立，不牵连其它句子", () => {
    expect(src).toContain("new Set(prev)")
    expect(src).toContain("next.add(id)")
    expect(src).toContain("next.delete(id)")
  })

  it("被藏起来的句子不展示纠错和贴士，避免提前泄题", () => {
    expect(src).toContain("revealed && m.correction")
    expect(src).toContain("revealed && m.tip")
  })

  it("最新一句先逐字打出并带光标，打完才进右侧记录", () => {
    expect(src).toContain("typingMessage")
    expect(src).toContain("typedText")
    expect(src).toContain("typing={Boolean(typingMessage)}")
    expect(src).toContain("chat-caret")
    expect(css).toContain(".chat-caret")
  })

  it("打字时头像冒波纹", () => {
    expect(avatar).toContain("typing?: boolean")
    expect(avatar).toContain("is-typing")
    expect(avatarCss).toContain(".at-avatar.is-typing::before")
    expect(avatarCss).toContain("@keyframes at-avatar-typing")
  })

  it("快捷提示点了就直接发出，不再塞回输入框", () => {
    expect(src).toContain("void send(s)")
    expect(src).not.toContain("setDraft(s)")
  })

  it("不再限制对话轮数", () => {
    expect(src).not.toContain("Math.min(rounds + 1, 5)")
    expect(src).not.toContain("/ 5 轮")
  })
})
