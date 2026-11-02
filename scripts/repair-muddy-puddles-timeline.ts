#!/usr/bin/env tsx
/**
 * 修正「小猪佩奇 S1E1 · Muddy Puddles」的时间轴。
 *
 * 用法：
 *   npx tsx scripts/repair-muddy-puddles-timeline.ts --dry     # 只出报告
 *   npx tsx scripts/repair-muddy-puddles-timeline.ts --apply   # 写库（先备份）
 *
 * ── 为什么要单独修这一集 ────────────────────────────────────────────────────
 *
 * 2026-11 用户反馈：「3:17 之后还有两句，但是没有句子」。实测根因是**时间码错了**，
 * 不是句子缺失：
 *
 *   sort  english                          库里           真实（ASR）
 *   29    Have you just had a bath?        195.38–200.90  199.52–200.90
 *   30    No. No                           197.50–198.20  202.66–203.86
 *
 * `sentenceIndexAt()` 是二分查「最后一个 startMs ≤ 当前时间」，前提是 startMs 单调。
 * 这里第 29 句的 start 和上一句**完全相同**（195.38），第 30 句又退回 197.50 ——
 * 于是播放到 198–206 秒时二分永远落在第 30 句上，那两句台词在画面上就是「没有字幕」。
 * 用户在 3:17（197 秒）之后听到的两句，正是被这组错时间码吃掉的两句。
 *
 * ── 真实时间怎么来的 ────────────────────────────────────────────────────────
 *
 * 用 faster-whisper（small.en，word_timestamps）跑这一集的音轨，再把 VAD
 * （ffmpeg silencedetect，-32dB / 0.35s）的语音段与转写对齐，逐个核过：
 *
 *   197.50–198.66  No, no, Daddy!
 *   199.72–200.92  Have you just had a bath?
 *   202.98–203.88  No, no!
 *
 * 脚本里写的是「已核对的常量」而不是现场跑 ASR：ASR 有随机性（同一段音频换
 * 模型/精度会漂几十毫秒），线上修数据要可复现、可 review。
 *
 * ── 边界 ────────────────────────────────────────────────────────────────────
 *
 * 只改 `sentence_timelines.start_ms / end_ms`。句子 id、正文、words 一律不动 ——
 * 练习记录、收藏、复习队列都挂在这些 id 上，换 id 等于把用户数据变成孤儿。
 * 每一条修改前都会校验「该 sort_order 上的 english 仍是预期文本」，对不上就整体
 * 中止（说明这集已经被别人改过，硬套常量只会写坏）。
 */

import { config } from "dotenv"
import { join, dirname } from "path"
import { fileURLToPath } from "url"
import fs from "node:fs"
import mysql from "mysql2/promise"

const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)

config({ path: join(__dirname, "..", ".env.local") })

const APPLY = process.argv.includes("--apply")
const ROOT = join(__dirname, "..")
const BACKUP_DIR = join(ROOT, "db-backup")

/** Muddy Puddles（佩奇 S1E1）在库里的 lesson id。 */
const LESSON_ID = "fd77b99d-21ed-4861-87ce-3d1149367ad1"

/**
 * 要改的行。`sortOrder` 是定位键，`english` 是校验键（防止改错集），
 * `from` 是我们读到的旧值（仅用于报告对比，不参与写入）。
 */
interface Fix {
  sortOrder: number
  english: string
  from: [number, number]
  to: [number, number]
  why: string
}

const FIXES: Fix[] = [
  {
    sortOrder: 5,
    english: "Alright, run along you two",
    from: [40240, 41260],
    to: [39120, 41260],
    why: "开头晚了 1.1 秒（ASR 39.12 就开始说）",
  },
  {
    sortOrder: 15,
    english: "Peppa has found a little puddle",
    from: [111300, 116280],
    to: [114900, 116280],
    why: "start 与上一句同为 111.30，实际 114.90 才开口",
  },
  {
    sortOrder: 16,
    english: "George has found a big puddle",
    from: [118120, 119420],
    to: [117440, 119420],
    why: "开头晚 0.7 秒",
  },
  {
    sortOrder: 17,
    english: "Look, George. There's a really big puddle",
    from: [130120, 133780],
    to: [129440, 133780],
    why: "开头晚 0.7 秒",
  },
  {
    sortOrder: 24,
    english: "Goodness me",
    from: [187940, 189060],
    to: [187640, 189060],
    why: "开头晚 0.3 秒",
  },
  {
    sortOrder: 29,
    english: "Have you just had a bath?",
    from: [195380, 200900],
    to: [199520, 200900],
    why: "start 被写成上一句的 195.38，实际 199.52 —— 3:17 之后「没有字幕」的主因",
  },
  {
    sortOrder: 30,
    english: "No. No",
    from: [197500, 198200],
    to: [202660, 203860],
    why: "整段错位 5 秒，且与第 28 句的 start 重复（破坏二分单调性）",
  },
  {
    sortOrder: 33,
    english: "And look at the mess you're in",
    from: [216260, 218180],
    to: [215240, 218180],
    why: "开头晚 1.0 秒（ASR 先「Ho ho.」再进这句）",
  },
]

