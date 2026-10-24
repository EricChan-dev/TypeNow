/**
 * 句子可自由切换，但整课完成必须每句都完成过。
 *
 * 2026-10-24：先按「未完成不能下一句」做了禁用，用户反馈太绑手，
 * 改回自由切换；但末句仍会检查漏做，避免一字没敲就进完成页。
 */
import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"

const root = process.cwd()
const src = fs
  .readFileSync(path.join(root, "src/components/home/learn/DictationPractice.tsx"), "utf8")
  .replace(/\/\*[\s\S]*?\*\//g, "")
  .replace(/^\s*\/\/.*$/gm, "")

describe("下一句：自由切换，但完成页要全部完成", () => {
  it("goNext 不再拦截未完成的当前句", () => {
    expect(src).toContain("const goNext = useCallback(")
    expect(src).not.toContain("先完成本句再进入下一句")
    expect(src).not.toContain('statusRef.current === "input" && !completedRef.current.has(idx)')
  })

  it("底栏按钮不再因未完成而禁用", () => {
    expect(src).not.toContain("!completed.has(currentIndex)")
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
