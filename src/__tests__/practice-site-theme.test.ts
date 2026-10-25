import { describe, expect, it } from "vitest"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"

/**
 * 练习页主题（2026-10-23 用户决定）：
 *   1. 默认 **暗黑**，首帧就是深色；
 *   2. 不再跟随站点主题（侧边栏切浅色，练习页不该跟着变白）；
 *   3. 「更多设置」里的显示风格卡片移除，改成进度条区域的 switch；
 *      2026-10 又按用户要求挪到**进度条右上方**（原「拆句重组」按钮的位置）。
 */

const root = process.cwd()
const read = (p: string) => readFileSync(resolve(root, p), "utf8")
const stripComments = (src: string) =>
  src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "")

const prefs = read("src/lib/practice-prefs.ts")
const practice = read("src/components/home/learn/DictationPractice.tsx")

describe("练习页主题：自己的偏好，默认暗黑", () => {
  it("只有深/浅两种", () => {
    expect(prefs).toMatch(/export type ThemeStyle = "dark" \| "light"/)
    const labels = prefs.slice(prefs.indexOf("THEME_STYLE_LABELS"))
    expect(labels).toMatch(/dark: "深色模式"/)
    expect(labels).toMatch(/light: "浅色模式"/)
  })

  it("读写 practice_theme，缺省回落到 dark", () => {
    expect(prefs).toContain('PRACTICE_THEME_KEY = "practice_theme"')
    expect(prefs).toMatch(/=== "light" \? "light" : "dark"/)
    expect(stripComments(prefs)).not.toContain("loadSiteTheme")
    expect(stripComments(prefs)).not.toContain("saveSiteTheme")
  })

  it("不再订阅站点主题，首帧固定暗色", () => {
    expect(practice).not.toContain("subscribeSiteTheme")
    expect(practice).toContain('useState<ThemeStyle>("dark")')
    expect(practice).toMatch(/data-theme=\{themeStyle === "light" \? "light" : undefined\}/)
  })
})

describe("明暗 switch：进度条右上方", () => {
  it("是一个 role=switch，切换后写回 practice_theme", () => {
    expect(practice).toContain('id="practiceThemeSwitch"')
    expect(practice).toContain('role="switch"')
    expect(practice).toContain("saveThemeStyle(next)")
    expect(practice).toContain('themeStyle === "dark" ? "light" : "dark"')
  })

  /**
   * 2026-10 调整：明暗上移到进度条**上方**的工具行（`.header-controls`），
   * 拆句重组下移到 progress 条下方的 `.header-meta-right` 并改成开关。
   */
  it("挂在 .header-controls（进度条上方）里，不再在 meta 行", () => {
    const controls = practice.slice(
      practice.indexOf('className="header-controls"'),
      practice.indexOf('className="header-meta-right"'),
    )
    expect(controls).toContain('id="practiceThemeSwitch"')
    const meta = practice.slice(practice.indexOf('className="header-meta-right"'))
    expect(meta).not.toContain('id="practiceThemeSwitch"')
  })

  it("拆句重组开关补位到 meta 行、指法开关之前，且是个 role=switch", () => {
    const meta = practice.slice(practice.indexOf('className="header-meta-right"'))
    const splitAt = meta.indexOf('id="splitSentenceToggle"')
    const fingerAt = meta.indexOf('id="fingeringEnabledSwitch"')
    expect(splitAt).toBeGreaterThan(-1)
    expect(fingerAt).toBeGreaterThan(splitAt)
    expect(meta.slice(splitAt, fingerAt)).toContain("header-fingering-switch")
  })

  it("「更多设置」里不再有显示风格卡片与下拉", () => {
    const code = stripComments(practice)
    expect(code).not.toContain('id="themeCard"')
    expect(code).not.toContain("themeCardDropdown")
    expect(code).not.toContain("theme-opt")
  })
})

describe("练习页与站点主题互不相关", () => {
  it("练习页不再读 site_theme cookie，也不给壳传首帧主题", () => {
    const page = read("src/app/home/learn/[courseId]/page.tsx")
    const gate = read("src/components/home/learn/PracticeModeGate.tsx")
    expect(page).not.toContain("SITE_THEME_COOKIE")
    expect(page).not.toContain("normalizeSiteTheme")
    expect(gate).not.toContain("initialTheme")
    expect(practice).not.toContain("initialTheme")
  })

  it("站点默认浅色、练习页默认暗黑，各管各的 key", () => {
    const site = read("src/lib/site-theme.ts")
    expect(site).toMatch(/SITE_THEME_DEFAULT: SiteTheme = "light"/)
    expect(site).toContain("SITE_THEME_KEY = \"site_theme\"")
    expect(prefs).toContain('PRACTICE_THEME_KEY = "practice_theme"')
    expect(prefs).toMatch(/=== "light" \? "light" : "dark"/)
  })
})
