/**
 * 一次性：阿里云 CDN 缓存刷新。同键覆盖（COPY v3→v2）后，CDN 边缘节点还在按
 * `max-age=31536000, immutable` 服务旧字节（实测 sentences-v2/434f88ad80f1.webp
 * CDN 是 11-27 的旧图，OSS 直连已是今天 06:15Z 的新图），必须主动刷新。
 *
 * 用法：npx tsx scripts/cdn-purge.mts <Directory|File> <path1> [path2 ...]
 *   npx tsx scripts/cdn-purge.mts Directory https://cdn.typenow.cn/sentences-v2/
 *   npx tsx scripts/cdn-purge.mts File https://cdn.typenow.cn/sentences-v2/434f88ad80f1.webp
 */
import { createHmac, randomUUID } from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import { config as loadEnv } from "dotenv"

const ROOT = path.join(import.meta.dirname, "..") // .mts + 顶层 await：__dirname 不可用
loadEnv({ path: path.join(ROOT, ".env.local") })

const AK = (process.env.ALIYUN_ACCESS_KEY_ID ?? "").trim()
const SK = (process.env.ALIYUN_ACCESS_KEY_SECRET ?? "").trim()
if (!AK || !SK) throw new Error("缺少 ALIYUN_ACCESS_KEY_ID / SECRET")

const objectType = process.argv[2] ?? "Directory"
const paths = process.argv.slice(3)
if (!paths.length) throw new Error("用法：npx tsx scripts/cdn-purge.mts <Directory|File> <url...>")

// 阿里云 RPC 签名：pop 签名 1.0（与 OSS 同风格，注意 RFC3986 编码差异）
const popEncode = (s: string) =>
  encodeURIComponent(s).replace(/\+/g, "%20").replace(/\*/g, "%2A").replace(/%7E/g, "~")

const params: Record<string, string> = {
  Action: "RefreshObjectCaches",
  ObjectPath: paths.join("\n"),
  ObjectType: objectType,
  Format: "JSON",
  Version: "2018-05-10",
  AccessKeyId: AK,
  SignatureMethod: "HMAC-SHA1",
  SignatureVersion: "1.0",
  SignatureNonce: randomUUID(),
  Timestamp: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
}
const sorted = Object.keys(params)
  .sort()
  .map((k) => `${popEncode(k)}=${popEncode(params[k])}`)
  .join("&")
const stringToSign = `GET&%2F&${popEncode(sorted)}`
const signature = createHmac("sha1", `${SK}&`).update(stringToSign).digest("base64")

const url = `https://cdn.aliyuncs.com/?${sorted}&Signature=${popEncode(signature)}`
const res = await fetch(url)
const text = await res.text()
console.log(`HTTP ${res.status}`)
try {
  console.log(JSON.stringify(JSON.parse(text), null, 2))
} catch {
  console.log(text.slice(0, 600))
}
