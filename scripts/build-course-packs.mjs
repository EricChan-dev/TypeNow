#!/usr/bin/env node
// 把 data/course-packs/<packId>/ 的抓取结果归并成「书级课程」清单：一本教材 = 一门句子课 + 一门单词课。
// 课程包把每个单元的【单词】【例句】也做成独立课时，这里把它们从句子课里摘出来，
// 按书聚合成单词课，避免「打个单词课点进去全是句子」。
import fs from "node:fs";
import path from "node:path";

const ROOT = "data/course-packs";
const packs = JSON.parse(fs.readFileSync(path.join(ROOT, "packs.json"), "utf8"));
const list = Array.isArray(packs) ? packs : packs.packs;

const EDITION_MAP = [
  [/人教\s*PEP/i, "pep"], [/人教精通/, "pep_jt"], [/人教新起点/, "pep_start1"], [/人教大同/, "datong"],
  [/人教版/, "pep"], [/一年级起点|一起点\s*新交际/, "pep_start1"],
  [/外研版.*Join\s*In/i, "join_in"], [/外研版\s*新交际|新交际/, "fltrp_new"],
  [/外研版.*三起|外研版（三年级起点）|外研社版/, "fltrp"], [/外研版/, "fltrp"],
  [/译林/, "yilin"], [/北师大/, "bnup"], [/北京版/, "beijing"],
  [/冀教版/, "hebei"], [/清华/, "tsinghua"], [/科普版/, "kepu"], [/仁爱/, "renai"],
  [/湘少/, "xiangshao"], [/湘鲁/, "xianglu"], [/闽教/, "minjiao"], [/陕旅/, "shaanlv"],
  [/粤人/, "yueren"], [/粤教沪外教/, "yuejiao_huwai"], [/川教/, "chuanjiao"],
  [/重大/, "chongda"], [/接力/, "jieli"], [/辽师大/, "liaoshida"],
  [/鲁科版（五四制）|鲁科五四/, "luke54"], [/鲁科/, "luke"],
  [/鲁教版（五四制）|鲁教版五四制/, "lujiao54"], [/鲁教湘教/, "lujiao_xiangjiao"], [/鲁教/, "lujiao"],
  [/沪外教/, "huwai"], [/沪教版（五四制）/, "shsj54"], [/沪教版/, "shsj"],
  [/教科外研版（五四制）/, "jiaoke_waiyan54"], [/教科版（五四制）/, "jiaoke54"], [/教科版/, "jiaoke"],
  [/EEC/i, "eec"], [/中职/, "vocational"],
];

function parseTitle(title) {
  const t = String(title || "").trim();
  let edition = (t.match(/^【([^】]+)】/) || [])[1] || "";
  let body = edition ? t.slice(t.indexOf("】") + 1) : t;
  if (!edition) {
    const m = body.match(/^(.*?)(?=(?:[一二三四五六七八九]年级|高中|中职|必修|选择性必修))/);
    edition = (m && m[1]) || body.slice(0, 6);
    body = body.slice(edition.length);
  }
  edition = edition.replace(/^中职英语/, "中职").trim();
  let grade = null;
  const g = body.match(/([一二三四五六七八九])年级(上|下)?册?/);
  if (g) grade = `grade_${"一二三四五六七八九".indexOf(g[1]) + 1}`;
  if (/高中/.test(body)) grade = "high_school";
  if (/中职/.test(body)) grade = "vocational";
  let term = null;
  if (/上册/.test(body)) term = "上";
  else if (/下册/.test(body)) term = "下";
  else if (/全一册/.test(body)) term = "全";
  else if (/必修\s*([一二三四])/.test(body)) term = `必修${body.match(/必修\s*([一二三四])/)[1]}`;
  else if (/选择性必修\s*([一二三四])/.test(body)) term = `选必${body.match(/选择性必修\s*([一二三四])/)[1]}`;
  const kind = /单词|词汇|必掌握单词/.test(body) ? "word" : "sync";
  const hasExample = /带例句|例句/.test(body);
  const version = (EDITION_MAP.find(([re]) => re.test(edition)) || [null, slug(edition)])[1];
  return { edition, version, grade, term, kind, hasExample, body };
}

function slug(s) {
  const m = { "EEC版": "eec" };
  return m[s] || s.replace(/[（）()·\s]/g, "").toLowerCase() || "other";
}

