/**
 * 给一批课程回填逐词音标（words JSON），复用 /tmp/word-phonetic-index.json。
 *
 * 为什么单独写：逐课 spawn `fill-words-from-corpus.mts` 每次都要启动 + 建连，
 * 289 门课要跑两小时；这里一次加载索引、按 id 分页批量 UPDATE，快一个数量级。
 *
 * 用法：tsx scripts/fill-words-batch.mts [--title-like=%2026版课本同步%] [--limit=100]
 */
import { existsSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { config } from "dotenv"
import mysql from "mysql2/promise"

const __dirname = dirname(fileURLToPath(import.meta.url))
config({ path: join(__dirname, "..", ".env.local") })

const args = new Map(
  process.argv.slice(2).map((a) => {
    const [k, ...rest] = a.replace(/^--/, "").split("=")
    return [k, rest.join("=") || "true"]
  }),
)
const TITLE_LIKE = args.get("title-like") ?? "%2026版课本同步%"
const LIMIT = Number(args.get("limit") ?? 0)

interface Entry {
  phonetic?: string
  pos?: string
  chinese?: string
}
const INDEX = new Map<string, Entry>()
const idxPath = "/tmp/word-phonetic-index.json"
if (existsSync(idxPath)) {
  const raw = JSON.parse(readFileSync(idxPath, "utf8")) as Record<string, Entry>
  for (const [w, e] of Object.entries(raw)) INDEX.set(w.toLowerCase(), e)
}
console.log("音标索引", INDEX.size, "词")
if (INDEX.size < 20000) {
  console.error("索引太小，先跑 scripts/fill-words-from-corpus.mts 建索引")
  process.exit(1)
}

const norm = (w: string) => w.replace(/[’‘]/g, "'").replace(/^[^a-z']+|[^a-z']+$/gi, "").toLowerCase()

function wordsOf(sentence: string) {
  const tokens = sentence.match(/[A-Za-z][A-Za-z'’-]*/g) ?? []
  return tokens.map((raw) => {
    const key = norm(raw)
    const hit = INDEX.get(key) ?? INDEX.get(key.replace(/'s$/, ""))
    return hit?.phonetic ? { english: raw, phonetic: hit.phonetic, pos: hit.pos ?? "", chinese: hit.chinese ?? "" } : { english: raw }
  })
}

const pool = mysql.createPool({ uri: process.env.DATABASE_URL!, connectionLimit: 8, enableKeepAlive: true })
let done = 0
const t0 = Date.now()
let lastId = ""

for (;;) {
  const [rows] = await pool.query<mysql.RowDataPacket[]>(
    `SELECT s.id, s.english FROM sentences s
       JOIN lessons l ON l.id = s.lesson_id
       JOIN courses c ON c.id = l.course_id
      WHERE c.title LIKE ? AND s.words IS NULL AND s.id > ?
      ORDER BY s.id LIMIT 2000`,
    [TITLE_LIKE, lastId],
  )
  if (!rows.length) break
  lastId = rows[rows.length - 1].id as string
  const payload = rows.map((r) => ({ id: r.id as string, json: JSON.stringify(wordsOf(r.english as string)) }))
  await Promise.all(
    payload.map((p) => pool.query(`UPDATE sentences SET words=? WHERE id=?`, [p.json, p.id])),
  )
  done += payload.length
  if (done % 20000 === 0) {
    const rate = Math.round(done / ((Date.now() - t0) / 1000))
    console.log(`已回填 ${done} 句（${rate}/s）`)
  }
  if (LIMIT && done >= LIMIT) break
}
console.log(`完成 ${done} 句，用时 ${Math.round((Date.now() - t0) / 1000)}s`)
await pool.end()
