import { describe, it, expect, vi, afterEach } from "vitest"
import { readRangeSelection } from "@/lib/admin-range-filters"
import { eventsUrl } from "@/lib/admin-links"
import { drilldownBadges, withoutDrilldown } from "@/lib/admin-drilldown"
import {
  trendOption,
  multiLineOption,
  aiCostDailyOption,
  financeDailyOption,
} from "@/lib/admin-chart-options"
import {
  AUDIT_ACTIONS,
  AUDIT_TARGET_TYPES,
  auditActionLabel,
  auditTargetLabel,
} from "@/lib/admin-audit-labels"
import { sanitizeAuditDetail } from "@/lib/admin-audit"
import { dataProvider } from "@/lib/refine/data-provider"

describe("readRangeSelection 默认口径对齐", () => {
  it("不传 fallback 时保持向后兼容（回退 DEFAULT_RANGE = week）", () => {
    expect(readRangeSelection([])).toEqual({ range: "week", from: null, to: null })
  })

  it("列表页传 fallback='all' 时，URL 无 range 参数应返回 all（避免高亮近一周却查全量）", () => {
    expect(readRangeSelection([], "all")).toEqual({ range: "all", from: null, to: null })
    expect(readRangeSelection(undefined, "all")).toEqual({ range: "all", from: null, to: null })
  })

  it("URL 显式带 range 时优先使用 URL 值", () => {
    expect(
      readRangeSelection([{ field: "range", value: "week" }], "all"),
    ).toEqual({ range: "week", from: null, to: null })
  })
})

describe("eventsUrl 自定义区间与内部流量参数透传", () => {
  it("支持 from / to 与非默认 internal 参数，默认 internal=hide 省略", () => {
    expect(
      eventsUrl({ range: "custom", from: "2026-10-01", to: "2026-10-07", internal: "hide" }),
    ).toBe("/admin/events?range=custom&from=2026-10-01&to=2026-10-07")

    expect(
      eventsUrl({ range: "week", internal: "all" }),
    ).toBe("/admin/events?range=week&internal=all")
  })
})

describe("drilldownBadges 与 withoutDrilldown 增强", () => {
  it("自定义区间带 from/to 时展示完整起止日期，清空时一并移除 from/to", () => {
    const filters = [
      { field: "range", operator: "eq" as const, value: "custom" },
      { field: "from", operator: "eq" as const, value: "2026-10-01" },
      { field: "to", operator: "eq" as const, value: "2026-10-07" },
      { field: "q", operator: "eq" as const, value: "test" },
    ]
    const badges = drilldownBadges(filters)
    expect(badges).toEqual([{ field: "range", label: "时间：2026-10-01 ~ 2026-10-07" }])
    expect(withoutDrilldown(filters)).toEqual([{ field: "q", operator: "eq", value: "test" }])
  })

  it("支持 userId、handled 与提现状态中文标签", () => {
    const badges = drilldownBadges([
      { field: "status", operator: "eq", value: "processing" },
      { field: "handled", operator: "eq", value: "0" },
      { field: "userId", operator: "eq", value: "u-12345678" },
    ])
    expect(badges.map((b) => b.label)).toEqual([
      "状态：处理中",
      "仅待人工核对",
      "指定用户：u-123456",
    ])
  })
})

describe("单点折线图必须显示数据圆点（修复仪表盘首屏『今天』空白图）", () => {
  it("1 个数据点时 showSymbol 为 true，多个点时为 false", () => {
    const oneTrend = trendOption([{ bucket: "2026-12-03", click: 5 }], ["click"], "day") as {
      series: { showSymbol: boolean }[]
    }
    expect(oneTrend.series[0].showSymbol).toBe(true)

    const twoTrend = trendOption(
      [{ bucket: "2026-12-02", click: 2 }, { bucket: "2026-12-03", click: 5 }],
      ["click"],
      "day",
    ) as { series: { showSymbol: boolean }[] }
    expect(twoTrend.series[0].showSymbol).toBe(false)

    const oneMulti = multiLineOption(
      [{ date: "2026-12-03", users: 3 }],
      "date",
      [{ key: "users", label: "新增用户" }],
    ) as { series: { showSymbol: boolean }[] }
    expect(oneMulti.series[0].showSymbol).toBe(true)

    const oneAi = aiCostDailyOption([
      { day: "2026-12-03", promptTokens: 100, completionTokens: 50 },
    ]) as { series: { showSymbol: boolean }[] }
    expect(oneAi.series[0].showSymbol).toBe(true)

    const oneFin = financeDailyOption([
      { date: "2026-12-03", grossFen: 1000, refundFen: 0, commissionFen: 0, platformFen: 1000 },
    ]) as { series: { showSymbol: boolean }[] }
    expect(oneFin.series[0].showSymbol).toBe(true)
  })
})

describe("审计词表完整性与 token 统计字段免误杀", () => {
  it("覆盖全部线上实际使用的动作与目标类型，且均有中文名", () => {
    for (const action of [
      "approve",
      "reject",
      "takedown",
      "refund",
      "dispose",
      "finance_export",
      "finance_settlement",
      "reply",
    ]) {
      expect(AUDIT_ACTIONS).toContain(action)
      expect(auditActionLabel(action)).not.toBe(action)
    }

    for (const target of [
      "studio_project",
      "knowledge_lesson",
      "media_link",
      "partner_application",
      "partner_tier",
      "withdrawal",
      "subscription",
      "support_message",
      "finance",
      "settlements",
    ]) {
      expect(AUDIT_TARGET_TYPES).toContain(target)
      expect(auditTargetLabel(target)).not.toBe(target)
    }
  })

  it("sanitizeAuditDetail 保留 promptTokens/completionTokens 等统计量，但仍剥离凭据 token", () => {
    const out = sanitizeAuditDetail({
      promptTokens: 1200,
      completionTokens: 350,
      totalTokens: 1550,
      cacheHitTokens: 800,
      token: "secret-jwt",
      accessToken: "secret-access",
    }) as Record<string, unknown>

    expect(out.promptTokens).toBe(1200)
    expect(out.completionTokens).toBe(350)
    expect(out.totalTokens).toBe(1550)
    expect(out.cacheHitTokens).toBe(800)
    expect(out.token).toBeUndefined()
    expect(out.accessToken).toBeUndefined()
  })
})

describe("dataProvider 非 JSON 错误与 401 状态码透传", () => {
  const origFetch = globalThis.fetch
  afterEach(() => {
    globalThis.fetch = origFetch
  })

  it("网关返回纯文本/HTML 错误时不抛 SyntaxError，且携带 statusCode", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response("Invalid origin", { status: 403, headers: { "content-type": "text/plain" } }),
    )
    await expect(dataProvider.getOne({ resource: "courses", id: "1" })).rejects.toMatchObject({
      message: "Invalid origin",
      statusCode: 403,
    })
  })

  it("401 JSON 响应携带 statusCode=401 供 authProvider.onError 触发重新登录", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      Response.json({ error: "Unauthorized" }, { status: 401 }),
    )
    await expect(dataProvider.getList({ resource: "courses" })).rejects.toMatchObject({
      message: "Unauthorized",
      statusCode: 401,
    })
  })
})
