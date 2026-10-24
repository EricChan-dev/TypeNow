/**
 * 站内主题（src/lib/site-theme.ts + 深色层接线）。
 *
 * 用户请求（m04223）：「主题切换，在侧边栏个人头像上方增加主题切换 switch」。
 *
 * 这里锁三件事，都是**改坏了看不出来**的那类：
 *   ① 存储值与内联脚本里的字面量必须一致 —— 两边各写一份 key 的话，
 *      开关能切、刷新却回到浅色，且没有任何报错；
 *   ② 深色层必须真的在 layout 里被引入，且排在浅色样式表**之后**；
 *   ③ 深色层是纯增量：不能改动浅色样式表本身（否则浅色用户也会跟着变）。
 *
 * 没有测「点一下会不会变黑」：那需要浏览器（vitest 是 node 环境、无 jsdom，
 * 见 vitest.config.ts），而 applySiteTheme 实际只做 attribute 读写。
 */
import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"
import {
  SITE_THEME_ATTR,
  SITE_THEME_DEFAULT,
  SITE_THEME_KEY,
  buildBootScript,
  normalizeSiteTheme,
} from "@/lib/site-theme"

const ROOT = process.cwd()
const read = (f: string) => fs.readFileSync(path.join(ROOT, f), "utf8")

describe("normalizeSiteTheme", () => {
  it("只认 dark / light", () => {
    expect(normalizeSiteTheme("dark")).toBe("dark")
    expect(normalizeSiteTheme("light")).toBe("light")
  })

  it("脏数据一律回落浅色（默认值就是浅色，与站内现状一致）", () => {
    // 注意不能回落到 dark：app_theme 的默认才是 dark，两者语义不同
    expect(SITE_THEME_DEFAULT).toBe("light")
    for (const bad of [null, undefined, "", "DARK", "Dark", "1", "true", {}, []]) {
      expect(normalizeSiteTheme(bad)).toBe("light")
    }
  })
})

describe("首屏内联脚本", () => {
  const script = buildBootScript()

  it("用的 key 与开关是同一个", () => {
    // 两边不一致 → 切了能生效、刷新丢设置，且不会报错
    expect(script).toContain(JSON.stringify(SITE_THEME_KEY))
  })

  it("写的属性名与 CSS 选择器一致", () => {
    expect(script).toContain(JSON.stringify(SITE_THEME_ATTR))
  })

  it("只在深色时加属性（浅色 = 没有属性）", () => {
    expect(script).toContain('==="dark"')
    expect(script).toContain("setAttribute")
    expect(script).not.toContain("removeAttribute")
  })

  it("localStorage 抛异常时不会中断（隐私模式下会抛而不是返回 null）", () => {
    expect(script.startsWith("(function(){try{")).toBe(true)
    expect(script).toContain("catch(e){}")
  })
})

describe("深色层的接线", () => {
  const layout = read("src/app/home/layout.tsx")

  it("在 home/layout 里引入，且排在浅色样式表之后", () => {
    const darkIdx = layout.indexOf('import "./site-theme-dark.css"')
    const refIdx = layout.indexOf('import "./home-ref.css"')
    const shellIdx = layout.indexOf('import "./home-shell.css"')
    expect(darkIdx).toBeGreaterThan(-1)
    expect(darkIdx).toBeGreaterThan(refIdx)
    expect(darkIdx).toBeGreaterThan(shellIdx)
  })

  it("移动端密度层仍然是最后一个引入", () => {
    const tuningIdx = layout.indexOf('import "./mobile-tuning.css"')
    const darkIdx = layout.indexOf('import "./site-theme-dark.css"')
    expect(tuningIdx).toBeGreaterThan(darkIdx)
  })

  it("首屏脚本挂在 /home 而不是根 layout", () => {
    // 放根 layout 会让落地页/后台也带上这个属性，而那边没有深色样式
    expect(layout).toContain("buildBootScript()")
    const rootLayout = read("src/app/layout.tsx")
    expect(rootLayout).not.toContain("buildBootScript")
  })
})

