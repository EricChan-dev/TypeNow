// 全量抓取课程包「课本同步」书架下的所有课程包（句子 + 词表）。
// 用法：JLB_TOKEN=... node scripts/fetch-pack-all.mjs [--limit=N] [--only=<packId>]
// 产物：data/course-packs/<packId>/{meta.json,lessons.ndjson}；已完成的包有 meta.json.done 标记，可断点续跑。
import { spawn } from "node:child_process";
import fs from "node:fs";
import { SITE, API, COOKIE_NAME, COOKIE_VALUE, ASSET_HOST } from "./pack-source.mjs";
import path from "node:path";

const ROOT = path.join(process.cwd(), "data/course-packs");
const packs = JSON.parse(fs.readFileSync(path.join(ROOT, "packs.json"), "utf8"));
const limitArg = process.argv.find((a) => a.startsWith("--limit="));
const onlyArg = process.argv.find((a) => a.startsWith("--only="));
const ONLY = onlyArg ? onlyArg.split("=")[1] : null;
const LIMIT = limitArg ? Number(limitArg.split("=")[1]) : Infinity;

const ZW = /[\u200B-\u200F\u2060-\u2064\uFEFF\u00AD\u180E]/g;
const clean = (s) => String(s ?? "").replace(ZW, "").replace(/\s+/g, " ").trim();

