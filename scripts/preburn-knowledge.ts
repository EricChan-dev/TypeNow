/**
 * 存量句子讲解回填（一次性，2026-10-19）
 *
 * 背景：讲解（sentence_knowledge）过去只有两条生产路径 —— 用户首访解析
 * /api/knowledge/analyze 和管理端逐句 analyze，都是"用到才生成"。建课链路
 * 已挂上预烧（src/lib/knowledge-preburn.ts），但存量句子没有讲解，首访要现等
 * LLM。这个脚本把存量一次性补齐。
 *
 * ⚠️ 用法（**必须在服务器上跑**，见下）：
 *   npm run preburn:knowledge                       # 干跑：只统计缺多少句、估成本
 *   npm run preburn:knowledge:apply -- --limit=5    # 先小批冒烟
 *   npm run preburn:knowledge:apply                 # 全量
 *   可选 env：PREBURN_CONCURRENCY=4（默认 4）
 *
 * ⚠️ 为什么必须在服务器上跑：生产 MySQL（typenow.cn:3306）不对开发机开放，
 * 本机直连 connect ETIMEDOUT（2026-10-19 实测）。
 *
 * 幂等：以 sha256(english.trim()) 为键（与 /api/knowledge/analyze 完全同口径）。
 * 哈希在 Node 侧算 —— SQL 的 SHA2/TRIM 语义与 Node 不一致（TRIM 只去空格、
 * 不去全角空格/零宽字符），不能用 SQL 算键。已存在讲解的句子自动跳过，
 * 可随时 Ctrl-C，重跑即续传。
 */
import { config } from "dotenv"
import { join, dirname } from "path"
import { fileURLToPath } from "url"
import { createHash } from "crypto"
import mysql from "mysql2/promise"
import { chat, isProviderDown, activeProvider } from "./llm-provider"
import { SENTENCE_ANALYSIS_SYSTEM_PROMPT, extractJson } from "../src/lib/llm"

const __dirname = dirname(fileURLToPath(import.meta.url))
config({ path: join(__dirname, "..", ".env.local") })

const APPLY = process.argv.includes("--apply")

// --limit 只控成本不控正确性，解析失败必须报错退出，绝不能 fail-open 成全量烧钱
function parseLimit(argv: string[]): number {
  const eq = argv.find((a) => a.startsWith("--limit="))
  if (eq) {
    const n = Number(eq.split("=")[1])
    if (!Number.isFinite(n) || n < 1) throw new Error(`--limit 非法：${eq}（示例 --limit=5 或 --limit 5）`)
    return n
  }
  const i = argv.indexOf("--limit")
  if (i !== -1) {
    const n = Number(argv[i + 1])
    if (!Number.isFinite(n) || n < 1) throw new Error(`--limit 需要一个正整数参数（示例 --limit 5 或 --limit=5）`)
    return n
  }
  return Infinity // 未指定 = 不限量（干跑默认；真跑前先按设计文档的冒烟命令 --limit 5 试）
}
const LIMIT = parseLimit(process.argv)
const CONCURRENCY = Math.max(1, Math.trunc(Number(process.env.PREBURN_CONCURRENCY ?? 4) || 4)) // 非法值（乱码/0/负数）回落默认、最小 1：防静默零工作退出
const COST_PER_SENTENCE = 0.02 // 元/句量级：~2K token in + ~1K out（DeepSeek flash 价，2026-10 估）

const hash = (english: string) => createHash("sha256").update(english.trim()).digest("hex")

interface Pending {
  english: string
  sentenceHash: string
}

