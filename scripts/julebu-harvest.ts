/**
 * 用 CDP 驱动本机 Chrome，批量从句乐部课时页抓「句子列表」。
 *
 * ## 为什么不走 API
 *
 * 句乐部的课程数据在 `api.julebu.co/trpc/courses.findOne`，请求带 `x-signature`，
 * 签名由运行时动态加载的混淆模块（`Bcrpslug.js`）生成。逆它既费劲又脆弱。
 * 而课时页右侧的「句子列表」是**渲染好的 DOM**，里面就有 time / 英文 / 中文，
 * 不需要签名。
 *
 * ## 为什么不用截图/人工
 *
 * 一次抓取要 12 秒、300 集就是 1 小时；如果每集都把整页 HTML 打进对话，
 * 上下文根本扛不住。所以这里直接连 CDP 自己驱动，只把结构化结果写文件。
 *
 * 用法：
 *   npx tsx scripts/julebu-harvest.ts --urls /tmp/julebu-urls.txt --out /tmp/julebu-out
 *   # urls 文件每行一个课时页 URL（可带 #名字 后缀用于命名）
 */

import { spawn, type ChildProcess } from "node:child_process"
import fs from "node:fs"
import path from "node:path"

const ROOT = process.cwd()
const argv = process.argv.slice(2)
const val = (f: string, d?: string) => {
  const i = argv.indexOf(f)
  return i > -1 ? argv[i + 1] : d
}
const URLS = val("--urls")
const OUT = val("--out", "/tmp/julebu-out")
const TOKEN = fs.readFileSync("/tmp/.jt", "utf8").trim()
const COOKIE_NAME = "__Secure-julebu.session_token"
const COOKIE_VAL = TOKEN.startsWith(COOKIE_NAME) ? TOKEN.slice(COOKIE_NAME.length) : TOKEN
const PORT = Number(val("--port", "9333"))
/** 连一个已经在跑的 Chrome（沙箱里我们没法自己 spawn，见下方注释）。 */
const CONNECT_ONLY = argv.includes("--connect")

async function cdp(wsUrl: string) {
  const ws = new WebSocket(wsUrl)
  await new Promise<void>((res, rej) => {
    ws.onopen = () => res()
    ws.onerror = (e) => rej(new Error(`ws error: ${String(e)}`))
  })
  let id = 0
  const pending = new Map<number, (v: unknown) => void>()
  ws.onmessage = (ev: MessageEvent) => {
    const msg = JSON.parse(String(ev.data)) as { id?: number; result?: unknown; error?: unknown }
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)!(msg.error ?? msg.result)
      pending.delete(msg.id)
    }
  }
  const send = (method: string, params: Record<string, unknown> = {}, sessionId?: string) =>
    new Promise<unknown>((res) => {
      const mid = ++id
      pending.set(mid, res)
      // flatten 模式下 sessionId 必须在**顶层**，放进 params 会被协议忽略
      ws.send(JSON.stringify({ id: mid, method, params, ...(sessionId ? { sessionId } : {}) }))
    })
  return { send, close: () => ws.close() }
}

async function waitFor(ms: number) {
  await new Promise((r) => setTimeout(r, ms))
}

