#!/usr/bin/env tsx
/**
 * 把本地课程封面迁到 OSS，并把 `courses.cover_url` 重写成 OSS URL。
 *
 * Run: npx tsx scripts/upload-covers-oss.ts            # dry-run：只算哈希、列计划
 *      npx tsx scripts/upload-covers-oss.ts --apply    # 上传 + 事务写库（旧值先备份）
 *
 * ── 为什么文件名带内容哈希（URL 版本化）──────────────────────────────────────
 *
 * 课程封面文件名一直是「课程 id」，重新生成封面时**原地覆盖同名文件**。所以本地托管
 * 只能给 1 天缓存（next.config.ts 里写死了这条），否则换了图用户一年看不到。
 *
 * 迁到 OSS 时把对象名改成 `courses/<课程id>.<内容sha256前8位>.webp`：
 * 内容变 ⇒ 名字变 ⇒ URL 变，于是可以放心 `immutable` 一年，且**不需要 CDN 刷新**。
 * 这就是「URL 版本化」，选择在迁移这一批做，因为反正要重写全部 cover_url。
 *
 * ── 幂等 ────────────────────────────────────────────────────────────────────
 *
 * 上传前先 HEAD：对象已存在且字节数一致就跳过（不重复消耗流量），
 * 所以脚本可以反复跑、中断了再跑。
 *
 * ── 域名可换 ────────────────────────────────────────────────────────────────
 *
 * 对外域名取自 `OSS_COVER_BASE`，缺省 `https://cdn.miaoxueshe.cn`（CDN 回源到 OSS 桶）。
 * 回滚到 OSS 默认域名只需 `OSS_COVER_BASE=https://<bucket>.oss-cn-hangzhou.aliyuncs.com`
 * 再跑一次（或一条 UPDATE 换前缀）—— 文件名已版本化，换域名不影响缓存正确性。
 */

import { config } from "dotenv"
import { createHash, createHmac } from "crypto"
import { readFileSync, existsSync, mkdirSync, writeFileSync } from "fs"
import { join, dirname, extname } from "path"
import { fileURLToPath } from "url"
import mysql from "mysql2/promise"

const __dirname = dirname(fileURLToPath(import.meta.url))
config({ path: join(__dirname, "..", ".env.local") })

const APPLY = process.argv.includes("--apply")
const ROOT = join(__dirname, "..")
const BUCKET = process.env.OSS_BUCKET || "typenow-covers"
// 缺省必须跟站内 NEXT_PUBLIC_CDN_BASE 一致（现在是 cdn.miaoxueshe.cn）。
// 之前这里写的是 cdn.typenow.cn，而 .env.local 又没有设 OSS_COVER_BASE，
// 结果是每跑一次就把新封面写成旧域名 —— 线上已经积了 196 张旧域名的图。
const HOST = process.env.OSS_COVER_BASE || "https://cdn.miaoxueshe.cn"
const OSS_ENDPOINT = `${BUCKET}.oss-cn-hangzhou.aliyuncs.com`
const CONCURRENCY = 8
const CONTENT_TYPES: Record<string, string> = {
  ".webp": "image/webp",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
}

const akId = process.env.ALIYUN_ACCESS_KEY_ID?.trim()
const akSecret = process.env.ALIYUN_ACCESS_KEY_SECRET?.trim()
if (!akId || !akSecret) throw new Error("缺少 ALIYUN_ACCESS_KEY_ID / ALIYUN_ACCESS_KEY_SECRET")

/** OSS v1 签名（GET/PUT/HEAD 都够用；带 x-oss-* 时必须一起参与签名）。 */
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

interface Row {
  id: string
  title: string
  coverUrl: string
}
interface Plan {
  row: Row
  key: string
  url: string
  bytes: number
  action: "skip" | "upload" | "missing"
}

