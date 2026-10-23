import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"
import { NAV_GROUPS } from "@/components/home/nav-groups"

/**
 * 「动态广场」与「排行榜」被**隐藏**了 —— 隐藏 ≠ 删除。
 *
 * 2026-10-17 按需求把这两个入口从侧边栏摘掉，但路由、页面、接口、数据表全部保留
 * （老用户的书签不该 404）。这两条性质都容易在后续改动里被破坏：
 *
 *   · 有人为了"清理"，把 /home/feed、/home/leaderboard 的页面一起删了；
 *   · 有人看到导入的图标，顺手把导航项加回来。
 *
 * 所以这里同时锁定「导航里没有」和「路由还在」。
 */

const ROOT = process.cwd()
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), "utf8")
const has = (p: string) => fs.existsSync(path.join(ROOT, p))
function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1")
}

// 导航数据在 nav-groups.ts（2026-10-17 从 RefSidebar 里抽出来的），断言盯这里
const NAV = "src/components/home/nav-groups.ts"

describe("侧边栏仍有「动态广场」「指法跟打」隐藏，排行榜已恢复", () => {
  const sidebar = stripComments(read(NAV))

  it("动态广场与指法跟打仍然没有入口", () => {
    expect(sidebar).not.toContain('key: "/home/feed"')
    expect(sidebar).not.toContain('key: "/home/typing"')
    expect(sidebar).not.toContain("动态广场")
    expect(sidebar).not.toContain("指法跟打")
  })

  it("排行榜已恢复入口（2026-10-21 批次 E）", () => {
    // 排行榜的周/月双维度做完后重新放开；feed 与指法跟打维持隐藏。
    // 恢复方式与理由见 nav-groups.ts 顶部「2026-10-21：恢复排行榜入口」段。
    expect(sidebar).toContain('key: "/home/leaderboard"')
    expect(sidebar).toContain("排行榜")
  })

  it("学习计划已恢复，练习组里能看到它", () => {
    // 2026-10-21：学习计划三块内容补齐后重新放开入口（见 nav-groups.ts 顶部说明）
    expect(sidebar).toContain('key: "/home/study-plan"')
    expect(sidebar).toContain("学习计划")
  })

  it("恢复说明留在注释里（以后要加回来能找到怎么加）", () => {
    const raw = read(NAV)
    expect(raw).toContain("/home/feed")
    expect(raw).toContain("/home/typing")
    expect(raw).toContain("/home/study-plan")
    expect(raw).toContain("/home/leaderboard")
    expect(raw).toContain("Newspaper")
    expect(raw).toContain("Trophy")
    expect(raw).toContain("Keyboard")
    expect(raw).toContain("ListChecks")
  })
})

describe("隐藏 ≠ 删除：路由与页面都还在", () => {
  it("四个页面文件仍在", () => {
    expect(has("src/app/home/feed/page.tsx")).toBe(true)
    expect(has("src/app/home/leaderboard/page.tsx")).toBe(true)
    expect(has("src/app/home/typing/page.tsx")).toBe(true)
    expect(has("src/app/home/study-plan/page.tsx")).toBe(true)
  })

  it("动态广场背后的接口还在（页面依赖它）", () => {
    // 只确认接口目录没被顺手删掉；具体行为由各路由自己的测试覆盖
    expect(has("src/app/api/posts") || has("src/app/api/feed")).toBe(true)
  })
})

describe("落地页的界面复刻与产品一致", () => {
  it("复刻出来的侧边栏也不列排行榜", () => {
    const win = stripComments(read("src/components/landing-v2/AppWindow.tsx"))
    expect(win).not.toContain("排行榜")
  })
})

