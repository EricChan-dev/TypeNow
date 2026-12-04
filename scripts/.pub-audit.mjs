import {config} from 'dotenv'; config({path:'.env.local'});
import mysql from 'mysql2/promise';
import fs from 'fs';
const conn = await mysql.createConnection(process.env.DATABASE_URL);
const [rows] = await conn.query(`
  SELECT c.id, c.title, COUNT(l.id) AS lessons,
    SUM(CASE WHEN l.title LIKE '正文%' THEN 1 ELSE 0 END) AS rawTitles
  FROM courses c LEFT JOIN lessons l ON l.course_id=c.id AND l.deleted_at IS NULL
  WHERE c.edition_tag='2026' AND c.title LIKE '%【2026版课本同步】' AND c.is_published=0 AND c.deleted_at IS NULL
  GROUP BY c.id`);
const [ls] = await conn.query(`
  SELECT l.course_id, l.title FROM lessons l
  JOIN courses c ON c.id=l.course_id
  WHERE c.edition_tag='2026' AND c.title LIKE '%【2026版课本同步】' AND c.is_published=0 AND c.deleted_at IS NULL AND l.deleted_at IS NULL`);
const maxPage = {};
for (const r of ls) {
  const m = /p(\d+)(?:-\d+)?\s*$/.exec(r.title);
  if (m) { const p = +m[1]; if (!maxPage[r.course_id] || p > maxPage[r.course_id]) maxPage[r.course_id] = p; }
}
const plans = fs.readdirSync('db-backup').filter(f=>f.startsWith('retitle-plan-')).sort();
const plan = JSON.parse(fs.readFileSync('db-backup/'+plans[plans.length-1],'utf8'));
const book = {};
for (const b of plan.plan||[]) {
  const id = b.course?.id; if (!id || !Array.isArray(b.bodyPages)) continue;
  book[id] = b; // 多年度条目同课，任取
}
const canon = {}; const info = {};
for (const r of rows) {
  const mp = maxPage[r.id] ?? 0, raw = +r.rawTitles;
  const b = book[r.id];
  const be = b ? b.bodyPages[1] : null;
  const mapped = b ? b.stats.mapped : null;
  info[r.id] = {title:r.title, lessons:+r.lessons, maxP:mp, raw, be, mapped};
  // canonical: plan 命中优先，其次 maxP 高者
  if (!canon[r.title]) canon[r.title] = r.id;
  else {
    const cur = info[canon[r.title]];
    const better = (b?1:0) > (book[cur.id]?1:0) || ((b?1:0)===(book[cur.id]?1:0) && mp > cur.maxP);
    if (better) canon[r.title] = r.id;
  }
}
const publish=[], dup=[], trunc=[], rawAll=[], noPdf=[];
for (const r of rows) {
  const v = info[r.id];
  const isCanon = canon[r.title] === r.id;
  if (!isCanon) { dup.push(v); continue; }
  if (!book[r.id]) { noPdf.push(v); continue; }
  if (v.maxP < v.be - 5) { trunc.push(v); continue; }
  if (v.raw >= v.lessons) { rawAll.push(v); continue; }
  publish.push(v);
}
console.log(`同步课总数 ${rows.length} | 可发布 ${publish.length} | 重复课 ${dup.length} | 残缺 ${trunc.length} | 全raw ${rawAll.length} | 无PDF ${noPdf.length}`);
console.log('\n== 可发布(抽样前8) =='); publish.slice(0,8).forEach(v=>console.log(`${v.title} | lessons=${v.lessons} maxP=${v.maxP} bodyEnd=${v.be} raw=${v.raw} map=${book[book[v.title]?0:0]?'':''}${''}`));
console.log('\n== 重复课(全部) =='); dup.forEach(v=>console.log(`${v.title} | lessons=${v.lessons} maxP=${v.maxP} raw=${v.raw}`));
console.log('\n== 残缺(全部) =='); trunc.forEach(v=>console.log(`${v.title} | lessons=${v.lessons} maxP=${v.maxP} bodyEnd=${v.be} raw=${v.raw}`));
console.log('\n== 全raw(全部) =='); rawAll.forEach(v=>console.log(`${v.title} | lessons=${v.lessons} maxP=${v.maxP}`));
console.log('\n== 无PDF(全部) =='); noPdf.forEach(v=>console.log(`${v.title} | lessons=${v.lessons} maxP=${v.maxP} raw=${v.raw}`));
fs.writeFileSync('/tmp/publish-list.json', JSON.stringify(publish.map(v=>v.id)));
await conn.end();
