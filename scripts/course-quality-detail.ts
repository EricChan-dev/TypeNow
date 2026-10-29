import { config } from "dotenv"
import mysql from "mysql2/promise"
config({ path: ".env.local" })

async function main() {
  const pool = mysql.createPool(process.env.DATABASE_URL!)

  console.log("=== 1. 不含英文字母的句子长什么样 ===")
  const [rows] = await pool.query<any[]>(
    `SELECT c.title, COUNT(*) n, GROUP_CONCAT(LEFT(s.english,40) SEPARATOR ' | ') sample
       FROM sentences s
       JOIN lessons l ON l.id = s.lesson_id AND l.deleted_at IS NULL
       JOIN courses c ON c.id = l.course_id AND c.deleted_at IS NULL AND c.is_published = 1
      WHERE s.english NOT REGEXP '[A-Za-z]'
      GROUP BY c.id, c.title
      ORDER BY n DESC LIMIT 26`
  )
  for (const r of rows) console.log(`  ${r.n}句  ${r.title}  →  ${String(r.sample).slice(0, 90)}`)

  console.log("\n=== 2. 全库句子长度分布（已发布课）===")
  const [dist] = await pool.query<any[]>(
    `SELECT COUNT(*) total,
            SUM(LENGTH(s.english) > 40) g40,
            SUM(LENGTH(s.english) > 60) g60,
            SUM(LENGTH(s.english) > 100) g100,
            SUM(LENGTH(s.english) > 150) g150,
            SUM(LENGTH(s.english) < 8) lt8,
            ROUND(AVG(LENGTH(s.english))) avgLen
       FROM sentences s
       JOIN lessons l ON l.id = s.lesson_id AND l.deleted_at IS NULL
       JOIN courses c ON c.id = l.course_id AND c.deleted_at IS NULL AND c.is_published = 1`
  )
  const d = dist[0]
  const pct = (x: any) => ((Number(x) / Number(d.total)) * 100).toFixed(1) + "%"
  console.log(`  总句 ${Number(d.total).toLocaleString()}，均长 ${d.avgLen} 字符`)
  console.log(`  >40 字符 ${pct(d.g40)} / >60 ${pct(d.g60)} / >100 ${pct(d.g100)} / >150 ${pct(d.g150)}`)
  console.log(`  <8 字符（过短的残句）${pct(d.lt8)} = ${Number(d.lt8).toLocaleString()} 句`)

  console.log("\n=== 3. 已发布课按均长分档 ===")
  const [buckets] = await pool.query<any[]>(
    `SELECT CASE WHEN a.avgLen <= 30 THEN 'A ≤30' WHEN a.avgLen <= 50 THEN 'B 30-50'
                 WHEN a.avgLen <= 70 THEN 'C 50-70' WHEN a.avgLen <= 100 THEN 'D 70-100'
                 ELSE 'E >100' END bucket,
            COUNT(*) courses, SUM(a.learners) learners
       FROM (SELECT c.id, c.learner_count learners, AVG(LENGTH(s.english)) avgLen
               FROM courses c
               JOIN lessons l ON l.course_id = c.id AND l.deleted_at IS NULL
               JOIN sentences s ON s.lesson_id = l.id
              WHERE c.deleted_at IS NULL AND c.is_published = 1
              GROUP BY c.id) a
      GROUP BY bucket ORDER BY bucket`
  )
  for (const b of buckets)
    console.log(`  ${b.bucket} 字符  ${b.courses} 门 · 覆盖学员 ${Number(b.learners).toLocaleString()}`)

  console.log("\n=== 4. 疑似第三方音频/出版物导入（标题特征）===")
  const [third] = await pool.query<any[]>(
    `SELECT title, learner_count learners, usage_count uses, category_key cat
       FROM courses
      WHERE deleted_at IS NULL AND is_published = 1
        AND (title REGEXP 'Audio|音频|听力真题|走遍美国|Family Album|English ?Pod|TED|BBC|VOA|CNN|RAZ|牛津树|海尼曼|书虫|新概念|Cambridge|IELTS|雅思|托福|PTE|TK|四级|六级|考研|专四|专八|GRE'
             OR title LIKE '%English Pod%')
      ORDER BY learner_count DESC`
  )
  let sumThird = 0
  for (const r of third) sumThird += Number(r.learners) || 0
  console.log(`  命中 ${third.length} 门，合计学员 ${sumThird.toLocaleString()}`)
  for (const r of third.slice(0, 25))
    console.log(`  ${r.title}  [学员${r.learners} · 使用${r.uses} · ${r.cat}]`)

  await pool.end()
}
main().catch((e) => { console.error(e); process.exit(1) })
