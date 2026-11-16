import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

const route = readFileSync("src/app/api/partner/apply/route.ts", "utf8")

/**
 * 这两条钉的是「额度只算真正提交成功的那次」。
 *
 * 起因：限流原本放在函数最前面，而 checkRateLimit 是「判 + 记账」一体的，
 * 于是每一次被校验拒掉的提交也会扣掉一次额度。用户按提示改了两遍输入，
 * 第三次直接被回「请 3600 秒后再试」，而他一次都没有真正提交成功。
 */
describe("免费申请合伙人：限流只统计真正受理的提交", () => {
  const limitAt = route.indexOf('checkRateLimit("partner-apply-user"')

  it("限流调用存在", () => {
    expect(limitAt).toBeGreaterThan(-1)
  })

  it("所有会拒绝请求的校验都排在限流之前", () => {
    const markers = [
      "validIdentityNumber(idNumber)", // 姓名 / 身份证校验
      'form.get("identityConsent")', // 单独同意
      "identityStorageConfigured()", // 身份资料存储未配置的 503
      "note_too_short", // 申请理由太短
      "sniffImageType(buffer)", // 附件格式
    ]
    for (const marker of markers) {
      const at = route.indexOf(marker)
      expect(at, `${marker} 应当存在`).toBeGreaterThan(-1)
      expect(at, `${marker} 会拒绝请求，必须排在限流之前，否则白吃一次额度`).toBeLessThan(limitAt)
    }
  })

  it("限流排在落盘与写库之前，避免被拒后留下无引用的附件", () => {
    expect(limitAt).toBeLessThan(route.indexOf("const savedNames"))
    expect(limitAt).toBeLessThan(route.indexOf("saveApplicationIdentity("))
  })
})

describe("免费申请合伙人：超限提示对用户可读", () => {
  // 只看真正会返回给用户的那段文案，别被注释里的历史写法干扰
  const message = route.match(/error: `提交过于频繁[^`]*`/)?.[0] ?? ""

  it("把秒换算成分钟，不再回「请 3600 秒后再试」", () => {
    expect(message).not.toBe("")
    expect(message).toContain("分钟")
    expect(message).not.toContain("秒")
    expect(route).toContain("Math.ceil(seconds / 60)")
  })

  it("仍然带 Retry-After 头与机器可读的 code", () => {
    expect(route).toContain('code: "too_many_attempts"')
    expect(route).toContain('"Retry-After": String(seconds)')
  })
})
