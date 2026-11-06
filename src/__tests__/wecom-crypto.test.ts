import { describe, it, expect } from "vitest"
import {
  computeWecomSignature,
  decodeEncodingAESKey,
  decryptWecomMessage,
  encryptWecomMessage,
  generateEncodingAESKey,
  verifyWecomSignature,
} from "@/lib/wecom-crypto"

const AES_KEY = generateEncodingAESKey()
const CORP_ID = "wwcorpid1234567890abc"
const TOKEN = "wecom-callback-token"

describe("wecom-crypto: EncodingAESKey 解析", () => {
  it("43 位 key 解出 32 字节", () => {
    expect(AES_KEY).toHaveLength(43)
    expect(decodeEncodingAESKey(AES_KEY)).toHaveLength(32)
  })

  it("长度不对要报错，而不是抛一句看不懂的 Invalid key length", () => {
    expect(() => decodeEncodingAESKey(AES_KEY.slice(0, 42))).toThrow(/43 位/)
    expect(() => decodeEncodingAESKey("")).toThrow(/43 位/)
    // 字符集不合法（含 - _）同样拦掉
    expect(() => decodeEncodingAESKey(`${AES_KEY.slice(0, 42)}-`)).toThrow(/43 位/)
  })
})

describe("wecom-crypto: 回调加解密", () => {
  it("加密后能原样解回明文与 corpid", () => {
    const payload = `<xml><Event>kf_msg_or_event</Event><Token>tok-1</Token></xml>`
    const encrypted = encryptWecomMessage(payload, AES_KEY, CORP_ID)
    const { message, receiveId } = decryptWecomMessage(encrypted, AES_KEY)
    expect(message).toBe(payload)
    expect(receiveId).toBe(CORP_ID)
  })

  it("中文与 emoji 走 utf8 不丢", () => {
    const payload = "你好，请问【四级】课程怎么买？😀"
    const encrypted = encryptWecomMessage(payload, AES_KEY, CORP_ID)
    expect(decryptWecomMessage(encrypted, AES_KEY).message).toBe(payload)
  })

  it("换一把 key 解不出来", () => {
    const encrypted = encryptWecomMessage("hello", AES_KEY, CORP_ID)
    expect(() => decryptWecomMessage(encrypted, generateEncodingAESKey())).toThrow()
  })

  it("密文长度非法直接拒绝，不做半截解密", () => {
    expect(() => decryptWecomMessage("", AES_KEY)).toThrow(/长度非法/)
    expect(() => decryptWecomMessage(Buffer.alloc(15).toString("base64"), AES_KEY)).toThrow(/长度非法/)
  })
})

describe("wecom-crypto: 签名", () => {
  const ts = "1700000000"
  const nonce = "abc123"
  const encrypt = Buffer.from("fake-ciphertext").toString("base64")

  it("同一组参数算出的签名可被验证", () => {
    const sig = computeWecomSignature(TOKEN, ts, nonce, encrypt)
    expect(verifyWecomSignature(TOKEN, ts, nonce, encrypt, sig)).toBe(true)
    // 大小写不敏感（企业微信给的是小写，但线上偶有大小写混用）
    expect(verifyWecomSignature(TOKEN, ts, nonce, encrypt, sig.toUpperCase())).toBe(true)
  })

  it("token / timestamp / nonce / 密文任一不符都验签失败", () => {
    const sig = computeWecomSignature(TOKEN, ts, nonce, encrypt)
    expect(verifyWecomSignature("other-token", ts, nonce, encrypt, sig)).toBe(false)
    expect(verifyWecomSignature(TOKEN, "1700000001", nonce, encrypt, sig)).toBe(false)
    expect(verifyWecomSignature(TOKEN, ts, "other-nonce", encrypt, sig)).toBe(false)
    expect(verifyWecomSignature(TOKEN, ts, nonce, Buffer.from("x").toString("base64"), sig)).toBe(false)
  })

  it("缺 token 或签名一律不通过（fail-closed）", () => {
    const sig = computeWecomSignature(TOKEN, ts, nonce, encrypt)
    expect(verifyWecomSignature("", ts, nonce, encrypt, sig)).toBe(false)
    expect(verifyWecomSignature(TOKEN, ts, nonce, encrypt, "")).toBe(false)
  })

  it("签名长度不同直接返回 false，不会让 timingSafeEqual 抛错", () => {
    expect(verifyWecomSignature(TOKEN, ts, nonce, encrypt, "deadbeef")).toBe(false)
  })
})
