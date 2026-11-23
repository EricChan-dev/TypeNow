#!/usr/bin/env node
// 刷新课程包清单：源站会下架/重建课程包，旧 id 会 404；用 mall.search 重新拉一遍并做差集。
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { SITE, API, COOKIE_NAME, COOKIE_VALUE } from "./pack-source.mjs";

const ROOT = path.join(process.cwd(), "data/course-packs");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PORT = 9610;
const EXE = `${process.env.HOME}/Library/Caches/ms-playwright/chromium_headless_shell-1217/chrome-headless-shell-mac-arm64/chrome-headless-shell`;
const proc = spawn(EXE, [`--remote-debugging-port=${PORT}`, "--no-sandbox", "about:blank"], { stdio: "ignore" });
let wsUrl;
for (let i = 0; i < 80 && !wsUrl; i++) {
  try { const l = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); wsUrl = l.find((t) => t.type === "page")?.webSocketDebuggerUrl; } catch {}
  if (!wsUrl) await sleep(250);
}
const ws = new WebSocket(wsUrl); await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
let id = 0; const pend = new Map();
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } };
const call = (m, p = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async (expr) => { const r = await call("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true, timeout: 120000 }); const rr = r.result || {}; if (rr.exceptionDetails) throw new Error(JSON.stringify(rr.exceptionDetails).slice(0, 200)); return rr.result?.value; };
await call("Page.enable"); await call("Runtime.enable");
await call("Network.setCookie", { name: COOKIE_NAME, value: COOKIE_VALUE, domain: "." + new URL(SITE).hostname, path: "/", secure: true, httpOnly: true });
await call("Page.navigate", { url: SITE + "/" }); await sleep(6000);
await ev(`window.__jlb = async (procedure, payload) => { const mod = await import('/_nuxt/Bcrpslug.js'); const sig = await mod._$(); const input = { 0: { json: payload } }; const url = ${JSON.stringify(API)} + procedure + '?batch=1&input=' + encodeURIComponent(JSON.stringify(input)); const res = await fetch(url, { headers: { 'x-signature': sig }, credentials: 'include' }); const t = await res.text(); const j = JSON.parse(t)[0]; if (j.error) throw new Error(JSON.stringify(j.error.json).slice(0, 160)); return j.result.data.json; }; 1`);
const fresh = [];
for (let page = 1; page <= 40; page++) {
  const d = await ev(`window.__jlb('mall.search', { shelf: '课本同步', page: ${page}, limit: 50 })`);
  const items = d.items || d.results || [];
  if (!items.length) break;
  for (const it of items) fresh.push(it);
  console.log("page", page, "items", items.length, "total", d.total ?? "?");
  if (items.length < 50) break;
  await sleep(2500);
}
proc.kill("SIGKILL");
const old = JSON.parse(fs.readFileSync(path.join(ROOT, "packs.json"), "utf8"));
const oldList = Array.isArray(old) ? old : old.packs;
const oldIds = new Set(oldList.map((p) => p.id));
const newIds = new Set(fresh.map((p) => p.id));
const added = fresh.filter((p) => !oldIds.has(p.id));
const removed = oldList.filter((p) => !newIds.has(p.id));
console.log(`fresh=${fresh.length} old=${oldList.length} added=${added.length} removed=${removed.length}`);
fs.writeFileSync(path.join(ROOT, "packs.json"), JSON.stringify(fresh, null, 0));
fs.writeFileSync(path.join(ROOT, "pack-diff.json"), JSON.stringify({ added: added.map((p) => ({ id: p.id, title: p.title })), removed: removed.map((p) => ({ id: p.id, title: p.title })) }, null, 1));
