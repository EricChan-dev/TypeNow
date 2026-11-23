#!/usr/bin/env node
/**
 * 给新课程重画封面（glm-image），替换「PDF 首页截图」与「课程包自带封面」。
 *
 * 为什么单独一个脚本：既有 gen-exam-covers.ts 是「烤中文标题 + OCR 校验」的重流程，
 * 这里只要一张能代表课程内容的插图，标题由页面渲染，不必烤进图里。
 *
 * 用法：
 *   TARGET=<prod url> node scripts/gen-course-covers.mjs --scope=new --limit=2 --dry
 *   TARGET=<prod url> node scripts/gen-course-covers.mjs --scope=practical-nocover
 *   TARGET=<prod url> node scripts/gen-course-covers.mjs --only=<courseId>
 *
 * 产物：OSS courses/<courseId>.webp（3:4，q86），并回写 courses.cover_url。
 * 断点续跑：/tmp/cover-gen-state.json 记录已完成/失败。
 */
import fs from "node:fs";
import crypto from "node:crypto";
import { createConnection } from "mysql2/promise";
import { execFileSync } from "node:child_process";

const argv = process.argv.slice(2);
const arg = (k, d) => { const a = argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.split("=").slice(1).join("=") : d; };
const SCOPE = arg("scope", "new");
const ONLY = arg("only", "");
const LIMIT = Number(arg("limit", "0")) || Infinity;
const DRY = argv.includes("--dry");
const FORCE = argv.includes("--force");
const VERIFY = argv.includes("--verify");
const GAP_MS = Number(arg("gap", "8000"));
const CONC = Math.max(1, Number(arg("concurrency", "1")));
const MODEL = arg("model", "glm-image");

const BUCKET = process.env.OSS_BUCKET || "typenow-covers";
const OSS_ENDPOINT = `${BUCKET}.oss-cn-hangzhou.aliyuncs.com`;
const CDN_BASE = process.env.OSS_COVER_BASE || "https://cdn.typenow.cn";
const STATE_PATH = "/tmp/cover-gen-state.json";

function apiKey() {
  const k = process.env.ZHIPU_API_KEY?.trim();
  if (!k) throw new Error("缺少 ZHIPU_API_KEY（.env.local）");
  return k;
}

function ossAuth(verb, key, contentType, date) {
  const akId = process.env.ALIYUN_ACCESS_KEY_ID;
  const akSecret = process.env.ALIYUN_ACCESS_KEY_SECRET;
  if (!akId || !akSecret) throw new Error("缺少 ALIYUN_ACCESS_KEY_ID / SECRET");
  const md5 = "";
  const sts = `${verb}\n${md5}\n${contentType}\n${date.toUTCString()}\n/${BUCKET}/${key}`;
  const sig = crypto.createHmac("sha1", akSecret).update(sts).digest("base64");
  return `OSS ${akId}:${sig}`;
}

async function upload(key, buf) {
  const date = new Date();
  const res = await fetch(`https://${OSS_ENDPOINT}/${key}`, {
    method: "PUT",
    headers: {
      Authorization: ossAuth("PUT", key, "image/webp", date),
      "Content-Type": "image/webp",
      Date: date.toUTCString(),
      "Cache-Control": "public, max-age=31536000, immutable",
    },
    body: buf,
  });
  if (!res.ok) throw new Error(`OSS ${res.status} ${(await res.text()).slice(0, 200)}`);
  return `${CDN_BASE}/${key}`;
}

/** 用 tesseract 检测封面里是否被模型烤进了文字（中文≥2 字或英文≥4 字母且置信度>75）。 */
function hasBakedText(webpBuf) {
  const id = crypto.randomBytes(4).toString("hex");
  const bin = `/tmp/cover-ocr-${id}.bin`;
  const raw = `/tmp/cover-ocr-${id}.png`;
  fs.writeFileSync(bin, webpBuf);
  try {
    if (webpBuf.subarray(0, 4).toString("latin1") === "RIFF") execFileSync("dwebp", [bin, "-o", raw, "-quiet"], { stdio: "ignore" });
    else execFileSync("sips", ["-s", "format", "png", bin, "--out", raw], { stdio: "ignore" });
    const out = execFileSync("tesseract", [raw, "stdout", "-l", "chi_sim+eng", "--psm", "6", "tsv"], { encoding: "utf8" });
    const rows = out.split("\n").slice(1).map((l) => l.split("\t"));
    for (const r of rows) {
      if (r.length < 12) continue;
      const conf = Number(r[10]);
      const text = (r[11] || "").trim();
      if (!(conf > 40) || text.length < 2) continue;
      if (/[\u4e00-\u9fa5]{2,}/.test(text)) return text;
      if (/[A-Za-z]{4,}/.test(text) && conf > 70) return text;
    }
    return null;
  } catch { return null; } finally { fs.rmSync(raw, { force: true }); fs.rmSync(bin, { force: true }); }
}

const STYLE =
  "Flat vector illustration, soft warm palette, clean medium shot, friendly characters, gentle classroom light. " +
  "Strictly no typography: no letters, no numbers, no Chinese characters, no captions, no speech bubbles, no signage, no printed pages.";

const NEGATIVE = "text, letters, words, numbers, chinese characters, typography, poster title, logo, watermark, speech bubble, signage";

function promptFor(c) {
  const scene = (c.sample || "").replace(/\s+/g, " ").slice(0, 70);
  const topic = scene ? `Scene (do not render as text): ${scene}.` : "Scene: a teacher and pupils in a bright classroom.";
  return `${STYLE} ${topic} Portrait composition, subject centered but not cropped.`;
}

