/**
 * AI 口语「按住说话」的回归约束：
 *   · 按住空格/按钮开始识别，松开才停止并发送；
 *   · 识别过程中的 final 先攒起来，不能在按住时一段段发出去；
 *   · 切回打字时要能取消还在等待发送的那一句。
 */
import { describe, expect, it } from "vitest"
import fs from "node:fs"
import path from "node:path"

const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), "utf8")

describe("AI 口语按住说话", () => {
  const src = read("src/components/home/ai-talk/ChatClient.tsx")

  it("空格按下开始、松开结束，不再用点击切换", () => {
    expect(src).toContain('e.code !== "Space"')
    expect(src).toContain("startHoldRef.current()")
    expect(src).toContain("stopHoldRef.current(true)")
    expect(src).toContain("onPointerDown")
    expect(src).toContain("onPointerUp")
    expect(src).not.toContain("toggleListen")
    expect(src).toContain("松开发送")
    expect(src).toContain("按住说话")
  })

  it("按住期间只攒 final，松手后才调用 send", () => {
    const onFinal = src.slice(src.indexOf("onFinal:"), src.indexOf("onEnd:"))
    expect(onFinal).toContain("pendingFinalRef.current")
    expect(onFinal).not.toContain("sendRef.current")
    expect(src).toContain("scheduleVoiceFlush")
    expect(src).toContain("void sendRef.current(text)")
  })

  it("切回打字能取消等待中的语音发送", () => {
    expect(src).toContain("cancelPendingVoice")
    expect(src).toContain("releaseRequestedRef.current = false")
  })

  it("按钮禁用移动端长按菜单", () => {
    const css = read("src/app/home/ai-talk/chat/chat.css")
    expect(css).toContain("touch-action: none")
  })
})
