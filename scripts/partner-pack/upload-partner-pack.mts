#!/usr/bin/env tsx
/**
 * 上传合伙人离线高清推广素材包 ZIP 至阿里云 OSS，并校验公网 CDN 可达性。
 *
 * Run:
 *   ./node_modules/.bin/tsx scripts/partner-pack/upload-partner-pack.mts          # dry-run
 *   ./node_modules/.bin/tsx scripts/partner-pack/upload-partner-pack.mts --apply  # 正式上传并校验 CDN HEAD 200
 */
import { config } from "dotenv"
import { createHash, createHmac } from "node:crypto"
import fs from "node:fs"
import path from "node:path"

const ROOT = process.cwd()
config({ path: path.join(ROOT, ".env.local") })

const APPLY = process.argv.includes("--apply")
const ZIP_PATH = path.join(ROOT, "partner-pack-2026-12/miaoxue-partner-pack-2026-12.zip")
const BUCKET = process.env.OSS_BUCKET || "typenow-covers"
const CDN_HOST = (process.env.OSS_MEDIA_BASE || "https://cdn.typenow.cn").replace(/\/+$/, "")
const OSS_ENDPOINT = `${BUCKET}.oss-cn-hangzhou.aliyuncs.com`
const CONTENT_TYPE = "application/zip"

const akId = process.env.ALIYUN_ACCESS_KEY_ID?.trim()
const akSecret = process.env.ALIYUN_ACCESS_KEY_SECRET?.trim()

function ossAuth(verb: string, key: string, contentType: string, date: Date): string {
  const resource = `/${BUCKET}/${key}`
  const sts = `${verb}\n\n${contentType}\n${date.toUTCString()}\n${resource}`
  return `OSS ${akId}:${createHmac("sha1", akSecret as string).update(sts).digest("base64")}`
}

async function putObject(key: string, body: Buffer, cacheControl: string): Promise<void> {
  const date = new Date()
  const res = await fetch(`https://${OSS_ENDPOINT}/${key}`, {
    method: "PUT",
    headers: {
      Date: date.toUTCString(),
      "Content-Type": CONTENT_TYPE,
      "Content-Length": String(body.length),
      "Cache-Control": cacheControl,
      Authorization: ossAuth("PUT", key, CONTENT_TYPE, date),
    },
    body: new Uint8Array(body),
  })
  if (!res.ok) {
    throw new Error(`OSS PUT ${key} failed (${res.status}): ${await res.text()}`)
  }
}

async function verifyCdnHead(url: string, expectedBytes: number): Promise<boolean> {
  const res = await fetch(url, { method: "HEAD" })
  const len = Number(res.headers.get("content-length") || 0)
  console.log(`  [CDN HEAD] ${url} -> HTTP ${res.status}, content-length=${len}`)
  return res.status === 200 && len === expectedBytes
}

async function main() {
  if (!fs.existsSync(ZIP_PATH)) {
    throw new Error(`未找到待上传 ZIP: ${ZIP_PATH}`)
  }
  const buf = fs.readFileSync(ZIP_PATH)
  const sha8 = createHash("sha256").update(buf).digest("hex").slice(0, 8)
  const mb = (buf.length / (1024 * 1024)).toFixed(2)

  const hashedKey = `partner-pack/miaoxue-partner-pack-2026-12-${sha8}.zip`
  const latestKey = `partner-pack/miaoxue-partner-pack-2026-12.zip`
  const hashedUrl = `${CDN_HOST}/${hashedKey}`

  console.log(`本地 ZIP: ${ZIP_PATH} (${mb} MB, ${buf.length} bytes, sha8=${sha8})`)
  console.log(`目标桶: ${BUCKET} (${OSS_ENDPOINT})`)
  console.log(`主下载 URL (immutable): ${hashedUrl}`)

  if (!APPLY) {
    console.log("（当前为 dry-run，加 --apply 执行真实上传）")
    return
  }

  if (!akId || !akSecret) {
    throw new Error("缺少 ALIYUN_ACCESS_KEY_ID / ALIYUN_ACCESS_KEY_SECRET，无法上传 OSS")
  }

  console.log("正在上传带内容哈希主包...")
  await putObject(hashedKey, buf, "public, max-age=31536000, immutable")
  console.log("正在更新固定别名包...")
  await putObject(latestKey, buf, "public, max-age=300")

  const okPrimary = await verifyCdnHead(hashedUrl, buf.length)
  if (!okPrimary) {
    throw new Error(`主 CDN 地址校验未通过: ${hashedUrl}`)
  }

  // 顺带探测新主体域名是否同源
  try {
    await verifyCdnHead(`https://cdn.miaoxueshe.cn/${hashedKey}`, buf.length)
  } catch {
    // 非阻塞探测
  }

  console.log(`\n✅ OSS 上传与公网 CDN 核验通过！请使用以下地址配置站内下载：\n${hashedUrl}`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
