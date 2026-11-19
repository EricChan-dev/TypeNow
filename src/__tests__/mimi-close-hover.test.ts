import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

/**
 * AI 小咪关闭叉号的「鼠标移入才显示」（2026-11 用户要求）。
 *
 * 三条约束，缺一条都会在某个端上出问题：
 *   1. 桌面端默认隐身，.mimi-launcher:hover 时浮出；
 *   2. 键盘用户 Tab 到叉号时也要浮出，否则它是个看不见却能被激活的按钮；
 *   3. 触屏端没有 hover —— 必须常显，否则手机上根本关不掉。
 *
 * 另外隐形时 pointer-events 也要关掉：一个透明但仍可点击的按钮，
 * 会让鼠标划过猫的边缘时无声地把小咪关掉。
 */
const root = process.cwd()
const stripComments = (source: string) =>
  source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "")

const css = stripComments(readFileSync(join(root, "src/app/globals.css"), "utf8"))
const widget = stripComments(
  readFileSync(join(root, "src/components/layout/AiChatWidget.tsx"), "utf8"),
)

describe("AI 小咪 · 关闭叉号悬停显隐", () => {
  it("默认隐身且不可点", () => {
    expect(css).toMatch(/\.mimi-launcher \.mimi-close\s*\{[^}]*opacity:\s*0/)
    expect(css).toMatch(/\.mimi-launcher \.mimi-close\s*\{[^}]*pointer-events:\s*none/)
  })

  it("鼠标移入或键盘聚焦时浮出", () => {
    expect(css).toContain(".mimi-launcher:hover .mimi-close")
    expect(css).toContain(".mimi-launcher:focus-within .mimi-close")
  })

  it("触屏端常显（没有 hover 也关得掉）", () => {
    expect(css).toMatch(/@media \(hover: none\), \(pointer: coarse\)/)
  })

  it("组件上确实挂了两端约定的类名", () => {
    expect(widget).toContain("mimi-launcher fixed bottom-8")
    expect(widget).toContain('className="mimi-close absolute')
  })
})
