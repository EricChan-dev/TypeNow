#!/usr/bin/env node
/**
 * 把「2026 版课本同步」与库里的旧课按「同一本书」配对。
 *
 * 为什么不用 textbook_version 直接配：一门课同版本有很多册，必须带上年级/册次;
 * 也不能只看标题，因为旧标题的写法不同（`【人教版】八年级上册` vs `【人教新版】…`）。
 *
 * 用法：TARGET=<url> node scripts/match-textbook-books.mjs [--apply]
 */
import { createConnection } from "mysql2/promise";

const APPLY = process.argv.includes("--apply");
const CN = "一二三四五六七八九";

function norm(s) {
  return String(s || "")
    .replace(/【[^】]*】/g, " ")
    .replace(/[（(][^）)]*[）)]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** 起点/学制标记：同版本不同起点是两套书，不能混。 */
function startFlag(title) {
  const t = String(title || "");
  if (/五四制|五[·•.]?四学制/.test(t)) return "54";
  if (/一年级起点|一起点|一年级起|[（(]一起[）)]|一起版/.test(t)) return "s1";
  if (/三年级起点|三起点|三年级起|三起版/.test(t)) return "s3";
  return "";
}

function gradeKey(title) {
  // 书名里的「年级」要去掉括号内容再取最后一个，
  // 否则「冀教版（一年级起点）五年级上册」会读成一年级。
  const t = String(title || "")
    .replace(/[（(][^）)]*[）)]/g, " ")
    .replace(/【[^】]*】/g, " ");
  const all = [...t.matchAll(/([一二三四五六七八九])\s*年级/g)];
  if (all.length) return `g${CN.indexOf(all[all.length - 1][1]) + 1}`;
  if (/高中|必修|选择性必修/.test(t)) return "hs";
  if (/中职/.test(t)) return "voc";
  return "";
}

function termKey(title) {
  const t = String(title || "");
  const m = t.match(/(?:选择性必修|选必)\s*第?\s*([一二三四五12345])/);
  if (m) return `xb${CN.indexOf(m[1]) >= 0 ? CN.indexOf(m[1]) + 1 : m[1]}`;
  const b = t.match(/(?:^|[^选择])必修\s*第?\s*([一二三四五12345])/);
  if (b) return `bx${CN.indexOf(b[1]) >= 0 ? CN.indexOf(b[1]) + 1 : b[1]}`;
  if (/全一册/.test(t)) return "full";
  if (/上册|上$/.test(t)) return "up";
  if (/下册|下$/.test(t)) return "down";
  return "";
}

/** 同出版社下的子系列：广州版 / 龚亚夫版 / 精通版 是不同的书，不能混配。 */
/**
 * 子系列归一。
 *
 * 新课标题常写主编（孙有中/陈琳/刘兆义），旧课标题写起点或直接写 Join in，
 * 两者其实是同一套书的三条线，必须映射到同一个 key，否则外研 100+ 门全配不上：
 *   孙有中 = 新标准（三起点）  → "s3"
 *   陈琳   = 一年级起点        → "s1"
 *   刘兆义 = Join In           → "joinin"
 */
function seriesOf(title) {
  const t = String(title || "");
  if (/孙有中|三起点|三起版|三年级起点/.test(t)) return "s3";
  if (/陈琳|一年级起点|一起点|一起版|[（(]一起[）)]/.test(t)) return "s1";
  if (/刘兆义|Join\s*In|新交际/i.test(t)) return "joinin";
  const m = t.match(/广州|龚亚夫|鲁宗干|精通|新起点|桂琳|湘教|沪外教|EEC/i);
  return m ? m[0].toLowerCase() : "";
}

const bookKey = (c) => [c.textbook_version, gradeKey(c.title), termKey(c.title), startFlag(c.title), seriesOf(c.title)].join("|");

const conn = await createConnection({ uri: process.env.TARGET || process.env.DATABASE_URL, enableKeepAlive: true });
const [all] = await conn.query(
  "SELECT id,title,category_key,textbook_version,is_published,learner_count,usage_count,cover_url,source_name FROM courses WHERE category_key IN ('school_sync','vocabulary') AND deleted_at IS NULL",
);

// 新课的判定不能只看标题里的 2026：课程包来源的 52 门标题里没有「2026」，
// 而它们同样是新课（source_name='教材库'）。判错会把新课混进旧课，制造假的「配不上」。
const isNew = (c) => /2026/.test(c.title) || c.source_name === "教材库";
const synced = all.filter((c) => c.category_key === "school_sync");
const news = synced.filter(isNew);
const olds = synced.filter((c) => !isNew(c));

