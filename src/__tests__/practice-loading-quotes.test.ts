import { describe, it, expect } from "vitest"
import { PRACTICE_LOADING_QUOTES } from "@/lib/practice-loading-quotes"

/**
 * 加载页随机提示。
 *
 * 这组用例守的是「随机池别退化」：曾经的计划是塞三四句「正在加载…」的变体，
 * 那样随机等于没随机。数量、去重、长度都锁住，改文案时自然会被提醒。
 */
describe("练习页加载提示", () => {
  it("至少 15 条，够撑起「随机一句」", () => {
    expect(PRACTICE_LOADING_QUOTES.length).toBeGreaterThanOrEqual(15)
  })

  it("没有重复的句子", () => {
    expect(new Set(PRACTICE_LOADING_QUOTES).size).toBe(PRACTICE_LOADING_QUOTES.length)
  })

  it("每条都能在手机两行内收住（≤ 40 字）", () => {
    for (const q of PRACTICE_LOADING_QUOTES) {
      expect(q.length).toBeLessThanOrEqual(40)
      expect(q.trim().length).toBeGreaterThan(0)
    }
  })

  it("都是中文（允许数字，不允许整句英文）", () => {
    for (const q of PRACTICE_LOADING_QUOTES) {
      const withoutDigits = q.replace(/[0-9０-９\s，。、：；—「」（）·]/g, "")
      expect(/^[\u4e00-\u9fa5]+$/.test(withoutDigits)).toBe(true)
    }
  })
})
