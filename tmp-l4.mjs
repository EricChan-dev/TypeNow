import fs from "node:fs"
import mysql from "mysql2/promise"
const env = fs.readFileSync(".env.local","utf8")
const url = env.match(/^DATABASE_URL=(.*)$/m)[1].trim().replace(/^["']|["']$/g,"")
const conn = await mysql.createConnection({ uri: url })
const [rows] = await conn.query(`
  select l.id lesson_id, l.course_id, count(s.id) n, group_concat(s.english order by s.sort_order separator ' || ') en
  from lessons l
  join courses c on c.id = l.course_id and c.is_published = 1 and c.deleted_at is null
  join sentences s on s.lesson_id = l.id and s.deleted_at is null
  group by l.id, l.course_id having n between 3 and 4
  order by char_length(en) asc limit 5`)
for (const r of rows) console.log(r.lesson_id, "|", r.course_id, "| n=" + r.n, "|", r.en.slice(0, 150))
await conn.end()