const oldByKey = new Map();
for (const o of olds) {
  const k = bookKey(o);
  if (!oldByKey.has(k)) oldByKey.set(k, []);
  oldByKey.get(k).push(o);
}

const matched = [];
let unmatchedNew = [];
for (const n of news) {
  const k = bookKey(n);
  const cand = (oldByKey.get(k) || []).filter((o) => o.id !== n.id);
  if (cand.length) matched.push({ n, k, cand, how: "strict" });
  else unmatchedNew.push({ n, k });
}

// 二轮：同版本+年级+册次，忽略「起点」标记（旧课标题常不写起点）
const taken = new Set(matched.flatMap((m) => m.cand.map((o) => o.id)));
const still = [];
for (const { n, k } of unmatchedNew) {
  const [v, g, t, st, ser] = k.split("|");
  const cand = olds.filter(
    (o) => o.textbook_version === v && gradeKey(o.title) === g && termKey(o.title) === t
      && (st === "" || startFlag(o.title) === st) && seriesOf(o.title) === ser && !taken.has(o.id),
  );
  if (cand.length === 1) { matched.push({ n, k: k + "~relaxed", cand, how: "relaxed-term" }); taken.add(cand[0].id); }
  else still.push({ n, k });
}

// 三轮：同版本+年级，且该组合只剩一门
let unmatched2 = [];
for (const { n, k } of still) {
  const [v, g, , st, ser] = k.split("|");
  const cand = olds.filter((o) => o.textbook_version === v && gradeKey(o.title) === g && startFlag(o.title) === st && seriesOf(o.title) === ser && !taken.has(o.id));
  if (cand.length === 1) { matched.push({ n, k: k + "~grade", cand, how: "relaxed-grade" }); taken.add(cand[0].id); }
  else unmatched2.push({ n, k });
}
unmatchedNew = unmatched2;

// 最后一轮：新版标题带主编、旧版标题不带（或反之）时，系列无从判断，
// 只要同版本+年级+册次候选唯一，就认为是同一本书。
for (const { n, k } of unmatchedNew) {
  const [v, g, t, st] = k.split("|");
  const cand = olds.filter(
    (o) => !taken.has(o.id)
      && o.textbook_version === v && gradeKey(o.title) === g && termKey(o.title) === t
      && (st === "" || startFlag(o.title) === st || startFlag(o.title) === ""),
  );
  if (cand.length === 1) {
    const o = cand[0];
    taken.add(o.id);
    matched.push({ n, k: k + "~series", cand, how: "relaxed-series" });
  }
}

unmatchedNew = unmatchedNew.filter(({ n }) => !matched.some((m) => m.n === n));
const usedOld = new Set(matched.flatMap((m) => m.cand.map((o) => o.id)));
const orphanOld = olds.filter((o) => !usedOld.has(o.id));

console.log(`新课 ${news.length} / 旧课 ${olds.length}`);
const byHow = matched.reduce((a, m) => ((a[m.how] = (a[m.how] || 0) + 1), a), {});
console.log(`配上 ${matched.length}（${JSON.stringify(byHow)}）；新课没配上 ${unmatchedNew.length}；旧课剩 ${orphanOld.length}`);

if (process.argv.includes("--verbose")) {
  console.log("\n== 新课没配上（前 40）");
  for (const { n, k } of unmatchedNew.slice(0, 40)) console.log(`  ${k}  ${n.title}`);
  console.log("\n== 旧课没被配（前 40）");
  for (const o of orphanOld.slice(0, 40)) console.log(`  ${bookKey(o)}  ${o.title}`);
}

if (process.argv.includes("--report")) {
  const fs = await import("node:fs");
  const vs = new Set([...news, ...olds].map((c) => c.textbook_version));
  const matchedNewIds = new Set(matched.map((m) => m.n.id));
  const usedOldIds = new Set(matched.flatMap((m) => m.cand.map((o) => o.id)));
  const lines = ["| 版本 | 新课 | 配上旧课 | 新课无旧版 | 旧课 | 旧课无新课 | 重合度 |", "|---|---|---|---|---|---|---|"];
  const rowsForTable = [];
  for (const v of vs) {
    const n = news.filter((c) => c.textbook_version === v);
    const o = olds.filter((c) => c.textbook_version === v);
    const mn = n.filter((c) => matchedNewIds.has(c.id)).length;
    const oo = o.filter((c) => !usedOldIds.has(c.id)).length;
    rowsForTable.push([v, n.length, mn, n.length - mn, o.length, oo, n.length ? Math.round((mn / n.length) * 100) + "%" : "-"]);
  }
  rowsForTable.sort((a, b) => b[1] - a[1]);
  for (const r of rowsForTable) lines.push("| " + r.join(" | ") + " |");
  lines.push("", `合计：新课 ${news.length}，配上 ${matchedNewIds.size}，新课无旧版 ${news.length - matchedNewIds.size}，旧课 ${olds.length}，旧课无新课 ${olds.length - usedOldIds.size}`);
  lines.push("", "## 新课没有旧版的清单（按版本）");
  for (const v of [...vs].sort()) {
    const list = news.filter((c) => c.textbook_version === v && !matchedNewIds.has(c.id));
    if (!list.length) continue;
    lines.push("", `### ${v}（${list.length}）`);
    for (const c of list) lines.push(`- ${c.title}`);
  }
  fs.writeFileSync("data/textbook-match-report.md", lines.join("\n"));
  console.log("report → data/textbook-match-report.md");
}

