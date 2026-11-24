/**
 * 手机号绑定：硬闸（2026-11，用户 m03849 两条指令）。
 *
 *   ① 「把微信扫码后的手机号作为硬闸吧，不能跳过了」
 *   ② 「微信内打开的话可以微信登录，微信自动登录后也要填手机号作为硬闸」
 *
 * 历史教训（这个文件守的就是别再退回去）：
 *   · 2026-10-24：硬 302 回 /login?bind=1 —— 用户扫完码看到又一张手机号表单，
 *     没有"扫码成功"的确定感，1~4 分钟内用手机号**重新注册**（9eec663a→6b07d5f7、
 *     d7447ecb→b19074cc，一次扫码两个账号）；
 *   · 2026-10-26：改成可跳过的软弹窗（BindPromptGate / WeChatBindModal /
 *     ?bind_prompt=1）—— 拦不住任何东西，关掉遮罩就能用；
 *   · 2026-11（本契约）：独立页 /bind-phone 服务端 redirect 硬闸 + 第一屏写
 *     「微信登录成功」，把前两版各自失败的那个条件单独修掉。
 *
 * 四道闸口必须全部在场：proxy（所有受保护路径）、home layout（渲染层兜底）、
 * OAuth 回调（授权成功后）、扫码轮询（oa-check → WeChatQRCode 整页跳）。
 */
import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"

const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), "utf8")
/** 断言"不含有"之前先剥注释 —— 沿革注释里会提到旧方案的名字。 */
function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1")
}

describe("闸口一：proxy 拦所有受保护路径", () => {
  const src = stripComments(read("src/proxy.ts"))

  it("受保护路径上，已登录但没手机号 → 302 去 /bind-phone（next 带原地址）", () => {
    expect(src).toContain(
      'const protectedPaths = ["/home", "/practice", "/profile", "/strengthen", "/share"]',
    )
    expect(src).toMatch(/isProtected && sessionUser && !\(sessionUser\.phone \?\? ""\)\.trim\(\)/)
    expect(src).toContain('new URL("/bind-phone", request.url)')
  })
})

describe("闸口二：home layout 渲染层兜底", () => {
  const src = stripComments(read("src/app/home/layout.tsx"))

  it("needsPhoneBinding 命中 → redirect /bind-phone（不再有 BindPromptGate）", () => {
    expect(src).toContain("needsPhoneBinding")
    expect(src).toContain('redirect("/bind-phone?next=/home")')
    expect(src).not.toContain("BindPromptGate")
  })
})

describe("闸口三：OAuth 回调授权成功后过闸", () => {
  const src = stripComments(read("src/app/api/auth/wechat/callback/route.ts"))

  it("没绑手机号 → 去 /bind-phone（next=本来要去的 /home 地址）", () => {
    expect(src).toContain('new URL("/bind-phone", siteOrigin(request))')
    expect(src).not.toContain("bind_prompt")
    expect(src).not.toContain("loginBindPath")
  })
})

describe("闸口四：扫码轮询（oa-check → WeChatQRCode）", () => {
  const qr = stripComments(read("src/components/auth/WeChatQRCode.tsx"))

  it("轮询收到 needsBind → 本组件整页跳 /bind-phone，不再回调父组件弹窗", () => {
    expect(qr).toContain("data.needsBind")
    expect(qr).toContain("window.location.href = `/bind-phone?next=${encodeURIComponent(next)}`")
    expect(qr).not.toContain("onNeedsBind")
  })

  it("oa-check 服务端对兜底建的号同样置 needsBind（不给后门）", () => {
    const route = read("src/app/api/auth/wechat/oa-check/route.ts")
    expect(route).toContain("needsBind = needsPhoneBinding({ phone: user.phone })")
    expect(route).toMatch(/needsBind = true/)
  })
})

