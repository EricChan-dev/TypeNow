#!/usr/bin/env tsx
/**
 * 把 `public/media/phonetics/` 里的音标视频与封面传到 OSS。
 *
 * Run: npx tsx scripts/upload-phoneme-videos.ts            # dry-run：只列计划、算总大小
 *      npx tsx scripts/upload-phoneme-videos.ts --apply    # 真上传
 *
 * ── 依赖的清单 ──────────────────────────────────────────────────────────────
 *
 * 只传 `src/data/phoneme-videos.json` 里出现过的文件。所以正确顺序永远是：
 *   ① `npx tsx scripts/ingest-phoneme-videos.ts`（转码 + 出清单）
 *   ② 本脚本传上去
 * 反过来（先传再改清单）会留下一批没人引用的孤儿对象。
 *
 * ── 幂等 ────────────────────────────────────────────────────────────────────
 *
 * 上传前先 HEAD：同名对象已存在且字节数一致就跳过。因为文件名带内容哈希，
 * 「同名」就意味着「同内容」，跳过是安全的；中断了再跑不会重复消耗流量。
 *
 * ── 缓存 ────────────────────────────────────────────────────────────────────
 *
 * 文件名带内容哈希 ⇒ 可以 `max-age=31536000, immutable`。换视频会换文件名，
 * 天然绕过缓存，**不需要刷 CDN**。这也是不用「`i-long.mp4` 原地覆盖」的原因。
 */

import { config } from "dotenv"
import { createHash, createHmac } from "crypto"
import { existsSync, readFileSync, statSync } from "fs"
import { dirname, extname, join } from "path"
import { fileURLToPath } from "url"

const __dirname = dirname(fileURLToPath(import.meta.url))
const ROOT = join(__dirname, "..")
config({ path: join(ROOT, ".env.local") })

const APPLY = process.argv.includes("--apply")
const BUCKET = process.env.OSS_BUCKET || "typenow-covers"
const HOST = process.env.OSS_MEDIA_BASE || "https://cdn.typenow.cn"
const OSS_ENDPOINT = `${BUCKET}.oss-cn-hangzhou.aliyuncs.com`
const PREFIX = "phonetics"
const CONCURRENCY = 4

const CONTENT_TYPES: Record<string, string> = {
  ".mp4": "video/mp4",
  ".m4a": "audio/mp4",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".pdf": "application/pdf",
}

const akId = process.env.ALIYUN_ACCESS_KEY_ID?.trim()
const akSecret = process.env.ALIYUN_ACCESS_KEY_SECRET?.trim()

