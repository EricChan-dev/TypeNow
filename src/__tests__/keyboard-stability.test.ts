/**
 * 练习页软键盘稳定性（2026-11 用户明确要求）：
 *   「句子练习页，如果没有连接物理键盘，软键盘弹出后不要影响页面 —— 可以被遮挡，
 *   页面不要被软键盘影响布局，软键盘弹出后页面不要动。」
 *
 * 三层防线，这个文件各守一层：
 *   · 全局 viewport 声明 interactive-widget=resizes-visual（键盘只遮挡不挤压布局）；
 *   · 练习组件里所有 focus 一律 preventScroll（聚焦不许带着页面滚）；
 *   · visualViewport 外壳锁兜底（不认 meta 的旧内核把 .practice-shell 钉在弹出前
 *     的高度，键盘收起后解除）。
 */
import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"

const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), "utf8")

describe("练习页软键盘稳定性", () => {
  it("根 viewport 显式声明 interactiveWidget=resizes-visual", () => {
    const src = read("src/app/layout.tsx")
    expect(src).toContain('interactiveWidget: "resizes-visual"')
  })

  it("练习组件里不允许有会触发自动滚动的裸 focus()", () => {
    const src = read("src/components/home/learn/DictationPractice.tsx")
    expect(src).not.toMatch(/\.focus\(\)(?!\s*\{)/)
    expect(src).not.toMatch(/\.focus\(\);/)
    expect((src.match(/preventScroll/g) ?? []).length).toBeGreaterThanOrEqual(6)
  })

  it("旧版「聚焦后拉回顶部再下滚露出输入格」的代码已移除", () => {
    const src = read("src/components/home/learn/DictationPractice.tsx")
    expect(src).not.toContain("rect.bottom > limit - 8")
  })

  it("visualViewport 外壳锁在场（旧内核 resize-content 的兜底）", () => {
    const src = read("src/components/home/learn/DictationPractice.tsx")
    expect(src).toContain("window.visualViewport")
    expect(src).toContain('closest<HTMLElement>(".practice-shell")')
    expect(src).toContain("onVVResize")
  })

  it("换句归零的滚动保留（那是换句定位，不是键盘/聚焦行为）", () => {
    const src = read("src/components/home/learn/DictationPractice.tsx")
    expect(src).toContain("[sentenceId, status, inFragmentPractice, fragmentIndex]")
  })
})
