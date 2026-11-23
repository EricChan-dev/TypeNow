#!/usr/bin/env node
// 「并存下线」：只有当课程包已经覆盖同一本书（版本+年级+册次）时，才把旧课设为不发布。
// 没被覆盖的版本继续上线，避免整体换成课程包后出现「某版教材整片消失」。
import fs from "node:fs";
import mysql from "mysql2/promise";

const APPLY = process.argv.includes("--apply");
const courses = JSON.parse(fs.readFileSync("data/course-packs/courses.json", "utf8"));

const CN = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
function bookKeyOf(title, version, grade) {
  const t = String(title || "");
  let term = "";
  if (/上册/.test(t)) term = "上";
  else if (/下册/.test(t)) term = "下";
  else if (/全一册/.test(t)) term = "全";
  else if (/必修\s*([一二三四])/.test(t)) term = `必修${t.match(/必修\s*([一二三四])/)[1]}`;
  else if (/选择性必修\s*([一二三四])/.test(t)) term = `选必${t.match(/选择性必修\s*([一二三四])/)[1]}`;
  return `${version || ""}|${grade || ""}|${term}`;
}

const covered = new Map();
for (const c of courses) {
  const key = `${c.version}|${c.grade}|${c.term || ""}`;
  const prev = covered.get(key) || new Set();
  prev.add(c.kind);
  covered.set(key, prev);
}

const conn = await mysql.createConnection(process.env.DATABASE_URL);
const [rows] = await conn.query(
  "SELECT id, title, category_key, textbook_version, sub_category_key FROM courses WHERE category_key IN ('school_sync','vocabulary') AND is_published=1 AND source_name<>'教材库'",
);

const norm = (v, g) => `${v || ""}|${g || ""}`;
const hit = [];
const keep = [];
for (const r of rows) {
  const t = r.title;
  const term = /上册/.test(t) ? "上" : /下册/.test(t) ? "下" : /全一册/.test(t) ? "全" : /必修\s*([一二三四])/.test(t) ? `必修${t.match(/必修\s*([一二三四])/)[1]}` : /选择性必修\s*([一二三四])/.test(t) ? `选必${t.match(/选择性必修\s*([一二三四])/)[1]}` : "";
  const key = `${norm(r.textbook_version, r.sub_category_key)}|${term}`;
  const want = r.category_key === "vocabulary" ? "word" : "sync";
  if (covered.get(key)?.has(want)) hit.push(r);
  else keep.push(r);
}
console.log(`覆盖可下线 ${hit.length} 门；未覆盖保留 ${keep.length} 门`);
console.log("保留样例：", keep.slice(0, 8).map((r) => r.title).join(" | "));
if (APPLY && hit.length) {
  const ids = hit.map((r) => r.id);
  for (let i = 0; i < ids.length; i += 500) {
    const chunk = ids.slice(i, i + 500);
    await conn.query(`UPDATE courses SET is_published=0 WHERE id IN (${chunk.map(() => "?").join(",")})`, chunk);
  }
  console.log("已下线", ids.length);
}
await conn.end();
