import mysql from "mysql2/promise";
import { config } from "dotenv";
config({ path: ".env.local" });
const db = await mysql.createConnection(process.env.DATABASE_URL);
const [rows] = await db.query(`SELECT c.id, c.textbook_version v, c.sub_category_key g, c.title,
  (SELECT COUNT(*) FROM sentences s JOIN lessons l ON l.id=s.lesson_id WHERE l.course_id=c.id) n
  FROM courses c WHERE c.title LIKE '%2026版课本同步%' AND c.deleted_at IS NULL ORDER BY c.created_at`);
const term = (t) => (t.match(/(上册|下册|全一册|必修第[一二三四]册|选择性必修第[一二三四]册)/) || [""])[0];
const key = (r) => `${r.v}|${r.g}|${term(r.title)}`;
const byKey = new Map();
for (const r of rows) {
  const k = key(r);
  const cur = byKey.get(k);
  if (!cur || Number(r.n) > Number(cur.n)) byKey.set(k, r);
}
let del = 0, unpub = 0, keep = 0;
for (const r of rows) {
  if (byKey.get(key(r)).id !== r.id) {
    const [ls] = await db.query(`SELECT id FROM lessons WHERE course_id=?`, [r.id]);
    for (const l of ls) await db.query(`DELETE FROM sentences WHERE lesson_id=?`, [l.id]);
    await db.query(`DELETE FROM lessons WHERE course_id=?`, [r.id]);
    await db.query(`DELETE FROM courses WHERE id=?`, [r.id]);
    del++;
  } else if (Number(r.n) < 150) {
    await db.query(`UPDATE courses SET is_published=0 WHERE id=?`, [r.id]);
    unpub++;
  } else keep++;
}
console.log({ rows: rows.length, deleted: del, unpublished: unpub, keep });
await db.end();