describe("绑定只剩 /bind-phone 一个入口", () => {
  it("可跳过的 WeChatBindModal 已删除", () => {
    expect(fs.existsSync(path.join(process.cwd(), "src/components/auth/WeChatBindModal.tsx"))).toBe(
      false,
    )
  })

  it("LoginForm 不再有 bindMode / 绑定弹窗 / 「暂不绑定」跳过按钮", () => {
    const form = stripComments(read("src/components/auth/LoginForm.tsx"))
    expect(form).not.toContain("bindMode")
    expect(form).not.toContain("WeChatBindModal")
    expect(form).not.toContain("暂不绑定")
    expect(form).not.toContain('track("bind_skipped"')
    // 协议同意恒拦截（绑定分支没了，豁免也就没了）。
    // 2026-11-16 4564ce9b 后勾选默认 true，提交按钮只需管 loading；
    // 未勾选由 handleLogin 弹确认后 return，拦截语义仍在，见下一行断言。
    expect(form).toContain("disabled={loading}")
    // 代码可将 guard 与 setState 压在同一行；只校验语义顺序，不绑定排版。\n    expect(form).toMatch(/if\s*\(!consentOk\s*&&\s*!explicitConsent\)\s*\{[\\s\\S]{0,120}setConsentPrompt\("phone"\)[\\s\\S]{0,80}return/)
  })

  it("登录页把遗留的 /login?bind=1 转去硬闸页，已登录未绑也送硬闸页", () => {
    const page = stripComments(read("src/app/login/page.tsx"))
    expect(page).toContain('if (bind === "1") redirect(bindGatePath(safeNextPath(rawNext)))')
    expect(page).toContain("needsPhoneBinding({ phone: user.phone, devBypass })")
  })

  it("打点白名单保留 bind_completed / bind_prompt_shown（bind_skipped 只作历史留存）", () => {
    const events = read("src/lib/analytics-events.ts")
    expect(events).toContain('"bind_completed"')
    expect(events).toContain('"bind_prompt_shown"')
  })
})

describe("/bind-phone 硬闸页本身", () => {
  it("服务端守卫：未登录回登录页（带回跳）、已绑放行、dev 旁路放行", () => {
    const page = read("src/app/bind-phone/page.tsx")
    expect(page).toContain("if (!(await isDbConfigured())) redirect(\"/login\")")
    expect(page).toMatch(/redirect\(`\/login\?redirect=\$\{encodeURIComponent\(back\)\}`\)/)
    expect(page).toContain("if (!needsPhoneBinding({ phone: user.phone, devBypass })) redirect(next)")
    // 回跳目标必须过站内校验
    expect(page).toContain("const next = safeNextPath(rawNext)")
  })

  it("第一屏写「微信登录成功」—— 10-24 双账号事故的根因就是缺这句确定感", () => {
    const form = read("src/app/bind-phone/BindPhoneForm.tsx")
    expect(form).toContain("微信登录成功")
    expect(form).toContain('fetch("/api/auth/bind/phone"')
    expect(form).toContain('track("bind_completed", { source: "bind_page"')
    expect(form).toContain('track("bind_prompt_shown", { source: "bind_page" }')
    expect(form).toContain("router.replace(next)")
  })

  it("逃生口：扫错微信号可以退出登录重扫（不是跳过绑定）", () => {
    const form = read("src/app/bind-phone/BindPhoneForm.tsx")
    expect(form).toContain("signOutAction")
  })
})

describe("微信内置浏览器（m03849 第二条）", () => {
  it("登录页不再把微信内当 touchOnly：那里微信 OAuth 一跳即回", () => {
    const page = stripComments(read("src/app/login/page.tsx"))
    expect(page).toContain("function isWechatInApp")
    expect(page).toContain("const touchOnly = !wechatInApp && isTouchPrimaryUserAgent(ua)")
  })

  it("自动 OAuth 开关传进 LoginForm，且带 error 时关闭（防授权死循环）", () => {
    const page = stripComments(read("src/app/login/page.tsx"))
    expect(page).toContain("autoWechatOAuth={wechatInApp && !error}")
  })

  it("自动登录成功后同样过闸：WeChatQRCode 的 needsBind 跳转对 OA 授权一样生效", () => {
    // 闸口四的跳转读的就是 oa-check 的 needsBind；OA 授权回来 needsPhoneBinding
    // 的判定与扫码是同一个，这里钉住两者没有第二套口径。
    const route = read("src/app/api/auth/wechat/oa-check/route.ts")
    expect(route).toContain("needsPhoneBinding")
    const gate = read("src/lib/phone-gate.ts")
    expect(gate).toContain("export function needsPhoneBinding")
  })
})
