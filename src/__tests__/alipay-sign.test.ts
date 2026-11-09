import { describe, expect, it } from "vitest"
import { generateKeyPairSync } from "node:crypto"
import { buildSignContent, buildVerifyContent, fenToYuan, rsa2Sign, rsa2Verify } from "@/lib/alipay"

/**
 * 支付宝签名是最容易「本地测着没问题、线上一验签全挂」的一段：
 * 拼接规则（字典序、排除 sign/sign_type、不做 urlencode）错一个字符，
 * 得到的签名就永远对不上，而报错只有一句 isv.invalid-signature。
 *
 * 这里用自签的 RSA 密钥对锁住往返，不依赖任何真实商户配置。
 */
const { privateKey, publicKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  publicKeyEncoding: { type: "spki", format: "pem" },
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
})

describe("支付宝签名与金额格式", () => {
  it("请求签名：参数按字典序拼接，空值与 sign 不参与，但 sign_type 要算进去", () => {
    const content = buildSignContent({
      b: "2",
      a: "1",
      sign: "should-not-appear",
      sign_type: "RSA2",
      empty: "",
      charset: "utf-8",
    })
    expect(content).toBe("a=1&b=2&charset=utf-8&sign_type=RSA2")
  })

  it("通知验签：sign 与 sign_type 都不参与（与请求签名是两套规则）", () => {
    const content = buildVerifyContent({
      b: "2",
      a: "1",
      sign: "should-not-appear",
      sign_type: "RSA2",
      empty: "",
      charset: "utf-8",
    })
    expect(content).toBe("a=1&b=2&charset=utf-8")
  })

  it("不转义特殊字符（支付宝要求原文拼接，URL 编码只发生在传输层）", () => {
    const content = buildSignContent({ subject: "会员 30 天 & 赠品", trade_no: "A=1" })
    expect(content).toContain("subject=会员 30 天 & 赠品")
    expect(content).not.toContain("%20")
    expect(content).not.toContain("%26")
  })

  it("签名 / 验签往返一致，改动任意字符即失败", () => {
    const content = buildSignContent({ out_trade_no: "T1", total_amount: "699.00" })
    const signature = rsa2Sign(content, privateKey)
    expect(signature.length).toBeGreaterThan(100)
    expect(rsa2Verify(content, signature, publicKey)).toBe(true)
    expect(rsa2Verify(content + " ", signature, publicKey)).toBe(false)
    expect(rsa2Verify(content, signature.slice(0, -4), publicKey)).toBe(false)
  })

  it("分转元固定两位小数（支付宝只认「元」，且不接受科学计数）", () => {
    expect(fenToYuan(69900)).toBe("699.00")
    expect(fenToYuan(2900)).toBe("29.00")
    expect(fenToYuan(1)).toBe("0.01")
    expect(fenToYuan(0)).toBe("0.00")
    expect(fenToYuan(1999)).toBe("19.99")
  })
})
