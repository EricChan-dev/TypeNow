/**
 * 企业微信 / 公众号共用的消息加解密与签名校验。
 *
 * 为什么单独抽出来：公众号事件回调（api/wechat/oa/event）和微信客服回调
 * （api/wechat/kf/callback）用的是**同一套** AES 方案 —— 43 位 EncodingAESKey
 * 补一个 "=" 当 32 字节 key、AES-256-CBC、IV 取前 16 字节、明文是
 * random(16) + len(4) + content + receiveId。两份各写一遍迟早有一份写错，
 * 而这类错误在本地完全看不出来（只有线上收不到消息）。
 *
 * `receiveId` 在公众号里是 AppID、在微信客服里是 CorpID —— 名字中性化，
 * 由调用方自己判断对不对。
 */
import crypto from "crypto"

/** 去掉 PKCS#7 填充。长度非法时原样返回，让上层的内容解析去报错。 */
export function pkcs7Unpad(buf: Buffer): Buffer {
  const padLen = buf[buf.length - 1]
  if (padLen < 1 || padLen > 32) return buf
  return buf.subarray(0, buf.length - padLen)
}

/**
 * 校验微信服务器签名：sha1(sort([token, timestamp, nonce, encrypt]).join(""))。
 *
 * 用 timingSafeEqual 而不是 ===：签名是十六进制字符串、长度固定，
 * 逐字符比较会泄露前缀信息（虽然理论攻击面很小，但成本几乎为零）。
 */
export function verifyWeChatSignature(
  token: string,
  timestamp: string,
  nonce: string,
  encrypt: string,
  signature: string,
): boolean {
  const expected = crypto
    .createHash("sha1")
    .update([token, timestamp, nonce, encrypt].sort().join(""))
    .digest("hex")
  const a = Buffer.from(expected)
  const b = Buffer.from(signature)
  return a.length === b.length && crypto.timingSafeEqual(a, b)
}

/**
 * 解密推送体，返回明文与回调里的 receiveId（公众号 = AppID，微信客服 = CorpID）。
 *
 * encodingAESKey 少一位的坑：微信给的是 43 位 base64（无填充），Buffer.from 会
 * 按 43 位解出 32 字节；补 "=" 是为了兼容某些版本的实现，两种都能得到 32 字节。
 */
export function decryptWeChatMessage(
  encrypted: string,
  encodingAESKey: string,
): { content: string; receiveId: string } {
  const aesKey = Buffer.from(encodingAESKey + "=", "base64")
  if (aesKey.length !== 32) {
    throw new Error(`EncodingAESKey 长度异常：解出 ${aesKey.length} 字节，应为 32`)
  }

  const ciphertext = Buffer.from(encrypted, "base64")
  const decipher = crypto.createDecipheriv("aes-256-cbc", aesKey, aesKey.subarray(0, 16))
  decipher.setAutoPadding(false)

  const decrypted = pkcs7Unpad(Buffer.concat([decipher.update(ciphertext), decipher.final()]))

  const contentLen = decrypted.readUInt32BE(16)
  const content = decrypted.subarray(20, 20 + contentLen).toString("utf-8")
  const receiveId = decrypted.subarray(20 + contentLen).toString("utf-8")

  return { content, receiveId }
}

/** 加密（目前只在测试与自检脚本里用；被动回复我们已经改走主动发消息接口）。 */
export function encryptWeChatMessage(
  content: string,
  encodingAESKey: string,
  receiveId: string,
): string {
  const aesKey = Buffer.from(encodingAESKey + "=", "base64")
  const random = crypto.randomBytes(16)
  const len = Buffer.alloc(4)
  len.writeUInt32BE(Buffer.byteLength(content, "utf-8"), 0)
  const raw = Buffer.concat([random, len, Buffer.from(content, "utf-8"), Buffer.from(receiveId, "utf-8")])

  const blockSize = 32
  const padLen = blockSize - (raw.length % blockSize) || blockSize
  const padded = Buffer.concat([raw, Buffer.alloc(padLen, padLen)])

  const cipher = crypto.createCipheriv("aes-256-cbc", aesKey, aesKey.subarray(0, 16))
  cipher.setAutoPadding(false)
  return Buffer.concat([cipher.update(padded), cipher.final()]).toString("base64")
}
