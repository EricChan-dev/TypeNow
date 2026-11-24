import { describe, expect, it } from "vitest"
import fs from "node:fs"
import path from "node:path"

const ROOT = process.cwd()
const read = (file: string) => fs.readFileSync(path.join(ROOT, file), "utf8")
const stripComments = (source: string) =>
  source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1")

const sendSms = () => stripComments(read("src/app/api/auth/send-sms/route.ts"))
const verifyCode = () => stripComments(read("src/app/api/auth/verify-code/route.ts"))
const bindPhone = () => stripComments(read("src/app/api/auth/bind/phone/route.ts"))
const changePhone = () => stripComments(read("src/app/api/auth/change-phone/route.ts"))
const resetPassword = () => stripComments(read("src/app/api/auth/reset-password/route.ts"))

/**
 * 验证码是同一张表里的短期凭据；用途必须在发码时白名单、在消费时再次绑定。
 * 这些约束用源码契约钉住，避免某个新入口只按手机号+验证码查询而跨场景复用。
 */
describe("SMS verification-code purpose boundaries", () => {
  it("send-sms exposes only the supported purposes and rejects every other purpose", () => {
    const source = sendSms()

    expect(source).toContain('purpose?: "login" | "bind_phone" | "reset_password"')
    expect(source).toContain('purpose !== "login" && purpose !== "bind_phone" && purpose !== "reset_password"')
    expect(source).toContain('{ error: "验证码用途无效" }')
  })

  it.each([
    ["login verification", verifyCode, 'eq(verificationCodes.purpose, "login")'],
    ["phone binding", bindPhone, 'eq(verificationCodes.purpose, "bind_phone")'],
    ["phone change", changePhone, 'eq(verificationCodes.purpose, "bind_phone")'],
    ["password reset", resetPassword, 'eq(verificationCodes.purpose, "reset_password")'],
  ] as const)("%s consumes only its own purpose", (_name, source, purposeClause) => {
    expect(source()).toContain(purposeClause)
  })

  it("does not leave a phone-change lookup unconstrained by purpose", () => {
    const source = changePhone()
    const lookup = source.slice(source.indexOf("const [record]"), source.indexOf("if (!record)"))

    expect(lookup).toContain('eq(verificationCodes.purpose, "bind_phone")')
  })

  it("invalidates prior codes only inside the post-send database transaction", () => {
    const source = sendSms()
    const transactionStart = source.indexOf("await db.transaction")
    const invalidate = source.indexOf(".update(verificationCodes)", transactionStart)
    const insert = source.indexOf(".insert(verificationCodes)", transactionStart)

    expect(transactionStart).toBeGreaterThan(-1)
    expect(invalidate).toBeGreaterThan(transactionStart)
    expect(insert).toBeGreaterThan(invalidate)
    expect(source.slice(invalidate, insert)).toContain('eq(verificationCodes.purpose, purpose)')
    expect(source.slice(invalidate, insert)).toContain('eq(verificationCodes.used, 0)')
  })
})

describe("SMS verification-code atomic consumption", () => {
  it.each([
    ["login verification", verifyCode, "const claim = await db"],
    ["phone binding", bindPhone, "const claim = await tx"],
    ["phone change", changePhone, "const claim = await tx"],
    ["password reset", resetPassword, "const claim = await tx"],
  ] as const)("%s claims a code with an unused-row condition", (_name, source, claimStart) => {
    const text = source()
    const claimIndex = text.indexOf(claimStart)
    const claimEnd = ["if ((claim", "if (!claim"].map((marker) => text.indexOf(marker, claimIndex)).filter((index) => index > -1).sort((a, b) => a - b)[0] ?? -1
    const claim = text.slice(claimIndex, claimEnd)

    expect(claimIndex).toBeGreaterThan(-1)
    expect(claimEnd).toBeGreaterThan(claimIndex)
    expect(claim).toContain(".set({ used: 1 })")
    expect(claim).toContain("eq(verificationCodes.used, 0)")
  })

  it("bind-phone does not consume the code until collision checks pass", () => {
    const source = bindPhone()
    const lookupEnd = source.indexOf("const [existingUser, me]")
    const claimStart = source.indexOf("const claim = await tx")

    expect(lookupEnd).toBeGreaterThan(-1)
    expect(claimStart).toBeGreaterThan(lookupEnd)
  })
})
