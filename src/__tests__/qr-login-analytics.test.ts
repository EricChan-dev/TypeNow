/**
 * 扫码登录链路的埋点（2026-10-26 补）。
 *
 * 为什么补：复盘时发现**整条扫码链路一个数都没有** ——
 *   · 二维码展示 / 过期：没有事件，算不出"多少码在被人扫之前就死了"；
 *   · 公众号收到扫码事件：没有事件，webhook 到底有没有收到只能翻服务器日志；
 *   · 微信登录成功：`trackLoginSuccess` 只在手机号登录里被调用，微信登录成功后
 *     一条 `login_success` 都不写 —— 后台看到的"登录"永远只有 phone。
 *
 * 这一步是后面所有优化（放宽时效、软引导绑定）的度量前提：没有这几个数，
 * 改完也说不清有没有变好。
 */
import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"
import { ALLOWED_EVENTS, EVENT_META, isAllowedEvent } from "@/lib/analytics-events"

const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), "utf8")

const NEW_EVENTS = [
  "qr_shown",
  "qr_expired",
  "qr_scan_received",
  "bind_prompt_shown",
  "bind_skipped",
  "bind_completed",
] as const

describe("扫码链路事件", () => {
  it("六个事件都进了白名单（否则后端 400 静默丢弃）", () => {
    for (const e of NEW_EVENTS) {
      expect(isAllowedEvent(e), `${e} 不在 ALLOWED_EVENTS`).toBe(true)
      expect(ALLOWED_EVENTS).toContain(e)
    }
  })

  it("每个都归在账号分类、有中文名与说明", () => {
    for (const e of NEW_EVENTS) {
      const meta = EVENT_META[e]
      expect(meta, `${e} 缺字典条目`).toBeDefined()
      expect(meta.category).toBe("account")
      expect(meta.label.length).toBeGreaterThan(0)
      expect(meta.description.length).toBeGreaterThan(0)
    }
  })

  it("二维码展示/过期在取码组件里上报", () => {
    const src = read("src/components/auth/WeChatQRCode.tsx")
    expect(src).toContain('track("qr_shown"')
    expect(src).toContain('track("qr_expired"')
  })

  it("webhook 收到带 scene 的扫码事件时上报 qr_scan_received", () => {
    expect(read("src/app/api/wechat/oa/event/route.ts")).toContain('"qr_scan_received"')
  })

  it("微信登录成功写 login_success(method=wechat) —— 扫码与 OAuth 两条路都要", () => {
    for (const p of [
      "src/app/api/auth/wechat/oa-check/route.ts",
      "src/app/api/auth/wechat/callback/route.ts",
    ]) {
      const src = read(p)
      expect(src, `${p} 未上报微信登录成功`).toContain('"login_success"')
      expect(src, `${p} 的 method 必须是 wechat`).toMatch(/method:\s*"wechat"/)
    }
  })
})
