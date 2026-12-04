import dotenv from "dotenv"; dotenv.config({ path: ".env.local" });
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const mysql = require("mysql2/promise");
const conn = await mysql.createConnection({ uri: process.env.DATABASE_URL });
const one = (sql) => conn.query(sql).then(([rows]) => rows[0]);
const [a, b, c] = [
  await one(`SELECT COUNT(*) n FROM sentences s JOIN lessons l ON s.lesson_id=l.id JOIN courses c ON l.course_id=c.id WHERE c.deleted_at IS NULL AND c.title LIKE '%2026版课本同步%'`),
  await one(`SELECT COUNT(*) n FROM sentences s JOIN lessons l ON s.lesson_id=l.id JOIN courses c ON l.course_id=c.id WHERE c.deleted_at IS NULL AND c.title LIKE '%2026版课本同步%' AND s.sentence_structure IS NOT NULL AND JSON_LENGTH(s.sentence_structure) > 0`),
  await one(`SELECT COUNT(*) n FROM sentences s JOIN lessons l ON s.lesson_id=l.id JOIN courses c ON l.course_id=c.id WHERE c.deleted_at IS NULL AND c.title LIKE '%2026版课本同步%' AND s.chunks IS NOT NULL AND JSON_LENGTH(s.chunks) > 0`),
];
await conn.end();
console.log(JSON.stringify({ total: a.n, structure: b.n, chunks: c.n }));
