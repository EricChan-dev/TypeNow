/**
 * 移动端密度（2026-11 用户反馈）：「像老年机大号字体」。
 *
 * 这类问题用源码契约锁，比截图更稳 —— 截图会随数据/窗口变，而这里的三条是
 * 产品口径：
 *   ① 收紧必须只发生在 `@media (max-width: 768px)` 里（桌面不许被顺带改掉）；
 *   ② 课程列表手机上一行两张（1 列是这次被点名的痛点，`auto-fill` 的 270px 下限
 *      在 375px 屏幕上必然只剩一列）；
 *   ③ 我的课程顶部统计必须一行（6 格），而不是 3×2 占两行。
 *
 * 另外守住「别硬折行」：胶囊按钮统一 `white-space: nowrap`，靠缩字号解决放不下。
 */
import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"

const ROOT = process.cwd()
const read = (f: string) => fs.readFileSync(path.join(ROOT, f), "utf8")

describe("移动端密度层", () => {
  const css = read("src/app/home/mobile-tuning.css")
  const layout = read("src/app/home/layout.tsx")

  it("在 home/layout 里最后引入（同特异性时后加载者生效）", () => {
    const tuningIdx = layout.indexOf('import "./mobile-tuning.css"')
    const shellIdx = layout.indexOf('import "./home-shell.css"')
    expect(tuningIdx).toBeGreaterThan(-1)
    expect(shellIdx).toBeGreaterThan(-1)
    expect(tuningIdx).toBeGreaterThan(shellIdx)
  })

  it("所有规则都在媒体查询里，桌面不受影响", () => {
    // 文件里每个选择器块都必须落在 @media 内：用「媒体查询出现次数」做个粗校验，
    // 再断言不存在顶格的 .home-ref 规则（顶格 = 无条件生效）
    expect(css).toMatch(/@media \(max-width: 768px\)/)
    expect(css).toMatch(/@media \(max-width: 400px\)/)
    const unconditional = css
      .split("\n")
      .filter((line) => /^\.(home-ref|store-market-page)/.test(line))
    expect(unconditional).toEqual([])
  })

  it("课程卡：手机上一行两张", () => {
    expect(css).toMatch(/\.store-market-page \.TypeList ul \{[^}]*grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/)
  })

  it("把「老年机数字」逐个收掉（37/48/44px 那批）", () => {
    expect(css).toMatch(/\.parame li p b \{[^}]*font-size: 22px/)
    expect(css).toMatch(/\.percent-num \{[^}]*font-size: 30px/)
    expect(css).toMatch(/\.progress b \{[^}]*font-size: 26px/)
    expect(css).toMatch(/\.hours-title \{[^}]*font-size: 18px/)
    expect(css).toMatch(/\.ref-title h2 \{[^}]*font-size: 16px/)
  })

  it("胶囊按钮不折行 —— 靠缩字号而不是换行", () => {
    expect(css).toMatch(/white-space: nowrap/)
  })
})

describe("我的课程：统计一行 + 手机字号", () => {
  const mine = read("src/components/home/store/MyCoursesClient.tsx")

  it("统计网格手机 6 列（一行），不再 grid-cols-3", () => {
    expect(mine).toContain("grid grid-cols-6 gap-1 sm:gap-2")
    expect(mine).not.toContain("grid-cols-3 gap-2 sm:grid-cols-6")
  })

  it("标签用 4 字缩写 + title 兜全称（6 格一行放不下长标签）", () => {
    expect(mine).toContain('label="已完成" title="已完成课节"')
    expect(mine).toContain('label="学习中" title="学习中课程"')
    expect(mine).toContain('label="今日课程" title="今日练习课程"')
  })

  it("卡片字号在手机上更小（14/9.5），桌面回到 text-xl", () => {
    expect(mine).toMatch(/text-\[9\.5px\][^"]*sm:text-\[11px\]/)
    expect(mine).toMatch(/text-\[14px\][^"]*sm:text-xl/)
  })
})

describe("推广中心：整体缩小而不是硬换行", () => {
  const dash = read("src/app/home/partner/PartnerDashboard.tsx")

  const dashboardCss = read("src/app/home/partner/partner-dashboard.css")
  const mobile = dashboardCss.split("@media (max-width: 1023px)")[1]

  it("语义标题与容器保留紧凑小屏间距，桌面使用独立断点", () => {
    expect(dash).toContain('className="partner-dashboard-title"')
    expect(dash).toContain("partner-dashboard-track partner-dashboard__layout")
    expect(dashboardCss).toMatch(/\.partner-dashboard-title\s*\{[^}]*font-size: clamp\(24px, 2\.5vw, 32px\)/)
    expect(mobile).toContain("--partner-gap: 16px")
    expect(mobile).toMatch(/\.partner-dashboard\.partner-page-shell\s*\{[^}]*padding: 16px 12px/)
    expect(dashboardCss).toContain("@media (min-width: 1024px)")
  })

  it("次要统计卡在手机压成短行，素材区保留紧凑内距与字号", () => {
    expect(dash).toContain('"partner-dashboard__stat"')
    expect(mobile).toContain("--partner-card-padding: 16px")
    expect(mobile).toMatch(/\.partner-dashboard__summary-grid\s*\{[^}]*gap: 8px/)
    expect(mobile).toMatch(/\.partner-dashboard__stat:not\(\.partner-dashboard__stat--accent\)\s*\{[^}]*grid-template-columns: minmax\(0, 1fr\) auto;[^}]*padding: 10px 12px/)
    expect(mobile).toMatch(/:nth-child\(2\)\s*\{[^}]*font-size: 16px/)
    expect(dash).toMatch(/flex-1 py-2\.5 text-\[13px\][^`]*sm:py-3 sm:text-sm/)
  })
})
