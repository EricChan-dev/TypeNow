/**
 * 用本地 ECDICT 词库给新导入课程的 `words[].phonetic` 补音标。
 * 为什么不用 AI：音标是查表问题，ECDICT 已有 3.3 万词，成本 0 且不会编。
 * 写入 `{uk, us}` 两栏同值（ECDICT 单栏音标），仅补缺，幂等可重跑。
 * 用法：tsx scripts/fill-phonetic-ecdict.mts [--limit=20000]
 */
import mysql from "mysql2/promise";
import { lookupEcdict } from "../src/lib/ecdict";

const args = new Map(process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, "").split("="); return [k, v ?? "1"]; }));
const LIMIT = Number(args.get("limit") ?? 1_000_000);

const conn = async () => mysql.createConnection({ uri: process.env.DATABASE_URL!, enableKeepAlive: true });

const SRC = `(c.source_name = '教材库' OR c.title LIKE '%2026版课本同步%')`;

const c0 = await conn();
const [stats] = await c0.query<any[]>(
  `SELECT COUNT(*) n FROM sentences s JOIN lessons l ON l.id = s.lesson_id JOIN courses c ON c.id = l.course_id WHERE ${SRC}`
);
console.log("待处理句子", stats[0].n);
await c0.end();

let lastId = 0, updated = 0, scanned = 0;
const missing = (w: any) => !w.phonetic || (typeof w.phonetic === "object" && !w.phonetic.uk && !w.phonetic.us);

for (;;) {
  if (scanned >= LIMIT) break;
  const c = await conn();
  const [rows] = await c.query<any[]>(
    `SELECT s.id, s.words FROM sentences s JOIN lessons l ON l.id = s.lesson_id JOIN courses c2 ON c2.id = l.course_id
     WHERE ${SRC.replace(/\bc\b/g, "c2")} AND s.id > ? ORDER BY s.id LIMIT 2000`,
    [lastId]
  );
  await c.end();
  if (!rows.length) break;
  lastId = rows[rows.length - 1].id;
  const updates: Array<[string, number]> = [];
  for (const r of rows) {
    scanned++;
    const words = Array.isArray(r.words) ? r.words : [];
    if (!words.some(missing)) continue;
    let changed = false;
    const next = words.map((w: any) => {
      if (!missing(w)) return w;
      const e = lookupEcdict(w.english);
      if (!e?.phonetic) return w;
      changed = true;
      return { ...w, phonetic: { uk: e.phonetic, us: e.phonetic } };
    });
    if (changed) updates.push([JSON.stringify(next), r.id]);
  }
  if (updates.length) {
    const w = await conn();
    for (const [json, id] of updates) await w.query("UPDATE sentences SET words = ? WHERE id = ?", [json, id]);
    await w.end();
    updated += updates.length;
  }
  console.log(`扫描 ${scanned} 更新 ${updated}`);
}
console.log("DONE updated", updated);
