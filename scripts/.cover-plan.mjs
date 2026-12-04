import {config} from 'dotenv'; config({path:'.env.local'});
import mysql from 'mysql2/promise';
import fs from 'fs';
const conn = await mysql.createConnection(process.env.DATABASE_URL);
const [rows] = await conn.query(`SELECT c.id, c.title, c.cover_url FROM courses c
  WHERE c.edition_tag='2026' AND c.category_key='school_sync' AND c.deleted_at IS NULL`);
const byUrl = {};
for (const r of rows) { const brand = r.title.split('】')[0]+'】'; (byUrl[r.cover_url] ||= []).push(brand); }
const wrong = rows.filter(r => new Set(byUrl[r.cover_url]).size > 1);
const OUT = '.covers-build/title-covers';
const have = new Set(fs.readdirSync(OUT).filter(f=>f.startsWith('cover-')&&f.endsWith('.webp')).map(f=>f.slice(6,-5)));
const haveScene = new Set(fs.readdirSync(OUT).filter(f=>f.startsWith('scene-')&&f.endsWith('.webp')).map(f=>f.slice(6,-5)));
const batch = JSON.parse(fs.readFileSync(`${OUT}/batch-textbook.json`,'utf8'));
const batchIds = new Set(batch.map(x=>x.id));
const ready = [], missing = [], notInBatch = [];
for (const r of wrong) {
  const line = {id: r.id, title: r.title};
  if (have.has(r.id)) ready.push(line);
  else if (batchIds.has(r.id)) missing.push(line);
  else notInBatch.push(line);
}
console.log(`46 门错封面中：已有成品图 ${ready.length} / 在批量清单待生成 ${missing.length} / 不在批量清单 ${notInBatch.length}`);
console.log('--- 已有成品:', ready.map(r=>r.title.replace(/【|】|2026版课本同步/g,'')).join(', ') || '(无)');
console.log('--- 待生成:', missing.map(r=>r.title.replace(/【|】|2026版课本同步/g,'')).join(', ') || '(无)');
console.log('--- 不在清单:', notInBatch.map(r=>r.title.replace(/【|】|2026版课本同步/g,'')).join(', ') || '(无)');
// 检查已有成品的场景是否同册同版本（防止旧图对错册）——列出成品图对应的批量子系列标题
const readyBatch = batch.filter(x=>have.has(x.id)).map(x=>x.title.replace(/【|】|2026版课本同步/g,''));
console.log('--- 批量清单中已有成品图对应标题:', readyBatch.slice(0,30).join(', '), readyBatch.length>30?`…共${readyBatch.length}`:'');
await conn.end();
