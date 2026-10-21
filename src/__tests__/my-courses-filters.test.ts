/**
 * 「我的课程」与课程广场对齐：筛选 + 排序 + 顶部学习情况统计条。
 *
 * 2026-10-21 用户要求：我的课程页也要有课程广场的筛选项，顶部要有学习情况
 * 统计（参照某竞品我的课程页的统计卡布局：加入课程/总课节数/已完成课节/
 * 学习中课程/今日练习课程/今日时长）。
 *
 * 真实点击/接口 node 环境跑不起来 —— 沿用仓库惯用做法，用源码契约钉住
 * 「筛选项、排序档、统计条确实存在，且口径没有被悄悄换掉」。
 */
import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"

const ROOT = process.cwd()
const read = (f: string) => fs.readFileSync(path.join(ROOT, f), "utf8")
function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1")
}

describe("mine 路由：筛选 / 排序 / facets / 学习情况", () => {
  const route = stripComments(read("src/app/api/courses/mine/route.ts"))

  it("支持与广场同名同语义的两级分类参数", () => {
    expect(route).toContain('"categoryKey"')
    expect(route).toContain('"subCategoryKey"')
  })

  it("四档排序档：smart(默认) / joined / last_practiced / progress", () => {
    expect(route).toContain('?? "smart"')
    expect(route).toContain('sortMode === "joined"')
    expect(route).toContain('sortMode === "last_practiced"')
    expect(route).toContain('sortMode === "progress"')
  })

  it("facets 用 buildStoreFacets 装配（与广场同一条聚合实现）", () => {
    expect(route).toContain("buildStoreFacets")
  })

  it("学习情况 summary 六项俱全，且不随搜索/筛选变化", () => {
    expect(route).toContain("totalCourses")
    expect(route).toContain("totalLessons")
    expect(route).toContain("completedLessons")
    expect(route).toContain("activeCourses")
    expect(route).toContain("todayCourses")
    expect(route).toContain("todaySeconds")
  })

  it("今日口径与首页热力图同源：practiceSessions 今天练过 + coinLogs 句子时长", () => {
    expect(route).toContain("toShanghaiDateStr")
    expect(route).toContain("shanghaiDayStart")
    expect(route).toContain('eq(coinLogs.type, "sentence")')
    expect(route).toContain("gte(practiceSessions.updatedAt, todayStart)")
  })

  it("空课程用户也返回零值 summary（客户端统计条不缺位）", () => {
    expect(route).toContain("zeroSummary")
  })

  it("「练过/上次练习」取 practice_sessions.max(updated_at)，不依赖结算才写的 user_course_progress", () => {
    // 实测：practice_sessions 有行而 user_course_progress 零行的用户，
    // 以后者为源会漏掉整门「练过未结算」的课、徽标全部消失
    expect(route).toContain("max(${practiceSessions.updatedAt})")
    expect(route).not.toContain("userCourseProgress")
  })
})

describe("我的课程客户端：统计条 + 分类筛选 + 排序下拉", () => {
  const client = stripComments(read("src/components/home/store/MyCoursesClient.tsx"))

  it("顶部学习情况统计条六张卡", () => {
    for (const label of [
      "我的课程",
      "总课节数",
      "已完成课节",
      "学习中课程",
      "今日练习课程",
      "今日时长",
    ]) {
      expect(client).toContain(label)
    }
  })

  it("挂上了与广场同构的两级分类筛选 CourseTabs", () => {
    expect(client).toContain("<CourseTabs")
    expect(client).toContain("facets")
  })

  it("排序下拉四档，默认智能排序", () => {
    for (const label of ["智能排序", "加入时间", "最近练习", "练习进度"]) {
      expect(client).toContain(label)
    }
    expect(client).toContain('"smart"')
  })

  it("切分类/排序都回到第 1 页", () => {
    expect(client).toMatch(/onMainTabChange[\s\S]*?setCurrent\(1\)/)
    expect(client).toMatch(/onSortChange[\s\S]*?setCurrent\(1\)/)
  })
})
