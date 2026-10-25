/**
 * 句子可自由切换；**走到最后一句就算完成，不校验哪句练过**。
 *
 * 2026-10-24：先按「未完成不能下一句」做了禁用，用户反馈太绑手，改回自由切换。
 * 2026-10 再改：原先「末句还有漏做 → 跳回第一个未完成句」，导致中途跳过一句后，
 * 练到末尾被弹回去，练完那句它后面的又要全部重练。用户明确要求「练到最后不
 * 校验哪句是否练了，直接完成即可」，该分支已删除。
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

  it("末句不再校验漏做：没有跳回未完成句的分支、也没有未完成提示", () => {
    expect(src).not.toContain("句未完成")
    expect(src).not.toMatch(/idx >= total - 1 && completedRef\.current\.size < total/)
    expect(src).not.toContain("已跳转到未完成的句子")
  })

  it("听写与口语都在最后一句直接进完成页", () => {
    // advance 在末句调 finishOrPaywall；goNext 直接交给 advance
    expect(src).toMatch(/if \(idx >= sentencesRef\.current\.length - 1\) \{\s*finishOrPaywall\(\)/)
    expect(src).toMatch(/reviewEpochRef\.current \+= 1\s*advance\(\)/)
  })
})
