import { describe, expect, it } from "vitest"
import { createCipheriv, generateKeyPairSync } from "node:crypto"
import { decodeAlipayPayload, decryptAlipayContent, rsa2Sign } from "@/lib/alipay"

/**
 * 接口内容加密（AES）是控制台里的独立开关，和 RSA2 加签是两件事：
 * 它只把响应的 `*_response` 节点换成密文字符串，待签名串的拼法不变。
 *
 * 这里锁三件事：
 *   1. 算法（AES-128-CBC + 全零 IV + PKCS7 + base64）与密钥长度校验；
 *   2. 加密响应的验签源是「带双引号的密文原文」，且必须先验签后解密；
 *   3. 普通明文响应完全不受影响（没有密钥也照常工作）。
 */
const AES_KEY = Buffer.from("0123456789abcdef", "utf8").toString("base64")

function encrypt(plain: string, keyB64 = AES_KEY): string {
  const cipher = createCipheriv("aes-128-cbc", Buffer.from(keyB64, "base64"), Buffer.alloc(16))
  return Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]).toString("base64")
}

const { privateKey, publicKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  publicKeyEncoding: { type: "spki", format: "pem" },
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
})

describe("支付宝接口内容加密（AES-128-CBC）", () => {
  it("解密往返一致", () => {
    const plain = JSON.stringify({ code: "10000", msg: "Success", mobile: "138****8000" })
    expect(decryptAlipayContent(encrypt(plain), AES_KEY)).toBe(plain)
  })

  it("密钥必须是 16 字节（控制下发的 base64 解码后）", () => {
    const shortKey = Buffer.from("12345678", "utf8").toString("base64")
    expect(() => decryptAlipayContent(encrypt("x"), shortKey)).toThrow(/16 字节/)
  })

  it("密文被篡改时解密直接抛错，不会返回半截明文", () => {
    const cipher = encrypt("hello alipay")
    const bytes = Buffer.from(cipher, "base64")
    bytes[5] ^= 0xff
    expect(() => decryptAlipayContent(bytes.toString("base64"), AES_KEY)).toThrow()
  })

  it("明文响应不受影响：节点是 object 时原样返回", () => {
    const payload = { alipay_trade_query_response: { code: "10000", msg: "Success" }, sign: "x" }
    const decoded = decodeAlipayPayload(payload, { alipayPublicKey: publicKey })
    expect(decoded.error).toBeUndefined()
    expect(decoded.node.code).toBe("10000")
  })

  it("加密响应：验签源是带双引号的密文原文，验签通过后解密", () => {
    const cipher = encrypt(JSON.stringify({ code: "10000", msg: "Success", user_id: "2088" }))
    const sign = rsa2Sign(JSON.stringify(cipher), privateKey)
    const decoded = decodeAlipayPayload(
      { alipay_user_info_share_response: cipher, sign, sign_type: "RSA2" },
      { alipayPublicKey: publicKey, encryptKey: AES_KEY },
    )
    expect(decoded.error).toBeUndefined()
    expect(decoded.node.user_id).toBe("2088")
  })

  it("签名对不上就不进解密器（先验签后解密）", () => {
    const cipher = encrypt(JSON.stringify({ code: "10000" }))
    const wrongSign = rsa2Sign(JSON.stringify(cipher), privateKey).slice(0, -8) + "AAAAAAAA"
    const decoded = decodeAlipayPayload(
      { alipay_user_info_share_response: cipher, sign: wrongSign },
      { alipayPublicKey: publicKey, encryptKey: AES_KEY },
    )
    expect(decoded.error?.code).toBe("RESPONSE_SIGN_INVALID")
    expect(decoded.node).toEqual({})
  })

  it("验签通过但没配 ALIPAY_ENCRYPT_KEY 时给出明确错误码", () => {
    const cipher = encrypt(JSON.stringify({ code: "10000" }))
    const sign = rsa2Sign(JSON.stringify(cipher), privateKey)
    const decoded = decodeAlipayPayload(
      { alipay_user_info_share_response: cipher, sign },
      { alipayPublicKey: publicKey },
    )
    expect(decoded.error?.code).toBe("ENCRYPT_KEY_MISSING")
    expect(decoded.error?.msg).toContain("ALIPAY_ENCRYPT_KEY")
  })

  it("密钥配错（长度对但内容不对）时抛 DECRYPT_FAILED 而不是静默返回空", () => {
    const cipher = encrypt(JSON.stringify({ code: "10000" }))
    const sign = rsa2Sign(JSON.stringify(cipher), privateKey)
    const otherKey = Buffer.from("fedcba9876543210", "utf8").toString("base64")
    const decoded = decodeAlipayPayload(
      { alipay_user_info_share_response: cipher, sign },
      { alipayPublicKey: publicKey, encryptKey: otherKey },
    )
    expect(decoded.error?.code).toBe("DECRYPT_FAILED")
  })
})
