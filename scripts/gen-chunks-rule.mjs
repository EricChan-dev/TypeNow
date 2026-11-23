#!/usr/bin/env node
// 规则切分 chunks：把句子切成 2–5 个短语块，供「拆句重组」的 DP 铺满整句。
// 为什么不用 AI：chunks 只要求「连续片段 + 能铺满 + 有中文提示」，规则切短语足够，
// 289k 句过模型要几百块且慢；规则切完，切碎的长句再单独补。
import mysql from "mysql2/promise";

const DRY = process.argv.includes("--dry");
const LIMIT = Number((process.argv.find((a) => a.startsWith("--limit=")) ?? "").split("=")[1] ?? 1e9);

/** 在这些词前断句：介词、连词、关系词、从属连词。 */
const BREAK = new Set(["in","on","at","to","for","of","with","by","from","into","about","over","under","between","through","after","before","during","without","within","along","around","across","behind","below","above","near","off","upon","toward","towards","and","or","but","because","if","when","while","that","which","who","where","how","what","than","so","as","until","unless","though","although","since"]);
/** 中文提示里丢掉的虚词释义（冠词、代词、系动词这类拼进短语读不通）。 */
const DROP = new Set(["定冠词","不定冠词","的","是","在...里","和","与"]);

const conn = () => mysql.createConnection({ uri: process.env.DATABASE_URL, enableKeepAlive: true });
const ONLY_SINGLE = process.argv.includes("--single");
// --category=practical 用于给旧库的隐藏课补 chunks（不传则只处理本轮的 2026 新课）。
const CATEGORY = (process.argv.find((a) => a.startsWith("--category=")) ?? "").split("=")[1];
const SRC = (CATEGORY
  ? `c.category_key='${CATEGORY}' AND c.is_published=0 AND `
  : `(c.source_name='教材库' OR c.title LIKE '%2026版课本同步%') AND `) +
  (ONLY_SINGLE ? `(s.chunks IS NULL OR JSON_LENGTH(s.chunks) <= 1)` : `s.chunks IS NULL`);

function tokenize(en) {
  return String(en).split(/\s+/).filter(Boolean);
}
const norm = (t) => t.toLowerCase().replace(/^[^a-z0-9']+|[^a-z0-9']+$/g, "");

function split(tokens) {
  const parts = [];
  let cur = [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    const w = norm(t);
    const prevEndsComma = i > 0 && /[,;:]$/.test(tokens[i - 1]);
    const shouldBreak = i > 0 && (prevEndsComma || (BREAK.has(w) && cur.length >= 2 && tokens.length > 3));
    if (shouldBreak && cur.length) { parts.push(cur); cur = [t]; } else cur.push(t);
  }
  if (cur.length) parts.push(cur);
  if (parts.length === 1 && tokens.length >= 3) {
    const mid = Math.ceil(tokens.length / 2);
    return [tokens.slice(0, mid), tokens.slice(mid)];
  }
  return parts;
}

function chineseOf(part, wordMap) {
  return part.map((t) => {
    const g = wordMap.get(norm(t));
    if (!g || DROP.has(g)) return "";
    return g.replace(/（.*?）/g, "").replace(/^[a-z]+\.\s*/i, "").trim();
  }).filter(Boolean).join("");
}

const c0 = await conn();
const [rows] = await c0.query(
  `SELECT s.id, s.english, s.words FROM sentences s JOIN lessons l ON l.id=s.lesson_id JOIN courses c ON c.id=l.course_id
   WHERE ${SRC} ORDER BY s.id LIMIT ?`, [LIMIT]);
console.log("待处理", rows.length);
if (DRY) {
  for (const r of rows.slice(0, 8)) {
    const wm = new Map((r.words ?? []).map((w) => [String(w.english).toLowerCase(), w.chinese]));
    const parts = split(tokenize(r.english));
    console.log(r.english, "=>", parts.map((p) => `[${p.join(" ")}|${chineseOf(p, wm)}]`).join(" "));
  }
  await c0.end();
  process.exit(0);
}
await c0.end();

let done = 0;
const c = await conn();
await c.query(`CREATE TEMPORARY TABLE IF NOT EXISTS tmp_chunks (id VARCHAR(36) PRIMARY KEY, chunks JSON)`);
for (let i = 0; i < rows.length; i += 500) {
  const slice = rows.slice(i, i + 500);
  const vals = [];
  for (const r of slice) {
    const wm = new Map((r.words ?? []).map((w) => [String(w.english).toLowerCase(), w.chinese]));
    const parts = split(tokenize(r.english));
    vals.push([r.id, JSON.stringify(parts.map((p, k) => ({ text: p.join(" "), order: k + 1, chinese: chineseOf(p, wm) })))]);
  }
  await c.query(`REPLACE INTO tmp_chunks (id, chunks) VALUES ${vals.map(() => "(?,?)").join(",")}`, vals.flat());
  const [res] = await c.query(`UPDATE sentences s JOIN tmp_chunks t ON t.id = s.id SET s.chunks = t.chunks`);
  done += res.affectedRows;
  await c.query(`TRUNCATE TABLE tmp_chunks`);
  if (done % 20000 < 500) console.log("更新", done);
}
console.log("DONE", done);
await c.end();
