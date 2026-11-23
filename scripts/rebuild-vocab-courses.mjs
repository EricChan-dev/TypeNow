#!/usr/bin/env node
/**
 * 重建「课程包」来源的单词课：把「例句课」修回「单词课」。
 *
 * 背景：import-course-packs 当初把课程包的例句写成了单词课正文，词表一条没进库，
 * 结果 99 门已发布的单词课有 94.8% 的行是整句。课程包的 lessons.ndjson 里
 * `words` 是干净的词表（每课时 10–16 个词），这里按词重建：
 *   - 一条词 = 一行 sentences（english=词，chinese=释义）
 *   - 音标/词性/释义优先取 /tmp/word-phonetic-index.json（34k 词，来自 ECDICT）
 *   - 原【例句】课时的句子删前先备份到 data/course-packs/examples-backup/
 *
 * 用法：node scripts/rebuild-vocab-courses.mjs [--apply]；TARGET=... 指定库连接串。
 */
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import mysql from "mysql2/promise";

const APPLY = process.argv.includes("--apply");
const ROOT = process.cwd();
const PACKS_DIR = path.join(ROOT, "data/course-packs");
const BACKUP_DIR = path.join(PACKS_DIR, "examples-backup");
const PHONETIC_FILE = "/tmp/word-phonetic-index.json";

const envText = fs.readFileSync(path.join(ROOT, ".env.local"), "utf8");
const LOCAL_URL = envText
  .split("\n")
  .find((l) => l.startsWith("DATABASE_URL="))
  ?.slice("DATABASE_URL=".length)
  .trim()
  .replace(/^"|"$/g, "");
const conn = await mysql.createConnection({ uri: process.env.TARGET ?? LOCAL_URL });

// 这个索引序列化成「[词, {entry:{english,phonetic,pos,chinese}, count}] 的数组」，
// 不是普通对象；直接对象取值会拿到下标字符串。
const phoneticRaw = fs.existsSync(PHONETIC_FILE)
  ? JSON.parse(fs.readFileSync(PHONETIC_FILE, "utf8"))
  : [];
const phonetic = new Map(
  (Array.isArray(phoneticRaw) ? phoneticRaw : Object.entries(phoneticRaw))
    .map((x) => (Array.isArray(x) ? [String(x[0]).toLowerCase(), x[1]?.entry] : [String(x?.word ?? ""), x?.entry]))
    .filter(([k, v]) => k && v),
);
const lookup = (raw) => {
  const w = String(raw).trim().toLowerCase().replace(/[’']/g, "'");
  return phonetic.get(w) ?? null;
};

const catalog = JSON.parse(fs.readFileSync(path.join(PACKS_DIR, "courses.json"), "utf8"));
const books = Array.isArray(catalog) ? catalog : (catalog.courses ?? []);
const byTitle = new Map(books.filter((b) => b.kind === "word").map((b) => [b.title, b]));

const [courses] = await conn.query(
  `SELECT id, title FROM courses
    WHERE category_key='vocabulary' AND source_name='教材库'`,
);

const stats = { courses: 0, skipped: 0, lessons: 0, words: 0, examplesBackedUp: 0, noPhonetic: 0 };
fs.mkdirSync(BACKUP_DIR, { recursive: true });

for (const course of courses) {
  // 少数课程被人工改过名（如「【冀教版】九年级【2026单词】」），去掉年份标记再查一次。
  const book =
    byTitle.get(course.title) ??
    byTitle.get(course.title.replace(/2026\s*版?/g, "").replace(/【单词】/, "【单词】").trim());
  if (!book) {
    stats.skipped += 1;
    continue;
  }
  const wordLessons = (book.lessons ?? []).filter((l) => (l.words ?? []).length > 0);
  if (!wordLessons.length) {
    stats.skipped += 1;
    continue;
  }

  // 先把现有内容备份出来：里面有大量例句，直接删就没法回头了。
  const [oldLessons] = await conn.query(
    "SELECT id, title, sort_order FROM lessons WHERE course_id=? ORDER BY sort_order",
    [course.id],
  );
  const backup = [];
  for (const l of oldLessons) {
    const [rows] = await conn.query(
      "SELECT english, chinese FROM sentences WHERE lesson_id=? ORDER BY sort_order",
      [l.id],
    );
    backup.push({ lesson: l.title, rows });
  }
  const backupPath = path.join(BACKUP_DIR, `${course.id}.json`);
  if (!fs.existsSync(backupPath)) {
    fs.writeFileSync(backupPath, JSON.stringify({ title: course.title, backup }, null, 0));
    stats.examplesBackedUp += backup.reduce((s, b) => s + b.rows.length, 0);
  }

  const plan = [];
  for (const [i, lesson] of wordLessons.entries()) {
    const seen = new Set();
    const rows = [];
    for (const raw of lesson.words) {
      const word = String(raw).trim();
      const key = word.toLowerCase();
      if (!word || seen.has(key)) continue;
      // 部分课程包的「单词」数组里混进了整句（如译林六下），这些留给例句课，不进单词课。
      if (/[:：]/.test(word) || /[.!?]$/.test(word) || word.split(/\s+/).length > 5) {
        stats.mixedOut = (stats.mixedOut ?? 0) + 1;
        continue;
      }
      seen.add(key);
      const entry = lookup(word);
      if (!entry?.phonetic?.uk && !entry?.phonetic?.us) stats.noPhonetic += 1;
      rows.push({
        english: word,
        chinese: entry?.chinese ?? "",
        words: JSON.stringify([
          {
            english: word,
            phonetic: entry?.phonetic ?? { uk: "", us: "" },
            pos: entry?.pos ?? "",
            chinese: entry?.chinese ?? "",
          },
        ]),
      });
    }
    if (!rows.length) continue;
    plan.push({
      title: lesson.title.replace(/[-－]?\s*【单词】\s*$/g, "").trim() || `Unit ${i + 1}`,
      rows,
    });
  }

  if (!APPLY) {
    console.log(`[dry] ${course.title} → ${plan.length} 课时 / ${plan.reduce((s, p) => s + p.rows.length, 0)} 词`);
  } else {
    await conn.query("DELETE FROM sentences WHERE lesson_id IN (?)", [oldLessons.map((l) => l.id)]);
    await conn.query("DELETE FROM lessons WHERE course_id=?", [course.id]);
    for (const [i, lesson] of plan.entries()) {
      const lessonId = randomUUID();
      await conn.query("INSERT INTO lessons (id, course_id, title, sort_order) VALUES (?,?,?,?)", [
        lessonId,
        course.id,
        lesson.title,
        i + 1,
      ]);
      for (const [j, row] of lesson.rows.entries()) {
        await conn.query(
          "INSERT INTO sentences (id, lesson_id, english, chinese, words, words_count, sort_order) VALUES (?,?,?,?,?,1,?)",
          [randomUUID(), lessonId, row.english, row.chinese, row.words, j + 1],
        );
      }
    }
    console.log(`[done] ${course.title} → ${plan.length} 课时 / ${plan.reduce((s, p) => s + p.rows.length, 0)} 词`);
  }
  stats.courses += 1;
  stats.lessons += plan.length;
  stats.words += plan.reduce((s, p) => s + p.rows.length, 0);
}

console.log(JSON.stringify(stats, null, 1));
await conn.end();
