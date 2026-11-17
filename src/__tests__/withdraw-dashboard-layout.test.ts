import { describe, expect, it } from "vitest"
import fs from "node:fs"
import path from "node:path"

const root = process.cwd()
const read = (file: string) => fs.readFileSync(path.join(root, file), "utf8")
const stripComments = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1")

describe("withdraw dashboard layout contract", () => {
  const client = read("src/app/home/partner/withdraw/WithdrawClient.tsx")
  const clientCode = stripComments(client)
  const page = read("src/app/home/partner/withdraw/page.tsx")
  const css = read("src/app/home/partner/withdraw/withdraw.css")

  it("uses the scoped cockpit selectors and route-local stylesheet", () => {
    for (const selector of ["withdraw-dashboard__balance", "withdraw-dashboard__form", "withdraw-dashboard__timeline", "withdraw-dashboard__timeline-item", "withdraw-dashboard__notice"]) {
      expect(client).toContain(selector)
      expect(css).toContain(`.${selector}`)
    }
    expect(page).toContain('import "./withdraw.css"')
  })

  it("keeps desktop two-column content and full-width timeline", () => {
    expect(css).toContain("1180px")
    expect(css).toMatch(/grid-template-columns:\s*minmax\(0, 1fr\) minmax\(360px, 0\.82fr\)/)
    expect(css).toContain("grid-column: 1 / -1")
    expect(css).not.toContain("100vh")
  })

  it("preserves withdrawal behavior and status copy", () => {
    // 2026-11 支付宝通道（commit 2c9b2854）后，提现请求多带一个 payoutProvider。
    // 2026-11-19 用户口径改成「提现只支持支付宝」：通道不再由用户选择，
    // 提交时固定 alipay（服务端仍放行存量的微信待审单）。
    expect(clientCode).toContain(
      'body: JSON.stringify({ amount: withdrawAmount, payoutProvider: "alipay" })',
    )
    expect(clientCode).toContain('label: "核对中"')
    expect(clientCode).toContain('label: "已退回"')
    expect(clientCode).toContain('aria-expanded={open}')
    expect(clientCode).toContain("break-all")
    expect(clientCode).not.toContain("failReason")
  })
})
