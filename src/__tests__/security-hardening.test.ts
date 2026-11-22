/**
 * 低成本安全加固项的回归约束。
 *
 * 这三项单独看都不算"漏洞"，但都属于"修起来只要几行、不修就一直留在那里"：
 *
 *   1. 邀请码用 `Math.random()` —— 它是**归因凭据**，拿到某个码就拿到它带来的佣金。
 *   2. `oa-qrcode` 把内部 `err.message` 直接回给客户端 —— 微信接口的错误里可能
 *      带着 appid、token 片段或内部 URL。
 *   3. 日志把 openid 与 OAuth `code` 写进磁盘（那一项的接线断言在
 *      log-redact.test.ts 里，这里只补"函数存在且被用对"之外的部分）。
 */
import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"
import { generateInviteCode } from "@/lib/subscription"

const ROOT = process.cwd()
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), "utf8")
function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1")
}

describe("邀请码生成", () => {
  it("格式固定：5 位数字（允许前导 0）", () => {
    for (let i = 0; i < 400; i++) {
      const code = generateInviteCode()
      expect(code).toMatch(/^\d{5}$/)
    }
  })

  it("前导 0 不会被吃掉（00000–09999 也是合法码）", () => {
    // 直接断言实现细节：补零发生在生成器内部。若哪天改成 `String(randomInt(1e5))`，
    // 00042 会变成 "42"，/ref/00042 与 /ref/42 指向不同的码，海报与手抄都会错。
    const src = stripComments(read("src/lib/subscription.ts"))
    expect(src).toContain("padStart(INVITE_CODE_LENGTH")
  })

  it("空间是 10 万，10 位数字位都能出现（没有把某一位写死）", () => {
    // 注意：5 位数字只有 10 万组合，**不能**像以前那样断言 2000 次不重复 ——
    // 生日悖论下撞码是常态（期望碰撞数 ≈ 2000²/2/100000 ≈ 20）。
    // 这里只验证"每一位都能取到 0-9"，比断言唯一性更能抓住"写死某几位"的回归。
    const seen = new Set<string>()
    for (let i = 0; i < 3000; i++) for (const ch of generateInviteCode()) seen.add(ch)
    expect(seen.size).toBe(10)
  })

  it("源码里用 crypto.randomInt，不再用 Math.random", () => {
    const src = stripComments(read("src/lib/subscription.ts"))
    expect(src).toContain("randomInt(INVITE_CODE_SPACE)")
    expect(src).not.toContain("Math.random()")
  })
})

describe("注册链路必须查库避开已占用的邀请码", () => {
  // 5 位数字只有 10 万种，而**每个新注册用户**都会分到一个码。裸调
  // generateInviteCode() 一旦撞上 users_invite_code_unique，注册直接 500 ——
  // 这是 8 位字母数字时代不会发生、改成数字后才出现的失效模式。
  const ROUTES = [
    "src/app/api/auth/verify-code/route.ts",
    "src/app/api/auth/wechat/callback/route.ts",
    "src/app/api/wechat/oa/event/route.ts",
  ]

  it.each(ROUTES)("%s 用 generateUniqueInviteCode", (route) => {
    const src = stripComments(read(route))
    expect(src).toContain("generateUniqueInviteCode")
    expect(src).not.toMatch(/inviteCode:\s*generateInviteCode\(/)
  })
})

describe("oa-qrcode 不回传内部错误信息", () => {
  const src = stripComments(read("src/app/api/auth/wechat/oa-qrcode/route.ts"))

  it("异常分支给通用文案，且把原始错误只写进日志", () => {
    expect(src).toContain("获取二维码失败，请稍后重试")
    expect(src).toContain("console.error")
    // 不能再把 err.message 直接塞进响应
    expect(src).not.toContain("error: message")
    expect(src).not.toContain("err.message")
  })
})
