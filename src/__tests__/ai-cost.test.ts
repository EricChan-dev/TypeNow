/**
 * AI 成本看板的纯逻辑：价目/估算（lib/ai-cost.ts）与图表构造器
 * （lib/admin-chart-options.ts 的 aiCost* 函数）。
 *
 * 估算是"钱"的数字，算错方向（少算）比不显示更糟 —— 这里钉住单价、
 * 缓存命中拆分、未定价模型归零三条口径；图表构造器与 event-charts 同规：
 * 空输入必须返回结构完整的 option，缺的日期要补 0。
 */
import { describe, it, expect } from "vitest"
import {
  DEEPSEEK_PRICING,
  estimateCallCostYuan,
  featureLabel,
  modelPrice,
  priceKeyFor,
} from "@/lib/ai-cost"
import { aiCostDailyOption, aiCostFeatureOption } from "@/lib/admin-chart-options"

type AnyOption = Record<string, unknown>

function seriesOf(option: unknown): AnyOption[] {
  return ((option as AnyOption).series ?? []) as AnyOption[]
}

describe("ai-cost 价目与估算", () => {
  it("价目表覆盖生产在用的两个模型，单位是元/百万 tokens（高峰价）", () => {
    expect(DEEPSEEK_PRICING["deepseek-flash"]).toEqual({ inputCacheMiss: 2, inputCacheHit: 0.04, output: 8 })
    expect(DEEPSEEK_PRICING["deepseek-v4-pro"]).toEqual({ inputCacheMiss: 9, inputCacheHit: 0.3, output: 27 })
  })

  it("未定价模型（自定义路由）估算为 0，不冒充有价", () => {
    expect(modelPrice("gpt-unknown")).toBeNull()
    expect(estimateCallCostYuan("gpt-unknown", 1000, 1000, 0)).toBe(0)
  })

  it("自定义路由回的服务端型号（deepseek-v4.1-flash）归一到 deepseek-flash 价目，不误标未计价", () => {
    expect(priceKeyFor("deepseek-v4.1-flash")).toBe("deepseek-flash")
    expect(modelPrice("deepseek-v4.1-flash")).toEqual(DEEPSEEK_PRICING["deepseek-flash"])
    // 100 万输入（未命中）走自定义路由的 flash = 2 元，而不是 0
    expect(estimateCallCostYuan("deepseek-v4.1-flash", 1_000_000, 0, 0)).toBeCloseTo(2, 10)
  })

  it("输入未命中按 flash 价 2 元/百万计", () => {
    // 100 万输入 tokens（全未命中）= 2 元
    expect(estimateCallCostYuan("deepseek-flash", 1_000_000, 0, 0)).toBeCloseTo(2, 10)
  })

  it("输出按 8 元/百万计（输出单价是输入的 4 倍，算错方向成本会差一倍）", () => {
    expect(estimateCallCostYuan("deepseek-flash", 0, 1_000_000, 0)).toBeCloseTo(8, 10)
    expect(estimateCallCostYuan("deepseek-v4-pro", 0, 1_000_000, 0)).toBeCloseTo(27, 10)
  })

  it("prompt 含缓存命中时拆成两段计价：命中 0.04、未命中 2", () => {
    // 100 万 prompt，其中 50 万命中：50万×0.04 + 50万×2 = 0.02 + 1 = 1.02
    expect(estimateCallCostYuan("deepseek-flash", 1_000_000, 0, 500_000)).toBeCloseTo(1.02, 10)
  })

  it("缓存命中数异常大于 prompt 时未命中段不为负（clamp 到 0）", () => {
    // 命中 200 > prompt 100：未命中段 0，成本 = 200×0.04/1e6
    expect(estimateCallCostYuan("deepseek-flash", 100, 0, 200)).toBeCloseTo((200 * 0.04) / 1e6, 12)
  })
})