function bookKey(p) {
  const parsed = parseTitle(p.title);
  return [parsed.version, parsed.grade || "na", parsed.term || "na"].join("|");
}

const index = [];
for (const p of list) {
  const dir = path.join(ROOT, p.id);
  const metaPath = path.join(dir, "meta.json");
  if (!fs.existsSync(metaPath)) continue;
  const meta = JSON.parse(fs.readFileSync(metaPath, "utf8"));
  const parsed = parseTitle(p.title);
  const lessonsPath = path.join(dir, "lessons.ndjson");
  if (!fs.existsSync(lessonsPath)) continue;
  const lessons = fs.readFileSync(lessonsPath, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
  index.push({ pack: p, meta, parsed, lessons, key: bookKey(p) });
}

const books = new Map();
for (const it of index) {
  const key = it.key;
  if (!books.has(key)) books.set(key, { key, parsed: it.parsed, packs: [], sync: [], word: [], wordExample: [] });
  const b = books.get(key);
  b.packs.push({ id: it.pack.id, title: it.pack.title, cover: it.pack.cover, quality: it.pack.qualityTier, hasExample: it.parsed.hasExample });
  for (const l of it.lessons) {
    const isWordLesson = /【单词】|【词汇】/.test(l.title);
    const isExample = /【例句】/.test(l.title);
    const rec = { ...l, packId: it.pack.id };
    if (isWordLesson) b.word.push(rec);
    else if (isExample) b.wordExample.push(rec);
    else b.sync.push(rec);
  }
}

const out = [];
for (const b of books.values()) {
  const { parsed } = b;
  const dedupe = (rows) => {
    const seen = new Set();
    return rows.filter((r) => {
      const k = r.title.replace(/\s+/g, "");
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  };
  // 同一本书可能同时有「(单词)」和「(单词)(带例句)」两个包：按单元前缀去重，
  // 优先保留带例句的那个包，否则两份单元单词会并排出现。
  const preferExample = (rows) => {
    const best = new Map();
    for (const r of rows) {
      const unit = String(r.title).replace(/【[^】]*】/g, "").trim();
      const cur = best.get(unit);
      const richer = (x) => (x.words?.length || 0) + (x.sentences?.length || 0);
      if (!cur || richer(r) > richer(cur)) best.set(unit, r);
    }
    return [...best.values()];
  };
  const sync = dedupe(b.sync).filter((r) => r.sentences.length);
  const word = preferExample(dedupe(b.word));
  const examples = preferExample(dedupe(b.wordExample));
  const cover = b.packs.find((p) => p.cover)?.cover || null;
  if (sync.length) {
    out.push({
      kind: "sync", key: `${b.key}|sync`, title: `${titleOf(parsed)}`, version: parsed.version,
      grade: parsed.grade, term: parsed.term, cover, packs: b.packs.map((p) => p.id),
      lessons: sync.sort((x, y) => x.order - y.order),
    });
  }
  const wordLessons = [...word, ...examples].sort((x, y) => x.order - y.order);
  if (wordLessons.length) {
    out.push({
      kind: "word", key: `${b.key}|word`, title: `${titleOf(parsed, true)}`, version: parsed.version,
      grade: parsed.grade, term: parsed.term, cover, packs: b.packs.map((p) => p.id),
      lessons: wordLessons,
    });
  }
}

function titleOf(p, word = false) {
  const grade = p.grade === "high_school" ? "高中" : p.grade === "vocational" ? "中职" : p.grade ? `${{ grade_1: "一", grade_2: "二", grade_3: "三", grade_4: "四", grade_5: "五", grade_6: "六", grade_7: "七", grade_8: "八", grade_9: "九" }[p.grade] || ""}年级` : "";
  const term = p.term === "全" ? "全一册" : p.term && /^[上下]$/.test(p.term) ? `${p.term}册` : p.term || "";
  return `【${p.edition}】${grade}${term}${word ? "【单词】" : "【课本同步】"}`;
}

const totalLessons = out.reduce((s, c) => s + c.lessons.length, 0);
const totalRows = out.reduce((s, c) => s + c.lessons.reduce((a, l) => a + l.sentences.length, 0), 0);
fs.writeFileSync(path.join(ROOT, "courses.json"), JSON.stringify(out));
console.log(`packs=${index.length} books=${books.size} courses=${out.length} (sync ${out.filter((c) => c.kind === "sync").length} / word ${out.filter((c) => c.kind === "word").length}) lessons=${totalLessons} rows=${totalRows}`);
