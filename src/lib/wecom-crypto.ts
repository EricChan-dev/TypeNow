import crypto from "node:crypto"

/**
 * 企业微信（含「微信客服」）回调加解密。
 *
 * 企业微信的回调报文与公众号那套（src/lib/wechat.ts 的 verifyOASignature /
 * decryptOAMessage）算法同源，但**密钥来源不同**：公众号用自己后台的
 * EncodingAESKey，企业微信用「接收消息服务器配置」里那个 43 位 EncodingAESKey，
 * 并且解密后的尾部是 corpid 而不是 appid。两者不能混用，所以这里单独一份，
 * 不去改 src/lib/wechat.ts —— 那套还在给公众号事件回调用着。
 *
 * 报文格式（官方文档「加解密方案说明」）：
 *
 *   AESKey = Base64_Decode(EncodingAESKey + "=")      // 43 位 + "=" → 32 字节
 *   plain  = random(16) + msg_len(4, 网络序) + msg + receiveid
 *   cipher = AES-256-CBC(plain, key=AESKey, iv=AESKey[0..16]) + PKCS7(32)
 *
 * 签名：sha1(sort([token, timestamp, nonce, encrypt]).join(""))
 */

/** PKCS7 填充块大小。企业微信用的是 32 —— 不是 AES 的 16，写错解出来尾部会有乱码。 */
const PKCS7_BLOCK_SIZE = 32

/** 解密后明文里的固定结构长度：16 字节随机数 + 4 字节消息长度。 */
const RANDOM_LEN = 16
const LEN_FIELD_LEN = 4

/**
 * 把 43 位 EncodingAESKey 还原成 32 字节 AES 密钥。
 *
 * 长度校验是刻意的：EncodingAESKey 少一位就 Base64 解出 31 字节，
 * `createDecipheriv` 会抛一句 "Invalid key length"，排查时很难看出是配置抄错了。
 */
export function decodeEncodingAESKey(encodingAESKey: string): Buffer {
  const raw = (encodingAESKey ?? "").trim()
  if (!/^[A-Za-z0-9+/]{43}$/.test(raw)) {
    throw new Error("EncodingAESKey 必须为 43 位字母数字，请检查企业微信后台的「接收消息服务器配置」")
  }
  const key = Buffer.from(raw + "=", "base64")
  if (key.length !== 32) {
    throw new Error(`EncodingAESKey 解码后应为 32 字节，实际 ${key.length} 字节`)
  }
  return key
}

/** 企业微信回调签名：四段排序后拼起来取 sha1，全部小写十六进制。 */
export function computeWecomSignature(
  token: string,
  timestamp: string,
  nonce: string,
  encrypt: string,
): string {
  const sorted = [token, timestamp, nonce, encrypt].sort().join("")
  return crypto.createHash("sha1").update(sorted).digest("hex")
}

/**
 * 校验回调签名。
 *
 * 用 timingSafeEqual 而不是 `===`：回调地址是公开的，逐字符比较会把
 * 期望值的信息量通过响应时间漏出去（虽然 sha1 前缀泄漏的实用价值很低，
 * 但这类比较没有理由不用常数时间）。
 */
export function verifyWecomSignature(
  token: string,
  timestamp: string,
  nonce: string,
  encrypt: string,
  signature: string,
): boolean {
  if (!token || !signature) return false
  const expected = computeWecomSignature(token, timestamp, nonce, encrypt)
  const a = Buffer.from(expected, "utf8")
  const b = Buffer.from((signature ?? "").toLowerCase(), "utf8")
  if (a.length !== b.length) return false
  return crypto.timingSafeEqual(a, b)
}

/** PKCS7 去填充；填充非法时抛错，绝不返回半截明文。 */
function pkcs7Unpad(buf: Buffer): Buffer {
  const pad = buf[buf.length - 1]
  if (!pad || pad > PKCS7_BLOCK_SIZE || pad > buf.length) {
    throw new Error("企业微信回调报文 PKCS7 填充非法")
  }
  for (let i = buf.length - pad; i < buf.length; i += 1) {
    if (buf[i] !== pad) throw new Error("企业微信回调报文 PKCS7 填充非法")
  }
  return buf.subarray(0, buf.length - pad)
}

/** PKCS7 填充（加密方向，主要是为了自测与本地联调能造出合规报文）。 */
function pkcs7Pad(buf: Buffer): Buffer {
  const pad = PKCS7_BLOCK_SIZE - (buf.length % PKCS7_BLOCK_SIZE)
  const fill = Buffer.alloc(pad, pad)
  return Buffer.concat([buf, fill])
}

/**
 * 解出回调明文。
 *
 * `receiveId` 是 corpid（企业微信）/ 无（部分场景），调用方应校验它等于自己配置的
 * corpId —— 否则任何拿到同一套 Token+EncodingAESKey 的第三方都能构造报文。
 */
export function decryptWecomMessage(
  encrypt: string,
  encodingAESKey: string,
): { message: string; receiveId: string } {
  const aesKey = decodeEncodingAESKey(encodingAESKey)
  const ciphertext = Buffer.from(encrypt, "base64")
  if (ciphertext.length === 0 || ciphertext.length % 16 !== 0) {
    throw new Error("企业微信回调密文长度非法")
  }

  const decipher = crypto.createDecipheriv("aes-256-cbc", aesKey, aesKey.subarray(0, 16))
  decipher.setAutoPadding(false)
  const decrypted = pkcs7Unpad(Buffer.concat([decipher.update(ciphertext), decipher.final()]))

  if (decrypted.length < RANDOM_LEN + LEN_FIELD_LEN) {
    throw new Error("企业微信回调明文长度不足")
  }
  const msgLen = decrypted.readUInt32BE(RANDOM_LEN)
  const msgStart = RANDOM_LEN + LEN_FIELD_LEN
  const msgEnd = msgStart + msgLen
  if (msgEnd > decrypted.length) {
    throw new Error("企业微信回调明文的 msg_len 与实际内容不符")
  }

  return {
    message: decrypted.subarray(msgStart, msgEnd).toString("utf8"),
    receiveId: decrypted.subarray(msgEnd).toString("utf8"),
  }
}

/**
 * 加密（自测用，也可用于主动构造回调）。
 *
 * 生产代码里没有地方需要反向加密 —— 发给用户的回复走的是 kf/send_msg 接口，
 * 明文 JSON 由 HTTPS 保护，不经过这套 XML 加解密。
 */
export function encryptWecomMessage(
  message: string,
  encodingAESKey: string,
  receiveId: string,
): string {
  const aesKey = decodeEncodingAESKey(encodingAESKey)
  const msgBuf = Buffer.from(message, "utf8")
  const lenBuf = Buffer.alloc(LEN_FIELD_LEN)
  lenBuf.writeUInt32BE(msgBuf.length, 0)
  const plain = pkcs7Pad(
    Buffer.concat([crypto.randomBytes(RANDOM_LEN), lenBuf, msgBuf, Buffer.from(receiveId, "utf8")]),
  )
  const cipher = crypto.createCipheriv("aes-256-cbc", aesKey, aesKey.subarray(0, 16))
  cipher.setAutoPadding(false)
  return Buffer.concat([cipher.update(plain), cipher.final()]).toString("base64")
}

/** 生成的 43 位 EncodingAESKey（本地联调 / 测试用，线上以企业微信后台为准）。 */
export function generateEncodingAESKey(): string {
  return crypto.randomBytes(32).toString("base64").replace(/=+$/, "").slice(0, 43)
}
