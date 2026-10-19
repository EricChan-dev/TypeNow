#!/usr/bin/env tsx
/**
 * 生成课程的「学习人数 / 使用人数」展示数据（脱敏后的运营数据）。
 *
 * Run: npx tsx scripts/seed-engagement.ts [--apply]
 *   默认 dry：只打印分布预览与样例，不写库；--apply 才落库（先备份到 db-backup/）。
 *
 * 设计（产品口径）：
 *   - 课程同步（school_sync）是主推品类，人数要显著高于其他：几十 / 几百 / 几千三档。
 *   - 其他品类做对数均匀分布（10~1500），既不全是 0，也不会都挤在同一个量级。
 *   - 所有数都由课程 id 的 SHA-256 派生，**同一份数据重复跑结果一致**，
 *     不会因为重跑而让用户看到的人数乱跳。
 *   - usage_count（「最多使用」排序用的使用人数）≈ 学习人数 × 0.55~0.9，
 *     两个字段口径不同但正相关，排序结果看起来自然。
 */

import { config } from "dotenv"
import { createHash } from "crypto"
import { join, dirname } from "path"
import { fileURLToPath } from "url"
import mysql from "mysql2/promise"

const __dirname = dirname(fileURLToPath(import.meta.url))
config({ path: join(__dirname, "..", ".env.local") })

const APPLY = process.argv.includes("--apply")

/** 稳定的 [0,1) 伪随机：同一 seed + salt 永远得到同一个数。 */
function rand01(seed: string, salt: string): number {
  const h = createHash("sha256").update(`${seed}|${salt}`).digest()
  return h.readUInt32BE(0) / 0x1_0000_0000
}

/** 对数均匀分布：让「几十 / 几百 / 几千」都有相当数量，而不是被大数压扁。 */
function logUniform(min: number, max: number, r: number): number {
  return Math.exp(Math.log(min) + r * (Math.log(max) - Math.log(min)))
}

function pickLearnerCount(
  courseId: string,
  categoryKey: string | null,
  title = "",
  textbookVersion: string | null = null,
): number {
  const r = rand01(courseId, "learner")
  if (categoryKey === "school_sync" && (/同步/.test(title) || textbookVersion)) {
    // 「课本/课程同步」是主推入口：至少几十，主体在几百到几千。
    const t = rand01(courseId, "sync-textbook")
    if (t < 0.15) return Math.round(logUniform(40, 99, rand01(courseId, "tb-a")))
    if (t < 0.55) return Math.round(logUniform(100, 999, rand01(courseId, "tb-b")))
    return Math.round(logUniform(1000, 5200, rand01(courseId, "tb-c")))
  }
  if (categoryKey === "school_sync") {
    // 同步课：22% 几十、45% 几百、33% 几千 —— 用户要求的三档。
    if (r < 0.22) return Math.round(logUniform(30, 99, rand01(courseId, "sync-a")))
    if (r < 0.67) return Math.round(logUniform(100, 999, rand01(courseId, "sync-b")))
    return Math.round(logUniform(1000, 5200, rand01(courseId, "sync-c")))
  }
  if (categoryKey === "graded_reading") return Math.round(logUniform(30, 1500, r))
  if (categoryKey === "exam_prep") return Math.round(logUniform(20, 1200, r))
  if (categoryKey === "practical") return Math.round(logUniform(15, 900, r))
  // 未分类（10 门）给很小的量，避免看起来像刷出来的。
  return Math.round(logUniform(2, 40, r))
}

function pickUsageCount(courseId: string, learnerCount: number): number {
  const factor = 0.55 + 0.35 * rand01(courseId, "usage")
  return Math.max(1, Math.round(learnerCount * factor))
}

interface Row {
  id: string
  title: string
  categoryKey: string | null
  textbookVersion: string | null
  learnerCount: number
  usageCount: number
}

function bucket(n: number): string {
  if (n <= 0) return "0"
  if (n < 10) return "1-9"
  if (n < 100) return "10-99"
  if (n < 1000) return "100-999"
  if (n < 5000) return "1000-4999"
  return "5000+"
}

