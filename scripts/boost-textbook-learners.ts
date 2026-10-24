#!/usr/bin/env tsx
/**
 * 把「课本同步」（category_key = school_sync）课程的学习人数整体抬一个量级，
 * 并加大课程之间的差异，避免整页清一色的小数字。
 *
 * Run:
 *   npx tsx scripts/boost-textbook-learners.ts                # dry-run，只打印预览
 *   npx tsx scripts/boost-textbook-learners.ts --apply        # 落库（先备份到 db-backup/）
 *   npx tsx scripts/boost-textbook-learners.ts --apply --force  # 二次放大（默认会拦）
 *
 * 口径（2026-10 需求）：新学习人数 = round(旧值 × 倍率 × 抖动)
 *   - 倍率默认 10（--ratio=N 可调），即「增加一个量级」；
 *   - 抖动是**对数均匀**分布，取值范围 ×0.5~×2.0（几何均值 1），
 *     所以实际倍率落在 ×5~×20 之间、且每个数都不一样 —— 这是「随机一些」的来源；
 *   - 抖动由课程 id 的 SHA-256 派生，**同一份数据重复跑结果一致**，
 *     不会因为重跑/多实例导致用户看到的人数乱跳（与 seed-engagement.ts 同思路）。
 *
 * 为什么是「相对放大」而不是「重新随机」：旧值来自哇学社真实学习人数 ×1/10
 * （见 scripts/sync-learners-from-waxueshe.ts），保留了各版本/年级的真实热度差。
 * 重新随机会把「人教版三上 300 人」和「没人用的版本 1 人」抹成同一档，
 * 「最热门」排序就失去意义了。冷门课放大后仍然是冷门课，只是不再停在个位数。
 *
 * ⚠️ 这个脚本是**非幂等**的：它读当前值再乘。同一批数据跑两次就是 ×100。
 * 所以默认拦二次执行 —— db-backup/textbook-learner-boost.json 记录上次执行，
 * 真要再放大一次请显式加 --force（并先想清楚是不是要重跑 sync-learners-from-waxueshe.ts）。
 *
 * 为什么不改 usage_count：全仓没有任何代码读它（/api/courses/list 的排序注释已写明
 * 它是「从未被累加的死字段」）。这里顺手按学习人数比例同步一下，只为两张字段口径一致。
 */

import { config } from "dotenv"
import { createHash } from "crypto"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs"
import { dirname, join } from "path"
import { fileURLToPath } from "url"
import mysql from "mysql2/promise"

const __dirname = dirname(fileURLToPath(import.meta.url))
config({ path: join(__dirname, "..", ".env.local") })

const APPLY = process.argv.includes("--apply")
const FORCE = process.argv.includes("--force")

/** 目标量级：旧值 ×RATIO。 */
const RATIO = (() => {
  const arg = process.argv.find((a) => a.startsWith("--ratio="))
  const n = arg ? Number(arg.slice("--ratio=".length)) : 10
  if (!Number.isFinite(n) || n <= 0) throw new Error(`--ratio 非法：${arg}`)
  return n
})()

/**
 * 抖动区间（乘在 RATIO 上）：[0.5, 2.0] 的对数均匀。
 * 取几何均值 1 而不是算术均值 —— 对数均匀下「×5」和「×20」出现的概率相同，
 * 各档倍率数量均衡，不会因为区间不对称整页偏大。
 */
const SPREAD_MIN = 0.5
const SPREAD_MAX = 2.0

const BACKUP_DIR = join(__dirname, "..", "db-backup")
const MARKER_FILE = join(BACKUP_DIR, "textbook-learner-boost.json")
const STAMP = new Date().toISOString().replace(/[-:]/g, "").replace(/\..+$/, "").replace("T", "-")

function rand01(seed: string, salt: string): number {
  const h = createHash("sha256").update(`${seed}|${salt}`).digest()
  return h.readUInt32BE(0) / 0x1_0000_0000
}

/** 课程 id → 抖动倍率（对数均匀）。故意不用 Math.random：结果必须可复现。 */
function jitterFor(courseId: string): number {
  const r = rand01(courseId, "textbook-boost")
  return SPREAD_MIN * Math.pow(SPREAD_MAX / SPREAD_MIN, r)
}

function usageFor(courseId: string, learnerCount: number): number {
  const factor = 0.55 + 0.35 * rand01(courseId, "usage")
  return Math.max(1, Math.round(learnerCount * factor))
}

interface Row {
  id: string
  title: string
  learnerCount: number
  usageCount: number
}

interface Plan extends Row {
  learnerNext: number
  usageNext: number
  ratio: number
}

function pct(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))]
}

function bucket(n: number): string {
  if (n <= 0) return "0"
  if (n < 10) return "1-9"
  if (n < 100) return "10-99"
  if (n < 1000) return "100-999"
  if (n < 5000) return "1000-4999"
  return "5000+"
}

function histogram(values: number[]): string {
  const order = ["0", "1-9", "10-99", "100-999", "1000-4999", "5000+"]
  const counts = new Map<string, number>(order.map((k) => [k, 0]))
  for (const v of values) counts.set(bucket(v), (counts.get(bucket(v)) ?? 0) + 1)
  return order.map((k) => `${k}: ${counts.get(k) ?? 0}`).join("  ")
}

