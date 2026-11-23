/**
 * 用「库内已解析句子的 words[]」给新导入的教材课补逐词音标/词性/中文。
 *
 * 为什么这么做：新课程只导入了 english + chinese，`words` 是空的，练习页点词没有音标。
 * 全库已有 25 万+ 句子带完整 `words[]`（AI 逐句解析过），词表重合度很高，直接
 * 从这里取比重新调 LLM 便宜得多，也不引入新的错。
 *
 * 规矩：
 * - 只认**带音标**的词条，否则宁可空着也不填半套数据。
 * - 一词多义不猜：取语料里出现次数最多的那一条（同一拼写在不同句子里词性可能不同，
 *   这里只做「最常见的那个」，词性由练习页上下文另行判断）。
 * - `--apply` 才写库，默认 dry-run 打印覆盖率。
 *
 * 用法：
 *   tsx scripts/fill-words-from-corpus.mts --course=<id> [--apply]
 */
import { createHash } from "node:crypto"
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
const COURSE_ID = args.get("course") ?? ""
const APPLY = args.has("apply")
if (!COURSE_ID) {
  console.error("缺少 --course=<id>")
  process.exit(1)
}

interface WordEntry {
  english: string
  phonetic?: { uk?: string; us?: string }
  pos?: string
  chinese?: string
}

const db = await mysql.createConnection(process.env.DATABASE_URL!)
// 撇号在语料里有 ' 和 ’ 两种，词表键必须统一，否则 it's / don't 这类全部落空
const stripApos = (s: string) => s.replace(/[’‘`]/g, "'")
const tokenize = (s: string): string[] =>
  (stripApos(s.toLowerCase()).match(/[a-z]+(?:'[a-z]+)?/g) ?? []).filter((w) => w.length > 1)

// 1) 建词表：流式扫描存量句子的 words[]，只收带音标的，按出现次数取最常见
const CACHE = "/tmp/word-phonetic-index.json"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
let index = new Map<string, { entry: WordEntry; count: number }>()
if (existsSync(CACHE) && JSON.parse(readFileSync(CACHE, "utf8")).length > 20000) {
  const raw = JSON.parse(readFileSync(CACHE, "utf8")) as [string, { entry: WordEntry; count: number }][]
  index = new Map(raw)
  console.log(`复用词表缓存 ${index.size} 词`)
}
const NEED_SCAN = index.size === 0
console.log(NEED_SCAN ? "扫描存量语料建立词表…" : "跳过扫描")
// 长扫描会把连接打断（实测 20 万行后 PROTOCOL_CONNECTION_LOST），每页新开连接 + 重试
let scanConn: mysql.Connection | null = null
async function fetchPage(afterId: string): Promise<mysql.RowDataPacket[]> {
  for (let attempt = 1; ; attempt++) {
    try {
      if (!scanConn) {
        scanConn = await mysql.createConnection({ uri: process.env.DATABASE_URL!, enableKeepAlive: true })
      }
      const [rows] = await scanConn.query<mysql.RowDataPacket[]>(
        `SELECT id, words FROM sentences
          WHERE words IS NOT NULL AND JSON_LENGTH(words) > 0 AND id > ?
          ORDER BY id LIMIT 5000`,
        [afterId],
      )
      return rows
    } catch (err) {
      await scanConn?.end().catch(() => {})
      scanConn = null
      if (attempt >= 6) throw err
      await new Promise((r) => setTimeout(r, 600 * attempt))
    }
  }
}

let lastId = ""
let scanned = 0
while (NEED_SCAN) {
  const rows = await fetchPage(lastId)
  if (!rows.length) break
  for (const r of rows) {
    lastId = r.id as string
    scanned++
    let list: WordEntry[]
    try {
      list = typeof r.words === "string" ? JSON.parse(r.words) : (r.words as WordEntry[])
    } catch {
      continue
    }
    if (!Array.isArray(list)) continue
    for (const w of list) {
      const key = stripApos(String(w.english ?? "").trim().toLowerCase())
      if (!key) continue
      const hasPhon = Boolean(w.phonetic?.uk || w.phonetic?.us)
      if (!hasPhon) continue
      const cur = index.get(key)
      if (cur) cur.count++
      else index.set(key, { entry: { ...w, english: key }, count: 1 })
    }
  }
  if (scanned % 40000 === 0) process.stdout.write(`\r  ${scanned} 句`)
}
if (!existsSync(CACHE)) {
  writeFileSync(CACHE, JSON.stringify([...index]))
  console.log(`\r  扫描 ${scanned} 句，词表 ${index.size} 词（已缓存）`)
}

// 2) 目标课程
const [course] = await db.query<mysql.RowDataPacket[]>(`SELECT title FROM courses WHERE id = ?`, [COURSE_ID])
if (!course.length) {
  console.error("课程不存在")
  process.exit(1)
}
const [targets] = await db.query<mysql.RowDataPacket[]>(
  `SELECT s.id, s.english FROM sentences s JOIN lessons l ON l.id = s.lesson_id
    WHERE l.course_id = ? ORDER BY l.sort_order, s.sort_order`,
  [COURSE_ID],
)

let filled = 0
const pending: [string, string][] = []
let totalWords = 0
let hitWords = 0
const missing = new Map<string, number>()

for (const s of targets) {
  const tokens = tokenize(s.english as string)
  const words: WordEntry[] = []
  for (const t of tokens) {
    totalWords++
    const hit = index.get(t)
    if (!hit) {
      missing.set(t, (missing.get(t) ?? 0) + 1)
      words.push({ english: t })
      continue
    }
    hitWords++
    words.push({
      english: t,
      phonetic: hit.entry.phonetic,
      pos: hit.entry.pos,
      chinese: hit.entry.chinese,
    })
  }
  if (words.length) {
    filled++
    if (APPLY) pending.push([JSON.stringify(words), s.id])
  }
}

if (APPLY && pending.length) {
  console.log(`写入 ${pending.length} 条（跳过已有 words 的句子）…`)
  for (let i = 0; i < pending.length; i += 100) {
    const chunk = pending.slice(i, i + 100)
    for (let attempt = 1; ; attempt++) {
      const conn = await mysql.createConnection({ uri: process.env.DATABASE_URL!, enableKeepAlive: true })
      try {
        for (const [w, sid] of chunk) {
          await conn.query("UPDATE sentences SET words = ? WHERE id = ? AND (words IS NULL OR JSON_LENGTH(words) = 0)", [w, sid])
        }
        break
      } catch (err) {
        if (attempt >= 4) throw err
        await new Promise((r) => setTimeout(r, 500 * attempt))
      } finally {
        await conn.end().catch(() => {})
      }
    }
  }
}

const pct = totalWords ? ((hitWords / totalWords) * 100).toFixed(1) : "0"
console.log(`\n课程「${course[0].title}」`)
console.log(`句子 ${filled} / ${targets.length}　词次 ${totalWords}　有音标 ${hitWords}（${pct}%）`)
console.log(`缺词 ${missing.size} 个，Top 15：`)
for (const [w, n] of [...missing].sort((a, b) => b[1] - a[1]).slice(0, 15)) console.log(`  ${w} ×${n}`)
console.log(APPLY ? "\n✓ 已写入" : "\n[dry-run] 加 --apply 写库")

await db.end()
