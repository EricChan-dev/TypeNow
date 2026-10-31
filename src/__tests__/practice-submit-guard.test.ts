import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"

/**
 * 「空槽位判对」（2026-11）。
 *
 * 用户反馈：拆句重组两段都打完后，**整句没出现**就跳到了下一句。
 *
 * 排查中发现一条真实的判题漏洞：两个提交函数都用
 * `list.map(...)` 把 `allCorrect` 从 true 往下改，而**空数组一个元素都不遍历**，
 * 于是 `slotsRef.current === []` 时 `allCorrect` 恒为 true —— 一句都没渲染出来，
 * 按 Enter 也算全对，直接记进度并推进到下一句。
 *
 * 这个窗口在「切阶段的那一帧」是存在的：`startFullSentencePractice()` 先翻
 * `inFragmentPractice`，重建整句槽位是下一次渲染的 effect，中间来一次 Enter
 * （长按/连点/手快）就会命中。丢掉一次按键可以接受，把没渲染的句子判对不行。
 */
const SRC = "src/components/home/learn/DictationPractice.tsx"
const src = fs.readFileSync(path.join(process.cwd(), SRC), "utf8")

describe("提交前必须拒绝空槽位", () => {
  it("整句提交有 list.length === 0 守卫", () => {
    const start = src.indexOf("const checkAnswer = useCallback")
    expect(start).toBeGreaterThan(-1)
    const block = src.slice(start, start + 900)
    expect(block).toContain("if (list.length === 0) return")
  })

  it("片段提交也拒绝空槽位", () => {
    const start = src.indexOf("const checkFragmentAnswer = useCallback")
    expect(start).toBeGreaterThan(-1)
    const block = src.slice(start, start + 600)
    expect(block).toContain("slotsRef.current.length === 0")
  })

  it("守卫写在 setSlots / 记进度之前（不是事后补）", () => {
    const start = src.indexOf("const checkAnswer = useCallback")
    const block = src.slice(start, start + 1600)
    const guardAt = block.indexOf("if (list.length === 0) return")
    const setSlotsAt = block.indexOf("setSlots(nextSlots)")
    expect(guardAt).toBeGreaterThan(-1)
    expect(setSlotsAt).toBeGreaterThan(-1)
    expect(guardAt).toBeLessThan(setSlotsAt)
  })
})
