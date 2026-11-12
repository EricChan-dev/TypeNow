import { afterEach, describe, expect, it } from "vitest"
import { validIdentityNumber, redactIdentityNumbers, encryptIdentity, decryptIdentity, identityStorageConfigured } from "@/lib/partner-apply-identity"
const old = process.env.PARTNER_APPLY_IDENTITY_KEY
afterEach(() => { if (old === undefined) delete process.env.PARTNER_APPLY_IDENTITY_KEY; else process.env.PARTNER_APPLY_IDENTITY_KEY = old })
describe("申请身份资料", () => {
  it("校验身份证日期及校验码", () => {
    expect(validIdentityNumber("11010519491231002X")).toBe(true)
    expect(validIdentityNumber("110105194912310021")).toBe(false)
    expect(validIdentityNumber("11010519490230002X")).toBe(false)
  })
  it("自由文本不保存完整身份证", () => {
    expect(redactIdentityNumbers("证件11010519491231002X")).not.toContain("11010519491231002X")
  })
  it("未配置专用密钥时拒绝保存", () => {
    delete process.env.PARTNER_APPLY_IDENTITY_KEY
    expect(identityStorageConfigured()).toBe(false)
    expect(() => encryptIdentity({ userId: "u", realName: "测试", idNumber: "x", consentAt: "", expiresAt: "" }, "ref")).toThrow("identity_storage_unconfigured")
  })
  it("密文不含明文且绑定申请引用", () => {
    process.env.PARTNER_APPLY_IDENTITY_KEY = "ab".repeat(32)
    const data = { userId: "u", realName: "测试", idNumber: "11010519491231002X", consentAt: "now", expiresAt: "later" }
    const encrypted = encryptIdentity(data, "ref")
    expect(encrypted).not.toContain(data.idNumber)
    expect(decryptIdentity(encrypted, "ref")).toEqual(data)
    expect(() => decryptIdentity(encrypted, "other")).toThrow()
  })
})
