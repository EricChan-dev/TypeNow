#!/usr/bin/env tsx
/**
 * 把 `.word-images-build/*.webp` 上传到 OSS 的 `words-v2/` 前缀。
 *
 * 用法：
 *   npx tsx scripts/upload-word-images-oss.ts            # 只打印计划（默认 dry-run）
 *   npx tsx scripts/upload-word-images-oss.ts --apply    # 真上传
 *
 * ── 为什么要单独一个脚本 ────────────────────────────────────────────────────
 *
 * `upload-covers-oss.ts` 是「课封面」的流水线：它从数据库读课、按课程 id 拼 key，
 * 跟词图没有任何交集。两件事唯一的共用代码是 OSS v1 签名那 8 行，抄一份比把
 * 两个脚本耦合成分支更安全（封面那条已经在天天跑）。
 *
 * ── 为什么 HEAD 先比长度 ────────────────────────────────────────────────────
 *
 * 词图是「补齐」性质：一个词可能之前就有图（`book.webp`），跑第二遍不该覆盖它。
 * 长度相同就跳过，长度不同才覆盖 —— 这样重跑是幂等的，断流了也不怕。
 */

import { createHmac } from "node:crypto"
import { readFileSync, readdirSync, existsSync } from "node:fs"
import { join, dirname } from "node:path"
import { fileURLToPath } from "node:url"
import { config } from "dotenv"

const __dirname = dirname(fileURLToPath(import.meta.url))
config({ path: join(__dirname, "..", ".env.local") })

const APPLY = process.argv.includes("--apply")
const ROOT = join(__dirname, "..")
const SRC_DIR = join(ROOT, ".word-images-build")
const BUCKET = process.env.OSS_BUCKET || "typenow-covers"
const OSS_ENDPOINT = `${BUCKET}.oss-cn-hangzhou.aliyuncs.com`
const PREFIX = "words-v2"
const CONCURRENCY = 8

const akId = process.env.ALIYUN_ACCESS_KEY_ID?.trim()
const akSecret = process.env.ALIYUN_ACCESS_KEY_SECRET?.trim()
if (!akId || !akSecret) throw new Error("缺少 ALIYUN_ACCESS_KEY_ID / ALIYUN_ACCESS_KEY_SECRET")

/** OSS v1 签名（与 upload-covers-oss.ts 同口径）。 */
function ossAuth(verb: string, key: string, contentType: string, date: Date): string {
  const resource = `/${BUCKET}/${key}`
  const sts = `${verb}\n\n${contentType}\n${date.toUTCString()}\n${resource}`
  return `OSS ${akId}:${createHmac("sha1", akSecret).update(sts).digest("base64")}`
}

async function head(key: string): Promise<number | null> {
  const date = new Date()
  const res = await fetch(`https://${OSS_ENDPOINT}/${key}`, {
    method: "HEAD",
    headers: { Date: date.toUTCString(), Authorization: ossAuth("HEAD", key, "", date) },
  })
  if (res.status === 404) return null
  if (res.status !== 200) throw new Error(`HEAD ${key} → ${res.status}`)
  return Number(res.headers.get("content-length") ?? -1)
}

async function put(key: string, body: Buffer, contentType: string): Promise<void> {
  const date = new Date()
  const res = await fetch(`https://${OSS_ENDPOINT}/${key}`, {
    method: "PUT",
    headers: {
      Date: date.toUTCString(),
      Authorization: ossAuth("PUT", key, contentType, date),
      "Content-Type": contentType,
      "Cache-Control": "public, max-age=31536000, immutable",
    },
    body,
  })
  if (res.status !== 200) throw new Error(`PUT ${key} → ${res.status} ${(await res.text()).slice(0, 200)}`)
}

async function main() {
  if (!existsSync(SRC_DIR)) throw new Error(`没有产物目录：${SRC_DIR}`)
  const files = readdirSync(SRC_DIR).filter((n) => n.endsWith(".webp")).sort()
  if (!files.length) throw new Error(`${SRC_DIR} 里没有 .webp`)

  console.log(`[main] ${files.length} 张待上传（${APPLY ? "APPLY" : "dry-run"}）`)
  let uploaded = 0
  let skipped = 0
  let same = 0

  const queue = [...files]
  const worker = async () => {
    for (;;) {
      const name = queue.shift()
      if (!name) return
      const key = `${PREFIX}/${name}`
      const body = readFileSync(join(SRC_DIR, name))
      const remote = await head(key)
      if (remote === body.length) {
        same++
        continue
      }
      if (!APPLY) {
        console.log(`  计划上传 ${key}（远端 ${remote ?? "无"} → ${body.length}B）`)
        uploaded++
        continue
      }
      await put(key, body, "image/webp")
      uploaded++
      if (uploaded % 20 === 0) console.log(`  已上传 ${uploaded} 张…`)
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker))

  console.log(`[main] 完成：上传/待上传 ${uploaded}，已一致跳过 ${same}，跳过 ${skipped}`)
  if (!APPLY) console.log("[main] 这是 dry-run，加 --apply 才真的写 OSS")
}

void main()
