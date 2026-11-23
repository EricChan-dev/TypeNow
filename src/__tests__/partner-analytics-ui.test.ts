import { readFileSync, existsSync } from "node:fs"
import { resolve } from "node:path"
import { describe, expect, it } from "vitest"

const source = (path: string) => existsSync(resolve(path)) ? readFileSync(resolve(path), "utf8") : ""
const root = "src/components/home/partner-analytics/"

describe("partner analytics frontend source policies", () => {
  it("uses a shared view for the guarded page and desktop dialog", () => {
    const page = source("src/app/home/partner/analytics/page.tsx")
    expect(page).toContain("getSession()")
    expect(page).toContain("users.isPartner")
    expect(page).toContain('redirect("/home/partner")')
    expect(page).toContain("<PartnerAnalyticsView")
    expect(source(root + "PartnerAnalyticsDialog.tsx")).toContain("<PartnerAnalyticsView")
    expect(source("src/app/home/partner/PartnerDashboard.tsx")).toContain("<PartnerAnalyticsEntry")
  })
  it("uses native modal focus containment, cleanup, and responsive navigation", () => {
    const dialog = source(root + "PartnerAnalyticsDialog.tsx")
    expect(dialog).toContain("showModal()")
    expect(dialog).toContain("onCancel")
    expect(dialog).toContain(".focus()")
    expect(dialog).toContain('document.body.style.overflow = "hidden"')
    expect(dialog).toContain('matchMedia("(min-width: 1024px)")')
    expect(source(root + "PartnerAnalyticsEntry.tsx")).toContain('href="/home/partner/analytics"')
  })
  it("aborts obsolete requests and never fetches payment or withdrawal endpoints", () => {
    const view = source(root + "PartnerAnalyticsView.tsx")
    expect(view).toContain("AbortController")
    expect(view).toContain("controller.abort()")
    expect(view).toContain("controller.signal.aborted")
    expect(view).toContain("/api/partner/analytics?")
    expect(view).not.toMatch(/\/api\/(payment|partner\/withdraw)/)
    for (const preset of ["last7", "last30", "thisMonth", "lastMonth", "thisYear", "custom"]) {
      expect(source(root + "AnalyticsFilters.tsx")).toContain(preset)
    }
  })
  it("displays commission units and cohort conversion without inventing dates or data", () => {
    const view = source(root + "PartnerAnalyticsView.tsx")
    const summary = source(root + "AnalyticsSummary.tsx")
    expect(summary).toContain("fen / 100")
    expect(summary).toContain("summary.conversionRate * 100")
    expect(summary).toContain("暂无邀请，暂不计算转化率")
    expect(view).toContain("data.summary.inviteCount - data.summary.paidInviteCount")
    expect(view).toContain("result?.key === key")
    expect(view).toContain('cache: "no-store"')
    expect(view).not.toContain("new Date(")
    expect(view).not.toMatch(/Math\.random|mockData|fakeData/)
    expect(view).toContain("不是订单成交总额")
    expect(view).toContain("不代表该期间发生的退款")
  })
  it("lazy-loads charts and cleans observers and ECharts instances", () => {
    const chart = source(root + "AnalyticsChart.tsx")
    expect(chart).toContain('import("echarts/core")')
    expect(chart).toContain("ResizeObserver")
    expect(chart).toContain(".disconnect()")
    expect(chart).toContain(".dispose()")
    expect(chart).toContain('outerBoundsMode: "same"')
    expect(chart).toContain('outerBoundsContain: "axisLabel"')
    expect(chart).not.toMatch(/containLabel\s*:/)
    expect(chart).toContain('getPropertyValue("--brand")')
  })
})
