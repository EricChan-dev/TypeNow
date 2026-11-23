#!/usr/bin/env node
// 外部课程包 → 生产库。一门教材 = 句子课（school_sync）+ 单词课（vocabulary）。
// 封面统一转存到自家 OSS（不引用外站地址），source_name 用中性的「教材库」。
import fs from "node:fs";
import path from "node:path";
import { createHmac } from "node:crypto";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import mysql from "mysql2/promise";

const APPLY = process.argv.includes("--apply");
const LIMIT = Number((process.argv.find((a) => a.startsWith("--limit=")) || "").split("=")[1] || 0);
const DIR = "data/course-packs";
const courses = JSON.parse(fs.readFileSync(path.join(DIR, "courses.json"), "utf8"));
const SOURCE_NAME = "教材库";

const BUCKET = process.env.OSS_BUCKET || "typenow-covers";
const OSS_ENDPOINT = `${BUCKET}.oss-cn-hangzhou.aliyuncs.com`;
const CDN_BASE = process.env.OSS_COVER_BASE || "https://cdn.typenow.cn";
const akId = process.env.ALIYUN_ACCESS_KEY_ID?.trim();
const akSecret = process.env.ALIYUN_ACCESS_KEY_SECRET?.trim();

function ossAuth(verb, key, contentType, date) {
  const resource = `/${BUCKET}/${key}`;
  const sts = `${verb}\n\n${contentType}\n${date.toUTCString()}\n${resource}`;
  return `OSS ${akId}:${createHmac("sha1", akSecret).update(sts).digest("base64")}`;
}

async function putObject(key, body, contentType) {
  const date = new Date();
  const res = await fetch(`https://${OSS_ENDPOINT}/${key}`, {
    method: "PUT",
    headers: { Date: date.toUTCString(), Authorization: ossAuth("PUT", key, contentType, date), "Content-Type": contentType, "Cache-Control": "public, max-age=31536000, immutable" },
    body,
  });
  if (res.status !== 200) throw new Error(`PUT ${key} → ${res.status}`);
}

async function mirrorCover(url, id) {
  if (!url) return null;
  if (!akId || !akSecret) return null;
  const res = await fetch(url);
  if (res.status !== 200) return null;
  const buf = Buffer.from(await res.arrayBuffer());
  const ext = (url.split(".").pop() || "png").toLowerCase();
  const src = `/tmp/cover-${id}.${ext}`;
  const out = `/tmp/cover-${id}.webp`;
  fs.writeFileSync(src, buf);
  execFileSync("cwebp", ["-quiet", "-q", "86", src, "-o", out]);
  await putObject(`courses/${id}.webp`, fs.readFileSync(out), "image/webp");
  return `${CDN_BASE}/courses/${id}.webp`;
}

function wordsJson(w) {
  if (!Array.isArray(w)) return null;
  const out = w.map((x) => ({
    english: x.w || x.english,
    phonetic: (x.uk || x.us || "").replace(/^\/|\/$/g, "") || null,
    pos: x.pos || null,
    chinese: x.def || null,
  })).filter((x) => x.english);
  return out.length ? out : null;
}

/**
 * 版本 key 归一表。
 *
 * 前端只认 src/lib/textbook-taxonomy.ts 里登记的 17 个 key，其余一律显示成
 * 「其他版本」——一个未登记的 key 就是筛选条上一个重复按钮（2026-11-22 线上
 * 出现了一排「其他版本」，正是这个原因）。所以入库前必须先并表；
 * 真要新增出版社，先在 taxonomy 里登记，再加到这里。
 */
const VERSION_ALIAS = {
  fltrp_sun: "fltrp", fltrp_chen: "fltrp", fltrp_liu: "fltrp", fltrp54: "fltrp",
  pep_start1: "pep", "人教新版": "pep",
  shsj54: "shsj", jiaoke54: "jiaoke", lujiao54: "lujiao", luke54: "luke",
  minjiao: "fujian", shaanlv: "shanlv", chongda: "chongqing",
  lujiao_xiangjiao: "lujiao", jiaoke_gong: "jiaoke",
  yuejiao_huwai: "other", chuanjiao: "other", jieli: "other", xiangshao: "other",
  liaoshida: "other", huwai: "other", datong: "other", tsinghua: "other",
};
const normVersion = (v) => VERSION_ALIAS[v] ?? v;

async function main() {
  const conn = await mysql.createConnection(process.env.DATABASE_URL);
  let madeCourses = 0, madeLessons = 0, madeSentences = 0, skipped = 0;
  const todo = LIMIT ? courses.slice(0, LIMIT) : courses;
  for (const c of todo) {
    const [exists] = await conn.query("SELECT id FROM courses WHERE title=? AND source_name=? LIMIT 1", [c.title, SOURCE_NAME]);
    if (exists.length) { skipped++; continue; }
    const lessonCount = c.lessons.length;
    const rowCount = c.lessons.reduce((a, l) => a + l.sentences.length, 0);
    if (!APPLY) {
      console.log(`[dry] ${c.kind} ${c.title} v=${c.version} g=${c.grade} lessons=${lessonCount} rows=${rowCount}`);
      madeCourses++; madeLessons += lessonCount; madeSentences += rowCount;
      continue;
    }
    const cid = randomUUID();
    let coverUrl = null;
    try { coverUrl = await mirrorCover(c.cover, cid); } catch (e) { console.error("cover fail", c.title, String(e.message).slice(0, 80)); }
    const desc = c.kind === "sync"
      ? `按教材页序编排，共 ${lessonCount} 课时、${rowCount} 句；每课时对应一个单元板块，和课本翻页一致。`
      : `按单元归并的单词与例句，共 ${lessonCount} 课时、${rowCount} 条。`;
    await conn.query(
      "INSERT INTO courses (id, title, description, cover_url, source, source_name, category_key, sub_category_key, textbook_version, is_published, learner_count) VALUES (?,?,?,?,?,?,?,?,?,?,0)",
      [cid, c.title, desc, coverUrl, "official", SOURCE_NAME, c.kind === "sync" ? "school_sync" : "vocabulary", c.grade, normVersion(c.version), 1],
    );
    madeCourses++;
    let order = 0;
    for (const l of c.lessons) {
      order++;
      const lid = randomUUID();
      await conn.query("INSERT INTO lessons (id, course_id, title, sort_order) VALUES (?,?,?,?)", [lid, cid, l.title, order]);
      madeLessons++;
      let sorder = 0;
      const values = [];
      for (const s of l.sentences) {
        sorder++;
        const wj = wordsJson(s.words);
        const wc = s.en ? s.en.split(/\s+/).filter(Boolean).length : null;
        values.push([randomUUID(), s.zh || "", s.en, wc, lid, sorder, wj ? JSON.stringify(wj) : null]);
        madeSentences++;
      }
      for (let i = 0; i < values.length; i += 300) {
        const chunk = values.slice(i, i + 300);
        await conn.query(
          `INSERT INTO sentences (id, chinese, english, words_count, lesson_id, sort_order, words) VALUES ${chunk.map(() => "(?,?,?,?,?,?,?)").join(",")}`,
          chunk.flat(),
        );
      }
    }
    console.log(`[ok] ${c.title} lessons=${lessonCount} rows=${rowCount}`);
  }
  await conn.end();
  console.log(`DONE courses=${madeCourses} lessons=${madeLessons} sentences=${madeSentences} skipped=${skipped} apply=${APPLY}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