async function main() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL not configured (.env.local)")
  const pool = mysql.createPool(process.env.DATABASE_URL)

  // id 游标分批扫全表，Node 侧算哈希后批量查 sentence_knowledge 过滤已有
  const pending: Pending[] = []
  const seenHashes = new Set<string>() // 全表跨批次去重：同一句在课间重复很常见，只入队一次
  let scanned = 0
  let cached = 0
  let lastId = ""
  const SCAN_BATCH = 500

  console.log(`[preburn] 扫描存量句子（APPLY=${APPLY}，limit=${Number.isFinite(LIMIT) ? LIMIT : "∞"}，并发=${CONCURRENCY}）…`)
  for (;;) {
    const [rows] = await pool.query<mysql.RowDataPacket[]>(
      "SELECT id, english FROM sentences WHERE deleted_at IS NULL AND id > ? ORDER BY id LIMIT ?",
      [lastId, SCAN_BATCH]
    )
    if (!rows.length) break
    lastId = String(rows[rows.length - 1].id)

    const batch = new Map<string, string>() // hash -> english（trim 后原文，LLM user message 与 app 路径同口径）
    for (const r of rows) {
      scanned++
      const english = String(r.english).trim()
      // 纯空白句烧了也白烧：analyze 路由对空句直接拒绝，这行缓存永远命中不了
      if (!english) continue
      const h = hash(english)
      if (seenHashes.has(h)) continue
      seenHashes.add(h)
      batch.set(h, english)
    }
    // 整批全是空白句或跨批重复时 batch 可能为空：IN () 是 SQL 语法错误，且重跑会永远卡在同一扫描位置
    if (batch.size === 0) continue
    const [known] = await pool.query<mysql.RowDataPacket[]>(
      `SELECT sentence_hash FROM sentence_knowledge WHERE sentence_hash IN (${[...batch.keys()].map(() => "?").join(",")})`,
      [...batch.keys()]
    )
    const have = new Set(known.map((r) => String(r.sentence_hash)))
    for (const [h, english] of batch) {
      if (have.has(h)) cached++
      else pending.push({ english, sentenceHash: h })
    }
    if (pending.length >= LIMIT) break
  }

  const todo = pending.slice(0, Number.isFinite(LIMIT) ? LIMIT : pending.length)
  console.log(`[preburn] 扫描 ${scanned} 句：已有讲解 ${cached}，待生成 ${pending.length}（本次处理 ${todo.length}）`)
  console.log(`[preburn] 预计成本 ≈ ¥${(todo.length * COST_PER_SENTENCE).toFixed(2)}（估 ${COST_PER_SENTENCE} 元/句）`)

  if (!APPLY) {
    console.log("[preburn] 干跑结束（加 --apply 真正生成）")
    await pool.end()
    return
  }

  let ok = 0
  let failed = 0
  let cursor = 0
  let aborted = false

  async function worker(): Promise<void> {
    for (;;) {
      if (aborted) return
      const i = cursor++
      if (i >= todo.length) return
      const item = todo[i]
      try {
        const raw = await chat(
          [
            { role: "system", content: SENTENCE_ANALYSIS_SYSTEM_PROMPT },
            { role: "user", content: item.english },
          ],
          { temperature: 0.5 }
        )
        const data = JSON.parse(extractJson(raw))
        await pool.execute(
          "INSERT INTO sentence_knowledge (sentence_hash, sentence_text, data) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE data = VALUES(data)",
          [item.sentenceHash, item.english.trim(), JSON.stringify(data)]
        )
        ok++
      } catch (e) {
        if (isProviderDown(e)) {
          aborted = true
          throw e
        }
        failed++
        console.error(`[preburn] 第 ${i + 1} 句失败：`, e instanceof Error ? e.message : e)
      }
      if ((i + 1) % 25 === 0 || i + 1 === todo.length) {
        console.log(`[preburn] 进度 ${i + 1}/${todo.length}（成功 ${ok}，失败 ${failed}，provider=${activeProvider()}）`)
      }
    }
  }

  try {
    await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()))
  } catch (e) {
    console.error("[preburn] LLM provider 整体不可用，中止（已完成的讲解不受影响，重跑本脚本即续传）：", e)
    await pool.end()
    process.exit(1)
  }

  console.log(`[preburn] 完成：成功 ${ok}，失败 ${failed}（失败句子重跑本脚本即可续传）`)
  await pool.end()
}

main().catch((e) => {
  console.error("[preburn] 致命错误:", e)
  process.exit(1)
})
