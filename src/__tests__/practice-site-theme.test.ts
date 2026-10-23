import { describe, expect, it } from "vitest"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"

/**
 * 练习页主题 = 站点主题。
 *
 * 这两件事以前是分开的：练习页有自己的 `app_theme`（深色 + 浅色标准/纯白/浅灰，
 * 默认深色），站点有 `site_theme`（默认浅色）。于是「站点浅色、练习页深色」
 * 成了常态，用户每次进练习页都得重挑一次。现在练习页没有独立偏好了。
 */

const root = process.cwd()
const read = (p: string) => readFileSync(resolve(root, p), "utf8")
const stripComments = (src: string) =>
  src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "")

const prefs = read("src/lib/practice-prefs.ts")
const siteTheme = read("src/lib/site-theme.ts")
const practice = read("src/components/home/learn/DictationPractice.tsx")
const gate = read("src/components/home/learn/PracticeModeGate.tsx")
const page = read("src/app/home/learn/[courseId]/page.tsx")
const switcher = read("src/components/home/ThemeSwitch.tsx")

describe("练习页主题：只剩两种，且来自站点主题", () => {
  it("ThemeStyle 只有 dark / light", () => {
    expect(prefs).toMatch(/export type ThemeStyle = "dark" \| "light"/)
    const labels = prefs.slice(prefs.indexOf("THEME_STYLE_LABELS"))
    expect(labels).toMatch(/dark: "深色模式"/)
    expect(labels).toMatch(/light: "浅色模式"/)
  })

  it("三档旧浅色不再存在（类型、标签、下拉项、CSS 属性）", () => {
    const code = stripComments(practice) + stripComments(prefs)
    for (const gone of ["light-standard", "light-white", "light-grey"]) {
      expect(code).not.toContain(gone)
    }
    expect(stripComments(prefs)).not.toContain("data-light-bg")
  })

  it("读写的都是 site_theme，不再写 app_theme", () => {
    expect(prefs).toMatch(/return loadSiteTheme\(\)/)
    expect(prefs).toMatch(/saveSiteTheme\(v\)/)
    // 旧 key 只允许出现在注释里，不能有 setItem("app_theme", …)
    expect(stripComments(prefs)).not.toContain("app_theme")
  })

  it("旧的四档 key 不迁移（默认深色搬过去会让老用户整站变黑）", () => {
    expect(prefs).toMatch(/故意不迁移/)
    expect(prefs).not.toMatch(/migrateLegacyTheme/)
  })
})

describe("练习页主题：跟站点同步", () => {
  it("挂载后订阅站点主题变化", () => {
    expect(practice).toMatch(/useEffect\(\(\) => subscribeSiteTheme\(/)
    expect(practice).toMatch(/setThemeStyle\(loadThemeStyle\(\)\)/)
  })

  it("侧边栏开关走同一个订阅（同标签页内 storage 不触发）", () => {
    expect(switcher).toMatch(/subscribeSiteTheme\(/)
    expect(stripComments(switcher)).not.toContain('addEventListener("storage"')
  })

  it("saveSiteTheme 同时写 cookie 并广播，供服务端与同标签页使用", () => {
    expect(siteTheme).toMatch(/SITE_THEME_COOKIE = "site_theme"/)
    expect(siteTheme).toMatch(/document\.cookie = `\$\{SITE_THEME_COOKIE\}/)
    expect(siteTheme).toMatch(/dispatchEvent\(new Event\(SITE_THEME_EVENT\)\)/)
    expect(siteTheme).toMatch(/window\.addEventListener\(SITE_THEME_EVENT, notify\)/)
    expect(siteTheme).toMatch(/window\.addEventListener\("storage", onStorage\)/)
  })

  it("练习页下拉只有深/浅两项", () => {
    expect(practice).toMatch(/\["dark", "🌙 深色模式"\]/)
    expect(practice).toMatch(/\["light", "☀️ 浅色模式"\]/)
  })
})

describe("练习页首帧底色：由服务端跟着 cookie 渲染", () => {
  it("壳元素的 data-theme 由 React 渲染（不是挂载后手写属性）", () => {
    expect(practice).toMatch(/data-theme=\{themeStyle === "light" \? "light" : undefined\}/)
    expect(practice).not.toMatch(/applyThemeStyle\(/)
  })

  it("页面读 cookie 并一路传到壳上", () => {
    expect(page).toMatch(/cookies\(\)\)\.get\(SITE_THEME_COOKIE\)/)
    expect(page).toMatch(/<PracticeModeGate[^>]*theme=\{theme\}/)
    expect(gate).toMatch(/theme = "light"/)
    expect(gate).toMatch(/initialTheme=\{theme\}/)
    // 四种模式各一条分支，一条都不能漏
    expect(gate.match(/initialTheme=\{theme\}/g)?.length).toBe(4)
    expect(practice).toMatch(/initialTheme = "light"/)
    expect(practice).toMatch(/useState<ThemeStyle>\(initialTheme\)/)
  })
})
