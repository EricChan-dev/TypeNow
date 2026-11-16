// 验证公众号「安全模式」下的 echostr 回显：按微信规范自己加密再让服务端解密回来。
const crypto = require("node:crypto")
const TOKEN = process.argv[2], AES = process.argv[3], APPID = process.argv[4], TS = process.argv[5], NONCE = process.argv[6], ECHO = process.argv[7]
const key = Buffer.from(AES + "=", "base64")
const iv = key.subarray(0, 16)
const rand = crypto.randomBytes(16)
const lenBuf = Buffer.alloc(4); lenBuf.writeUInt32BE(Buffer.byteLength(ECHO), 0)
let body = Buffer.concat([rand, lenBuf, Buffer.from(ECHO), Buffer.from(APPID)])
const pad = 32 - (body.length % 32)
body = Buffer.concat([body, Buffer.alloc(pad, pad)])
const c = crypto.createCipheriv("aes-256-cbc", key, iv)
const enc = Buffer.concat([c.update(body), c.final()]).toString("base64")
const sig = crypto.createHash("sha1").update([TOKEN, TS, NONCE, enc].sort().join("")).digest("hex")
console.log(JSON.stringify({ sig, enc }))