async function main() {
  const dbUrl = (() => {
    const text = fs.readFileSync(join(ROOT, ".env.local"), "utf8")
    const m = text.match(/^DATABASE_URL=(.*)$/m)
    if (!m) throw new Error(".env.local 里没有 DATABASE_URL")
    return m[1].trim().replace(/^["']|["']$/g, "")
  })()

  const conn = await mysql.createConnection(dbUrl)
  try {
    const [rows] = await conn.query(
      `SELECT s.id, s.sort_order, s.english, t.start_ms, t.end_ms
       FROM sentences s
       LEFT JOIN sentence_timelines t ON t.sentence_id = s.id
       WHERE s.lesson_id = ? AND s.deleted_at IS NULL
       ORDER BY s.sort_order`,
      [LESSON_ID],
    )
    const all = rows as Array<{
      id: string
      sort_order: number
      english: string
      start_ms: number | null
      end_ms: number | null
    }>

    // 校验：每条 fix 都能在库里找到对应 sort_order 且文本一致
    const bySort = new Map(all.map((r) => [Number(r.sort_order), r]))
    const problems: string[] = []
    for (const f of FIXES) {
      const row = bySort.get(f.sortOrder)
      if (!row) {
        problems.push(`sort ${f.sortOrder} 不存在`)
        continue
      }
      if (row.english.trim() !== f.english) {
        problems.push(`sort ${f.sortOrder} 文本不符：库里是「${row.english}」，预期「${f.english}」`)
      }
      if (row.start_ms == null || row.end_ms == null) {
        problems.push(`sort ${f.sortOrder} 没有时间轴行`)
      }
    }
    if (problems.length) {
      console.error("❌ 中止，数据与预期不符：")
      for (const p of problems) console.error("   ·", p)
      process.exit(1)
    }

    console.log("\n🎬 Muddy Puddles 时间轴修正")
    console.log(`   模式: ${APPLY ? "APPLY（写库）" : "dry-run"}`)
    console.log(`   课时: ${LESSON_ID}`)
    console.log(`   句子: ${all.length} 行（其中 ${all.filter((r) => r.start_ms != null).length} 行有时间轴）\n`)
    for (const f of FIXES) {
      const row = bySort.get(f.sortOrder)!
      console.log(
        `   [${String(f.sortOrder).padStart(2)}] ${f.english.slice(0, 42).padEnd(44)} ` +
          `${row.start_ms}–${row.end_ms} → ${f.to[0]}–${f.to[1]}`,
      )
      console.log(`        理由：${f.why}`)
    }

    // 改完之后 startMs 必须单调不减 —— 这是 sentenceIndexAt 二分的前提
    const nextStarts = all
      .filter((r) => r.start_ms != null)
      .map((r) => {
        const fix = FIXES.find((f) => f.sortOrder === Number(r.sort_order))
        return { sort: Number(r.sort_order), start: fix ? fix.to[0] : Number(r.start_ms) }
      })
    const bad = nextStarts.filter((x, i) => i > 0 && x.start < nextStarts[i - 1].start)
    console.log(
      `\n   单调性检查：${bad.length === 0 ? "✅ 全部递增" : `❌ ${bad.length} 处逆序`}` +
        (bad.length ? `（${bad.map((b) => `sort ${b.sort}`).join(", ")}）` : ""),
    )
    if (bad.length) {
      console.error("❌ 修完之后仍有逆序，中止")
      process.exit(1)
    }

    if (!APPLY) {
      console.log("\n（dry-run）确认无误后加 --apply 写库。\n")
      return
    }

    fs.mkdirSync(BACKUP_DIR, { recursive: true })
    const stamp = new Date().toISOString().replace(/[:.]/g, "-")
    const backupPath = join(BACKUP_DIR, `muddy-puddles-timeline-before-${stamp}.json`)
    fs.writeFileSync(
      backupPath,
      JSON.stringify(
        {
          lessonId: LESSON_ID,
          before: all
            .filter((r) => FIXES.some((f) => f.sortOrder === Number(r.sort_order)))
            .map((r) => ({ id: r.id, sortOrder: r.sort_order, startMs: r.start_ms, endMs: r.end_ms })),
        },
        null,
        2,
      ),
    )
    console.log(`\n📦 备份：${backupPath}`)

    let n = 0
    for (const f of FIXES) {
      const row = bySort.get(f.sortOrder)!
      await conn.query(`UPDATE sentence_timelines SET start_ms = ?, end_ms = ? WHERE sentence_id = ?`, [
        f.to[0],
        f.to[1],
        row.id,
      ])
      n++
    }
    console.log(`✅ 已更新 ${n} 条时间轴\n`)
  } finally {
    await conn.end()
  }
}

main().catch((err) => {
  console.error("Fatal error:", err)
  process.exit(1)
})
