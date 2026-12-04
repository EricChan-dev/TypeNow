#!/usr/bin/env tsx
/**
 * 违规配图紧急下线与隔离工具（安全可逆：先 COPY 到 quarantine/ 备份，再 DELETE 线上键并刷新 CDN）。
 *
 * 用法：
 *   npx tsx scripts/quarantine-bad-images.mts --words=hair,breast --sentences=1810ef0be646.webp --apply --sync-prod
 *   npx tsx scripts/quarantine-bad-images.mts --words=hair --dry-run
 */
import { createHmac } from "node:crypto"
import { execFileSync } from "node:child_process"
import fs from "node:fs"
import path from "node:path"
import { config as loadEnv } from "dotenv"

const ROOT = path.join(import.meta.dirname, "..")
loadEnv({ path: path.join(ROOT, ".env.local") })

const APPLY = process.argv.includes("--apply")
const SYNC_PROD = process.argv.includes("--sync-prod")
const PROD_SSH = process.env.PROD_SSH || "root@121.41.207.136"
const BUCKET = process.env.OSS_BUCKET || "typenow-covers"
const OSS_ENDPOINT = `${BUCKET}.oss-cn-hangzhou.aliyuncs.com`
const AK = (process.env.ALIYUN_ACCESS_KEY_ID ?? "").trim()
const SK = (process.env.ALIYUN_ACCESS_KEY_SECRET ?? "").trim()

const arg = (name: string) => {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`))
  return hit ? hit.slice(name.length + 3) : ""
}

const words = arg("words")
  .split(",")
  .map((s) => s.trim().replace(/\.webp$/, ""))
  .filter(Boolean)

const sentences = arg("sentences")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean)
  .map((s) => (s.endsWith(".webp") ? s : `${s}.webp`))

function ossAuth(verb: string, key: string, date: Date, ossHeaders: Record<string, string> = {}): string {
  const canonHeaders = Object.keys(ossHeaders)
    .sort()
    .map((k) => `${k.toLowerCase()}:${ossHeaders[k].trim()}\n`)
    .join("")
  const sts = `${verb}\n\n\n${date.toUTCString()}\n${canonHeaders}/${BUCKET}/${key}`
  return `OSS ${AK}:${createHmac("sha1", SK).update(sts).digest("base64")}`
}

async function copyToQuarantine(srcKey: string): Promise<void> {
  const dstKey = `quarantine/${srcKey}`
  const date = new Date()
  const ossHeaders = { "x-oss-copy-source": `/${BUCKET}/${encodeURI(srcKey)}` }
  const res = await fetch(`https://${OSS_ENDPOINT}/${encodeURI(dstKey)}`, {
    method: "PUT",
    headers: {
      Date: date.toUTCString(),
      Authorization: ossAuth("PUT", dstKey, date, ossHeaders),
      ...ossHeaders,
    },
  })
  if (res.status === 404) {
    console.log(`  [skip-copy] ${srcKey} 不存在`)
    return
  }
  if (!res.ok) throw new Error(`COPY ${srcKey} → ${dstKey} 失败: ${res.status} ${(await res.text()).slice(0, 160)}`)
}

async function deleteKey(key: string): Promise<void> {
  const date = new Date()
  const res = await fetch(`https://${OSS_ENDPOINT}/${encodeURI(key)}`, {
    method: "DELETE",
    headers: {
      Date: date.toUTCString(),
      Authorization: ossAuth("DELETE", key, date),
    },
  })
  if (res.status !== 204 && res.status !== 404) {
    throw new Error(`DELETE ${key} 失败: ${res.status} ${(await res.text()).slice(0, 160)}`)
  }
}

async function main() {
  const keys = [
    ...words.map((w) => `words-v2/${w}.webp`),
    ...sentences.map((f) => `sentences-v2/${f}`),
  ]
  console.log(`待下线隔离对象共 ${keys.length} 个（词图 ${words.length}，句图 ${sentences.length}）:`)
  for (const k of keys) console.log(`  - ${k}`)

  if (!APPLY) {
    console.log("\n当前为预览模式（加 --apply 执行隔离删除与 CDN 刷新）")
    return
  }
  if (!AK || !SK) throw new Error("缺少 ALIYUN_ACCESS_KEY_ID / SECRET")

  // 1. 备份到 quarantine/ 并删除原键（words-v3/ 和 sentences-v3/ 也一并删，防 promote 复活）
  for (const k of keys) {
    await copyToQuarantine(k)
    await deleteKey(k)
    const v3Key = k.replace("-v2/", "-v3/")
    await deleteKey(v3Key)
    console.log(`  [OK] 已隔离并删除 ${k}`)
  }

  // 2. 更新本地 manifest
  if (words.length > 0) {
    const p = path.join(ROOT, "public/word-image-manifest.json")
    const m = JSON.parse(fs.readFileSync(p, "utf8")) as { generatedAt: string; source: string; count: number; names: string[] }
    const rm = new Set(words.map((w) => `${w}.webp`))
    const next = m.names.filter((n) => !rm.has(n))
    if (next.length !== m.names.length) {
      m.names = next
      m.count = next.length
      m.generatedAt = new Date().toISOString()
      fs.writeFileSync(p, JSON.stringify(m, null, 2) + "\n")
      console.log(`已更新 public/word-image-manifest.json（剩余 ${m.count}）`)
    }
  }
  if (sentences.length > 0) {
    const p = path.join(ROOT, "public/sentence-image-manifest.json")
    const m = JSON.parse(fs.readFileSync(p, "utf8")) as { generatedAt: string; source: string; count: number; names: string[] }
    const rm = new Set(sentences)
    const next = m.names.filter((n) => !rm.has(n))
    if (next.length !== m.names.length) {
      m.names = next
      m.count = next.length
      m.generatedAt = new Date().toISOString()
      fs.writeFileSync(p, JSON.stringify(m, null, 2) + "\n")
      console.log(`已更新 public/sentence-image-manifest.json（剩余 ${m.count}）`)
    }
  }

  // 3. 刷新 CDN 单文件缓存
  const urls = keys.map((k) => `https://cdn.typenow.cn/${k}`)
  if (urls.length > 0) {
    console.log(`\n刷新 CDN 单文件缓存（${urls.length} 条）...`)
    execFileSync("npx", ["tsx", "scripts/cdn-purge.mts", "File", ...urls], { cwd: ROOT, stdio: "inherit" })
  }

  // 4. 同步 sentence-image-manifest.json 到生产
  if (SYNC_PROD && sentences.length > 0) {
    console.log("\n同步 public/sentence-image-manifest.json 到生产服务器...")
    execFileSync(
      "scp",
      ["-q", path.join(ROOT, "public/sentence-image-manifest.json"), `${PROD_SSH}:/tmp/sentence-image-manifest.json`],
      { cwd: ROOT, stdio: "inherit" },
    )
    execFileSync(
      "ssh",
      [
        PROD_SSH,
        "chown admin:admin /tmp/sentence-image-manifest.json && chmod 644 /tmp/sentence-image-manifest.json && mv /tmp/sentence-image-manifest.json /home/admin/TypeNow/public/sentence-image-manifest.json",
      ],
      { cwd: ROOT, stdio: "inherit" },
    )
    console.log("✅ 生产句图清单已同步。")
  }

  console.log("\n✅ 紧急下线完成。")
}

main().catch((e) => {
  console.error("❌ 失败:", e.message || e)
  process.exit(1)
})
