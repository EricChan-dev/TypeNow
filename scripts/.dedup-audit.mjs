import {config} from 'dotenv'; config({path:'.env.local'});
import mysql from 'mysql2/promise';
import fs from 'node:fs';
const conn = await mysql.createConnection(process.env.DATABASE_URL);
const ids = JSON.parse(fs.readFileSync('db-backup/publish-gate-20261202073618.json','utf8')).passed;
const [rows] = await conn.query(`SELECT c.id, c.title, l.title lt FROM courses c JOIN lessons l ON l.course_id=c.id AND l.deleted_at IS NULL WHERE c.id IN (?)`, [ids]);
const byC = new Map();
for (const r of rows) (byC.get(r.id) ?? byC.set(r.id, {title: r.title, titles: []}).get(r.id)).titles.push(r.lt);
// 书目身份 = 年级册次 + 版本族（去【2026版…】尾巴后归一）
const bookOf = (t) => t.replace(/【2026版课本同步】$/,'').replace(/【/g,'').replace(/】/g,'').replace(/（主编：[^）]+）/g,'').replace(/（PEP）/g,'').trim();
const POISON = /(Unit\s*\d+[^·]*Unit\s*\d+)|(UNIT\s*\d+\s*·\s*p\d)/;
const groups = new Map();
for (const [id, c] of byC) { const b = bookOf(c.title); (groups.get(b) ?? groups.set(b, []).get(b)).push({id, title: c.title, n: c.titles.length, poison: c.titles.filter(t=>POISON.test(t)).length, raw: c.titles.filter(t=>t.includes('正文')).length, canon: c.titles.filter(t=>/ · p\d/.test(t)).length}); }
console.log('=== 重复书组（通过门槛内） ===');
for (const [b, g] of groups) if (g.length > 1) { console.log(b + ':'); for (const x of g) console.log(`  [${x.id.slice(0,8)}] ${x.title} lessons=${x.n} canon=${x.canon} poison=${x.poison} raw=${x.raw}`); }
console.log('=== 毒标题占比>10% 的通过课 ===');
for (const [id, c] of byC) { const p = c.titles.filter(t=>POISON.test(t)).length; if (p / c.titles.length > 0.1) console.log(`[${id.slice(0,8)}] ${c.title} poison=${p}/${c.titles.length}`); }
console.log('=== 正文残留占比>10% 的通过课 ===');
for (const [id, c] of byC) { const p = c.titles.filter(t=>t.includes('正文')).length; if (p / c.titles.length > 0.1) console.log(`[${id.slice(0,8)}] ${c.title} raw=${p}/${c.titles.length}`); }
await conn.end();
