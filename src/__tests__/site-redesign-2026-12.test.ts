import { describe, expect, it } from "vitest"
import fs from "node:fs"
import path from "node:path"

const ROOT = process.cwd()
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), "utf8")

describe("2026-12 全站改造回归契约", () => {
  it("全站保留原版 /brand/icon.png 徽标，且落地页可见文案不展示 TypeNow", () => {
    expect(fs.existsSync(path.join(ROOT, "public/brand/icon.png"))).toBe(true)
    const landing = read("src/app/(landing-v2)/page.tsx")
    expect(landing).toContain("/brand/icon.png")
    expect(landing).not.toContain('className="name-en"')
    expect(landing).not.toContain("brandLockupWithEn")
    expect(read("src/app/login/page.tsx")).toContain("/brand/icon.png")
    expect(read("src/components/home/RefSidebar.tsx")).toContain("/brand/icon.png")
  })

  it("落地页首屏听写试敲为纯键盘输入（不含点选词块快填）且无网络副作用", () => {
    const heroDemo = read("src/components/landing-v2/DictationHeroDemo.tsx")
    expect(heroDemo).toContain('useState<"dictation" | "puzzle">("dictation")')
    expect(heroDemo).toContain("听写试敲")
    expect(heroDemo).not.toContain("quickFillWord")
    expect(heroDemo).not.toContain("dh-quick-row")
    expect(heroDemo).not.toContain("fetch(")
  })

  it("官网顶栏与工作台顶栏均提供醒目的「保存桌面」文字按钮", () => {
    const install = read("src/components/home/InstallAppBanner.tsx")
    expect(install).toContain("<span>保存桌面</span>")
    expect(install).toContain("export function SaveToDesktopNavButton")
    expect(read("src/app/(landing-v2)/page.tsx")).toContain("<SaveToDesktopNavButton")
  })

  it("落地页热门课程封面卡片全部通过 AuthLink 引导登录，且客户端组件不引入服务端数据库模块", () => {
    const pop = read("src/components/landing-v2/PopularCoursesShowcase.tsx")
    expect(pop).toContain("<AuthLink")
    expect(pop).toContain("登录立即开练")
    expect(pop).not.toContain("/home/learn/")
    expect(pop).toContain("@/lib/landing-popular-courses-meta")
    expect(pop).not.toContain('"@/lib/landing-popular-courses"')
  })

  it("登录后主页手机端高频八宫格入口紧贴在今日训练主卡正下方、每日任务之前", () => {
    const home = read("src/components/home/HomeClientA.tsx")
    const heroIdx = home.indexOf('className="ha-hero anim-card"')
    const entriesIdx = home.indexOf('className="ha-entries-wrap anim-card"')
    const tasksIdx = home.indexOf('className="ha-card anim-card ha-tasks-card"')
    expect(heroIdx).toBeGreaterThan(-1)
    expect(entriesIdx).toBeGreaterThan(heroIdx)
    expect(entriesIdx).toBeLessThan(tasksIdx)
  })
})