describe("深色层是纯增量", () => {
  const css = read("src/app/home/site-theme-dark.css")

  it("每条规则都限定在 data-site-theme='dark' 下", () => {
    // 取所有选择器行（以 html 开头的那些），必须全部带属性前缀
    const selectorLines = css
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l.endsWith("{") && !l.startsWith("@"))
      .map((l) => l.slice(0, -1).trim())
    const leaked = selectorLines.filter(
      (sel) =>
        sel.length > 0 &&
        sel
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
          .some((s) => !s.startsWith(`html[${SITE_THEME_ATTR}="dark"]`))
    )
    expect(leaked).toEqual([])
  })

  it("壳令牌重映射写在 .home-ref-shell 上，不是只写 html", () => {
    // home-ref.css 把这批 --ref-* 声明在 .home-ref-shell/.home-ref 自身，
    // 只写 html 会被元素自身声明盖掉 → 深色静默失效
    expect(css).toMatch(
      /html\[data-site-theme="dark"\] \.home-ref-shell,\s*\nhtml\[data-site-theme="dark"\] \.home-ref \{\s*\n\s*--ref-bodyT:/
    )
  })

  it("花括号配平（生成器崩在半路时会写出截断文件）", () => {
    expect(css.split("{").length).toBe(css.split("}").length)
  })

  it("没有 `!important !important`（生成器曾把自身的 !important 追加到已带的那条之后）", () => {
    // 浏览器会静默忽略这种声明，但 Turbopack 的 CSS 解析器直接 fail the build
    // —— 也就是说 tsc 和 vitest 全绿也拦不住，必须在这里钉。
    expect(css).not.toMatch(/!\s*important\s+!\s*important/i)
  })

  it("不手改现有浅色样式表即可生效：生成物声明了来源脚本", () => {
    expect(css).toContain("scripts/build-site-theme-dark.py")
    expect(fs.existsSync(path.join(ROOT, "scripts/build-site-theme-dark.py"))).toBe(true)
  })
})

describe("开关挂在头像上方", () => {
  const sidebar = read("src/components/home/RefSidebar.tsx")

  it("ThemeSwitch 出现在 .ref-userinfo 之前", () => {
    const switchIdx = sidebar.indexOf("<ThemeSwitch")
    const userinfoIdx = sidebar.indexOf('className="ref-userinfo"')
    expect(switchIdx).toBeGreaterThan(-1)
    expect(userinfoIdx).toBeGreaterThan(-1)
    expect(switchIdx).toBeLessThan(userinfoIdx)
  })

  it("不依赖登录态（主题是浏览器偏好，游客也该能切）", () => {
    const line = sidebar
      .split("\n")
      .find((l) => l.includes("<ThemeSwitch"))
    expect(line).toBeTruthy()
    // 同一行不能是 `{serverUser && <ThemeSwitch ...`
    expect(line!).not.toContain("serverUser")
  })

  it("折叠态有对应样式（否则文字会顶出 79px 的窄栏）", () => {
    const switchCss = read("src/app/home/theme-switch.css")
    expect(switchCss).toMatch(
      /\.ref-sidebar\.is-collapsed \.ref-theme-switch-text\s*\{\s*display:\s*none/
    )
  })
})

/**
 * 回归：会员页「免费版」卡在深色下必须被覆盖。
 *
 * 用户反馈过「深色模式下会员页的免费版没有适配」。根因不在 CSS 写法，而在
 * 生成器：它只从渐变里提取 `#hex` 停止点，而这张卡写的是
 * `linear-gradient(180deg, rgba(255,255,255,.98), rgba(248,250,252,.98))`
 * —— 一个 hex 都没有，于是整条规则被跳过，卡底在深色下仍是白色渐层。
 * 同一处 CTA 的 `rgba(255,255,255,.7)` 也被漏掉。
 */
describe("会员页免费版卡：深色必须有覆盖", () => {
  const css = read("src/app/home/site-theme-dark.css")

  it("卡底：渐变被识别，换成次级面（不能留白）", () => {
    expect(css).toContain('html[data-site-theme="dark"] .home-ref-shell .version .basic {')
    const block = css.slice(css.indexOf(".home-ref-shell .version .basic {"))
    expect(block.slice(0, 120)).toContain("var(--st-surface-2)")
  })

  it("卡里的 CTA 按钮：rgba 背景也要换（否则是深底上的白按钮）", () => {
    const idx = css.indexOf('html[data-site-theme="dark"] .home-ref-shell .version .basic .plan-cta {')
    expect(idx).toBeGreaterThan(-1)
    const block = css.slice(idx, idx + 200)
    expect(block).toContain("background:")
    expect(block).toContain("var(--st-surface-2)")
  })

  it("生成器能解析 rgba() 停止点（修掉这一类漏色，而不只是这一张卡）", () => {
    const gen = read("scripts/build-site-theme-dark.py")
    expect(gen).toContain("def _rgb_fn")
    expect(gen).toContain('re.findall(r"rgba?\\([^)]*\\)", v)')
  })
})