async function main() {
  if (!URLS) throw new Error("需要 --urls 文件")
  const lines = fs.readFileSync(URLS, "utf8").split("\n").map((l) => l.trim()).filter(Boolean)
  fs.mkdirSync(OUT, { recursive: true })

  /*
    沙箱里 spawn 不动 Chrome：crashpad 要写 ~/Library/...、还要 mach_vm_read，
    直接被拒（实测 Trace/BPT trap）。所以支持 --connect：由外部先把 Chrome 拉起来，
    这个脚本只通过 CDP 驱动它。
  */
  const profile = "/tmp/chrome-julebu"
  const chrome: ChildProcess | null = CONNECT_ONLY ? null : spawn(
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    ["--headless=new", `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, "--no-first-run", "--disable-gpu", "about:blank"],
    { stdio: "ignore", detached: false },
  )

  // 等调试端口起来
  let wsUrl = ""
  for (let i = 0; i < 40; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/json/version`)
      const j = (await r.json()) as { webSocketDebuggerUrl?: string }
      if (j.webSocketDebuggerUrl) { wsUrl = j.webSocketDebuggerUrl; break }
    } catch { /* not ready */ }
    await waitFor(250)
  }
  if (!wsUrl) throw new Error("Chrome 调试端口没起来")

  const browser = await cdp(wsUrl)
  const target = (await browser.send("Target.createTarget", { url: "about:blank" })) as { targetId: string }
  const attach = (await browser.send("Target.attachToTarget", { targetId: target.targetId, flatten: true })) as { sessionId: string }
  const sid = attach.sessionId

  const s = (method: string, params: Record<string, unknown> = {}) =>
    browser.send(method, params, sid)

  await s("Network.enable")
  await s("Page.enable")
  await s("Runtime.enable")
  for (const domain of [".julebu.co"]) {
    await s("Network.setCookie", {
      name: COOKIE_NAME, value: COOKIE_VAL, domain, path: "/", secure: true, httpOnly: true, sameSite: "Lax",
    })
  }

  // 提取表达式：和第 44 行那条调试脚本一致（querySelectorAll('[data-sentence-idx]')）。
  // 注意别在模板串里写正则转义，容易被多层转义吃掉 —— 这里用 split/join 做空白归一。
  /*
    提取表达式。

    不能简单取 `p[0]` / `p[1]`：句式列表里有的行第一个 <p> 是中文（当前句那行结构不同），
    照位置取会串（实测「It is raining today」被取成了「今天下雨了。」）。
    所以按字符集判定：含拉丁字母的段落是英文，含 CJK 的是中文。
  */
  const extract = [
    "JSON.stringify({ title: document.title, rows: [...document.querySelectorAll('[data-sentence-idx]')].map(function(el){",
    "  var cl = function(x){ return (x && x.textContent ? x.textContent : '').split(/\\s+/).join(' ').trim(); };",
    "  var ps = [...el.querySelectorAll('p')].map(cl);",
    "  var en = ps.filter(function(x){ return /[A-Za-z]/.test(x); }).sort(function(a,b){ return b.length - a.length; })[0] || '';",
    "  var zh = ps.filter(function(x){ return /[\\u4e00-\\u9fa5]/.test(x); })[0] || '';",
    "  var t = el.querySelector('.tabular-nums');",
    "  var time = cl(t);",
    "  if (!en) {",  // 当前句那行的英文可能不在 <p> 里（结构不同），用整行文本兜底
    "    var all = cl(el.textContent);",
    "    if (time) all = all.split(time).join(' ').split(/\\s+/).join(' ').trim();",
    "    if (zh) all = all.split(zh).join(' ').split(/\\s+/).join(' ').trim();",
    "    en = all;",
    "  }",
    "  return { time: time, en: en, zh: zh };",
    "})})",
  ].join("\n")

  let ok = 0
  for (const [i, line] of lines.entries()) {
    const [url, name] = line.split("#")
    const file = path.join(OUT, `${(name || `item-${i}`).replace(/[^\w.-]+/g, "_")}.json`)
    if (fs.existsSync(file)) { ok += 1; continue }
    await s("Page.navigate", { url })
    await waitFor(12000)
    const res = (await s("Runtime.evaluate", { expression: extract, returnByValue: true })) as {
      result?: { value?: string }
      exceptionDetails?: { text?: string }
    }
    if (res.exceptionDetails) console.log(`[${i}] 取数异常 ${res.exceptionDetails.text ?? ""}`)
    const raw = res.result?.value
    if (!raw) { console.log(`[${i}] 空 ${url}`); continue }
    let parsed = JSON.parse(raw) as { title: string; rows: Array<{ time: string; en: string; zh: string }> }
    if (!parsed.rows.length) { console.log(`[${i}] 没抓到句子 ${url}`); continue }

    /*
      当前句那一行渲染得不一样：英文在一层被替换掉，列表里只剩中文
      （实测 44 行里恰好缺 1 行，就是当前句）。补法：点开另一行让它变成当前句，
      再抓一次，两次按 time 合并 —— 上次缺的那行这次就是普通行，英文就回来了。
    */
    if (parsed.rows.some((r) => !r.en)) {
      await s("Runtime.evaluate", {
        expression: "document.querySelectorAll('[data-sentence-idx]')[0].click(); 1",
        returnByValue: true,
      })
      await waitFor(3500)
      const res2 = (await s("Runtime.evaluate", { expression: extract, returnByValue: true })) as {
        result?: { value?: string }
      }
      if (res2.result?.value) {
        const again = JSON.parse(res2.result.value) as { rows: Array<{ time: string; en: string; zh: string }> }
        const byTime = new Map(again.rows.map((r) => [r.time, r]))
        parsed = {
          title: parsed.title,
          rows: parsed.rows.map((r) => (r.en ? r : (byTime.get(r.time) ?? r))),
        }
      }
    }
    fs.writeFileSync(file, JSON.stringify(parsed, null, 1), "utf8")
    ok += 1
    console.log(`[${i}] ${parsed.rows.length} 句 → ${path.basename(file)}`)
  }
  console.log(`完成 ${ok}/${lines.length}`)

  await browser.send("Target.closeTarget", { targetId: target.targetId })
  browser.close()
  chrome?.kill()
}

void main()