async function main(): Promise<void> {
  const url = new URL(process.env.DATABASE_URL!)
  const conn = await mysql.createConnection({
    host: url.hostname,
    port: Number(url.port || 3306),
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: url.pathname.replace(/^\//, ""),
  })

  const [rows] = await conn.query(
    `SELECT id, title, category_key AS categoryKey, textbook_version AS textbookVersion,
            learner_count AS learnerCount, usage_count AS usageCount
     FROM courses WHERE is_published = 1 AND deleted_at IS NULL ORDER BY category_key, title`,
  )
  const courses = rows as Row[]
  console.log(`\n📈 Seed Engagement ${APPLY ? "(APPLY)" : "(DRY 预览)"}  课程数: ${courses.length}`)

  const next = courses.map((c) => {
    const learnerCount = pickLearnerCount(c.id, c.categoryKey, c.title, c.textbookVersion)
    const usageCount = pickUsageCount(c.id, learnerCount)
    return { ...c, learnerCount, usageCount }
  })

  // ── 分布预览 ────────────────────────────────────────────────────────────────
  const byCat = new Map<string, Row[]>()
  for (const c of next) {
    const key = c.categoryKey ?? "(null)"
    if (!byCat.has(key)) byCat.set(key, [])
    byCat.get(key)!.push(c)
  }
  console.log("\n品类分布（学习人数）：")
  console.table(
    [...byCat.entries()].map(([cat, list]) => {
      const sorted = [...list].sort((a, b) => a.learnerCount - b.learnerCount)
      const q = (p: number) => sorted[Math.floor((sorted.length - 1) * p)].learnerCount
      return {
        品类: cat,
        数量: list.length,
        min: q(0),
        p25: q(0.25),
        中位数: q(0.5),
        p75: q(0.75),
        max: q(1),
        合计: list.reduce((a, b) => a + b.learnerCount, 0),
      }
    }),
  )

  const hist = new Map<string, number>()
  for (const c of next) hist.set(bucket(c.learnerCount), (hist.get(bucket(c.learnerCount)) ?? 0) + 1)
  console.log("学习人数分桶：", Object.fromEntries([...hist.entries()].sort()))

  console.log("\n样例（每品类头尾各 3 门）：")
  for (const [cat, list] of byCat) {
    const sorted = [...list].sort((a, b) => b.learnerCount - a.learnerCount)
    console.log(
      `  ${cat}: ` +
        [...sorted.slice(0, 3), ...sorted.slice(-3)].map((c) => `${c.title.slice(0, 18)}=${c.learnerCount}`).join(" | "),
    )
  }

  if (!APPLY) {
    console.log("\n📋 预览完成，未写库。加 --apply 落库。\n")
    await conn.end()
    return
  }

  // ── 备份旧值 ────────────────────────────────────────────────────────────────
  const { mkdir, writeFile } = await import("fs/promises")
  const backupDir = join(__dirname, "..", "db-backup")
  await mkdir(backupDir, { recursive: true })
  const stamp = new Date().toISOString().replace(/[:.]/g, "-")
  const backupPath = join(backupDir, `engagement-before-${stamp}.json`)
  await writeFile(
    backupPath,
    JSON.stringify(
      courses.map((c) => ({ id: c.id, title: c.title, learnerCount: c.learnerCount, usageCount: c.usageCount })),
      null,
      2,
    ),
  )
  console.log(`\n🗄  旧值已备份：${backupPath}`)

  // ── 写库（事务）─────────────────────────────────────────────────────────────
  await conn.beginTransaction()
  try {
    for (const c of next) {
      await conn.query(`UPDATE courses SET learner_count = ?, usage_count = ? WHERE id = ?`, [
        c.learnerCount,
        c.usageCount,
        c.id,
      ])
    }
    await conn.commit()
  } catch (err) {
    await conn.rollback()
    throw err
  }

  const [check] = await conn.query(
    `SELECT COUNT(*) AS total, SUM(learner_count > 0) AS with_learners, MIN(learner_count) AS mn, MAX(learner_count) AS mx
     FROM courses WHERE is_published = 1 AND deleted_at IS NULL`,
  )
  console.log("✅ 已写入：", (check as Array<Record<string, unknown>>)[0])
  await conn.end()
}

main().catch((err) => {
  console.error("Fatal:", err)
  process.exit(1)
})
