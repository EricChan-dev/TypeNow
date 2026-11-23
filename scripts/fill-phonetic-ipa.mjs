#!/usr/bin/env node
// 用离线 IPA 词典补 words[].phonetic：临时表 + UPDATE JOIN，避免逐行 UPDATE（逐行 1500 条/页 太慢）。
import fs from "node:fs";
import mysql from "mysql2/promise";

const RAW = JSON.parse(fs.readFileSync(process.argv[2] ?? "/tmp/ipa.json", "utf8"));
// 大小写/弯引号归一：词典 key 保留原大小写（No / I），句子里查的是小写，必须两边统一，
// 否则最常见的 No/What/I/We 反而永远补不上。
const key = (w) => String(w ?? "").toLowerCase().replace(/[’‘]/g, "'").trim();
const MAP = new Map();
for (const [k, v] of Object.entries(RAW)) if (!MAP.has(key(k))) MAP.set(key(k), v);
const conn = () => mysql.createConnection({ uri: process.env.DATABASE_URL, enableKeepAlive: true });
const SRC = `(c.source_name = '教材库' OR c.title LIKE '%2026版课本同步%')`;
const miss = (w) => !w.phonetic || (typeof w.phonetic === "object" && !w.phonetic.uk && !w.phonetic.us);

const c = await conn();
await c.query(`CREATE TEMPORARY TABLE IF NOT EXISTS tmp_words (id VARCHAR(36) PRIMARY KEY, words JSON)`);
let lastId = "0", scanned = 0, updated = 0;
for (;;) {
  const [rows] = await c.query(
    `SELECT s.id, s.words FROM sentences s JOIN lessons l ON l.id = s.lesson_id JOIN courses c ON c.id = l.course_id
     WHERE ${SRC} AND s.id > ? ORDER BY s.id LIMIT 1500`, [lastId]);
  if (!rows.length) break;
  lastId = rows[rows.length - 1].id;
  const ups = [];
  for (const r of rows) {
    scanned++;
    const words = Array.isArray(r.words) ? r.words : [];
    let changed = false;
    const next = words.map((w) => {
      if (!miss(w)) return w;
      const p = MAP.get(key(w.english));
      if (!p) return w;
      changed = true;
      return { ...w, phonetic: { uk: p, us: p } };
    });
    if (changed) ups.push([r.id, JSON.stringify(next)]);
  }
  if (ups.length) {
    for (let i = 0; i < ups.length; i += 300) {
      const chunk = ups.slice(i, i + 300);
      await c.query(`REPLACE INTO tmp_words (id, words) VALUES ${chunk.map(() => "(?,?)").join(",")}`, chunk.flat());
    }
    const [res] = await c.query(`UPDATE sentences s JOIN tmp_words t ON t.id = s.id SET s.words = t.words`);
    updated += res.affectedRows;
    await c.query(`TRUNCATE TABLE tmp_words`);
  }
  if (scanned % 30000 < 1500) console.log(`扫描 ${scanned} 更新 ${updated}`);
}
console.log("DONE", { scanned, updated });
await c.end();
