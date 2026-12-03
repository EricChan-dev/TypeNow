/**
 * 埋点分析页的 ECharts option 构造器。
 *
 * 刻意做成**纯函数**（输入数据、输出 option），不碰 React、不碰 fetch：
 *   - 页面组件因此只负责取数和摆放，不掺图表细节；
 *   - 纯函数能被 vitest 直接测（本项目 vitest 是 node 环境、没有 jsdom，
 *     组件测不了，但这类构造器可以测空数据/边界，见 src/__tests__/event-charts.test.ts）。
 *
 * 所有构造器都必须能接受**空数组**并返回一个合法 option：埋点库刚上线时
 * 每个事件都是 0 条，图表不能白屏或抛错 —— "没有数据"本身就是要展示的信息。
 *
 * ── grid 为什么写 outerBoundsMode 而不是 containLabel ──────────────────────
 * 项目用的是 ECharts 6（`echarts@^6.1.0`）。6 起 `grid.containLabel` 已废弃，
 * 且**默认不再生效**：不显式 `echarts.use(LegacyGridContainLabel)` 的话，
 * 控制台会报 "Specified `grid.containLabel` but no `use(LegacyGridContainLabel`)"，
 * 轴标签也不再被收进容器内（长标签会被裁掉）。
 * 官方等价新写法（`node_modules/echarts/types/dist/echarts.d.ts:2958`）：
 *   `containLabel: true` ≡ { outerBoundsMode: "same", outerBoundsContain: "axisLabel" }
 * 本文件的 6 个构造器已全部迁移，勿再写回 containLabel。
 * 同理，管理后台的 `src/components/admin/EChart.tsx` **没有**注册 legacy 包，
 * 所以这些 option 必须用新 API 才有效。
 */

import type { EChartsCoreOption } from "echarts/core"
import { eventLabel } from "@/lib/analytics-events"

/** 图表配色。取自品牌主色 #6366F1 及其邻近色，深浅色模式下都够对比度。 */
const PALETTE = [
  "#6366F1",
  "#22C55E",
  "#F59E0B",
  "#EC4899",
  "#06B6D4",
  "#8B5CF6",
  "#EF4444",
  "#14B8A6",
]

export interface TrendPoint {
  bucket: string
  [eventType: string]: string | number
}

/**
 * 事件趋势（堆叠面积图）。
 *
 * 堆叠而不是并排：要回答的是"总行为量在涨还是跌"，堆叠总高度直接给出答案，
 * 并排的话得自己心算各条之和。
 */
export function trendOption(
  trend: TrendPoint[],
  series: string[],
  granularity: "day" | "month",
): EChartsCoreOption {
  return {
    color: PALETTE,
    tooltip: { trigger: "axis" },
    legend: {
      type: "scroll",
      top: 0,
      // 图例用中文名：event_type 原文（trial_claimed）对运营不可读
      data: series.map(eventLabel),
    },
    grid: { left: 8, right: 16, bottom: 8, top: 40, outerBoundsMode: "same", outerBoundsContain: "axisLabel" },
    xAxis: {
      type: "category",
      boundaryGap: false,
      data: trend.map((t) => t.bucket),
      axisLabel: {
        // 按天时分两行显示（09-27），按月的 YYYY-MM 直接显示；
        // 数据点多时自动隔开，避免挤成一团黑
        hideOverlap: true,
      },
    },
    yAxis: { type: "value", minInterval: 1 },
    series: series.map((eventType) => ({
      name: eventLabel(eventType),
      type: "line",
      stack: "total",
      smooth: true,
      showSymbol: trend.length <= 1,
      symbolSize: 6,
      areaStyle: { opacity: 0.25 },
      emphasis: { focus: "series" },
      data: trend.map((t) => Number(t[eventType] ?? 0)),
    })),
    // 按天展示时给一个缩放条：90 天的数据挤在 800px 里看不清单日波动
    dataZoom:
      granularity === "day" && trend.length > 30
        ? [{ type: "inside" }, { type: "slider", height: 18, bottom: 0 }]
        : undefined,
  }
}

export interface EventRankRow {
  eventType: string
  events: number
  users: number
}

/**
 * 事件排行（横向条形图，双系列：次数 vs 独立人数）。
 *
 * 横向而不是纵向：事件名是长中文/英文混合串，纵向柱状图的 x 轴标签会斜排或截断。
 *
 * 为什么两条都要：只看次数会被少数重度用户带偏 ——
 * 「切换主题 133 次、1 个人」和「页面浏览 133 次、40 个人」是完全不同的两件事。
 */
