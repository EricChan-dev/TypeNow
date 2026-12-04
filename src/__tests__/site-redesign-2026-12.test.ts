import { describe, expect, it } from "vitest"
import fs from "node:fs"
import path from "node:path"
import {
  detectDesktopInstallEnv,
  getDesktopInstallGuide,
} from "@/lib/add-to-desktop"
import { CORPORATE_PORTAL_URL } from "@/lib/site"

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

  it("落地页不显示「保存桌面」按钮；登录后工作台提供醒目「保存桌面」按钮与分端引导", () => {
    const install = read("src/components/home/InstallAppBanner.tsx")
    expect(install).toContain("<span>保存桌面</span>")
    expect(read("src/app/(landing-v2)/page.tsx")).not.toContain("<SaveToDesktopNavButton")

    // 微信内分端识别
    expect(
      detectDesktopInstallEnv("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) MicroMessenger/8.0.40"),
    ).toBe("wechat-ios")
    expect(
      detectDesktopInstallEnv("Mozilla/5.0 (Linux; Android 14) MicroMessenger/8.0.40"),
    ).toBe("wechat-android")
    expect(
      detectDesktopInstallEnv("Mozilla/5.0 (Windows NT 10.0; Win64) MicroMessenger/3.9.0"),
    ).toBe("wechat-pc")

    // 手机 / 平板 / PC 精准区分
    expect(
      detectDesktopInstallEnv("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1"),
    ).toBe("iphone-safari")
    expect(
      detectDesktopInstallEnv("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/17.0 Safari/605.1.15", 5),
    ).toBe("ipad-safari")
    expect(
      detectDesktopInstallEnv("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) CriOS/120.0 Mobile/15E148 Safari/604.1"),
    ).toBe("ios-other")
    expect(
      detectDesktopInstallEnv("Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/120.0 Mobile Safari/537.36", 5, 390),
    ).toBe("android-phone")
    expect(
      detectDesktopInstallEnv("Mozilla/5.0 (Linux; Android 14; Pad) AppleWebKit/537.36 Chrome/120.0 Safari/537.36", 5, 800),
    ).toBe("android-tablet")
    expect(
      detectDesktopInstallEnv("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0.0.0 Safari/537.36"),
    ).toBe("pc-chromium")

    const wechatIos = getDesktopInstallGuide("wechat-ios")
    expect(wechatIos.inWeChat).toBe(true)
    expect(wechatIos.showCopyUrl).toBe(true)
    expect(getDesktopInstallGuide("iphone-safari").steps[0].title).toContain("底部")
    expect(getDesktopInstallGuide("ipad-safari").steps[0].title).toContain("顶部")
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

  it("落地页、公开页脚与 Home 页全端统一提供企业官网外链 https://portal.typenow.cn", () => {
    expect(CORPORATE_PORTAL_URL).toBe("https://portal.typenow.cn")
    for (const file of [
      "src/app/(landing-v2)/page.tsx",
      "src/components/layout/Footer.tsx",
      "src/components/home/HomeClientA.tsx",
      "src/components/home/UserMenu.tsx",
      "src/components/home/RefSidebar.tsx",
      "src/components/home/MobileTabBar.tsx",
    ]) {
      const content = read(file)
      expect(content, file).toContain("CORPORATE_PORTAL_URL")
      expect(content, file).toContain("企业官网")
    }
  })
})
