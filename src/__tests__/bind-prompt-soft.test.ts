/**
 * 手机号绑定：从「强制拦截」改成「软引导」。
 *
 * 生产证据（2026-10-26）：两个扫码用户都建了号、至少一个已建会话，但页面把他们
 * 留在登录页绑定 tab（needsBind），既没进应用也没有明确的"扫码成功"反馈；
 * 用户在 1~4 分钟内改用手机号**重新注册**，于是每次扫码产出两个账号。
 *
 * 用户决定：扫码成功后用**弹窗**提示绑定，手机号不强制，可跳过。
 * 这个文件守的是"别再退回强制"：
 *   · home 的 layout 不能把人重定向去 /login?bind=1（否则跳过 = 立刻被弹回）；
 *   · 微信 OAuth 回调登录成功后直接进站，绑定交给 /home 上的软弹窗；
 *   · 已登录用户访问 /login 一律回 /home —— 否则未绑手机号的用户会看到登录表单，
 *     顺手再注册一个手机号账号，正好制造我们要消灭的重复账号。
 */
import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"

const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), "utf8")

describe("手机号绑定：软引导", () => {
  it("home 的 layout 不再把人重定向去 /login?bind=1", () => {
    const src = read("src/app/home/layout.tsx")
    expect(src).not.toContain('redirect("/login?bind=1")')
    expect(src).not.toContain("needsPhoneBinding")
  })

  it("微信 OAuth 回调登录成功后直接进站，绑定变成 /home 上的软弹窗", () => {
    const src = read("src/app/api/auth/wechat/callback/route.ts")
    expect(src).not.toContain("loginBindPath")
    expect(src).toContain("bind_prompt")
  })

  it("绑定弹窗必须能跳过：有跳过入口，且跳过/展示/完成三个动作都打点", () => {
    const src = read("src/components/auth/WeChatBindModal.tsx")
    expect(src).toContain("暂不绑定")
    expect(src).toContain('track("bind_skipped"')
    expect(src).toContain('track("bind_prompt_shown"')
    expect(src).toContain('track("bind_completed"')
    // 绑定仍走既有接口：服务端负责撞号转移，弹窗不做第二套判定
    expect(src).toContain("/api/auth/bind/phone")
  })

  it("已登录用户访问 /login 一律回 /home（未绑手机号也不例外）", () => {
    const src = read("src/app/login/page.tsx")
    expect(src).not.toContain("needsPhoneBinding")
  })

  it("/home 上挂了软引导弹窗（OAuth 登录过来的人也要有机会绑）", () => {
    expect(read("src/app/home/layout.tsx")).toContain("BindPromptGate")
  })
})