export function eventRankOption(rows: EventRankRow[]): EChartsCoreOption {
  // 横向条形图从下往上画，所以要把顺序倒过来，最大的才在最上面
  const ordered = [...rows].reverse()

  return {
    color: [PALETTE[0], PALETTE[1]],
    tooltip: { trigger: "axis", axisPointer: { type: "shadow" } },
    legend: { top: 0 },
    grid: { left: 8, right: 48, bottom: 8, top: 36, outerBoundsMode: "same", outerBoundsContain: "axisLabel" },
    xAxis: { type: "value", minInterval: 1 },
    yAxis: {
      type: "category",
      data: ordered.map((r) => eventLabel(r.eventType)),
      axisLabel: { fontSize: 12 },
    },
    series: [
      {
        name: "事件次数",
        type: "bar",
        data: ordered.map((r) => r.events),
        label: { show: true, position: "right" },
      },
      {
        name: "独立用户",
        type: "bar",
        data: ordered.map((r) => r.users),
        label: { show: true, position: "right" },
      },
    ],
  }
}

export interface NamedSeries {
  key: string
  label: string
}

/**
 * 通用多系列折线（不堆叠）。
 *
 * 用于「新增用户 / 练习句数 / 埋点事件」这类量纲不同、不该相加的指标 ——
 * 堆叠起来的总高度没有意义（用户数 + 句数是什么？）。要堆叠的是同一类行为的
 * 不同事件，那是 trendOption 的活。
 */
export function multiLineOption(
  rows: Record<string, string | number>[],
  xKey: string,
  series: NamedSeries[],
  granularity: "day" | "month" = "day",
): EChartsCoreOption {
  return {
    color: PALETTE,
    tooltip: { trigger: "axis" },
    legend: { type: "scroll", top: 0, data: series.map((s) => s.label) },
    grid: { left: 8, right: 16, bottom: 8, top: 40, outerBoundsMode: "same", outerBoundsContain: "axisLabel" },
    xAxis: {
      type: "category",
      boundaryGap: false,
      data: rows.map((r) => String(r[xKey] ?? "")),
      axisLabel: { hideOverlap: true },
    },
    yAxis: { type: "value", minInterval: 1 },
    series: series.map((s) => ({
      name: s.label,
      type: "line",
      smooth: true,
      showSymbol: rows.length <= 1,
      symbolSize: 6,
      emphasis: { focus: "series" },
      data: rows.map((r) => Number(r[s.key] ?? 0)),
    })),
    dataZoom:
      granularity === "day" && rows.length > 30
        ? [{ type: "inside" }, { type: "slider", height: 18, bottom: 0 }]
        : undefined,
  }
}

export interface PageRankRow {
  page: string
  count: number
  /** 独立用户数。dashboard 的 topPages 只有次数，所以这里可选。 */
  users?: number
}

/** 页面排行。回答"流量落在哪些页面"，是判断入口是否有效的直接依据。 */
export function pageRankOption(rows: PageRankRow[]): EChartsCoreOption {
  const ordered = [...rows].reverse()
  return {
    color: [PALETTE[4]],
    tooltip: { trigger: "axis", axisPointer: { type: "shadow" } },
    grid: { left: 8, right: 48, bottom: 8, top: 16, outerBoundsMode: "same", outerBoundsContain: "axisLabel" },
    xAxis: { type: "value", minInterval: 1 },
    yAxis: { type: "category", data: ordered.map((r) => r.page) },
    series: [
      {
        name: "事件次数",
        type: "bar",
        data: ordered.map((r) => r.count),
        label: { show: true, position: "right" },
      },
    ],
  }
}

export interface HourlyRow {
  hour: number
  count: number
}

/**
 * 24 小时分布。
 *
 * x 轴**必须补齐 0-23 全部小时**：接口只返回有数据的小时，
 * 直接拿返回的数组当刻度的话，"只有 9 点和 20 点有数据"会被画成两根相邻的柱子，
 * 看起来像两个连续小时，完全是误读。
 */
export function hourlyOption(rows: HourlyRow[]): EChartsCoreOption {
  const byHour = new Map(rows.map((r) => [r.hour, r.count]))
  const hours = Array.from({ length: 24 }, (_, h) => h)

  return {
    color: [PALETTE[2]],
    tooltip: { trigger: "axis", axisPointer: { type: "shadow" } },
    grid: { left: 8, right: 16, bottom: 8, top: 16, outerBoundsMode: "same", outerBoundsContain: "axisLabel" },
    xAxis: {
      type: "category",
      data: hours.map((h) => `${String(h).padStart(2, "0")}:00`),
      axisLabel: { interval: 1 },
    },
    yAxis: { type: "value", minInterval: 1 },
    series: [
      {
        name: "事件次数",
        type: "bar",
        data: hours.map((h) => byHour.get(h) ?? 0),
      },
    ],
  }
}

