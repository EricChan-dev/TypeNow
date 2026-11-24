import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"
import { ALLOWED_EVENTS, EVENT_META, isAllowedEvent } from "@/lib/analytics-events"

/**
 * 落地页 → 注册/开课的漏斗埋点（2026-11 补）。
 *
 * 起因：近 14 天台账里 `page_view` 492 UV、`course_open` 只有 20 UV，
 * 而中间这一段**一个数都没有**。落地页四个 CTA 共用一个 `AuthLink`，
 * 点没点、点了哪个、未登录还是已登录全看不见 —— 「没人注册」到底是没兴趣
 * 还是按钮没被看见，无法回答。
 *
 * 这条链路最容易被后续改动悄悄删掉（组件复用、文案改写、位置调整），
 * 所以用源码断言钉住。
 */
const ROOT = process.cwd()
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), "utf8")

describe("事件登记：白名单与字典必须同时有", () => {
  it("cta_click / login_view 都在白名单（后端据此放行）", () => {
    expect(ALLOWED_EVENTS).toContain("cta_click")
    expect(ALLOWED_EVENTS).toContain("login_view")
    expect(isAllowedEvent("cta_click")).toBe(true)
    expect(isAllowedEvent("login_view")).toBe(true)
  })

  it("字典里带齐报表要用的 props", () => {
    expect(EVENT_META.cta_click.category).toBe("traffic")
    for (const p of ["cta", "target", "authed"]) {
      expect(EVENT_META.cta_click.props, p).toContain(p)
    }
    expect(EVENT_META.login_view.category).toBe("account")
    expect(EVENT_META.login_view.props).toContain("from")
  })
})

describe("helper 与组件接线", () => {
  const analytics = read("src/lib/analytics.ts")

  it("trackCtaClick 上报 cta/target/authed 三个字段", () => {
    expect(analytics).toContain("export function trackCtaClick")
    expect(analytics).toMatch(/track\("cta_click",\s*\{\s*cta,\s*target,\s*authed\s*\}\)/)
  })

  it("trackLoginView 上报 login_view", () => {
    expect(analytics).toContain("export function trackLoginView")
    expect(analytics).toMatch(/track\("login_view"/)
  })

  it("AuthLink 只在给了 cta 时上报，target 取点击时的最终 href", () => {
    const src = read("src/components/layout/AuthLink.tsx")
    expect(src).toContain("cta?: string")
    expect(src).toMatch(/if \(cta\) trackCtaClick\(cta, href, isLoggedIn\)/)
  })

  it("登录页挂载时报一次曝光（切 tab 不重复计）", () => {
    const src = read("src/components/auth/LoginForm.tsx")
    expect(src).toContain("trackLoginView(")
    // 依赖数组为空：只在挂载时一次
    expect(src).toMatch(/trackLoginView\(searchParams\.get\("from"\)\s*\?\?\s*undefined\)[\s\S]{0,200}\},\s*\[\]\)/)
  })
})

describe("落地页四个 CTA 都带位置标识", () => {
  const page = read("src/app/(landing-v2)/page.tsx")

  it("导航 / 首屏 / 页尾 / 登录 各有独立标识", () => {
    for (const cta of [
      "landing_nav_login",
      "landing_nav_cta",
      "landing_hero_cta",
      "landing_footer_cta",
    ]) {
      expect(page, cta).toContain(`cta="${cta}"`)
    }
  })

  it("标识是稳定字符串，不是文案（文案会改，分组键不能跟着漂）", () => {
    // 所有 cta="..." 必须是 ASCII 下划线标识，不能出现中文
    const found = [...page.matchAll(/cta="([^"]+)"/g)].map((m) => m[1])
    expect(found.length).toBeGreaterThanOrEqual(4)
    for (const id of found) expect(id).toMatch(/^landing_[a-z_]+$/)
  })
})
