// 抓取课程包课程包全部课时的句子。需要已登录的 COOKIE_NAME。
// 用法：JLB_TOKEN=... node scripts/fetch-pack-pack.mjs <packId> [outDir]
// 依赖本机 playwright 的 chrome-headless-shell；接口需要 x-signature，签名由站点 /_nuxt/Bcrpslug.js 生成。
import { spawn } from "node:child_process";
import fs from "node:fs";
import { SITE, API, COOKIE_NAME, COOKIE_VALUE, ASSET_HOST } from "./pack-source.mjs";
import path from "node:path";

const PACK = process.argv[2];
if (!PACK) { console.error("用法: JLB_TOKEN=... node scripts/fetch-pack-pack.mjs <packId> [outDir]"); process.exit(1); }
const OUT = process.argv[3] || path.join(process.cwd(), "data/course-packs", PACK);
fs.mkdirSync(OUT, { recursive: true });

const PORT = 9430;
const EXE = `${process.env.HOME}/Library/Caches/ms-playwright/chromium_headless_shell-1217/chrome-headless-shell-mac-arm64/chrome-headless-shell`;
const proc = spawn(EXE, [`--remote-debugging-port=${PORT}`, "--no-sandbox", "--window-size=1200,900", "about:blank"], { stdio: ["ignore", "ignore", "ignore"] });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const list = async () => (await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()).find((t) => t.type === "page");

let wsUrl;
for (let i = 0; i < 60 && !wsUrl; i++) { try { wsUrl = (await list())?.webSocketDebuggerUrl; } catch {} if (!wsUrl) await sleep(250); }
const ws = new WebSocket(wsUrl);
await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
let id = 0; const pend = new Map();
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } };
const call = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expr) => {
  const r = await call("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true, timeout: 60000 });
  const rr = r.result || {};
  if (rr.exceptionDetails) throw new Error(rr.exceptionDetails.exception?.description || "eval error");
  return rr.result?.value;
};

await call("Page.enable"); await call("Runtime.enable");
await call("Network.setCookie", { name: COOKIE_NAME, value: COOKIE_VALUE, domain: ".pack.co", path: "/", secure: true, httpOnly: true });
await call("Page.navigate", { url: "SITE/" });
await sleep(6000);

const courses = JSON.parse(await ev(`(async()=>{const r=await fetch('APIuserCoursePacks.findOne?batch=1&input='+encodeURIComponent(JSON.stringify({0:{json:${JSON.stringify(PACK)}}})),{credentials:'include'});const j=await r.json();return JSON.stringify(j[0].result.data.json.courses.map(c=>({id:c.id,order:c.order,title:c.title})))})()`));
console.log("courses", courses.length);

const index = [];
for (const c of courses) {
  const raw = await ev(`(async()=>{
    const m = await import('/_nuxt/Bcrpslug.js'); const sig = await m._$();
    const input = {0:{json:{courseId:${JSON.stringify(c.id)},coursePackId:${JSON.stringify(PACK)},mode:'chinese_to_english',presetKey:'beginner',ignorePersonNames:false,enabledTypes:{sentence:true,character:true,word:true,phrase:true,phraseAndWord:true,chunk:true,combination:true,combinedChunks:true,combinedSentence:true,sentenceTyping:true,listening:true,talking:true}}}};
    const r = await fetch('APIcourses.findPracticeCandidates?batch=1&input='+encodeURIComponent(JSON.stringify(input)),{headers:{'x-signature':sig},credentials:'include'});
    return await r.text();
  })()`);
  try {
    const d = JSON.parse(raw)[0].result.data.json;
    fs.writeFileSync(path.join(OUT, `${String(c.order).padStart(2, "0")}.json`), JSON.stringify(d, null, 1));
    index.push({ order: c.order, title: c.title, sentences: (d.sentences || []).length });
    console.log("ok", c.order, (d.sentences || []).length, c.title.slice(0, 40));
  } catch (e) { console.log("fail", c.order, c.title, String(raw).slice(0, 120)); }
  await sleep(150);
}
fs.writeFileSync(path.join(OUT, "index.json"), JSON.stringify({ packId: PACK, courses: index }, null, 1));
proc.kill("SIGKILL");