/** 漏斗转化率条形图（横向，显示每步相对上一步的转化）。 */
export function funnelRateOption(
  steps: { label: string; value: number; stepRate: number | null }[],
): EChartsCoreOption {
  const ordered = [...steps].reverse()
  return {
    color: [PALETTE[0]],
    tooltip: {
      trigger: "axis",
      axisPointer: { type: "shadow" },
      formatter: (params: unknown) => {
        const arr = params as { dataIndex: number }[]
        const i = arr[0]?.dataIndex ?? 0
        const s = ordered[i]
        if (!s) return ""
        const rate = s.stepRate === null ? "—" : `${(s.stepRate * 100).toFixed(1)}%`
        return `${s.label}<br/>人数：${s.value}<br/>较上一步：${rate}`
      },
    },
    grid: { left: 8, right: 48, bottom: 8, top: 16, outerBoundsMode: "same", outerBoundsContain: "axisLabel" },
    xAxis: { type: "value", minInterval: 1 },
    yAxis: { type: "category", data: ordered.map((s) => s.label) },
    series: [
      {
        name: "人数",
        type: "bar",
        data: ordered.map((s) => s.value),
        label: { show: true, position: "right" },
      },
    ],
  }
}

export interface AiCostFeatureRow {
  feature: string
  /** 后台展示名（featureLabel），图例/轴标签用中文名而不是库里的 key */
  label: string
  promptTokens: number
  completionTokens: number
}

/**
 * AI 成本看板 · 按功能的 token 用量（横向堆叠条形图：输入 + 输出）。
 *
 * 横向：功能名是长中文串（「句子讲解（用户首访）」），纵向柱状图的 x 轴标签会斜排。
 * 堆叠：输入/输出同是 tokens 量纲，总长度直接回答「哪个功能烧 token 最多」；
 * 输出单独一色 —— 输出单价是输入的 4 倍（高峰价 8 vs 2 元/百万），
 * 「总量一样但输出占比高」的功能实际更贵，必须能一眼看出来。
 */
export function aiCostFeatureOption(rows: AiCostFeatureRow[]): EChartsCoreOption {
  const ordered = [...rows].reverse()
  return {
    color: [PALETTE[0], PALETTE[2]],
    tooltip: { trigger: "axis", axisPointer: { type: "shadow" } },
    legend: { top: 0 },
    grid: { left: 8, right: 48, bottom: 8, top: 36, outerBoundsMode: "same", outerBoundsContain: "axisLabel" },
    xAxis: { type: "value" },
    yAxis: { type: "category", data: ordered.map((r) => r.label), axisLabel: { fontSize: 12 } },
    series: [
      {
        name: "输入 tokens",
        type: "bar",
        stack: "tokens",
        data: ordered.map((r) => r.promptTokens),
      },
      {
        name: "输出 tokens",
        type: "bar",
        stack: "tokens",
        data: ordered.map((r) => r.completionTokens),
        label: { show: true, position: "right", formatter: (p: unknown) => {
          const arr = p as { dataIndex: number }[]
          const r = ordered[arr[0]?.dataIndex ?? 0]
          if (!r) return ""
          return Number(r.promptTokens + r.completionTokens).toLocaleString()
        } },
      },
    ],
  }
}

export interface AiCostDayRow {
  /** YYYY-MM-DD（上海日历日，DATE(created_at) 直接就是，见 lib/db 时区口径） */
  day: string
  promptTokens: number
  completionTokens: number
}

/**
 * AI 成本看板 · 每日 token 消耗（堆叠面积图）。
 *
 * 只画 tokens 不画调用数：两者量纲差几个数量级（一天几百次调用 vs 几十万
 * tokens），画在同一 y 轴上调用数会贴地不可读；调用数的日趋势看表格即可。
 * 缺数据的日期补 0：与 hourlyOption 同理，否则「只有两天有调用」会被画成
 * 相邻两根柱子，误读成连续两天。
 */