async function main() {
  const url = new URL(process.env.DATABASE_URL!)
  const conn = await mysql.createConnection({
    host: url.hostname,
    port: Number(url.port || 3306),
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: url.pathname.replace(/^\//, ""),
  })
  const [rows] = await conn.query(
    `SELECT id, title, cover_url AS coverUrl FROM courses
      WHERE deleted_at IS NULL
        AND (cover_url LIKE '/images/%' OR cover_url LIKE '/uploads/covers/%')
      ORDER BY title`,
  )
  const list = rows as Row[]
  console.log(`\n📦 OSS 封面迁移 ${APPLY ? "(APPLY)" : "(DRY 预览)"}  待处理 ${list.length} 门\n`)

  const plans: Plan[] = []
  for (const row of list) {
    const localPath = join(ROOT, "public", row.coverUrl)
    if (!existsSync(localPath)) {
      plans.push({ row, key: "", url: "", bytes: 0, action: "missing" })
      continue
    }
    const buf = readFileSync(localPath)
    const ext = extname(localPath).toLowerCase()
    const stem = row.coverUrl.split("/").pop()!.replace(ext, "")
    const hash = createHash("sha256").update(buf).digest("hex").slice(0, 8)
    const key = `courses/${stem}.${hash}${ext}`
    plans.push({ row, key, url: `${HOST}/${key}`, bytes: buf.length, action: "upload" })
  }

  const missing = plans.filter((p) => p.action === "missing")
  const todo = plans.filter((p) => p.action === "upload")
  console.log(`  本地文件存在 ${todo.length} 门，缺文件 ${missing.length} 门`)
  console.log(`  预计上传 ${(todo.reduce((s, p) => s + p.bytes, 0) / 1048576).toFixed(1)} MB`)
  for (const p of todo.slice(0, 3)) console.log(`    ${p.key}  (${Math.round(p.bytes / 1024)}KB)`)
  if (missing.length) {
    for (const m of missing.slice(0, 5)) console.log(`    ⚠ 缺文件: ${m.row.coverUrl} | ${m.row.title.slice(0, 20)}`)
  }
  if (!APPLY) {
    console.log("\n📋 预览完成，未上传、未写库。加 --apply 执行。")
    await conn.end()
    return
  }

  // ── 上传（幂等 + 并发 + 重试）──────────────────────────────────────────────
  let uploaded = 0
  let skipped = 0
  let failed = 0
  const queue = [...todo]
  async function worker() {
    for (;;) {
      const p = queue.shift()
      if (!p) return
      const contentType = CONTENT_TYPES[extname(p.key).toLowerCase()] ?? "application/octet-stream"
      for (let attempt = 1; attempt <= 3; attempt++) {
        try {
          const size = await head(p.key)
          if (size === p.bytes) {
            skipped++
            break
          }
          const buf = readFileSync(join(ROOT, "public", p.row.coverUrl))
          await put(p.key, buf, contentType)
          uploaded++
          break
        } catch (e) {
          if (attempt === 3) {
            failed++
            console.log(`  ✗ ${p.key}: ${(e as Error).message.slice(0, 100)}`)
          } else {
            await new Promise((r) => setTimeout(r, 500 * attempt))
          }
        }
      }
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()))
  console.log(`\n☁️  上传完成：新上传 ${uploaded}，已存在跳过 ${skipped}，失败 ${failed}`)
  if (failed > 0) {
    console.log("有失败项，本次不写库（脚本可重跑，已上传的会跳过）。")
    await conn.end()
    process.exit(1)
  }

  // ── 写库（旧值先备份）──────────────────────────────────────────────────────
  mkdirSync(join(ROOT, "db-backup"), { recursive: true })
  const stamp = new Date().toISOString().replace(/[-:T]/g, "").slice(0, 15)
  const backup = join(ROOT, "db-backup", `cover-urls-before-oss-${stamp}.json`)
  writeFileSync(backup, JSON.stringify(todo.map((p) => ({ id: p.row.id, coverUrl: p.row.coverUrl })), null, 1))
  console.log(`\n💾 旧 cover_url 已备份：${backup.replace(ROOT + "/", "")}`)

  await conn.beginTransaction()
  try {
    for (const p of todo) {
      await conn.execute("UPDATE courses SET cover_url = ? WHERE id = ?", [p.url, p.row.id])
    }
    await conn.commit()
    console.log(`✅ 事务提交：${todo.length} 行 cover_url 已指向 OSS`)
  } catch (e) {
    await conn.rollback()
    await conn.end()
    throw e
  }
  await conn.end()
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e)
  process.exit(1)
})
