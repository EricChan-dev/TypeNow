"use client"

import { useEffect, useRef, useState } from "react"
import type { EChartsCoreOption, ECharts } from "echarts/core"

interface ChartSeries { name: string; values: number[] }
interface Props { title: string; labels: string[]; series: ChartSeries[]; kind?: "line" | "bar" | "pie"; unit?: string }

export function AnalyticsChart({ title, labels, series, kind = "line", unit = "" }: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const [failed, setFailed] = useState(false)
  const empty = series.every((item) => item.values.every((value) => value === 0))
  useEffect(() => {
    const element = ref.current
    if (!element || empty) return
    let cancelled = false
    let chart: ECharts | undefined
    let resize: ResizeObserver | undefined
    let theme: MutationObserver | undefined
    // 只有有真实数据且图表挂载后才加载绘图库，不增加推广中心首屏开销。
    Promise.all([import("echarts/core"), import("echarts/charts"), import("echarts/components"), import("echarts/renderers")]).then(([echarts, charts, components, renderers]) => {
      if (cancelled) return
      echarts.use([charts.LineChart, charts.BarChart, charts.PieChart, components.GridComponent, components.TooltipComponent, components.LegendComponent, renderers.CanvasRenderer])
      chart = echarts.init(element)
      const draw = () => {
        if (!chart) return
        const tokens = getComputedStyle(element)
        const brand = tokens.getPropertyValue("--brand").trim()
        const foreground = tokens.getPropertyValue("--foreground").trim()
        const muted = tokens.getPropertyValue("--muted-foreground").trim()
        const border = tokens.getPropertyValue("--border").trim()
        const card = tokens.getPropertyValue("--card").trim()
        const option: EChartsCoreOption = {
          animation: false,
          color: [brand, muted, foreground],
          textStyle: { color: foreground, fontFamily: "inherit" },
          tooltip: { trigger: kind === "pie" ? "item" : "axis", renderMode: "richText", backgroundColor: card, borderColor: border, textStyle: { color: foreground }, confine: true },
          legend: { top: 0, type: "scroll", textStyle: { color: muted } },
          ...(kind === "pie" ? {} : {
            grid: { left: 8, right: 12, top: 48, bottom: 8, outerBoundsMode: "same", outerBoundsContain: "axisLabel" },
            xAxis: { type: "category", data: labels, axisLabel: { color: muted, hideOverlap: true }, axisLine: { lineStyle: { color: border } }, axisTick: { show: false } },
            yAxis: { type: "value", name: unit, minInterval: unit === "元" ? undefined : 1, nameTextStyle: { color: muted }, axisLabel: { color: muted }, splitLine: { lineStyle: { color: border } } },
          }),
          series: kind === "pie" ? [{ name: title, type: "pie", radius: ["42%", "67%"], center: ["50%", "58%"], label: { show: false }, data: labels.map((name, index) => ({ name, value: series[0]?.values[index] ?? 0 })) }] : series.map((item) => ({ name: item.name, type: kind, data: item.values, showSymbol: false, barMaxWidth: 36, lineStyle: { width: 2 }, emphasis: { focus: "series" } })),
        }
        chart.setOption(option, { notMerge: true })
      }
      draw()
      resize = new ResizeObserver(() => chart?.resize())
      resize.observe(element)
      theme = new MutationObserver(draw)
      theme.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "style"] })
      theme.observe(document.body, { attributes: true, attributeFilter: ["class", "style"] })
    }).catch(() => { if (!cancelled) setFailed(true) })
    return () => { cancelled = true; resize?.disconnect(); theme?.disconnect(); chart?.dispose() }
  }, [labels, series, kind, title, unit, empty])

  return (
    <section className="min-w-0 rounded-2xl border border-border bg-card p-4">
      <h2 className="text-sm font-semibold">{title}</h2>
      {empty ? <p className="flex h-64 items-center justify-center text-sm text-muted-foreground">所选范围暂无数据</p> : <>
        {failed && <p role="status" className="mt-3 text-sm text-muted-foreground">图表加载失败，请查看下方数据表。</p>}
        <div ref={ref} aria-hidden="true" className="mt-3 h-64 w-full" />
      </>}
      <details className="mt-2 text-xs text-muted-foreground">
        <summary className="min-h-8 cursor-pointer">查看{title}数据表</summary>
        <div className="max-h-64 overflow-auto"><table className="w-full text-left"><caption className="sr-only">{title}{unit && `（${unit}）`}</caption><thead><tr><th scope="col" className="p-2">日期 / 分类</th>{series.map((item) => <th scope="col" key={item.name} className="p-2">{item.name}{unit && `（${unit}）`}</th>)}</tr></thead><tbody>{labels.map((label, index) => <tr key={label} className="border-t border-border"><th scope="row" className="p-2 font-normal">{label}</th>{series.map((item) => <td key={item.name} className="p-2 tabular-nums">{item.values[index]?.toLocaleString("zh-CN", { maximumFractionDigits: 2 }) ?? "—"}</td>)}</tr>)}</tbody></table></div>
      </details>
    </section>
  )
}
