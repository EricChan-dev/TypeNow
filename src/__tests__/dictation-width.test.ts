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
import { afterAll, beforeAll, describe, it, expect, vi } from "vitest"
import {
  dynamicInputWidth,
  inputOverflowWidth,
  measureWordInputWidth,
  resetInputScroll,
} from "@/lib/dictation-measure"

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

/**
 * 输入框自身溢出校正（inputOverflowWidth）。
 *
 * 背景（用户反馈 · 华为平板）：框会变宽，但打头的字母被顶出下划线，一格只显示
 * 「3 个半 / 4 个半」字符。原因是部分内核里 `<input>` 自己的排版比探针 span 宽，
 * 框差一点点就溢出；居中排版 + 光标在末尾 → 浏览器为露出光标把内容左移。
 * 所以宽度兜底改用输入框自己的 scrollWidth 校对。
 *
 * node 环境没有真实布局，这里用假对象把「需要多少宽」的算法锁住。
 */
describe("inputOverflowWidth", () => {
  const fake = (over: Partial<HTMLInputElement>) =>
    ({ isConnected: true, scrollWidth: 0, clientWidth: 0, scrollLeft: 0, ...over }) as unknown as HTMLInputElement

  beforeAll(() => {
    vi.stubGlobal("window", {
      getComputedStyle: () => ({ borderLeftWidth: "0px", borderRightWidth: "0px" }),
    })
  })
  afterAll(() => {
    vi.unstubAllGlobals()
  })

  it("内容溢出 → 返回 scrollWidth 再留 2px 余量", () => {
    expect(inputOverflowWidth(fake({ scrollWidth: 321, clientWidth: 296 }))).toBe(323)
  })

  it("只差 1px 视为够宽（取整误差不值得再抖一次）", () => {
    expect(inputOverflowWidth(fake({ scrollWidth: 297, clientWidth: 296 }))).toBeNull()
    expect(inputOverflowWidth(fake({ scrollWidth: 296, clientWidth: 296 }))).toBeNull()
  })

  it("把左右边框补回来：scrollWidth 不含边框，而 CSS width 是 border-box 外沿", () => {
    vi.stubGlobal("window", {
      getComputedStyle: () => ({ borderLeftWidth: "1px", borderRightWidth: "2px" }),
    })
    expect(inputOverflowWidth(fake({ scrollWidth: 200, clientWidth: 150 }))).toBe(205)
    vi.stubGlobal("window", {
      getComputedStyle: () => ({ borderLeftWidth: "0px", borderRightWidth: "0px" }),
    })
  })

  it("scrollWidth 没变大但已经横向滚动 → 仍按「内容超宽」处理", () => {
    // 个别 XWeb 版本：为了露出末尾光标真的滚了，却把 scrollWidth 报成 clientWidth
    expect(inputOverflowWidth(fake({ scrollWidth: 200, clientWidth: 200, scrollLeft: 26 }))).toBe(228)
  })

  it("还没挂到文档上的元素量不出可信宽度 → null", () => {
    expect(inputOverflowWidth(fake({ isConnected: false, scrollWidth: 321, clientWidth: 296 }))).toBeNull()
  })
})

describe("resetInputScroll", () => {
  it("把横向滚动归零，保证打头字母在可视区里", () => {
    const el = { scrollLeft: 84 } as unknown as HTMLInputElement
    resetInputScroll(el)
    expect(el.scrollLeft).toBe(0)
  })

  it("已经是 0 时不做无谓写入", () => {
    let writes = 0
    const el = new Proxy(
      { scrollLeft: 0 },
      {
        set(target, key, value) {
          if (key === "scrollLeft") writes += 1
          Reflect.set(target, key, value)
          return true
        },
      },
    ) as unknown as HTMLInputElement
    resetInputScroll(el)
    expect(writes).toBe(0)
  })
})
