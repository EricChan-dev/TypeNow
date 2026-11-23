#!/usr/bin/env node
/**
 * 把课程标题里的出版社归一成教材体系的版本 key。
 *
 * 为什么需要：导入时用的是「正则顺序匹配」，`外研社版（一年级起点）` 会先命中
 * `一年级起点 → pep`，`人教精通` 落到 `other`，`EEC`/`中职` 又各自成 key，
 * 结果筛选条上出现多个「其他版本」。这里改成「先取【…】里的出版社名，再按
 * 出版社优先级判定」，幂等，可反复跑。
 *
 * 用法：TARGET=<url> node scripts/normalize-course-versions.mjs [--apply]
 */
import { createConnection } from "mysql2/promise";

const APPLY = process.argv.includes("--apply");
const CN = "一二三四五六七八九";

/** 取标题里第一个【…】的内容（兼容全角/半角、嵌套括号）。 */
function publisherOf(title) {
  const m = String(title || "").match(/【([^】]*)】/);
  return (m ? m[1] : String(title || "")).trim();
}

/**
 * 出版社 → 版本 key。
 * 只看【…】里的出版社名；顺序从「具体出版社」到「人教系泛称」，
 * 否则「冀教版 一起点」会被「一起点」抢走判成 pep。
 */
function versionOf(title) {
  const p = publisherOf(title);
  // 标题里可能没有【出版社】（如「外研社（三年级起点）五年级下【单词】」），
  // 所以整串一起匹配；顺序已保证「冀教」先于「人教系」判定。
  const hay = `${p} ${title}`;
  const has = (re) => re.test(hay);

  if (has(/外研|Join\s*In|新交际|孙有中|刘兆义|陈琳/)) return "fltrp";
  if (has(/冀教/)) return "hebei";
  if (has(/译林/)) return "yilin";
  if (has(/北师大/)) return "bnup";
  if (has(/牛津上海/)) return "oxford_sh";
  if (has(/沪外教/)) return "other";
  if (has(/沪教/)) return "shsj";
  if (has(/教科/)) return "jiaoke";
  if (has(/鲁科/)) return "luke";
  if (has(/鲁教/)) return "lujiao";
  if (has(/仁爱/)) return "renai";
  if (has(/科普/)) return "kepu";
  if (has(/北京版/)) return "beijing";
  if (has(/闽教/)) return "fujian";
  if (has(/陕旅/)) return "shanlv";
  if (has(/重大|重庆/)) return "chongqing";
  if (has(/粤人/)) return "yueren";
  // 人教系放最后：PEP / 精通 / 新起点 / 一起点 / 一年级起点 都归人教版
  if (has(/人教|PEP|精通|新起点|一起点|一年级起点/)) return "pep";
  return "other";
}

const conn = await createConnection({ uri: process.env.TARGET || process.env.DATABASE_URL, enableKeepAlive: true });
const [rows] = await conn.query("SELECT id, title, category_key, textbook_version FROM courses WHERE category_key IN ('school_sync','vocabulary')");
const changes = new Map();
let n = 0;
for (const c of rows) {
  const v = versionOf(c.title);
  if (v !== c.textbook_version) {
    n++;
    const k = `${c.textbook_version} → ${v}`;
    changes.set(k, (changes.get(k) || 0) + 1);
    if (process.env.VERBOSE) console.log(`  ${c.textbook_version} → ${v}  ${c.title}`);
    if (APPLY) await conn.query("UPDATE courses SET textbook_version=? WHERE id=?", [v, c.id]);
  }
}
for (const [k, v] of [...changes].sort((a, b) => b[1] - a[1])) console.log(`${k}: ${v}`);
console.log(`${APPLY ? "APPLIED" : "DRY"} changed=${n} scanned=${rows.length}`);
await conn.end();
