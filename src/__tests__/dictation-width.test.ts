/**
 * 输入槽宽度随内容增长（lib/dictation-measure 的 dynamicInputWidth）。
 *
 * 背景（用户反馈）：横线长度是按**正确单词**的字母数量出来的，用户敲错词时
 * 打出的字符往往更长，固定宽度会把后半截裁掉 —— 用户看不到自己到底打了什么。
 * 语义是「只涨不缩」：比原词长就按内容量宽，删回原词长度则回落到基准。
 *
 * node 环境没有 DOM，measureWordInputWidth 走保守估算（长度 × 14 + 24），
 * 所以这里只断言**方向与下界**，不锁具体像素公式（公式由真机的探针测量决定）。
 */
import { describe, it, expect } from "vitest"
import { dynamicInputWidth, measureWordInputWidth } from "@/lib/dictation-measure"

describe("dynamicInputWidth", () => {
  it("输入比原词长 → 按当前内容放宽（错误长词不会被裁）", () => {
    const target = "we" // 基准 100
    const typed = "becuase"
    const width = dynamicInputWidth(typed, 100, target)
    expect(width).toBeGreaterThan(100)
    expect(width).toBeGreaterThanOrEqual(measureWordInputWidth(typed))
  })

  it("输入比原词短 → 回落到基准宽（删字不会缩到看不见）", () => {
    expect(dynamicInputWidth("w", 100, "we")).toBe(100)
    expect(dynamicInputWidth("", 100, "we")).toBe(100)
  })

  it("输入与原词等长 → 不窄于基准宽", () => {
    expect(dynamicInputWidth("we", 100, "we")).toBeGreaterThanOrEqual(100)
    expect(dynamicInputWidth("abcdef", 200, "abcdef")).toBeGreaterThanOrEqual(200)
  })

  it("紧凑布局（分段练习）同样生效", () => {
    const width = dynamicInputWidth("abcdefgh", 80, "a", true)
    expect(width).toBeGreaterThan(80)
  })

  it("核心不变量：返回值永远不小于基准宽，且长度更长时能装下内容", () => {
    for (const base of [28, 80, 100, 220]) {
      for (const target of ["a", "we", "because"]) {
        for (const value of ["", "a", "we", "because", "becuase", "tommorrow"]) {
          const w = dynamicInputWidth(value, base, target)
          expect(w).toBeGreaterThanOrEqual(base)
          if (value.length > target.length) {
            expect(w).toBeGreaterThanOrEqual(measureWordInputWidth(value))
          }
        }
      }
    }
  })
})
