/**
 * 「下一句」不能跳过未完成的句子。
 *
 * 2026-10-24 用户反馈：一个字没敲、连点下一句就能把整课翻完并进完成页。
 * 现在输入态、本句还没完成时按钮禁用，快捷键也走同一条守卫。
 */
import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"

const root = process.cwd()
const src = fs
  .readFileSync(path.join(root, "src/components/home/learn/DictationPractice.tsx"), "utf8")
  .replace(/\/\*[\s\S]*?\*\//g, "")
  .replace(/^\s*\/\/.*$/gm, "")

describe("下一句：未完成不允许跳过", () => {
  it("goNext 在输入态检查 completed，未完成就提示并 return", () => {
    expect(src).toContain("const goNext = useCallback(")
    expect(src).toContain('statusRef.current === "input" && !completedRef.current.has(idx)')
    expect(src).toContain("先完成本句再进入下一句")
  })

  it("底栏按钮在输入态未完成时禁用", () => {
    expect(src).toContain(
      'disabled={mode !== "speaking" && status === "input" && !completed.has(currentIndex)}',
    )
    expect(src).toContain("onClick={goNext}")
  })

  it("快捷键与复习屏 Enter 都走同一个 goNext，而不是直接 advance", () => {
    expect(src).toMatch(/matchShortcut\(e, "nextSent", shortcuts\)\) \{\s*e\.preventDefault\(\)\s*goNext\(\)/)
    // Enter 分支：goNext 前面紧邻的是 review 判断
    expect(src).toMatch(/statusRef\.current === "review"[\s\S]{0,400}?goNext\(\)/)
  })

  it("末句还有漏做时跳到第一个未完成句，而不是直接进完成页", () => {
    expect(src).toContain("还有 ${total - completedRef.current.size} 句未完成")
    expect(src).toMatch(/idx >= total - 1 && completedRef\.current\.size < total/)
  })
})
