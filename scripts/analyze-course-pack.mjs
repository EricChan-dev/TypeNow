// 分析 data/course-packs/<packId>/ 下的课程包抓取结果：清洗零宽水印、统计、与我们同册课程比对。
// 用法：node scripts/analyze-pack-pack.mjs [packId] [ourCourseId]
import fs from "node:fs";
import { SITE, API, COOKIE_NAME, COOKIE_VALUE, ASSET_HOST } from "./pack-source.mjs";
import path from "node:path";

const PACK = process.argv[2] || "ls0otubs4i4xc905gb3lp2j4";
const OUR = process.argv[3] || "16750121-644f-4ad9-b2dc-8ccaae4d6e19";
const DIR = path.join(process.cwd(), "data/course-packs", PACK);

// 课程包在首个 token 后插入 U+200B..U+200D/U+2060 等零宽串做用户水印，必须清掉再比对。
const ZW = /[\u200B-\u200F\u2060-\u2064\uFEFF\u00AD\u180E]/g;
const clean = (s) => String(s ?? "").replace(ZW, "").replace(/\s+/g, " ").trim();
const key = (s) => clean(s).toLowerCase().replace(/[^a-z0-9']+/g, " ").trim();

const files = fs.readdirSync(DIR).filter((f) => /^\d{2}\.json$/.test(f)).sort();
const lessons = [];
let totalSentences = 0;
const rows = [];

for (const f of files) {
  const d = JSON.parse(fs.readFileSync(path.join(DIR, f), "utf8"));
  const order = Number(f.slice(0, 2));
  const title = clean(d.course?.title);
  const sentences = (d.sentences || []).map((s) => ({
    en: clean(s.content || s.english),
    zh: clean(s.chinese),
    words: (s.wordDetails || []).map((w) => ({ w: clean(w.word), pos: w.pos, uk: clean(w.phonetic?.uk), us: clean(w.phonetic?.us), def: clean(w.definition) })),
  }));
  const contentPath = path.join(DIR, `${f.slice(0, 2)}.content.json`);
  let words = [];
  if (fs.existsSync(contentPath)) {
    const c = JSON.parse(fs.readFileSync(contentPath, "utf8"));
    words = (c.sentences || []).map((s) => clean(s.content)).filter(Boolean);
  }
  const kind = /【单词】/.test(title) ? "word" : "sentence";
  lessons.push({ order, title, kind, sentenceCount: sentences.length, wordCount: words.length });
  for (const s of sentences) rows.push([order, title, s.en, s.zh]);
  // 回写清洗后的单课数据，供后续使用
  fs.writeFileSync(path.join(DIR, `${f.slice(0, 2)}.clean.json`), JSON.stringify({ order, title, kind, sentences, words }, null, 1));
}

const csv = [["order", "lesson", "english", "chinese"], ...rows]
  .map((r) => r.map((x) => `"${String(x).replace(/"/g, '""')}"`).join(","))
  .join("\n");
fs.writeFileSync(path.join(DIR, "sentences.csv"), csv);

// 与我们同册课程逐句比对
let ours = [];
let oursKeys = [];
try {
  const { default: mysql } = await import("mysql2/promise");
  const url = process.env.DATABASE_URL;
  if (url) {
    const conn = await mysql.createConnection({ uri: url, connectTimeout: 8000 });
    const [rs] = await conn.query(
      `SELECT s.english FROM sentences s JOIN lessons l ON l.id = s.lesson_id WHERE l.course_id = ? ORDER BY l.sort_order, s.sort_order`,
      [OUR]
    );
    ours = rs.map((r) => clean(r.english));
    oursKeys = ours.map(key);
    await conn.end();
  }
} catch (e) {
  console.error("DB 查询失败（跳过比对）：", e.message);
}

const oursSet = new Set(oursKeys);
const theirKeys = new Set(rows.map((r) => key(r[2])));
const hit = [...theirKeys].filter((k) => oursSet.has(k));
const miss = [...theirKeys].filter((k) => !oursSet.has(k));
const extra = [...oursSet].filter((k) => !theirKeys.has(k));

const summary = {
  packId: PACK,
  lessonCount: lessons.length,
  sentenceLessons: lessons.filter((l) => l.kind === "sentence").length,
  wordLessons: lessons.filter((l) => l.kind === "word").length,
  totalSentences: rows.length,
  avgPerSentenceLesson: +(rows.length / Math.max(1, lessons.filter((l) => l.kind === "sentence").length)).toFixed(1),
  avgPerLesson: +(rows.length / Math.max(1, lessons.length)).toFixed(1),
  words: lessons.filter((l) => l.kind === "word").map((l) => ({ order: l.order, title: l.title, wordCount: l.wordCount })),
  ourCourse: OUR,
  ourSentences: ours.length,
  theirUnique: theirKeys.size,
  overlap: hit.length,
  overlapPct: +((hit.length / Math.max(1, theirKeys.size)) * 100).toFixed(1),
  onlyTheirs: miss.length,
  onlyOurs: extra.length,
  containInOurs: 0,
  containPct: 0,
  lessons,
};
fs.writeFileSync(path.join(DIR, "summary.json"), JSON.stringify(summary, null, 1));
if (ours.length) {
  const contain = [...theirKeys].filter((k) => oursKeys.some((o) => o.includes(k))).length;
  summary.containInOurs = contain;
  summary.containPct = +((contain / Math.max(1, theirKeys.size)) * 100).toFixed(1);
  fs.writeFileSync(path.join(DIR, "summary.json"), JSON.stringify(summary, null, 1));
}
console.log(JSON.stringify({ ...summary, lessons: undefined, words: undefined }, null, 1));
console.log("示例（他们独有的前 8 条）：");
for (const k of miss.slice(0, 8)) console.log("  -", k);
console.log("示例（我们独有的前 5 条）：");
for (const k of extra.slice(0, 5)) console.log("  +", k);
