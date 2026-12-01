#!/usr/bin/env tsx
/** 把旧池图备份到 sentences-v2-old-20261130/ 前缀（服务端 COPY，幂等可重跑）。
 *  用法：npx tsx scripts/image-pilot/backup-old-v2.ts --apply  （默认 dry-run） */
import { createHmac } from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import { config as loadEnv } from "dotenv"

const ROOT = path.join(__dirname, "..", "..")
loadEnv({ path: path.join(ROOT, ".env.local") })
const APPLY = process.argv.includes("--apply")
const BUCKET = process.env.OSS_BUCKET || "typenow-covers"
const HOST = `${BUCKET}.oss-cn-hangzhou.aliyuncs.com`
const DST = "sentences-v2-old-20261130"
const akId = (process.env.ALIYUN_ACCESS_KEY_ID ?? "").trim()
const akSecret = (process.env.ALIYUN_ACCESS_KEY_SECRET ?? "").trim()

function auth(verb: string, key: string, date: Date, src: string): string {
  const sts = `${verb}\n\n\n${date.toUTCString()}\nx-oss-copy-source:${src}\n/${BUCKET}/${key}`
  return `OSS ${akId}:${createHmac("sha1", akSecret).update(sts).digest("base64")}`
}

async function copy(srcKey: string, dstKey: string): Promise<void> {
  for (let a = 0; a <= 2; a += 1) {
    const d = new Date()
    const src = `/${BUCKET}/${srcKey}`
    const res = await fetch(`https://${HOST}/${dstKey}`, {
      method: "PUT",
      headers: { Date: d.toUTCString(), Authorization: auth("PUT", dstKey, d, src), "x-oss-copy-source": src },
    })
    if (res.ok) return
    if (res.status < 500 && res.status !== 429) throw new Error(`${res.status}`)
    await new Promise((r) => setTimeout(r, 800 * (a + 1)))
  }
  throw new Error("retry exhausted")
}

async function main() {
  const q: string[] = JSON.parse(fs.readFileSync("/tmp/queue-replace.json", "utf8"))
  function fnv(s: string, seed: number): number {
    let h = seed >>> 0
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i)
      h = Math.imul(h, 16777619) >>> 0
    }
    return h >>> 0
  }
  const norm = (s: string) =>
    String(s ?? "")
      .replace(/[\u2018\u2019]/g, "'")
      .replace(/[\u201C\u201D]/g, '"')
      .toLowerCase()
      .replace(/[^a-z0-9' ]+/g, " ")
      .replace(/\s+/g, " ")
      .trim()
  const stems = q.map((s) => {
    const k = norm(s)
    const a = fnv(k, 2166136261)
    const b = fnv(k, (2166136261 ^ 0x9e3779b9) >>> 0)
    return (a.toString(16).padStart(8, "0") + b.toString(16).padStart(8, "0")).slice(0, 12)
  })
  console.log(`备份 ${stems.length} 张 → ${DST}/`)
  if (!APPLY) return
  let ok = 0
  let fail = 0
  let cur = 0
  const w = async () => {
    for (;;) {
      const i = cur++
      if (i >= stems.length) return
      try {
        await copy(`sentences-v2/${stems[i]}.webp`, `${DST}/${stems[i]}.webp`)
        ok += 1
      } catch {
        fail += 1
      }
      if ((ok + fail) % 500 === 0) console.log(`  ${ok + fail}/${stems.length}`)
    }
  }
  await Promise.all(Array.from({ length: 8 }, w))
  console.log(`备份完成 成功 ${ok} 失败 ${fail}`)
  if (fail) process.exitCode = 2
}
main().catch((e) => {
  console.error(e)
  process.exit(1)
})
