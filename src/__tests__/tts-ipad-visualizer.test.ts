/**
 * iPad 上必须绕开 Web Audio 频谱。
 *
 * 真机反馈：短单词经 `createMediaElementSource` 接进 AudioContext 后，
 * iOS 会丢掉开头，听起来像「只念了后半」。频谱是装饰，发音完整优先；
 * 这里用源码断言把「Apple 触屏关闭频谱」的选择固定下来。
 */
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

const source = readFileSync(
  join(process.cwd(), "src/components/home/learn/DictationPractice.tsx"),
  "utf8",
)

describe("iPad 发音：关闭 Web Audio 频谱接线", () => {
  it("有 Apple 触屏判定，且基于既有的 isAppleTouchDevice", () => {
    expect(source).toContain("function isAppleTouchNow")
    expect(source).toContain("isAppleTouchDevice({")
  })

  it("注册播放前频谱回调时排除 Apple 触屏", () => {
    expect(source).toContain("if (!audioVisualizer || isAppleTouchNow())")
  })

  it("启动频谱 rAF 时排除 Apple 触屏", () => {
    expect(source).toContain("!audioVisualizer || !el || isAppleTouchNow()")
  })

  it("Apple 触屏不创建仅用于频谱的 AudioContext", () => {
    expect(source).toContain("if (isAppleTouchNow()) return")
  })
})