describe("featureLabel", () => {
  it("已知 key 显示中文名，未知 key 原样透传（新埋点不会显示成空白）", () => {
    expect(featureLabel("ai-chat")).toBe("AI 私教对话")
    expect(featureLabel("brand-new-feature")).toBe("brand-new-feature")
  })
})

describe("aiCostFeatureOption", () => {
  it("空数组不抛错，两条系列都为空", () => {
    const o = aiCostFeatureOption([])
    expect(seriesOf(o)).toHaveLength(2)
    expect(seriesOf(o)[0].data).toEqual([])
    expect((o as AnyOption).yAxis).toMatchObject({ data: [] })
  })

  it("输入/输出共用一个 stack：总长度才直接回答「哪个功能烧 token 最多」", () => {
    const o = aiCostFeatureOption([
      { feature: "ai-chat", label: "AI 私教对话", promptTokens: 10, completionTokens: 5 },
    ])
    expect(seriesOf(o)[0].stack).toBe("tokens")
    expect(seriesOf(o)[1].stack).toBe("tokens")
  })

  it("y 轴用中文展示名（label），不用库里的 feature key", () => {
    const o = aiCostFeatureOption([
      { feature: "ai-chat", label: featureLabel("ai-chat"), promptTokens: 10, completionTokens: 5 },
    ])
    expect((o as AnyOption).yAxis).toMatchObject({ data: ["AI 私教对话"] })
  })

  it("横向条形图倒序：token 最多的功能画在最上面", () => {
    const o = aiCostFeatureOption([
      { feature: "a", label: "功能A", promptTokens: 100, completionTokens: 0 },
      { feature: "b", label: "功能B", promptTokens: 5, completionTokens: 0 },
    ])
    expect((o as AnyOption).yAxis).toMatchObject({ data: ["功能B", "功能A"] })
  })

  it("总 tokens 标签 = 输入 + 输出（formatter 按 dataIndex 取行）", () => {
    const o = aiCostFeatureOption([
      { feature: "a", label: "功能A", promptTokens: 1234, completionTokens: 66 },
    ])
    // `.label` 在 AnyOption 里是 unknown —— 先窄化出 formatter 再断言返回值
    const formatter = (seriesOf(o)[1].label as { formatter: unknown }).formatter as (p: unknown) => string
    expect(formatter([{ dataIndex: 0 }])).toBe((1234 + 66).toLocaleString())
  })
})

describe("aiCostDailyOption", () => {
  it("空数组不抛错，无刻度无数据", () => {
    const o = aiCostDailyOption([])
    expect(seriesOf(o)).toHaveLength(2)
    expect((o as AnyOption).xAxis).toMatchObject({ data: [] })
  })

  it("缺数据的日期补 0：否则「只有两天有调用」会被画成相邻两天", () => {
    const o = aiCostDailyOption([
      { day: "2026-10-19", promptTokens: 100, completionTokens: 10 },
      { day: "2026-10-21", promptTokens: 300, completionTokens: 30 },
    ])
    const labels = ((o as AnyOption).xAxis as AnyOption).data as string[]
    expect(labels).toEqual(["2026-10-19", "2026-10-20", "2026-10-21"])
    expect(seriesOf(o)[0].data).toEqual([100, 0, 300])
    expect(seriesOf(o)[1].data).toEqual([10, 0, 30])
  })

  it("输入行乱序也先内部排序再补齐（不因乱序丢掉整张图）", () => {
    const o = aiCostDailyOption([
      { day: "2026-10-21", promptTokens: 1, completionTokens: 0 },
      { day: "2026-10-19", promptTokens: 2, completionTokens: 0 },
    ])
    const labels = ((o as AnyOption).xAxis as AnyOption).data as string[]
    expect(labels).toEqual(["2026-10-19", "2026-10-20", "2026-10-21"])
    expect(seriesOf(o)[0].data).toEqual([2, 0, 1])
    expect(seriesOf(o)[1].data).toEqual([0, 0, 0])
  })
})
