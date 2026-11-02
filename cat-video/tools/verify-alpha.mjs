// 用真实 Chrome 验证：alpha 版 WebM 在 <video> + canvas 上是否保留透明
import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import { spawn } from "node:child_process";

const ROOT = path.resolve(import.meta.dirname, "..");
const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const t = process.argv[2] || "12";

const page = `<!doctype html><html><body style="margin:0;background:transparent">
<canvas id="c" width="1280" height="720"></canvas>
<video id="v" src="/tuxedo-cat-60s-alpha.webm" muted preload="auto"></video>
<script>
const v = document.getElementById('v'), c = document.getElementById('c'), x = c.getContext('2d');
const post = (u,b)=>fetch(u,{method:'POST',body:b});
v.addEventListener('loadeddata', () => { v.currentTime = ${t}; });
v.addEventListener('seeked', () => {
  x.clearRect(0,0,1280,720);
  x.drawImage(v,0,0,1280,720);
  c.toBlob(async b => { await post('/shot', b); await post('/done','ok'); }, 'image/png');
});
window.onerror = (m)=>post('/log', 'ERR '+m);
</script></body></html>`;

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, "http://x");
  if (u.pathname === "/verify.html") { res.writeHead(200,{"content-type":"text/html"}); return res.end(page); }
  if (u.pathname === "/tuxedo-cat-60s-alpha.webm") {
    const b = await fs.readFile(path.join(ROOT, "tuxedo-cat-60s-alpha.webm"));
    res.writeHead(200, { "content-type": "video/webm", "content-length": b.length });
    return res.end(b);
  }
  if (req.method === "POST" && u.pathname === "/shot") {
    const ch = []; for await (const c of req) ch.push(c);
    await fs.writeFile(path.join(ROOT, "build", "browser-check.png"), Buffer.concat(ch));
    res.end("ok"); return;
  }
  if (req.method === "POST" && u.pathname === "/done") { res.end("ok"); done(); return; }
  if (req.method === "POST" && u.pathname === "/log") {
    const ch = []; for await (const c of req) ch.push(c);
    console.log("[page]", Buffer.concat(ch).toString()); res.end("ok"); return;
  }
  res.writeHead(404).end("no");
});

let done;
const finished = new Promise((r) => (done = r));
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const port = server.address().port;

const chrome = spawn(CHROME, [
  "--headless=new", `--user-data-dir=/tmp/catverify-${Date.now()}`,
  "--no-sandbox", "--disable-gpu", "--disable-crashpad", "--no-first-run",
  "--autoplay-policy=no-user-gesture-required",
  "--mute-audio", "--window-size=1280,720",
  `http://127.0.0.1:${port}/verify.html`,
], { stdio: ["ignore", "ignore", "pipe"] });
chrome.stderr.on("data", (d) => { const s = d.toString(); if (/ERR|error/i.test(s) && !/crashpad|CVDisplay|gpu/i.test(s)) console.log("[chrome]", s.trim().slice(0,200)); });

const timer = setTimeout(() => done(), 25000);
await finished;
clearTimeout(timer);
chrome.kill("SIGKILL");
server.close();
console.log("浏览器截图已保存 build/browser-check.png");
