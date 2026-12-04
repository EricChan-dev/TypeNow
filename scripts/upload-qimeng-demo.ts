#!/usr/bin/env tsx
/**
 * 把 `public/media/qimeng-demo/` 里的占位演示片传到 OSS。
 *
 * Run: npx tsx scripts/upload-qimeng-demo.ts            # dry-run：只列计划、算总大小
 *      npx tsx scripts/upload-qimeng-demo.ts --apply    # 真上传
 *
 * ── 为什么是占位片而不是现成素材 ────────────────────────────────────────────
 *
 * 开发期的参考素材来自「英语启蒙UXA」，版权不归我们，其版权声明明确禁止
 * 在其他平台发布或作商业用途。CDN 是公开可访问地址，传上去就等于发布，
 * 所以这里传的是自己生成的占位片（同版式：英文词 + 音标 + 中文 + chant），
 * 只用来演示播放器、字幕、拼读三条链路。正式素材到位后替换
 * `qm_episodes.video_url` 即可，不需要重传这套占位片。
 *
 * ── 命名与缓存 ──────────────────────────────────────────────────────────────
 *
 * key 里带内容哈希（8 位），换内容就换 key，天然绕过缓存，不用刷 CDN，
 * 因此可以用 `max-age=31536000, immutable`。前缀固定 `qimeng/demo/`。
 */

import { config } from "dotenv"
import { createHash, createHmac } from "crypto"
import { readFileSync, readdirSync } from "fs"
import { dirname, join } from "path"
import { fileURLToPath } from "url"

const __dirname = dirname(fileURLToPath(import.meta.url))
const ROOT = join(__dirname, "..")
config({ path: join(ROOT, ".env.local") })

const APPLY = process.argv.includes("--apply")
const SRC = join(ROOT, "public/media/qimeng-demo")
const BUCKET = process.env.OSS_BUCKET || "typenow-covers"
const HOST = process.env.OSS_MEDIA_BASE || "https://cdn.typenow.cn"
const OSS_ENDPOINT = `${BUCKET}.oss-cn-hangzhou.aliyuncs.com`
const PREFIX = "qimeng/demo"

const TYPES: Record<string, string> = { ".mp4": "video/mp4", ".jpg": "image/jpeg" }

const akId = process.env.ALIYUN_ACCESS_KEY_ID?.trim()
const akSecret = process.env.ALIYUN_ACCESS_KEY_SECRET?.trim()

/** OSS v1 签名。Content-Type 参与签名，必须与 PUT 时发的完全一致。 */
function ossAuth(verb: string, key: string, contentType: string, date: Date): string {
  const resource = `/${BUCKET}/${key}`
  const sts = `${verb}\n\n${contentType}\n${date.toUTCString()}\n${resource}`
  return `OSS ${akId}:${createHmac("sha1", akSecret as string).update(sts).digest("base64")}`
}

function sha8(buf: Buffer): string {
  return createHash("sha256").update(buf).digest("hex").slice(0, 8)
}

async function head(key: string): Promise<number | null> {
  const date = new Date()
  const res = await fetch(`https://${OSS_ENDPOINT}/${key}`, {
    method: "HEAD",
    headers: { Date: date.toUTCString(), Authorization: ossAuth("HEAD", key, "", date) },
  })
  if (res.status === 404) return null
  if (!res.ok) throw new Error(`HEAD ${key} → ${res.status}`)
  return Number(res.headers.get("content-length") || 0)
}

async function put(key: string, body: Buffer, contentType: string): Promise<void> {
  const date = new Date()
  const res = await fetch(`https://${OSS_ENDPOINT}/${key}`, {
    method: "PUT",
    headers: {
      Date: date.toUTCString(),
      "Content-Type": contentType,
      "Content-Length": String(body.length),
      "Cache-Control": "public, max-age=31536000, immutable",
      Authorization: ossAuth("PUT", key, contentType, date),
    },
    body,
  })
  if (!res.ok) throw new Error(`PUT ${key} → ${res.status} ${await res.text()}`)
}

async function main() {
  if (!APPLY) {
    // dry-run 也要能算出计划，但没配 AK 时不至于直接崩
    if (!akId || !akSecret) console.log("（未配置 ALIYUN_ACCESS_KEY_ID/SECRET，仅演算计划）")
  } else if (!akId || !akSecret) {
    throw new Error("缺少 ALIYUN_ACCESS_KEY_ID / ALIYUN_ACCESS_KEY_SECRET，无法上传")
  }

  const files = readdirSync(SRC).filter((f) => /\.(mp4|jpg)$/.test(f)).sort()
  if (!files.length) throw new Error(`${SRC} 里没有 mp4`)

  let total = 0
  console.log(`bucket=${BUCKET} host=${HOST} prefix=${PREFIX} 文件=${files.length}\n`)

  for (const f of files) {
    const buf = readFileSync(join(SRC, f))
    total += buf.length
    const ext = f.slice(f.lastIndexOf("."))
    const name = f.slice(0, f.lastIndexOf("."))
    const key = `${PREFIX}/${name}-${sha8(buf)}${ext}`
    const url = `${HOST}/${key}`
    const size = buf.length

    if (!APPLY) {
      console.log(`[plan] ${f} → ${key}  ${(size / 1024).toFixed(0)}KB`)
      continue
    }

    const remote = await head(key)
    if (remote === size) {
      console.log(`[skip] ${key} 已存在且大小一致`)
      console.log(`       ${url}`)
      continue
    }
    await put(key, buf, TYPES[ext])
    console.log(`[put ] ${key}  ${(size / 1024).toFixed(0)}KB`)
    console.log(`       ${url}`)
  }

  console.log(`\n总大小 ${(total / 1024 / 1024).toFixed(2)}MB${APPLY ? "" : "（未上传，加 --apply 执行）"}`)
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e)
  process.exit(1)
})
