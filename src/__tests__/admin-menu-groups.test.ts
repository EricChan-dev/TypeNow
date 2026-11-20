/**
 * 后台侧边栏二级菜单（src/lib/refine/resources.tsx）。
 *
 * 用户请求（m04223）：「后台管理的侧边栏整合一下，整合为二级菜单」。
 *
 * 这里锁的是 Refine 的**嵌套契约**，不是我们自己的约定 —— 出问题的方式很安静：
 *   · 子资源的 `meta.parent` 没命中任何父资源 → Refine 的 getParentResource
 *     退化成 `{ name: parentName }` 空壳，那一项从菜单里**消失**，不报错；
 *   · 父资源既没有 `list` 又没有 children → prepareItem 直接丢弃；
 *   · 顺手改了某个 `list` 路径 → 点进去 404。
 * 三种都不会让 build 失败，所以用测试钉住。
 */
import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"

const ROOT = process.cwd()
const SRC = path.join(ROOT, "src/lib/refine/resources.tsx")

/** 去掉注释再断言：这份文件的注释里大量出现 "parent" / "list" 字样。 */
function stripComments(s: string): string {
  return s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1")
}

const raw = fs.readFileSync(SRC, "utf8")
const code = stripComments(raw)

/** 把每个 `{ name: "...", ... }` 资源块粗切成对象文本，用于逐块断言。 */
function resourceBlocks(): string[] {
  const out: string[] = []
  const re = /\{\s*\n\s*name:\s*"[^"]+",[\s\S]*?\n\s*\}/g
  for (const m of code.matchAll(re)) out.push(m[0])
  return out
}

const blocks = resourceBlocks()

const nameOf = (b: string) => b.match(/name:\s*"([^"]+)"/)![1]
const parentOf = (b: string) => b.match(/parent:\s*"([^"]+)"/)?.[1] ?? null
const listOf = (b: string) => b.match(/list:\s*"([^"]+)"/)?.[1] ?? null

const names = blocks.map(nameOf)
const groups = blocks.filter((b) => listOf(b) === null).map(nameOf)
const children = blocks.filter((b) => listOf(b) !== null)

/** 有意留在一级、不归任何分组的概览项。 */
const TOP_LEVEL = new Set(["dashboard", "finance"])

describe("资源表结构", () => {
  it("解析出了全部资源（解析器本身失效时不要静默通过）", () => {
    expect(blocks.length).toBeGreaterThan(0)
    // 原有20个业务资源 + 财务工具/结算档案 + 客服工作台（d665a2b8）+ 素材库 + 5个分组标题。
    expect(children.length).toBe(25)
    expect(groups.length).toBe(5)
  })

  it("分组父节点都没有 list（点进去不该有页面）", () => {
    for (const b of blocks.filter((x) => listOf(x) === null)) {
      expect(b).not.toMatch(/list:/)
      // 没有 children 的父节点会被 Refine 丢弃，必须有 label 才有标题可显示
      expect(b).toMatch(/label:\s*"/)
    }
  })

  it("除两个概览项外，每个子资源的 parent 都命中一个真实分组", () => {
    // dashboard / finance 是**有意**留在一级的概览项（见下面「一级项保留在顶层」），
    // 它们有 list 但没有 parent 是对的 —— 「有 list」不等于「是子项」。
    for (const b of children) {
      if (TOP_LEVEL.has(nameOf(b))) {
        expect(parentOf(b), `${nameOf(b)} 是一级项，不该有 parent`).toBeNull()
        continue
      }
      const p = parentOf(b)
      expect(p, `${nameOf(b)} 缺 meta.parent`).toBeTruthy()
      expect(groups, `${nameOf(b)} 的 parent "${p}" 不是已声明的分组`).toContain(p)
    }
  })

  it("没有任何子资源互相嵌套（只允许两层）", () => {
    // 父节点若同时有 parent，就会变成三级菜单 —— Refine 支持，但我们不要
    for (const b of blocks.filter((x) => listOf(x) === null)) {
      expect(parentOf(b)).toBeNull()
    }
  })
})

describe("一级项保留在顶层", () => {
  it("仪表盘与经营看板没有被塞进分组", () => {
    // 这两个是"天天看"的概览，多一层点击是净损失
    for (const n of ["dashboard", "finance"]) {
      const b = blocks.find((x) => nameOf(x) === n)!
      expect(parentOf(b), `${n} 不该有 parent`).toBeNull()
    }
  })
})

describe("路径未变（改分组不该改路由）", () => {
  const expected: Record<string, string> = {
    dashboard: "/admin",
    finance: "/admin/finance",
    "finance-tools": "/admin/finance-tools",
    "finance-settlements": "/admin/finance-settlements",
    courses: "/admin/courses",
    lessons: "/admin/lessons",
    sentences: "/admin/sentences",
    studio: "/admin/studio",
    materials: "/admin/materials",
    media: "/admin/media",
    knowledge: "/admin/knowledge",
    users: "/admin/users",
    "practice-records": "/admin/practice",
    "ai-chats": "/admin/ai-chats",
    "ai-cost": "/admin/ai-cost",
    "payment-orders": "/admin/payments",
    withdrawals: "/admin/withdrawals",
    subscriptions: "/admin/subscriptions",
    feedback: "/admin/feedback",
    // 企业微信「微信客服」后台工作台（d665a2b8），归在「人」分组下；
    // name 是 wecom-kf 而路由是 /admin/support —— 两个名字不一致是历史遗留，
    // 改路由会让已收藏的链接 404，所以只把差异钉在这里。
    "wecom-kf": "/admin/support",
    analytics: "/admin/analytics",
    "content-analytics": "/admin/content-analytics",
    "audit-logs": "/admin/audit-logs",
    events: "/admin/events",
    sms: "/admin/sms",
  }

  it("原有路由保持不变且包含两个财务新入口", () => {
    const actual: Record<string, string> = {}
    for (const b of children) actual[nameOf(b)] = listOf(b)!
    expect(actual).toEqual(expected)
  })

  it("create / edit / show 声明仍在", () => {
    const courses = blocks.find((b) => nameOf(b) === "courses")!
    expect(courses).toContain('create: "/admin/courses/new"')
    expect(courses).toContain('edit: "/admin/courses/:id/edit"')
    const users = blocks.find((b) => nameOf(b) === "users")!
    expect(users).toContain('show: "/admin/users/:id"')
  })

  it("只读资源仍然只有 list（别顺手给审计/提现加编辑入口）", () => {
    for (const n of ["audit-logs", "withdrawals", "practice-records", "events"]) {
      const b = blocks.find((x) => nameOf(x) === n)!
      expect(b, `${n} 不该有 create`).not.toMatch(/create:/)
      expect(b, `${n} 不该有 edit`).not.toMatch(/edit:/)
    }
  })
})

describe("分组本身", () => {
  it("五个分组，名字与导出常量一致", () => {
    expect(groups).toEqual(["content", "people", "money", "insight", "system"])
    expect(code).toContain("export const RESOURCE_GROUPS")
  })

  it("每个分组都有图标（没有图标的 SubMenu 会与同级项对不齐）", () => {
    for (const b of blocks.filter((x) => listOf(x) === null)) {
      expect(b, `${nameOf(b)} 缺 icon`).toMatch(/icon:\s*<\w+/)
    }
  })
})