export function aiCostDailyOption(rows: AiCostDayRow[]): EChartsCoreOption {
  // 先按日期排序：补齐逻辑假设 rows[0]/rows[last] 是首尾日，乱序输入会
  // 让游标区间为空 → 整张图空白。API 虽已按天排序，构造器自身兜底。
  const sorted = [...rows].sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0))
  const byDay = new Map(sorted.map((r) => [r.day, r]))
  // 以上海日历日为步长补齐首尾之间的每一天（YYYY-MM-DD 字符串序即时间序）。
  // 游标用毫秒时间戳 + sv-SE 本地化（恒等 YYYY-MM-DD）格式化，避免
  // toISOString 的 UTC 日期在 +08:00 的 0 点上整体偏一天。
  const days: string[] = []
  if (sorted.length > 0) {
    const DAY_MS = 86_400_000
    for (
      let t = Date.parse(`${sorted[0].day}T00:00:00+08:00`);
      t <= Date.parse(`${sorted[sorted.length - 1].day}T00:00:00+08:00`);
      t += DAY_MS
    ) {
      days.push(new Date(t).toLocaleDateString("sv-SE", { timeZone: "Asia/Shanghai" }))
    }
  }

  return {
    color: [PALETTE[0], PALETTE[2]],
    tooltip: { trigger: "axis" },
    legend: { top: 0 },
    grid: { left: 8, right: 16, bottom: 8, top: 36, outerBoundsMode: "same", outerBoundsContain: "axisLabel" },
    xAxis: { type: "category", boundaryGap: false, data: days, axisLabel: { hideOverlap: true } },
    yAxis: { type: "value" },
    series: [
      {
        name: "输入 tokens",
        type: "line",
        stack: "tokens",
        smooth: true,
        showSymbol: days.length <= 1,
        symbolSize: 6,
        areaStyle: { opacity: 0.25 },
        emphasis: { focus: "series" },
        data: days.map((d) => byDay.get(d)?.promptTokens ?? 0),
      },
      {
        name: "输出 tokens",
        type: "line",
        stack: "tokens",
        smooth: true,
        showSymbol: days.length <= 1,
        symbolSize: 6,
        areaStyle: { opacity: 0.25 },
        emphasis: { focus: "series" },
        data: days.map((d) => byDay.get(d)?.completionTokens ?? 0),
      },
    ],
  }
}

export interface FinanceDayRow {
  /** YYYY-MM-DD（上海日历日，DATE(paid_at) 直接就是） */
  date: string
  grossFen: number
  refundFen: number
  commissionFen: number
  platformFen: number
}

/** 分 → 元（图上显示元，不显示分 —— ¥19900 与 ¥199.00 差 100 倍，太容易读错） */
const fenToYuan = (fen: number) => Math.round(Number(fen ?? 0)) / 100

/**
 * 经营看板 · 每日收支趋势（折线，元）。
 *
 * 三条"现金"曲线 + 一条"结论"曲线（平台收入）：
 *   · 收入 / 退款 / 佣金是构成，平台收入是它们的合成；
 *   · 四条一起画，能直接看出"某天收入高但平台收入没涨"是不是佣金或退款吃掉了。
 *
 * 不画提现：提现是**给推广员出款**，与收入不同期（一笔佣金可能这月赚下月提），
 * 画进同一张图会被当成"这天的成本"，属于口径污染。提现看卡片。
 *
 * 缺数据的日期补 0：与 aiCostDailyOption 同理，否则"只有两天有收入"会被
 * 画成相邻两天，趋势读错。以收入为骨架补齐首尾之间的每一天 —— 退款日为负
 * 是正常现象（退款发生但没有新收入），不能被裁剪。
 */
export function financeDailyOption(rows: FinanceDayRow[]): EChartsCoreOption {
  const sorted = [...rows].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
  const byDay = new Map(sorted.map((r) => [r.date, r]))

  const days: string[] = []
  if (sorted.length > 0) {
    const DAY_MS = 86_400_000
    for (
      let t = Date.parse(`${sorted[0].date}T00:00:00+08:00`);
      t <= Date.parse(`${sorted[sorted.length - 1].date}T00:00:00+08:00`);
      t += DAY_MS
    ) {
      days.push(new Date(t).toLocaleDateString("sv-SE", { timeZone: "Asia/Shanghai" }))
    }
  }

  const series: Array<[string, keyof FinanceDayRow, string]> = [
    ["总收入", "grossFen", PALETTE[1]],
    ["退款", "refundFen", PALETTE[6]],
    ["佣金", "commissionFen", PALETTE[2]],
    ["平台收入", "platformFen", PALETTE[0]],
  ]

  return {
    color: series.map((s) => s[2]),
    tooltip: {
      trigger: "axis",
      valueFormatter: (v: unknown) => `¥${Number(v ?? 0).toFixed(2)}`,
    },
    legend: { type: "scroll", top: 0 },
    grid: { left: 8, right: 16, bottom: 8, top: 36, outerBoundsMode: "same", outerBoundsContain: "axisLabel" },
    xAxis: { type: "category", boundaryGap: false, data: days, axisLabel: { hideOverlap: true } },
    yAxis: { type: "value", axisLabel: { formatter: (v: number) => `¥${v}` } },
    series: series.map(([name, key]) => ({
      name,
      type: "line" as const,
      smooth: true,
      showSymbol: days.length <= 1,
      symbolSize: 6,
      emphasis: { focus: "series" as const },
      data: days.map((d) => fenToYuan(byDay.get(d)?.[key] as number ?? 0)),
    })),
    dataZoom:
      days.length > 30 ? [{ type: "inside" }, { type: "slider", height: 18, bottom: 0 }] : undefined,
  }
}