/** 生成图可能是 JPEG 也可能是 WebP（RIFF），统一先解成 PNG 再裁。 */
async function toCover(input) {
  const id = crypto.randomBytes(6).toString("hex");
  const raw = `/tmp/cover-gen-${id}.bin`;
  const png = `/tmp/cover-gen-${id}.png`;
  const crop = `/tmp/cover-crop-${id}.png`;
  const out = `/tmp/cover-out-${id}.webp`;
  fs.writeFileSync(raw, input);
  const isWebp = input.subarray(0, 4).toString("latin1") === "RIFF";
  if (isWebp) execFileSync("dwebp", [raw, "-o", png, "-quiet"], { stdio: "ignore" });
  else execFileSync("sips", ["-s", "format", "png", raw, "--out", png], { stdio: "ignore" });
  execFileSync("sips", ["-c", "1024", "768", png, "--out", crop], { stdio: "ignore" });
  execFileSync("cwebp", ["-q", "86", "-quiet", crop, "-o", out], { stdio: "ignore" });
  const buf = fs.readFileSync(out);
  for (const f of [raw, png, crop, out]) fs.rmSync(f, { force: true });
  return buf;
}

async function genOne(c) {
  const res = await fetch("https://open.bigmodel.cn/api/paas/v4/images/generations", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey()}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: MODEL, prompt: promptFor(c), negative_prompt: NEGATIVE, size: "1024x1024", watermark_enabled: false }),
  });
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`HTTP ${res.status} ${JSON.stringify(json).slice(0, 200)}`);
  const url = json?.data?.[0]?.url;
  if (!url) throw new Error("无图地址");
  return Buffer.from(await (await fetch(url)).arrayBuffer());
}

const loadState = () => { try { return JSON.parse(fs.readFileSync(STATE_PATH, "utf8")); } catch { return { done: {}, failed: {} }; } };
const saveState = (s) => fs.writeFileSync(STATE_PATH, JSON.stringify(s, null, 1));

const conn = await createConnection({ uri: process.env.TARGET || process.env.DATABASE_URL, enableKeepAlive: true });
let where;
if (ONLY) where = `c.id = ${conn.escape(ONLY)}`;
else if (SCOPE === "practical-nocover") where = `c.category_key='practical' AND c.is_published=1 AND (c.cover_url IS NULL OR c.cover_url='')`;
else where = `(c.title LIKE '%2026版课本同步%' OR c.source_name='教材库') AND (c.cover_url IS NULL OR c.cover_url='' OR c.cover_url LIKE '%/courses/%')`;

const [rows] = await conn.query(
  `SELECT c.id, c.title, (SELECT GROUP_CONCAT(s.english SEPARATOR ' / ') FROM lessons l JOIN sentences s ON s.lesson_id=l.id WHERE l.course_id=c.id LIMIT 3) sample
   FROM courses c WHERE ${where} ORDER BY c.title LIMIT ${LIMIT === Infinity ? "100000" : LIMIT}`,
);
if (VERIFY) {
  let flagged = 0;
  for (const c of rows) {
    const url = state.done[c.id];
    if (!url) continue;
    try {
      const buf = Buffer.from(await (await fetch(url)).arrayBuffer());
      if (hasBakedText(buf)) { delete state.done[c.id]; flagged++; }
    } catch {}
  }
  saveState(state);
  console.log(`verify: 标记 ${flagged} 门为含文字，将重画`);
}
console.log(`目标 ${rows.length} 门（scope=${SCOPE}${ONLY ? ` only=${ONLY}` : ""}）`);
if (DRY) {
  for (const r of rows.slice(0, 3)) console.log("-", r.title, "→", promptFor(r).slice(0, 120));
  await conn.end();
  process.exit(0);
}

const state = loadState();
let ok = 0, fail = 0;
let cursor = 0;
async function worker() {
  for (;;) {
    const i = cursor++;
    if (i >= rows.length) return;
    const c = rows[i];
  if (state.done[c.id] && !FORCE) continue;
  try {
    let buf;
    for (let attempt = 0; ; attempt++) {
      try { buf = await genOne(c); break; } catch (e) {
        if (attempt < 8 && /1302|速率限制|429|HTTP 5\d\d/.test(String(e.message))) {
          await new Promise((r) => setTimeout(r, 20000 + attempt * 15000));
          continue;
        }
        throw e;
      }
    }
    let webp = await toCover(buf);
    let baked = hasBakedText(webp);
    for (let attempt = 0; baked && attempt < 2; attempt++) {
      const retryBuf = await genOne(c);
      webp = await toCover(retryBuf);
      baked = hasBakedText(webp);
    }
    if (baked) console.log(`  ! 仍有文字（${baked.slice(0, 12)}），保留`);
    const key = `courses/${c.id}-${crypto.createHash("sha1").update(webp).digest("hex").slice(0, 8)}.webp`;
    const url = await upload(key, webp);
    await conn.query("UPDATE courses SET cover_url=? WHERE id=?", [url, c.id]);
    state.done[c.id] = url;
    ok++;
    console.log(`[${i + 1}/${rows.length}] ✓ ${c.title} ${(webp.length / 1024).toFixed(0)}KB`);
  } catch (e) {
    fail++;
    state.failed[c.id] = String(e.message).slice(0, 160);
    console.log(`[${i + 1}/${rows.length}] ✗ ${c.title} ${e.message}`);
  }
    saveState(state);
    await new Promise((r) => setTimeout(r, GAP_MS));
  }
}
await Promise.all(Array.from({ length: CONC }, () => worker()));
console.log(`DONE ok=${ok} fail=${fail} total=${rows.length}`);
await conn.end();
