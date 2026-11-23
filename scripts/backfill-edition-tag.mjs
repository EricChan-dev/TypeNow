/**
 * 给 courses 打「教材版本年份」内部标签：2026 / 2025 / older。
 *
 * 判定顺序（先到先得）：
 *   1. 标题含 2026，或来源是教材库（课程包，2026 新教材）→ 2026
 *   2. 标题含 2025 → 2025
 *   3. 其余（2024 审定、2014 版等）→ older
 * 标签只给运营/脚本用，前端不展示。
 */
import mysql from "mysql2/promise"

const APPLY = process.argv.includes("--apply")
const uri = process.env.TARGET || process.env.DATABASE_URL
const conn = await mysql.createConnection({ uri })

const rules = [
  ["2026", "title LIKE '%2026%' OR source_name = '教材库'"],
  ["2025", "(title LIKE '%2025%') AND NOT (title LIKE '%2026%' OR source_name = '教材库')"],
  ["older", "NOT (title LIKE '%2026%' OR source_name = '教材库') AND NOT (title LIKE '%2025%')"],
]

for (const [tag, where] of rules) {
  const [[{ n }]] = await conn.query(`SELECT COUNT(*) n FROM courses WHERE ${where}`)
  console.log(tag, n)
  if (APPLY && n) await conn.query(`UPDATE courses SET edition_tag = ? WHERE ${where}`, [tag])
}
await conn.end()
console.log(APPLY ? "applied" : "dry-run")