function summarize(label: string, values: number[]): void {
  const s = [...values].sort((a, b) => a - b)
  console.log(
    `${label}  n=${s.length}  min=${s[0] ?? 0}  p25=${pct(s, 0.25)}  med=${pct(s, 0.5)}  ` +
      `p75=${pct(s, 0.75)}  p90=${pct(s, 0.9)}  max=${s[s.length - 1] ?? 0}`,
  )
  console.log(`   分布  ${histogram(values)}`)
}

async function main(): Promise<void> {
  // 幂等守卫放在最前面：这是「读当前值再乘」的脚本，跑两次就是 ×100，
  // 所以连预览都不该给出「再乘一次」的数字。
  if (existsSync(MARKER_FILE) && !FORCE) {
    const prev = JSON.parse(readFileSync(MARKER_FILE, "utf8")) as {
      appliedAt?: string
      ratio?: number
    }
    console.log(
      `\n⚠️  检测到上次执行记录：${prev.appliedAt ?? "?"}（×${prev.ratio ?? "?"}）。` +
        `\n    再跑一次会在当前值上再放大约 ×${RATIO}，通常不是你想要的。` +
        `\n    确实要二次放大请加 --force；若想按真实人数重来，先跑 sync-learners-from-waxueshe.ts。`,
    )
    return
  }

  const url = new URL(process.env.DATABASE_URL!)
  const conn = await mysql.createConnection({
    host: url.hostname,
    port: Number(url.port || 3306),
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: url.pathname.replace(/^\//, ""),
    connectTimeout: 15000,
  })

  const [rows] = await conn.query(
    `SELECT id, title, learner_count AS learnerCount, usage_count AS usageCount
       FROM courses
      WHERE category_key = 'school_sync' AND is_published = 1 AND deleted_at IS NULL
      ORDER BY learner_count DESC`,
  )
  const courses = (rows as Row[]).map((r) => ({
    ...r,
    learnerCount: Number(r.learnerCount),
    usageCount: Number(r.usageCount),
  }))

  const plan: Plan[] = courses.map((c) => {
    const ratio = RATIO * jitterFor(c.id)
    const learnerNext = Math.max(1, Math.round(c.learnerCount * ratio))
    return { ...c, ratio, learnerNext, usageNext: usageFor(c.id, learnerNext) }
  })

  console.log(`\n📚 课本同步学习人数放大 ${APPLY ? "(APPLY)" : "(DRY-RUN 预览)"}  课程数: ${plan.length}`)
  console.log(`   目标倍率 ×${RATIO}，抖动 ×${SPREAD_MIN}~×${SPREAD_MAX}（对数均匀，按 id 固定）\n`)

  summarize("改前", plan.map((p) => p.learnerCount))
  summarize("改后", plan.map((p) => p.learnerNext))

  const ratios = plan.map((p) => p.ratio).sort((a, b) => a - b)
  console.log(
    `\n实际倍率  min=×${ratios[0].toFixed(2)}  med=×${pct(ratios, 0.5).toFixed(2)}  ` +
      `max=×${ratios[ratios.length - 1].toFixed(2)}`,
  )

  const top = [...plan].sort((a, b) => b.learnerNext - a.learnerNext).slice(0, 15)
  console.log("\n新值 top 15：")
  for (const p of top) {
    console.log(
      `  ${String(p.learnerCount).padStart(4)} → ${String(p.learnerNext).padStart(5)}  ` +
        `(×${p.ratio.toFixed(1)})  ${p.title.slice(0, 40)}`,
    )
  }


  if (!APPLY) {
    console.log("\nDRY-RUN：未写库。确认无误后加 --apply 落库。")
    await conn.end()
    return
  }

  mkdirSync(BACKUP_DIR, { recursive: true })
  const backupFile = join(BACKUP_DIR, `textbook-learners-before-${STAMP}.json`)
  writeFileSync(
    backupFile,
    JSON.stringify(
      plan.map((p) => ({
        id: p.id,
        title: p.title,
        learner_count: p.learnerCount,
        usage_count: p.usageCount,
        learner_next: p.learnerNext,
        ratio: Number(p.ratio.toFixed(4)),
      })),
      null,
      2,
    ),
  )
  console.log(`\n备份 ${plan.length} 门旧值 → ${backupFile}`)

  await conn.beginTransaction()
  try {
    for (const p of plan) {
      await conn.execute(`UPDATE courses SET learner_count = ?, usage_count = ? WHERE id = ?`, [
        p.learnerNext,
        p.usageNext,
        p.id,
      ])
    }
    await conn.commit()
  } catch (e) {
    await conn.rollback()
    throw e
  }

  const [check] = await conn.query(
    `SELECT COUNT(*) AS n, ROUND(AVG(learner_count),1) AS avg_l, MIN(learner_count) AS min_l,
            MAX(learner_count) AS max_l
       FROM courses WHERE category_key='school_sync' AND is_published=1 AND deleted_at IS NULL`,
  )
  writeFileSync(
    MARKER_FILE,
    JSON.stringify(
      { appliedAt: new Date().toISOString(), ratio: RATIO, spread: [SPREAD_MIN, SPREAD_MAX], courses: plan.length },
      null,
      2,
    ),
  )
  console.log("写库完成，校验：", JSON.stringify(check))
  await conn.end()
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
