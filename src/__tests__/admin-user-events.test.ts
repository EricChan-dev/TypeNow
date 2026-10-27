/**
 * 后台「用户详情 → 埋点记录」的两条硬约束（2026-11）。
 *
 * 用户原话：「我主要看不到 27 日的埋点，我想要点进去用户管理后，他的埋点都能看到，
 * 可以分页」。当时有两个坑，都表现为「这个人的埋点丢了」，所以用测试钉住：
 *
 *   1. **点整行 = 隐式筛选**。原来的 `onRow.onClick` 把表格过滤成被点的那一个
 *      事件类型；而 `register_success` / `login_success` / `paywall_shown` 只在
 *      注册当天出现过 —— 点到它们，页面上就只剩那一天。现在筛选只能从事件标签
 *      旁边那个明确的「只看」触发。
 *   2. **分页是客户端假分页**。接口固定只给最新 30 条，表格再在本地分页，
 *      翻页翻不出第 31 条 —— 老数据（以及「昨天的埋点」）根本到不了眼前。
 *      现在页码 / 页长进请求参数，total 用接口的真值。
 *
 * 另外两条是配套的可读性修复：时间列必须一眼可见（原先被 `属性` 列挤到横向
 * 滚动里），以及切回标签自动重取（后台常开一整天，回来看到的必须是当前数据）。
 */
import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"

const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), "utf8")

const PAGE = "src/app/admin/users/[id]/page.tsx"

describe("后台用户详情：埋点记录", () => {
  const src = read(PAGE)

  it("不再靠点整行筛选（避免误触后只剩某一天）", () => {
    expect(src).not.toMatch(/onRow=\{[\s\S]{0,200}setEventFilter/)
    // 显式入口：事件标签旁边的「只看」
    expect(src).toContain("只看")
    expect(src).toContain("setEventFilter(t)")
  })

  it("分页走服务端：页码与页长都进请求参数", () => {
    expect(src).toContain("?page=${eventPage}&pageSize=${eventPageSize}")
    const table = src.slice(src.indexOf("<Table"), src.indexOf("/>", src.indexOf("<Table")))
    expect(table).toContain("current: eventPage")
    expect(table).toContain("pageSize: eventPageSize")
    expect(table).toContain("total: eventsTotal")
    expect(table).toContain("onChange:")
  })

  it("条数用接口返回的 total（筛选后显示筛选后的数量）", () => {
    expect(src).toContain("eventsTotal || stats?.eventCount")
    expect(src).toContain("total: number")
  })

  it("时间列钉在右侧且有宽度（否则被「属性」列挤进横向滚动，看不到日期）", () => {
    const timeCol = src.slice(src.indexOf('title: "时间"'), src.indexOf('title: "时间"') + 260)
    expect(timeCol).toContain('fixed: "right"')
    expect(timeCol).toMatch(/width:\s*170/)
    // 「属性」列必须给宽度，否则 max-content 会把时间列推出去
    const propCol = src.slice(src.indexOf('title: "属性"'), src.indexOf('title: "属性"') + 240)
    expect(propCol).toMatch(/width:\s*\d+/)
  })

  it("切回标签自动重取（两个接口一起）", () => {
    expect(src).toContain('addEventListener("visibilitychange"')
    expect(src).toContain("refetchUser()")
    expect(src).toContain("refetchEvents()")
  })
})
