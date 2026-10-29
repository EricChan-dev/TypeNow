/**
 * 下架「单句最长」的那批课（docs/course-longest-sentence-audit.csv 的全部 39 门）。
 *
 * 用户 m01779 的原话是「28+11都下架禁用」——即体检表里判为「建议下架」的 28 门
 * 加上判为「切分后保留」的 11 门，一个不留。所以这里不再按判定过滤，整表下架。
 *
 * 只动 courses.is_published，不动学员数、不动句子。
 * 用法：npx tsx scripts/disable-longest-sentence-courses.ts [--apply]
 */
import { config } from "dotenv"
import mysql from "mysql2/promise"
import fs from "node:fs"

config({ path: ".env.local" })

const CSV = "docs/course-longest-sentence-audit.csv"
const APPLY = process.argv.includes("--apply")

async function main() {
  const lines = fs
    .readFileSync(CSV, "utf8")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
  const header = lines.shift()!
  if (!header.startsWith("判定")) throw new Error(`表头不对：${header}`)

  // 课程名可能带逗号（被引号包住），但 ID 固定是最后一列且不加引号
  const rows = lines.map((l) => {
    const id = l.split(",").pop()!
    const parts = l.split(",")
    const verdict = parts[0]
    return { id, verdict, line: l }
  })

  const pool = mysql.createPool(process.env.DATABASE_URL!)
  const ids = rows.map((r) => r.id)

  const [before] = await pool.query<any[]>(
    `SELECT id, title, is_published pub, learner_count learners
       FROM courses WHERE id IN (${ids.map(() => "?").join(",")})`,
    ids
  )
  const byId = new Map(before.map((c) => [String(c.id), c]))

  const missing = ids.filter((id) => !byId.has(id))
  if (missing.length) console.warn(`⚠️ ${missing.length} 个 ID 在库里找不到：${missing.join(", ")}`)

  const already = before.filter((c) => Number(c.pub) === 0)
  console.log(`CSV 共 ${ids.length} 门；库中命中 ${before.length} 门；其中已下架 ${already.length} 门`)
  console.log(`学习人数合计 ${before.reduce((n, c) => n + (Number(c.learners) || 0), 0)}`)

  if (!APPLY) {
    console.log("\n（预览模式，加 --apply 才写库）")
    for (const r of rows) {
      const c = byId.get(r.id)
      if (!c) continue
      console.log(`  ${Number(c.pub) === 1 ? "将下架" : "已下架"}  ${c.title}`)
    }
    await pool.end()
    return
  }

  const stamp = Date.now()
  const backupPath = `db-backup/course-disable-longest-${stamp}.json`
  fs.mkdirSync("db-backup", { recursive: true })
  fs.writeFileSync(
    backupPath,
    JSON.stringify(
      {
        createdAt: new Date().toISOString(),
        reason: "单句最长体检：28+11 共 39 门下架（用户 m01779）",
        source: CSV,
        courses: before.map((c) => ({
          id: c.id,
          title: c.title,
          isPublished: Number(c.pub),
          learnerCount: Number(c.learners) || 0,
        })),
      },
      null,
      2
    ),
    "utf8"
  )
  console.log(`备份已写入 ${backupPath}`)

  const [res] = await pool.query<any>(
    `UPDATE courses SET is_published = 0 WHERE id IN (${ids.map(() => "?").join(",")}) AND is_published = 1`,
    ids
  )
  console.log(`已下架 ${res.affectedRows} 门`)

  const [[after]] = await pool.query<any[]>(
    `SELECT COUNT(*) total, SUM(is_published = 1) published
       FROM courses WHERE deleted_at IS NULL`
  )
  console.log(`全库：${after.total} 门，在架 ${after.published}，下架 ${after.total - after.published}`)

  // 自检：这 39 门必须全部不在架
  const [[check]] = await pool.query<any[]>(
    `SELECT COUNT(*) n FROM courses WHERE id IN (${ids.map(() => "?").join(",")}) AND is_published = 1`,
    ids
  )
  console.log(check.n === 0 ? `✅ 自检通过：${ids.length} 门均已下架` : `❌ 自检失败：仍有 ${check.n} 门在架`)

  await pool.end()
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
