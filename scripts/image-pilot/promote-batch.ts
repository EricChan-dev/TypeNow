#!/usr/bin/env tsx
/**
 * 把 run-batch.ts 生成在 OSS `sentences-v3/` 的图「转正」到运行时能命中的
 * `sentences-v2/` 前缀，并把 stem 合并进 public/sentence-image-manifest.json。
 *
 * 为什么复制而不是改运行时前缀：运行时 `SENTENCE_IMAGE_BASE` 固定指向
 * sentences-v2（lib/sentence-images.ts），可用性由 /api/sentence-images 读的
 * manifest 决定。服务端 COPY（x-oss-copy-source）不下载不上传，秒级完成；
 * 改代码要部署，改 manifest 只要拷文件——所以选「复制 + 换 manifest」。
 *
 * manifest 同步到生产（API 有 5 分钟磁盘缓存，无需重启）：
 *   cat public/sentence-image-manifest.json | \
 *   ssh root@121.41.207.136 'cat > /tmp/m.json && chown admin:admin /tmp/m.json && \
 *   chmod 644 /tmp/m.json && mv /tmp/m.json /home/admin/TypeNow/public/sentence-image-manifest.json'
 *
 * 用法：npx tsx scripts/image-pilot/promote-batch.ts [--apply]
 *   默认 dry-run 只统计；--apply 才执行复制与合并。
 */
import { createHmac } from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import { config as loadEnv } from "dotenv"

const ROOT = path.join(__dirname, "..", "..")
loadEnv({ path: path.join(ROOT, ".env.local") })

const APPLY = process.argv.includes("--apply")
const WORDS = process.argv.includes("--words")
const SRC_PREFIX = WORDS ? "words-v3" : "sentences-v3"
const DST_PREFIX = WORDS ? "words-v2" : "sentences-v2"
const BUCKET = process.env.OSS_BUCKET || "typenow-covers"
const OSS_HOST = `${BUCKET}.oss-cn-hangzhou.aliyuncs.com`
const RESULTS = path.join(ROOT, "out", WORDS ? "batch-words" : "batch", "results.jsonl")
const MANIFEST = path.join(
  ROOT,
  "public",
  WORDS ? "word-image-manifest.json" : "sentence-image-manifest.json",
)
const CONC = 8

const akId = (process.env.ALIYUN_ACCESS_KEY_ID ?? "").trim()
const akSecret = (process.env.ALIYUN_ACCESS_KEY_SECRET ?? "").trim()
if (!akId || !akSecret) throw new Error("缺少 ALIYUN_ACCESS_KEY_ID / ALIYUN_ACCESS_KEY_SECRET")

function ossAuth(verb: string, key: string, date: Date, extraHeaders: Record<string, string> = {}): string {
  // CanonicalizedOSSHeaders：x-oss-* 按字典序拼进签名
  const canon = Object.keys(extraHeaders)
    .filter((h) => h.toLowerCase().startsWith("x-oss-"))
    .sort()
    .map((h) => `${h.toLowerCase()}:${extraHeaders[h].trim()}\n`)
    .join("")
  const sts = `${verb}\n\n\n${date.toUTCString()}\n${canon}/${BUCKET}/${key}`
  return `OSS ${akId}:${createHmac("sha1", akSecret).update(sts).digest("base64")}`
}

async function copyOne(srcKey: string, dstKey: string): Promise<void> {
  for (let attempt = 0; attempt <= 2; attempt += 1) {
    const date = new Date()
    const src = `/${BUCKET}/${srcKey}`
    const res = await fetch(`https://${OSS_HOST}/${dstKey}`, {
      method: "PUT",
      headers: {
        Date: date.toUTCString(),
        Authorization: ossAuth("PUT", dstKey, date, { "x-oss-copy-source": src }),
        "x-oss-copy-source": src,
      },
    })
    if (res.ok) return
    const text = await res.text()
    if (res.status === 404) throw new Error(`源不存在 ${srcKey}`)
    if (res.status < 500 && res.status !== 429) throw new Error(`COPY ${res.status} ${text.slice(0, 120)}`)
    await new Promise((r) => setTimeout(r, 800 * (attempt + 1)))
  }
  throw new Error(`COPY 重试耗尽 ${srcKey}`)
}

async function main() {
  // 1) 待转正的 stem：results.jsonl 里 ok、且 key 前缀是 sentences-v3 的。
  //    allStems 收全部 ok stem（含直接落在 sentences-v2 的），manifest 要一并收录。
  const pending: string[] = []
  const allStems = new Set<string>()
  const seen = new Set<string>()
  for (const line of fs.readFileSync(RESULTS, "utf8").split("\n")) {
    if (!line.trim()) continue
    let r: { ok?: boolean; stem?: string; key?: string }
    try { r = JSON.parse(line) } catch { continue }
    if (!r.ok || !r.stem || !r.key) continue
    if (seen.has(r.stem)) continue
    seen.add(r.stem)
    allStems.add(r.stem)
    if (r.key.startsWith(`${SRC_PREFIX}/`)) pending.push(r.stem)
  }

  // 2) manifest 现有名单（词图 manifest 首次不存在则从零建）
  let manifest: { generatedAt: string; source: string; count: number; names: string[] }
  try {
    manifest = JSON.parse(fs.readFileSync(MANIFEST, "utf8"))
  } catch {
    manifest = { generatedAt: "", source: SRC_PREFIX, count: 0, names: [] }
  }
  const names = new Set(manifest.names)
  const fresh = pending.filter((s) => !names.has(`${s}.webp`))
  console.log(`待转正 ${pending.length}（v3 已复制过的不重复算）→ 新增进 manifest ${fresh.length}；manifest 现有 ${names.size}`)

  if (!APPLY) {
    console.log("dry-run 结束；加 --apply 执行。")
    return
  }

  // 3) OSS 服务端复制 v3 → v2
  let done = 0
  let failed = 0
  let cursor = 0
  const worker = async () => {
    for (;;) {
      const i = cursor++
      if (i >= pending.length) return
      const stem = pending[i]
      try {
        await copyOne(`${SRC_PREFIX}/${stem}.webp`, `${DST_PREFIX}/${stem}.webp`)
        done += 1
      } catch (e) {
        failed += 1
        console.error(`❌ ${stem}: ${String(e).slice(0, 120)}`)
      }
      if ((done + failed) % 200 === 0) console.log(`  复制进度 ${done + failed}/${pending.length}`)
    }
  }
  await Promise.all(Array.from({ length: CONC }, worker))
  console.log(`复制完成：成功 ${done}，失败 ${failed}`)
  if (failed > 0) process.exitCode = 2

  // 4) 合并 manifest：全部 ok stem（v3 已复制的 + 直接落在 v2 的）
  for (const stem of allStems) {
    names.add(`${stem}.webp`)
  }
  const next = {
    generatedAt: new Date().toISOString(),
    source: manifest.source,
    count: names.size,
    names: [...names].sort(),
  }
  fs.writeFileSync(MANIFEST, JSON.stringify(next, null, 2) + "\n")
  console.log(`manifest 已合并：${manifest.count} → ${next.count}`)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