if (process.argv.includes("--diag")) {
  const reasons = {};
  const bucket = (k) => (reasons[k] = (reasons[k] || 0) + 1);
  const detail = [];
  for (const { n, k } of unmatchedNew) {
    const [v, g, t, st, ser] = k.split("|");
    const sameV = olds.filter((o) => o.textbook_version === v);
    const sameVG = sameV.filter((o) => gradeKey(o.title) === g);
    const sameVGT = sameVG.filter((o) => termKey(o.title) === t);
    let reason;
    if (!sameV.length) reason = "版本在旧库完全没有";
    else if (!sameVG.length) reason = "版本有、但该年级没有";
    else if (!sameVGT.length) reason = "年级有、册次不同";
    else reason = "同册但起点/子系列不同";
    bucket(reason);
    detail.push({ reason, key: k, title: n.title, near: sameVGT.concat(sameVG).slice(0, 3).map((o) => o.title).join(" / ") });
  }
  console.log("\n== 未配上的原因分布");
  for (const [r, c] of Object.entries(reasons)) console.log(`  ${r}: ${c}`);
  const fs = await import("node:fs");
  fs.writeFileSync("data/course-unmatched-detail.csv",
    ["原因,新课程,最近候选"].concat(detail.map((d) => `"${d.reason}","${d.title}","${d.near}"`)).join("\n"));
  console.log("detail → data/course-unmatched-detail.csv");
}

if (process.argv.includes("--csv")) {
  const fs = await import("node:fs");
  const rows = [["kind", "key", "new_title", "old_title"]];
  for (const m of matched) for (const o of m.cand) rows.push(["matched:" + m.how, m.k, m.n.title, o.title]);
  for (const { n, k } of unmatchedNew) rows.push(["new_only", k, n.title, ""]);
  for (const o of orphanOld) rows.push(["old_only", bookKey(o), "", o.title]);
  const out = "data/course-match-report.csv";
  fs.writeFileSync(out, rows.map((r) => r.map((x) => `"${String(x).replace(/"/g, '""')}"`).join(",")).join("\n"));
  console.log("csv →", out, rows.length - 1, "rows");
}

if (APPLY) {
  let migrated = 0;
  let acquired = 0;
  let progress = 0;
  for (const { n, cand } of matched) {
    // 同一本书有多个旧课时，选热度最高的那门当"源"
    const best = cand.slice().sort((a, b) => (b.learner_count || 0) - (a.learner_count || 0))[0];
    await conn.query(
      `UPDATE courses SET
         cover_url = COALESCE(?, cover_url),
         learner_count = GREATEST(learner_count, ?),
         usage_count = GREATEST(usage_count, ?)
       WHERE id = ?`,
      [best.cover_url, best.learner_count || 0, best.usage_count || 0, n.id],
    );
    // 用户已购（课程库）：换成新课，避免用户"买过的课消失了"
    const [acq] = await conn.query(
      "INSERT IGNORE INTO user_acquired_courses (user_id, course_id, created_at) SELECT user_id, ?, created_at FROM user_acquired_courses WHERE course_id = ?",
      [n.id, best.id],
    );
    acquired += acq.affectedRows || 0;
    // 学习进度：逐行 upsert（同表 SELECT 会触发 ER_NON_UNIQ_ERROR）
    const [prog] = await conn.query(
      "SELECT * FROM user_course_progress WHERE course_id = ?", [best.id],
    );
    for (const row of prog) {
      await conn.query(
        `INSERT INTO user_course_progress (user_id, course_id, sentence_count, last_studied_at)
         VALUES (?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE sentence_count = GREATEST(sentence_count, VALUES(sentence_count))`,
        [row.user_id, n.id, row.sentence_count ?? 0, row.last_studied_at ?? new Date()],
      );
      progress++;
    }
    await conn.query("UPDATE courses SET is_published = 0 WHERE id = ?", [best.id]);
    migrated++;
  }
  console.log(`APPLIED migrated=${migrated} acquired=${acquired} progress=${progress}`);
}
await conn.end();
