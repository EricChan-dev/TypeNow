/**
 * 邀请链路（2026-11 重做）的契约。
 *
 * 旧链路的问题（用户实测）：
 *   分享链接 → 独立落地页 → 点注册 → 登录页 → 微信授权 → 又回到登录页，
 *   页面还先显示「只有验证码」、再变成「验证码 + 微信 tab」，随后一直刷新。
 *
 * 两个根因，各有一条断言守着：
 *   ① LoginForm 在客户端挂载后才 matchMedia 切 tab → 首帧与终态不一致（闪烁）；
 *      现在由服务端按 UA 决定 initialTab / touchOnly，首帧即终态。
 *   ② WeChatQRCode 的自动 OAuth 不看 active、也不看是否绑定流程 → 登录页一挂载
 *      就往授权跳，回调回来又挂载、又跳（死循环）。现在三处都拦住了：
 *      touchOnly 不挂载、effect 里再判 active、微信内置浏览器带 error 时
 *      服务端就把 initialTab 定成 phone（autoWechatOAuth 关）。
 *
 * 产品形态也变了：/ref/<code> 只写 cookie 再 302 回**正常首页**，由首页弹窗
 * 说明「谁邀请、送几天」。
 *
 * 2026-11 硬闸补充：绑定分支（bindMode）已从 LoginForm 删除，/login?bind=1 由
 * 登录页服务端转到 /bind-phone；微信内置浏览器恢复微信登录（autoWechatOAuth，
 * 自动 OAuth + 双向文字逃生口）。见 bind-phone-hard-gate.test.ts。
 */
import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"

const ROOT = process.cwd()
const read = (f: string) => fs.readFileSync(path.join(ROOT, f), "utf8")
function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1")
}

describe("/ref/<code>：写 cookie 后回首页", () => {
  const route = stripComments(read("src/app/ref/[code]/route.ts"))

  it("是 Route Handler（只有它能写 cookie），不再是页面", () => {
    expect(route).toContain("NextResponse.redirect")
    expect(route).not.toContain("export default")
  })

  it("重定向目标是站点首页，不是独立落地页（公网 origin 优先取环境变量）", () => {
    expect(route).toMatch(/new URL\("\/", origin\)/)
    expect(route).toContain("302")
    // nginx 反代下 request 的 Host 不一定是公网域名，跳错域会把 ref_code 丢在另一个域
    expect(route).toContain("SITE_URL")
  })

  it("邀请码写进 ref_code cookie（注册归因读的就是它）", () => {
    expect(route).toContain('COOKIE_KEY = "ref_code"')
    expect(route).toMatch(/cookies\.set\(COOKIE_KEY/)
    // 前端要读它决定弹不弹窗，所以不能 httpOnly
    expect(route).toContain("httpOnly: false")
  })

  it("邀请码无效时不写 cookie，也不 404 —— 直接回首页", () => {
    expect(route).toContain("exists = false")
    expect(route).toMatch(/if \(exists\) \{/)
  })
})

describe("首页邀请弹窗", () => {
  const modal = stripComments(read("src/components/landing-v2/InviteWelcomeModal.tsx"))

  it("没有 ref_code 就什么都不渲染（普通访客看不到）", () => {
    expect(modal).toContain("readCookie(COOKIE_KEY)")
    expect(modal).toMatch(/if \(!inviteCode\) return/)
  })

  it("已登录用户不弹（邀请只对新注册生效）", () => {
    expect(modal).toContain("/api/auth/me")
    expect(modal).toMatch(/if \(me\?\.user\) return/)
  })

  it("本会话关过一次就不再弹", () => {
    expect(modal).toContain("sessionStorage")
    expect(modal).toContain("DISMISS_KEY")
  })

  it("天数来自 invite-rules，不写死", () => {
    expect(modal).toContain("INVITE_REGISTER_DAYS")
    expect(modal).not.toMatch(/[0-9] 天体验/)
  })

  it("注册入口跳 /login（cookie 已在 /ref 里写好，归因不会丢）", () => {
    expect(modal).toMatch(/router\.push\("\/login"\)/)
  })
})

describe("登录页：首帧即终态（不再闪 tab）", () => {
  const page = stripComments(read("src/app/login/page.tsx"))
  const form = stripComments(read("src/components/auth/LoginForm.tsx"))

  it("服务端按 UA 判定触屏，并下发 initialTab / touchOnly / autoWechatOAuth", () => {
    expect(page).toContain("isTouchPrimaryUserAgent")
    expect(page).toContain("isWechatInApp")
    // 微信内置浏览器不算 touchOnly（那里微信 OAuth 一跳即回，m03849 第二条）
    expect(page).toContain("const touchOnly = !wechatInApp && isTouchPrimaryUserAgent(ua)")
    expect(page).toMatch(/<LoginForm\s+initialTab=\{initialTab\}\s+touchOnly=\{touchOnly\}\s+autoWechatOAuth=\{wechatInApp && !error\}\s+\/>/)
  })

  it("LoginForm 用 props 初始化，不再在 effect 里切 tab", () => {
    expect(form).toMatch(/useState<LoginTab>\(initialTab\)/)
    // 旧的 matchMedia 切换逻辑必须消失
    expect(form).not.toContain("(hover: none) and (pointer: coarse)")
  })

  it("微信内置浏览器：tab bar 隐藏、自动 OAuth，双向文字逃生口在场", () => {
    // autoWechatOAuth 下没有 tab bar —— 二维码面板一激活就自动跳授权，
    // 两个 tab 只会诱导用户在跳转前一瞬切走、与在途授权打架。
    // JSX 条件现在直接包裹 div，不要求条件体使用括号。\n    expect(form).toMatch(/\{!touchOnly && !autoWechatOAuth &&/)
    expect(form).toContain("用手机号登录")
    expect(form).toContain("用微信登录")
  })

  it("带 ?error= 回来时绝不自动切回微信面板（「登录页一直在刷新」死循环）", () => {
    // 服务端此时已把 initialTab 定成 phone；effect 里若再切回 wechat，
    // 面板激活 → 自动 OAuth → 又失败 → 死循环。
    expect(form).toMatch(/!touchOnly &&\s+!autoWechatOAuth &&/)
  })
})

describe("微信二维码：只在面板激活时才自动 OAuth", () => {
  const qr = stripComments(read("src/components/auth/WeChatQRCode.tsx"))

  it("effect 里先判 active，依赖数组也带 active", () => {
    expect(qr).toMatch(/if \(!active\) return/)
    expect(qr).toMatch(/\}, \[active\]\)/)
  })
})
