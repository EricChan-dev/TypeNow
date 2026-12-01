#!/usr/bin/env tsx
/**
 * 一次性审计脚本（不进产品代码）：统计练习页配图的真实覆盖面，
 * 以及「缺句图 → 词图兜底」这条路上，每张图会被多少句子看到。
 *
 * 输出：
 *   1. 句子总数 / 唯一英文数 / 有句图数（= 不需要兜底）
 *   2. 缺句图句子里：整句阶段挑不出词（不显示）、挑出词图（显示词图）各多少
 *   3. 词图按「被看到的句子数」排序的 Top 60 —— 审核优先从这个清单开始
 */
import fs from "node:fs"
import path from "node:path"
import { config as loadEnv } from "dotenv"
import { createRequire } from "node:module"

const ROOT = path.join(import.meta.dirname, "..")
loadEnv({ path: path.join(ROOT, ".env.local") })

const req = createRequire(path.join(ROOT, "package.json"))
const mysql = req("mysql2/promise") as typeof import("mysql2/promise")
const { resolvePracticeImage } = await import("../src/lib/practice-image.ts")
const { sentenceImageStem } = await import("../src/lib/sentence-images.ts")

const manifest = JSON.parse(
  fs.readFileSync(path.join(ROOT, "public/sentence-image-manifest.json"), "utf8"),
) as { names: string[] }
const available = new Set(manifest.names)

const url = process.env.DATABASE_URL
if (!url) throw new Error("缺少 DATABASE_URL（.env.local 里的隧道地址）")

const conn = await mysql.createConnection(url)

let total = 0
let withSentenceImage = 0
let noPick = 0
let picked = 0
const uniqueEnglish = new Set<string>()
const wordHits = new Map<string, number>()

const PAGE = 5000
let offset = 0
for (;;) {
  const [rows] = await conn.query(
    "SELECT english, words FROM sentences ORDER BY id LIMIT ? OFFSET ?",
    [PAGE, offset],
  )
  const batch = rows as Array<{ english: string; words: string | null }>
  if (batch.length === 0) break

  for (const row of batch) {
    total += 1
    uniqueEnglish.add(row.english)
    if (sentenceImageStem(row.english) && available.has(`${sentenceImageStem(row.english)}.webp`)) {
      withSentenceImage += 1
      continue
    }
    let words: Array<{ english: string; pos: string }> | null = null
    try {
      words = row.words ? JSON.parse(row.words) : null
    } catch {
      words = null
    }
    const image = resolvePracticeImage(row.english, null, available, words)
    if (!image) {
      noPick += 1
      continue
    }
    picked += 1
    const name = image.url.split("/").pop() ?? image.url
    wordHits.set(name, (wordHits.get(name) ?? 0) + 1)
  }
  offset += PAGE
  if (batch.length < PAGE) break
  if (offset % 50000 === 0) console.error(`… 已处理 ${offset}`)
}

await conn.end()

const top = [...wordHits.entries()].sort((a, b) => b[1] - a[1]).slice(0, 60)
const result = {
  total,
  uniqueEnglish: uniqueEnglish.size,
  withSentenceImage,
  coveragePct: Number(((withSentenceImage / total) * 100).toFixed(2)),
  needFallback: total - withSentenceImage,
  picked,
  noPick,
  distinctImageWords: wordHits.size,
  top: top.map(([name, count]) => ({ name, count })),
}

fs.writeFileSync("/tmp/image-audit.json", JSON.stringify(result, null, 2))
console.log(JSON.stringify({ ...result, top: top.slice(0, 25) }, null, 2))