describe("侧边栏排布（重排后：6 组，按一天的使用动线）", () => {
  const items = NAV_GROUPS.flat()

  it("每个导航项都指向真实存在的页面", () => {
    // 这是最容易静默坏掉的地方：改 key 改错一个字母，导航点了就是 404
    for (const item of items) {
      expect(has(`src/app${item.key}/page.tsx`), `${item.key} 没有对应页面`).toBe(true)
    }
  })

  it("没有重复项（同一个路由出现两次会高亮错乱）", () => {
    const keys = items.map((i) => i.key)
    expect(new Set(keys).size).toBe(keys.length)
  })

  it("分组规模受控：一组最多 6 项（别再塞成 8 项一坨）", () => {
    // 上限从 5 提到 6 是批次 D「知识库」带的：规格 D7 要求 ④ 查与记组新增
    // 知识库入口，同时明确保留音标与 16 时态，三者并存正好是 6 项。
    // 这条约束的本意是「别把互不相干的东西堆成 8 项一坨」，6 仍在可控范围；
    // 若哪天再往上加，先想清楚它该不该单独成组，而不是继续抬这个数字。
    // 组数 5 → 6 是批次 E 恢复排行榜独立成组带来的。
    expect(NAV_GROUPS.length).toBe(6)
    for (const group of NAV_GROUPS) {
      expect(group.length).toBeGreaterThanOrEqual(1)
      expect(group.length).toBeLessThanOrEqual(6)
    }
  })

  it("④ 查与记组：先查（词 / 知识库）再存（单词本 / 笔记本）；音标与 16 时态不设导航入口", () => {
    // 2026-10-21 用户要求：这两个工具只从知识库进（知识库 phonetics/tenses
    // 频道本来就是跳转），侧边栏摘入口但路由保留，直接访问 URL 仍可用。
    const lookup = NAV_GROUPS.find((g) => g.some((i) => i.key === "/home/dictionary"))
    expect(lookup?.map((i) => i.key)).toEqual([
      "/home/dictionary",
      "/home/knowledge",
      "/home/wordbook",
      "/home/notes",
    ])
    expect(items.map((i) => i.key)).not.toContain("/home/phonetics")
    expect(items.map((i) => i.key)).not.toContain("/home/tenses")
  })

  it("首页单独成组且排第一（每天的第一落点）", () => {
    expect(NAV_GROUPS[0].map((i) => i.key)).toEqual(["/home"])
  })

  it("「练习」组是错题本 + 学习计划（指法跟打仍隐藏）", () => {
    const practice = NAV_GROUPS.find((g) => g.some((i) => i.key === "/home/review"))
    expect(practice?.map((i) => i.key)).toEqual(["/home/review", "/home/study-plan"])
  })

  it("排行榜单独成组，夹在「查与记」与「账户与增长」之间", () => {
    // 批次 E 恢复：它既不属于"今天练什么"，也不属于"账户"，单独一组才不搅浑别的组
    const boardGroup = NAV_GROUPS.find((g) => g.some((i) => i.key === "/home/leaderboard"))
    expect(boardGroup?.map((i) => i.key)).toEqual(["/home/leaderboard"])

    const flatKeys = NAV_GROUPS.map((g) => g[0].key)
    expect(flatKeys.indexOf("/home/leaderboard")).toBe(
      flatKeys.indexOf("/home/dictionary") + 1
    )
    expect(flatKeys[flatKeys.length - 1]).toBe("/home/membership")
  })

  it("⑤ 账户与增长：会员中心 → 合伙人招募 → 推广中心（招募页始终展示计划介绍）", () => {
    // 2026-10-23 用户要求：侧边栏新增「合伙人招募」，无论是否已开通合伙人，
    // 都能看到计划介绍；「推广中心」保留身份分流（未开通=介绍 / 已开通=工作台）。
    const growth = NAV_GROUPS.find((g) => g.some((i) => i.key === "/home/partner"))
    expect(growth?.map((i) => i.key)).toEqual([
      "/home/membership",
      "/home/partner-recruit",
      "/home/partner",
    ])
    // 招募页是独立路由（不与 /home/partner 共用），不走身份分流：
    // 服务端查 is_partner 后传给 PartnerJoin，已开通时隐藏购买 CTA
    expect(has("src/app/home/partner-recruit/page.tsx")).toBe(true)
    const recruit = stripComments(read("src/app/home/partner-recruit/page.tsx"))
    expect(recruit).toContain("alreadyPartner={isPartner}")
  })
})
