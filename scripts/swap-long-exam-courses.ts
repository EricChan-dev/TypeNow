/**
 * 考试备考内部调仓：把「打不动」的长句课换成「打得动」的短句课。
 *
 * 上一轮恢复 48 门考试课是按「学员数为主信号」排的，结果十几门均长 95–140
 * 字符的课进来了 —— 正是最初判定「形同听力」的那批。用户要求换掉。
 *
 * 规则很硬，不做加权折中：
 *   OUT：已恢复上架，且均长 > 90 字符
 *   IN ：仍在架下，均长 ≤ 70 字符，且标题不自称 Audio/音频/真题/官方
 *   IN 按学员数从多到少补，最多补到与 OUT 等量（总量不膨胀）
 *
 * 用法：npx tsx scripts/swap-long-exam-courses.ts [--execute]
 */
import { config } from "dotenv"
import mysql from "mysql2/promise"
import fs from "node:fs"

config({ path: ".env.local" })

const BACKUP = "db-backup/course-disable-1793243423320.json"
const EXECUTE = process.argv.includes("--execute")
const OUT_ABOVE = 90 // 均长超过这个值 = 打不动
const IN_BELOW = 70 // 均长不超过这个值 = 打得动
const PIRACY = /Audio|音频|真题|官方|扫描|PDF|影印/i
const BAD_TITLE = /^(学普通话|测试|测试用|test|temp|tmp|未命名|新建|副本|无标题|aaa+|111+|123|abc|asdf|wow)$/i

function titleBad(t: string): boolean {
  const s = t.trim()
  return BAD_TITLE.test(s) || /^\d+$/.test(s) || s.length <= 2 || /^[A-Z]{2,8}$/.test(s) || /(副本|测试|test|temp|未命名)/i.test(s)
}

async function main() {
  const pool = mysql.createPool(process.env.DATABASE_URL!)
  const backup = JSON.parse(fs.readFileSync(BACKUP, "utf8"))
  const exam: any[] = backup.courses.filter((c: any) => c.categoryKey === "exam_prep")
  const ids = exam.map((c) => c.id)

  const metrics = new Map<string, { sentences: number; avgLen: number; longShare: number; pub: number }>()
  for (let i = 0; i < ids.length; i += 200) {
    const batch = ids.slice(i, i + 200)
    const [rows] = await pool.query<any[]>(
      `SELECT c.id cid, c.is_published pub, COUNT(s.id) n,
              AVG(CHAR_LENGTH(s.english)) avgLen,
              SUM(CHAR_LENGTH(s.english) > 60) / NULLIF(COUNT(s.id),0) longShare
         FROM courses c
         LEFT JOIN lessons l ON l.course_id = c.id AND l.deleted_at IS NULL
         LEFT JOIN sentences s ON s.lesson_id = l.id
        WHERE c.id IN (${batch.map(() => "?").join(",")})
        GROUP BY c.id`,
      batch
    )
    for (const r of rows)
      metrics.set(String(r.cid), {
        sentences: Number(r.n) || 0,
        avgLen: Number(r.avgLen) || 0,
        longShare: Number(r.longShare) || 0,
        pub: Number(r.pub) || 0,
      })
  }

  const all = exam.map((c) => ({ c, m: metrics.get(c.id)! })).filter((x) => x.m)

  // 均长分布，先让人看清「短句池」到底有多大
  const buckets = [
    ["≤40", (n: number) => n <= 40],
    ["40-70", (n: number) => n > 40 && n <= 70],
    ["70-90", (n: number) => n > 70 && n <= 90],
    [">90", (n: number) => n > 90],
  ] as const
  console.log("考试备考 95 门的均长分布（在架/下架）：")
  for (const [name, f] of buckets) {
    const list = all.filter((x) => f(x.m.avgLen))
    const on = list.filter((x) => x.m.pub === 1).length
    console.log(`  均长 ${String(name).padEnd(6)} ${String(list.length).padStart(2)} 门  （在架 ${on} / 下架 ${list.length - on}）`)
  }

  const out = all.filter((x) => x.m.pub === 1 && x.m.avgLen > OUT_ABOVE)
  const inPool = all
    .filter((x) => x.m.pub === 0 && x.m.avgLen > 0 && x.m.avgLen <= IN_BELOW && !PIRACY.test(x.c.title))
    .sort((a, b) => Number(b.c.learnerCount) - Number(a.c.learnerCount))
  const take = inPool.slice(0, out.length)

  console.log(`\n──── OUT（下架，均长 > ${OUT_ABOVE}）：${out.length} 门`)
  for (const x of out.sort((a, b) => b.m.avgLen - a.m.avgLen))
    console.log(`  均长${String(x.m.avgLen.toFixed(0)).padStart(4)}  学员${String(x.c.learnerCount).padStart(4)}  ${x.c.title}`)

  console.log(`\n──── IN（上架，均长 ≤ ${IN_BELOW}）：可换 ${take.length} 门 / 候选池 ${inPool.length} 门`)
  for (const x of take)
    console.log(`  均长${String(x.m.avgLen.toFixed(0)).padStart(4)}  学员${String(x.c.learnerCount).padStart(4)}  ${x.c.title}`)

  if (take.length < out.length)
    console.log(`\n注意：短句池只有 ${inPool.length} 门，换不满 ${out.length} 门 —— 考试备考总数会减少。`)

  if (!EXECUTE) {
    console.log("\n[dry-run] 未改库。加 --execute 执行。")
    await pool.end()
    return
  }

  if (out.length) {
    await pool.query(`UPDATE courses SET is_published = 0 WHERE id IN (${out.map(() => "?").join(",")})`, out.map((x) => x.c.id))
  }
  if (take.length) {
    await pool.query(`UPDATE courses SET is_published = 1 WHERE id IN (${take.map(() => "?").join(",")})`, take.map((x) => x.c.id))
  }
  console.log(`\n已下架 ${out.length} 门 · 已上架 ${take.length} 门`)

  const [rows] = await pool.query<any[]>(
    `SELECT COALESCE(category_key,'(空)') cat, SUM(is_published=1) pub, SUM(is_published=0) off
       FROM courses WHERE deleted_at IS NULL GROUP BY cat ORDER BY pub DESC`
  )
  console.log("\n分类复核（在架 / 下架）：")
  for (const r of rows) console.log(`  ${String(r.cat).padEnd(16)} ${String(r.pub).padStart(4)} / ${String(r.off).padStart(4)}`)
  const [[t]] = await pool.query<any[]>(
    `SELECT SUM(is_published=1) pub, SUM(is_published=0) off FROM courses WHERE deleted_at IS NULL`)
  console.log(`\n合计：在架 ${t.pub} / 下架 ${t.off}`)

  await pool.end()
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
