import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"
import { NAV_GROUPS } from "@/components/home/nav-groups"

/**
 * 「动态广场」「指法跟打」「笔记本」「排行榜」被**隐藏**了 —— 隐藏 ≠ 删除。
 *
 * 2026-10-17 按需求把动态广场 / 排行榜从侧边栏摘掉（排行榜 2026-10-21 批次 E
 * 恢复、2026-10-26 再次收起；笔记本 2026-10-26 收起）。所有隐藏入口的路由、
 * 页面、接口、数据表全部保留（老用户的书签不该 404）。这条性质容易在后续
 * 改动里被破坏：
 *
 *   · 有人为了"清理"，把隐藏入口的页面一起删了；
 *   · 有人看到注释里写的恢复示例，顺手把导航项加回来。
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

describe("侧边栏隐藏的入口：动态广场 / 指法跟打 / 笔记本 / 排行榜（学习计划已恢复）", () => {
  const sidebar = stripComments(read(NAV))

  it("动态广场与指法跟打仍然没有入口", () => {
    expect(sidebar).not.toContain('key: "/home/feed"')
    expect(sidebar).not.toContain('key: "/home/typing"')
    expect(sidebar).not.toContain("动态广场")
    expect(sidebar).not.toContain("指法跟打")
  })

  it("排行榜再次隐藏（2026-10-26），入口不出现", () => {
    // 2026-10-21 批次 E 恢复过一次；2026-10-26 用户要求再次收起（先别删）。
    // 恢复方式见 nav-groups.ts 顶部「2026-10-26：摘除笔记本与排行榜」段。
    expect(sidebar).not.toContain('key: "/home/leaderboard"')
    expect(sidebar).not.toContain("排行榜")
  })

  it("笔记本隐藏（2026-10-26），入口不出现", () => {
    // 与排行榜同批收起（先别删）。恢复方式见 nav-groups.ts 顶部说明。
    expect(sidebar).not.toContain('key: "/home/notes"')
    expect(sidebar).not.toContain("笔记本")
  })

  it("学习计划已下架（2026-11），导航里不再出现它，但路由还在", () => {
    // 2026-10-21 曾恢复过一次；2026-11 用户要求下架。按"隐藏 ≠ 删除"惯例，
    // 只摘导航项 —— /home/study-plan 的路由、页面、数据一律原样保留。
    // 恢复方式见 nav-groups.ts 顶部 2026-11 那段。
    expect(sidebar).not.toContain('key: "/home/study-plan"')
    expect(sidebar).not.toContain("学习计划")
    expect(has("src/app/home/study-plan/page.tsx")).toBe(true)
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
    // 2026-10-26 收起的笔记本同样只活在注释里（导航项与 import 都已摘除）
    expect(raw).toContain("/home/notes")
    expect(raw).toContain("FileText")
  })
})

describe("隐藏 ≠ 删除：路由与页面都还在", () => {
  it("五个页面文件仍在", () => {
    expect(has("src/app/home/feed/page.tsx")).toBe(true)
    expect(has("src/app/home/leaderboard/page.tsx")).toBe(true)
    expect(has("src/app/home/typing/page.tsx")).toBe(true)
    expect(has("src/app/home/study-plan/page.tsx")).toBe(true)
    expect(has("src/app/home/notes/page.tsx")).toBe(true)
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

describe("侧边栏排布（2026-10-26 收起笔记本与排行榜后：5 组，按一天的使用动线）", () => {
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
    // 组数随批次浮动：5 → 6（批次 E 排行榜独立成组）→ 5（2026-10-26 再次收起）
    // → 6（2026-11 课程孵化间独立成组：它是"造课"，与"找课"方向相反，
    //    塞进课程组会让那组变成 7 项，超过这里的上限）。
    expect(NAV_GROUPS.length).toBe(6)
    for (const group of NAV_GROUPS) {
      expect(group.length).toBeGreaterThanOrEqual(1)
      expect(group.length).toBeLessThanOrEqual(6)
    }
  })

  it("④ 查与记组：只剩查（词 / 知识库）；单词本已并入③复习组", () => {
    // 2026-10-21 用户要求：音标与 16 时态只从知识库进（知识库 phonetics/tenses
    // 频道本来就是跳转）；2026-10-26：笔记本同批收起。三者路由都保留，
    // 直接访问 URL 仍可用（见 nav-groups.ts 顶部说明）。
    // 2026-11：音标已恢复导航入口，但落在 ② 课程组、改名叫「趣学音标」，
    // 不在本组；同月「单词本」按用户要求挪到③和错题本并排，本组因此只剩两项。
    const lookup = NAV_GROUPS.find((g) => g.some((i) => i.key === "/home/dictionary"))
    expect(lookup?.map((i) => i.key)).toEqual([
      "/home/dictionary",
      "/home/knowledge",
    ])
    expect(items.map((i) => i.key)).not.toContain("/home/tenses")
    expect(items.map((i) => i.key)).not.toContain("/home/notes")
  })

  it("② 课程组：我的课程 / 课程广场 / 教材同步 / 视频跟练 / 单词课 / 趣学音标", () => {
    // 2026-11 用户指定顺序：先排「仓库与货架」类入口（找课、对上教材、看视频），
    // 单词课与趣学音标作为专项第二落点收在后面 —— 音标是认词的前置，跟单词课读起来顺。
    // 视频跟练（视频课，原名「动画跟练」）排第三位之后 —— 见 nav-groups.ts 顶部 2026-11 那段。
    const course = NAV_GROUPS.find((g) => g.some((i) => i.key === "/home/courses"))
    expect(course?.map((i) => i.key)).toEqual([
      "/home/courses",
      "/home/store",
      "/home/textbook",
      "/home/animation",
      "/home/vocab",
      "/home/phonetics",
    ])
    // 导航标签是可改文案，但页面标题与它必须一致（侧边栏点进去不能对不上）
    expect(course?.find((i) => i.key === "/home/phonetics")?.label).toBe("趣学音标")
  })

  it("首页单独成组且排第一（每天的第一落点）", () => {
    expect(NAV_GROUPS[0].map((i) => i.key)).toEqual(["/home"])
  })

  it("「练习」组是 AI 口语 + 错题本 + 单词本（学习计划已下架、指法跟打仍隐藏）", () => {
    // 2026-11 用户要求：「错题本和单词本放一块」。一句错题、一个生词，
    // 都是回头补的东西，所以在同一组；单词本原本在④ 查与记。
    // 同日口语对练对外开放，作为「每天开口说两句」的每日动作排在本组第一项。
    const practice = NAV_GROUPS.find((g) => g.some((i) => i.key === "/home/review"))
    expect(practice?.map((i) => i.key)).toEqual(["/home/ai-talk", "/home/review", "/home/wordbook"])
  })

  it("排行榜已隐藏：不属于任何组；「账户与增长」仍是最后一组", () => {
    // 2026-10-26 再次收起（批次 E 曾把它单独成组、夹在④与⑤之间）。
    // 恢复方式见 nav-groups.ts 顶部「2026-10-26：摘除笔记本与排行榜」段。
    expect(items.map((i) => i.key)).not.toContain("/home/leaderboard")
    const flatKeys = NAV_GROUPS.map((g) => g[0].key)
    expect(flatKeys[flatKeys.length - 1]).toBe("/home/membership")
  })

  it("⑤ 账户与增长：会员中心 → 合伙人招募 → 推广中心（招募页始终展示计划介绍）", () => {
    // 2026-10-23 用户要求：侧边栏新增「合伙人招募」，无论是否已开通合伙人，
    // 都能看到计划介绍；「推广中心」保留身份分流（未开通=介绍 / 已开通=工作台）。
    const growth = NAV_GROUPS.find((g) => g.some((i) => i.key === "/home/partner"))
    // 2026-11-13 入口切到 v3 版式；v1 页面保留（旧链接直达仍可用）。
    expect(growth?.map((i) => i.key)).toEqual([
      "/home/membership",
      "/home/partner-recruit-v3",
      "/home/partner",
    ])
    expect(has("src/app/home/partner-recruit-v3/page.tsx")).toBe(true)
    // 招募页是独立路由（不与 /home/partner 共用），不走身份分流：
    // 服务端查 is_partner 后传给 PartnerJoin，已开通时隐藏购买 CTA
    expect(has("src/app/home/partner-recruit/page.tsx")).toBe(true)
    const recruit = stripComments(read("src/app/home/partner-recruit/page.tsx"))
    expect(recruit).toContain("alreadyPartner={isPartner}")
  })
})