const PORT = 9600;
const EXE = `${process.env.HOME}/Library/Caches/ms-playwright/chromium_headless_shell-1217/chrome-headless-shell-mac-arm64/chrome-headless-shell`;
const proc = spawn(EXE, [`--remote-debugging-port=${PORT}`, "--no-sandbox", "--window-size=1200,900", "about:blank"], { stdio: "ignore" });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let wsUrl;
for (let i = 0; i < 80 && !wsUrl; i++) {
  try { const l = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); wsUrl = l.find((t) => t.type === "page")?.webSocketDebuggerUrl; } catch {}
  if (!wsUrl) await sleep(250);
}
if (!wsUrl) { console.error("浏览器启动失败"); process.exit(1); }
const ws = new WebSocket(wsUrl);
await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
let id = 0; const pend = new Map();
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } };
const call = (m, p = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async (expr, timeout = 180000) => {
  const r = await call("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true, timeout });
  const rr = r.result || {};
  if (rr.exceptionDetails) throw new Error((rr.exceptionDetails.exception?.description || "eval error").slice(0, 200));
  return rr.result?.value;
};

await call("Page.enable"); await call("Runtime.enable");
await call("Network.setCookie", { name: COOKIE_NAME, value: COOKIE_VALUE, domain: "." + new URL(SITE).hostname, path: "/", secure: true, httpOnly: true });
await call("Page.navigate", { url: SITE + "/" });
await sleep(6000);

// 页面内通用请求：动态取签名 + batch 调用
const FETCH_JS = `
window.__jlb = async (procedure, payload) => {
  const mod = await import('/_nuxt/Bcrpslug.js');
  const sig = await mod._$();
  const input = { 0: { json: payload } };
  const url = ${JSON.stringify(API)} + procedure + '?batch=1&input=' + encodeURIComponent(JSON.stringify(input));
  const res = await fetch(url, { headers: { 'x-signature': sig }, credentials: 'include' });
  const t = await res.text();
  const j = JSON.parse(t)[0];
  if (j.error) throw new Error(JSON.stringify(j.error.json).slice(0, 160));
  return j.result.data.json;
};
1`;
await ev(FETCH_JS);

const EN = { sentence: true, character: true, word: true, phrase: true, phraseAndWord: true, chunk: true, combination: true, combinedChunks: true, combinedSentence: true, sentenceTyping: true, listening: true, talking: true };

const list = (ONLY ? packs.filter((p) => p.id === ONLY) : packs).slice(0, LIMIT);
let done = 0, skipped = 0, failed = 0, totalRows = 0;
const t0 = Date.now();

for (const pack of list) {
  const dir = path.join(ROOT, pack.id);
  const doneFile = path.join(dir, "done.json");
  if (fs.existsSync(doneFile)) { skipped++; continue; }
  fs.mkdirSync(dir, { recursive: true });
  for (let packTry = 0; packTry < 3; packTry++) {

  try {
    const raw = await ev(`(async()=>{
      const packId = ${JSON.stringify(pack.id)};
      const EN = ${JSON.stringify(EN)};
      const d = await window.__jlb('userCoursePacks.findOne', packId);
      const courses = d.courses.map(c=>({id:c.id,order:c.order,title:c.title}));
      const sleep = (ms) => new Promise(r=>setTimeout(r,ms));
      let gap = 600;
      const out = [];
      for (const c of courses) {
        const isWord = /【单词】|【词汇】/.test(c.title);
        let cand = null, content = null;
        for (let attempt = 0; attempt < 8 && !isWord; attempt++) {
          await sleep(gap);
          try {
            cand = await window.__jlb('courses.findPracticeCandidates', { courseId: c.id, coursePackId: packId, mode: 'chinese_to_english', presetKey: 'beginner', ignorePersonNames: false, enabledTypes: EN });
            break;
          } catch (e) {
            const msg = String(e && e.message || '');
            const m = msg.match(/"retryAfterSeconds":(\d+)/);
            if (msg.includes('TOO_MANY_REQUESTS') || msg.includes('429')) {
              const wait = m ? Number(m[1]) : 25;
              await sleep((wait + 3) * 1000);
              gap = Math.min(gap + 200, 2000);
              continue;
            }
            break;
          }
        }
        if (isWord) {
          for (let attempt = 0; attempt < 6; attempt++) {
            await sleep(gap);
            try { content = await window.__jlb('courses.findCourseLearningContent', { courseId: c.id, coursePackId: packId }); break; }
            catch (e) {
              const msg = String(e && e.message || '');
              const m = msg.match(/"retryAfterSeconds":(\d+)/);
              if (msg.includes('429')) { await sleep(((m ? Number(m[1]) : 25) + 3) * 1000); gap = Math.min(gap + 200, 2000); continue; }
              break;
            }
          }
        }
        out.push({ order: c.order, title: c.title, cand, content });
      }
      return JSON.stringify(out);
    })()`, 900000);
    const parsed = JSON.parse(raw);
    const lines = [];
    for (const c of parsed) {
      const sentences = ((c.cand && c.cand.sentences) || []).map((s) => ({
        en: clean(s.content || s.english),
        zh: clean(s.chinese),
        words: (s.wordDetails || []).map((w) => ({ w: clean(w.word), pos: w.pos, uk: clean(w.phonetic?.uk), us: clean(w.phonetic?.us), def: clean(w.definition) })),
      })).filter((s) => s.en);
      const words = ((c.content && c.content.sentences) || []).map((s) => clean(s.content)).filter(Boolean);
      lines.push(JSON.stringify({ order: c.order, title: clean(c.title), sentences, words }));
    }
    fs.writeFileSync(path.join(dir, "lessons.ndjson"), lines.join("\n") + "\n");
    fs.writeFileSync(path.join(dir, "meta.json"), JSON.stringify({
      id: pack.id, title: pack.title, courseCount: pack.courseCount, subShelf: pack.primaryShelf?.subShelf,
      shelf: pack.primaryShelf?.shelf, lessons: lines.length,
      rows: lines.reduce((a, l) => a + JSON.parse(l).sentences.length, 0),
    }, null, 1));
    fs.writeFileSync(doneFile, JSON.stringify({ at: new Date().toISOString() }));
    const rows = lines.reduce((a, l) => a + JSON.parse(l).sentences.length, 0);
    totalRows += rows; done++;
    if (done % 10 === 0) console.log(`[${done}/${list.length}] ${pack.title.slice(0, 30)} rows=${totalRows} elapsed=${((Date.now() - t0) / 60000).toFixed(1)}m`);
  } catch (e) {
    failed++;
    const msg = String(e.message || "");
    if (msg.includes("NOT_FOUND") || msg.includes("404") || msg.includes("未找到")) {
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(doneFile, JSON.stringify({ at: new Date().toISOString(), gone: true }));
    }
    console.error("FAIL", pack.id, pack.title.slice(0, 30), msg.slice(0, 120));
    if (msg.includes("429") || msg.includes("TOO_MANY") || msg.includes("频率")) {
      if (packTry < 2) { await new Promise((r) => setTimeout(r, 60000)); continue; }
    }
    break;
  }
  }
}
console.log(`DONE fetched=${done} skipped=${skipped} failed=${failed} rows=${totalRows} minutes=${((Date.now() - t0) / 60000).toFixed(1)}`);
proc.kill("SIGKILL");
