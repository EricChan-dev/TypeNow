// 无依赖渲染管线：本地 HTTP 服务 + 无头 Chrome。
// 页面把每一帧 PNG POST 回来，服务端直接落盘。避开 DevTools 通道。
import http from "node:http";
import fs from "node:fs/promises";
import fsSync from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

const args = process.argv.slice(2);
const opt = (k, d) => {
  const i = args.indexOf("--" + k);
  return i >= 0 ? args[i + 1] : d;
};
const mode = opt("mode", "preview");       // preview | frames
const times = opt("times", "0");
const fps = +opt("fps", 30);
const dur = +opt("dur", 60);
const from = +opt("from", 0);
const to = opt("to", String(Math.round(dur * fps)));
const outDir = path.resolve(ROOT, opt("out", mode === "preview" ? "preview" : "frames"));

await fs.mkdir(outDir, { recursive: true });

let resolveDone, resolveFail;
const done = new Promise((res, rej) => { resolveDone = res; resolveFail = rej; });
let frameCount = 0;
const t0 = Date.now();

const q = new URLSearchParams({ mode });
if (mode === "preview") q.set("times", times);
else { q.set("fps", String(fps)); q.set("dur", String(dur)); q.set("from", String(from)); q.set("to", String(to)); }

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://127.0.0.1");
  res.setHeader("Access-Control-Allow-Origin", "*");

  if (req.method === "GET" && url.pathname === "/cat.html") {
    const body = await fs.readFile(path.join(ROOT, "cat.html"));
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    return res.end(body);
  }

  if (req.method === "POST" && url.pathname === "/frame") {
    const name = url.searchParams.get("name") || "frame.png";
    const chunks = [];
    for await (const c of req) chunks.push(c);
    await fs.writeFile(path.join(outDir, name), Buffer.concat(chunks));
    frameCount++;
    res.end("ok");
    return;
  }

  if (req.method === "POST" && url.pathname === "/done") {
    res.end("ok");
    resolveDone();
    return;
  }

  if (req.method === "POST" && url.pathname === "/log") {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    console.log("[page]", Buffer.concat(chunks).toString().slice(0, 800));
    res.end("ok");
    return;
  }

  res.writeHead(404).end("nope");
});

await new Promise((r) => server.listen(0, "127.0.0.1", r));
const port = server.address().port;
console.log("serve on", port, "mode", mode, "out", outDir);

const profile = `/tmp/catvideo-${Date.now()}`;
const chrome = spawn(CHROME, [
  "--headless=new",
  `--user-data-dir=${profile}`,
  "--no-sandbox",
  "--disable-gpu",
  "--disable-crashpad",
  "--disable-dev-shm-usage",
  "--no-first-run",
  "--no-default-browser-check",
  "--disable-extensions",
  "--disable-background-timer-throttling",
  "--disable-renderer-backgrounding",
  "--disable-backgrounding-occluded-windows",
  "--disable-features=CalculateNativeWinOcclusion,NetworkService",
  "--force-device-scale-factor=1",
  "--hide-scrollbars",
  "--mute-audio",
  "--window-size=1280,760",
  `http://127.0.0.1:${port}/cat.html?${q}`,
], { stdio: ["ignore", "ignore", "pipe"] });

chrome.stderr.on("data", (d) => {
  const s = d.toString();
  if (/error|fatal/i.test(s) && !/disk_cache|GCM|gpu|Fontconfig|dbus/i.test(s)) {
    console.log("[chrome]", s.trim().slice(0, 300));
  }
});

const timeout = setTimeout(() => resolveFail(new Error("超时")), +(opt("timeout", 900)) * 1000);

try {
  await done;
  console.log(`完成 ${frameCount} 帧，用时 ${((Date.now() - t0) / 1000).toFixed(1)}s`);
} catch (e) {
  console.error("失败:", e.message, "已收到", frameCount, "帧");
  process.exitCode = 1;
} finally {
  clearTimeout(timeout);
  chrome.kill("SIGKILL");
  server.close();
  if (frameCount === 0) process.exitCode = 1;
}
void fsSync;
