import { describe, it, expect } from "vitest"
import { PRACTICE_LOADING_QUOTES } from "@/lib/practice-loading-quotes"

/**
 * 加载页随机励志短语（中英双语）。
 * 守住随机池数量、去重、中英文配对完整度与移动端换行长度上限。
 */
describe("练习页加载双语励志短语", () => {
  it("至少 20 条，够撑起「随机一句」", () => {
    expect(PRACTICE_LOADING_QUOTES.length).toBeGreaterThanOrEqual(20)
  })

  it("英文与中文均没有重复", () => {
    expect(new Set(PRACTICE_LOADING_QUOTES.map((q) => q.en)).size).toBe(
      PRACTICE_LOADING_QUOTES.length,
    )
    expect(new Set(PRACTICE_LOADING_QUOTES.map((q) => q.zh)).size).toBe(
      PRACTICE_LOADING_QUOTES.length,
    )
  })

  it("每条都有英文原句与对应中文翻译，且长度适合手机两行内展示", () => {
    for (const q of PRACTICE_LOADING_QUOTES) {
      expect(q.en.trim().length).toBeGreaterThan(0)
      expect(q.en.length).toBeLessThanOrEqual(65)
      expect(/[A-Za-z]/.test(q.en)).toBe(true)

      expect(q.zh.trim().length).toBeGreaterThan(0)
      expect(q.zh.length).toBeLessThanOrEqual(28)
      expect(/[\u4e00-\u9fa5]/.test(q.zh)).toBe(true)
    }
  })
})
