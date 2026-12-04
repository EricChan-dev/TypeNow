import {config} from 'dotenv'; config({path:'.env.local'});
import mysql from 'mysql2/promise';
import fs from 'node:fs';
const conn = await mysql.createConnection(process.env.DATABASE_URL);
const [rows] = await conn.query(`SELECT id, title FROM courses WHERE deleted_at IS NULL AND (source_name='教材库' OR title LIKE '%外研社版（主编：陈琳）%')`);
const pdfIds = new Set([
  '477e25d3-23fb-41cc-839d-4e3cb94561f1','48f582d9-ddab-46d7-ace6-9b557c82286e','e8f37bca-6256-4a1c-99c6-a4ef6ff9fa8c',
  'e9936ec3-8770-4f05-8a51-918310260bfd','dec5464e-29f8-44c9-b652-ad86e610b997','96e4a60a-33bf-4d1d-80bb-e82f6979ac33',
  '970bb363-0beb-493c-afc9-6d2dc651431d',
]);
const [pdfCourses] = await conn.query(`SELECT id, title FROM courses WHERE deleted_at IS NULL AND id IN (?)`, [[...pdfIds]]);
const byId = new Map();
for (const r of [...rows, ...pdfCourses]) byId.set(r.id, r.title);
const stageOf = (t) => /七年级|八年级|九年级/.test(t) ? 'junior' : /高中|必修/.test(t) ? 'senior' : 'primary';
const batch = [...byId.entries()].map(([id, title]) => ({ id, title, stage: stageOf(title) }));
fs.writeFileSync('.covers-build/title-covers/batch-jlb270.json', JSON.stringify(batch));
console.log('batch 共', batch.length, '门 → .covers-build/title-covers/batch-jlb270.json');
const st = batch.reduce((a,b)=>((a[b.stage]=(a[b.stage]||0)+1),a),{});
console.log('stage 分布:', JSON.stringify(st));
await conn.end();
