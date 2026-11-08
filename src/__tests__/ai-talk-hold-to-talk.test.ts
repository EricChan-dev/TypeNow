/**
 * AI 口语「点击说话」的回归约束：
 *   · 点一下开始识别，再点一下停止并发送；
 *   · 识别过程中实时显示 interim，final 先攒起来，停止后才调用 send；
 *   · 切回打字时要能取消还在等待发送的那一句。
 */
import { describe, expect, it } from "vitest"
import fs from "node:fs"
import path from "node:path"

const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), "utf8")

describe("AI 口语点击说话", () => {
  const src = read("src/components/home/ai-talk/ChatClient.tsx")

  it("点击按钮/空格切换开始与停止，不再要求按住", () => {
    expect(src).toContain('e.code !== "Space"')
    expect(src).toContain("if (holdingRef.current) stopHoldRef.current(true)")
    expect(src).toContain("else startHoldRef.current()")
    expect(src).toContain("onClick={() => {")
    expect(src).not.toContain("onPointerDown")
    expect(src).not.toContain("onPointerUp")
    expect(src).not.toContain("松开发送")
    expect(src).toContain("点击说话")
    expect(src).toContain("点击停止")
    expect(src).not.toContain("onKeyUp")
  })

  it("停止后才发送，final 不逐段外发", () => {
    const onFinal = src.slice(src.indexOf("onFinal:"), src.indexOf("onEnd:"))
    expect(onFinal).toContain("pendingFinalRef.current")
    expect(onFinal).not.toContain("sendRef.current")
    expect(src).toContain("scheduleVoiceFlush")
    expect(src).toContain("void sendRef.current(text)")
  })

  it("实时显示识别中的 interim", () => {
    expect(src).toContain("chat-voice-interim")
    expect(src).toContain("正在听，请说")
  })

  it("切回打字能取消等待中的语音发送", () => {
    expect(src).toContain("cancelPendingVoice")
    expect(src).toContain("releaseRequestedRef.current = false")
  })
})