/** OSS v1 签名（GET/PUT/HEAD 都够用；带 x-oss-* 时必须一起参与签名）。 */
function ossAuth(verb: string, key: string, contentType: string, date: Date): string {
  const resource = `/${BUCKET}/${key}`
  const sts = `${verb}\n\n${contentType}\n${date.toUTCString()}\n${resource}`
  return `OSS ${akId}:${createHmac("sha1", akSecret as string).update(sts).digest("base64")}`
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

interface ManifestRecord {
  ipa: string
  slug: string
  file: string
  poster: string
  bytes: number
  handout?: string
}

interface AudioRecord {
  ipa: string
  slug: string
  file: string
  bytes: number
}

interface Job {
  key: string
  localPath: string
  bytes: number
}

async function main() {
  const manifestPath = join(ROOT, "src", "data", "phoneme-videos.json")
  const manifest = JSON.parse(readFileSync(manifestPath, "utf-8")) as { videos: ManifestRecord[] }
  const videos = manifest.videos ?? []

  // 单音音频是独立的第二条清单（48 条自录，与 44 条视频不同源），缺失也不影响视频上传。
  const audioManifestPath = join(ROOT, "src", "data", "phoneme-audios.json")
  const audios: AudioRecord[] = existsSync(audioManifestPath)
    ? ((JSON.parse(readFileSync(audioManifestPath, "utf-8")) as { audios: AudioRecord[] }).audios ?? [])
    : []

  if (videos.length === 0 && audios.length === 0) {
    console.error("✗ 两份清单都是空的：先跑 ingest-phoneme-videos.ts / ingest-phoneme-audio.ts")
    process.exit(1)
  }

  const mediaDir = join(ROOT, "public", "media", "phonetics")
  const jobs: Job[] = []
  const missingLocal: string[] = []
  for (const v of videos) {
    // 讲义是可选的：清单里没有就跳过，不当作缺失。
    for (const name of [v.file, v.poster, ...(v.handout ? [v.handout] : [])]) {
      const localPath = join(mediaDir, name)
      if (!existsSync(localPath)) {
        missingLocal.push(name)
        continue
      }
      jobs.push({ key: `${PREFIX}/${name}`, localPath, bytes: statSync(localPath).size })
    }
  }
  // 音频进 `phonetics/audio/` 子前缀：与视频同名不同目录，避免两类文件混在一个扁平空间里。
  const audioDir = join(mediaDir, "audio")
  for (const a of audios) {
    const localPath = join(audioDir, a.file)
    if (!existsSync(localPath)) {
      missingLocal.push(a.file)
      continue
    }
    jobs.push({ key: `${PREFIX}/audio/${a.file}`, localPath, bytes: statSync(localPath).size })
  }

  const totalBytes = jobs.reduce((s, j) => s + j.bytes, 0)
  console.log(`\n☁️  OSS 音标素材上传 ${APPLY ? "(APPLY)" : "(DRY 预览)"}`)
  const handoutCount = videos.filter((v) => v.handout).length
  console.log(
    `  清单 ${videos.length} 个音标 → ${jobs.length} 个对象（视频 + 封面${handoutCount ? ` + ${handoutCount} 份讲义` : ""}${audios.length ? ` + ${audios.length} 条单音` : ""}）`,
  )
  console.log(`  预计上传 ${(totalBytes / 1048576).toFixed(1)} MB → 桶 ${BUCKET} 前缀 ${PREFIX}/`)
  if (missingLocal.length) {
    console.log(`  ⚠ 本地缺 ${missingLocal.length} 个文件（清单与磁盘不一致，先重跑 ingest）：`)
    for (const m of missingLocal.slice(0, 5)) console.log(`      ${m}`)
  }

  if (!APPLY) {
    for (const j of jobs.slice(0, 3)) console.log(`    ${j.key}  (${Math.round(j.bytes / 1024)}KB)`)
    console.log(`\n📋 预览完成，未上传。加 --apply 执行。`)
    console.log(`   上传后地址形如 ${HOST}/${PREFIX}/<文件名>`)
    return
  }

  if (!akId || !akSecret) {
    console.error("✗ 缺少 ALIYUN_ACCESS_KEY_ID / ALIYUN_ACCESS_KEY_SECRET（写在 .env.local 或导出到环境变量）")
    process.exit(1)
  }

  let uploaded = 0
  let skipped = 0
  let failed = 0
  const queue = [...jobs]
  async function worker() {
    for (;;) {
      const job = queue.shift()
      if (!job) return
      const contentType = CONTENT_TYPES[extname(job.key).toLowerCase()] ?? "application/octet-stream"
      for (let attempt = 1; attempt <= 3; attempt++) {
        try {
          const size = await head(job.key)
          if (size === job.bytes) {
            skipped++
            break
          }
          await put(job.key, readFileSync(job.localPath), contentType)
          uploaded++
          break
        } catch (e) {
          if (attempt === 3) {
            failed++
            console.log(`  ✗ ${job.key}: ${(e as Error).message.slice(0, 120)}`)
          } else {
            await new Promise((r) => setTimeout(r, 500 * attempt))
          }
        }
      }
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()))

  console.log(`\n✅ 完成：新上传 ${uploaded}，已存在跳过 ${skipped}，失败 ${failed}`)
  if (failed > 0) {
    console.log("有失败项，脚本可重跑（已传的会跳过）。")
    process.exit(1)
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e)
  process.exit(1)
})
