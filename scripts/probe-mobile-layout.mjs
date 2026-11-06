/**
 * 手机端布局量尺：用系统 Chrome + 原生 CDP 量真实盒模型，不做任何 DOM/CSS 桩。
 *
 * ── 为什么要它 ──────────────────────────────────────────────────────────────
 *
 * 「练习页在手机上中间一大块空白、内容偏小」这类问题**读 CSS 推断不可靠**：
 * 同一份规则在不同 flex 分配、不同 vh、不同媒体查询叠加下结果完全不同。
 * 2026-11 调这一版时，靠读规则得出的三个结论有两个是错的（以为空白来自
 * padding、以为图被 72vw 卡住），最后都是靠这里量出来的数字定位的：
 * 空白其实来自 `.cyber-main::after { flex: 3 }`，图其实被 `32vh` 卡住。
 *
 * 与 `probe-touch-analytics.mts` 的分工：那个用 matchMedia 桩模拟触屏（它验证
 * 埋点分支），这里要验证**媒体查询本身**是否生效，所以用 CDP 的真实设备模拟
 * （`Emulation.setDeviceMetricsOverride` + `setTouchEmulationEnabled`），
 * `(pointer: coarse)`、`(hover: none)`、vh/dvh 全部走浏览器真实计算。
 *
 * ── 怎么跑 ──────────────────────────────────────────────────────────────────
 *
 *   1. 本地 dev server 已起（`pnpm dev`，默认 3001）；
 *   2. 拍一个已发布的 courseId + lessonId + 一个 userId：
 *        SELECT id FROM users LIMIT 1;
 *        SELECT id, course_id FROM lessons LIMIT 1;   -- course_id 即 courseId
 *   3. 跑：
 *        PORT=3001 COURSE=<courseId> LESSON=<lessonId> USER=<userId> \
 *          node scripts/probe-mobile-layout.mjs 390 844
 *
 * 输出：每个元素的 rect / 字号、两处空白的高度、两张截图（未聚焦 / 已聚焦）。
 * 截图在 /tmp/mobile-<宽>x<高>[-focus].jpg。
 *
 * ── 两个坑 ──────────────────────────────────────────────────────────────────
 *
 *   · **必须用 http://localhost，不能用 127.0.0.1。** Next 16 会拦 127.0.0.1 的
 *     HMR，hydration 不完成 → 练习页永远停在「缺少课程信息」。
 *   · headless 页面默认「窗口未聚焦」，此时 `:focus`、`:has(:focus)` **都不匹配**，
 *     键盘态布局根本测不出来（会看到「聚焦了但布局没变」的假象）。必须开
 *     `Emulation.setFocusEmulationEnabled`。
 *   · dev 的 DATABASE_URL 指向线上库，所以这里把 /api/analytics/* 的请求全部
 *     拦掉，免得量个布局往生产埋点里写脏数据。
 */
import { spawn } from "node:child_process"
import { writeFileSync } from "node:fs"

const PORT = Number(process.env.PORT ?? 3001)
const COURSE = process.env.COURSE
const LESSON = process.env.LESSON
const USER = process.env.USER_ID ?? process.env.USER

if (!COURSE || !LESSON || !USER) {
  console.error("缺参数：需要 COURSE=<courseId> LESSON=<lessonId> USER=<userId>（见文件头注释）")
  process.exit(1)
}

const BASE = `http://localhost:${PORT}`
const CDP_PORT = Number(process.env.CDP_PORT ?? 9224)
const CHROME = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"


const STATE = process.env.STATE ?? "init" // init | typing | done | lesson

/** 页面内的小工具集（一次性注入）。注意：整段是发给 CDP 的表达式，不能用反引号。 */
const HELPERS = `
window.__p = {
  setVal: function (el, v) {
    var d = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value");
    d.set.call(el, v);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  },
  editable: function () {
    return Array.prototype.slice.call(document.querySelectorAll(".word-input"))
      .filter(function (e) { return !e.readOnly && !e.disabled });
  },
  fill: function (words) {
    var ins = this.editable();
    var n = Math.min(ins.length, words.length);
    for (var i = 0; i < n; i++) this.setVal(ins[i], words[i]);
    return { slots: ins.length, words: words.length, filled: n };
  },
  submit: function () {
    var b = document.querySelector('[aria-label="确认提交"]');
    if (b) { b.click(); return "clicked"; }
    return "no-submit";
  },
  // 优先点「即将练习」上的 Enter 徽标（它是真按钮），keydown 在复习屏不一定被接住。
  next: function () {
    var b = document.querySelector(".nsp-enter-hint");
    if (b) { b.click(); return "click"; }
    // 最后一句的复习屏没有「即将练习」预览，前进键在底栏最右（图标变成 ✓）
    var dock = document.querySelector(".control-dock");
    var btns = dock ? dock.querySelectorAll("button") : [];
    if (btns.length) { btns[btns.length - 1].click(); return "dock-last"; }
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true }));
    return "enter";
  },
  probeState: function () {
    return {
      hasInputs: !!document.querySelector("#inputContainer"),
      // 复习屏恒为 .learning-container（见 DictationPractice.tsx:6059 注释）；
      // 不能用 .sentence-plain —— 听写输入态也可能带这句，会把「输入中」误判成「已交卷」。
      hasReview: !!document.querySelector(".learning-container"),
      // 课时完成态是 CompletionScreen，根节点 .celebration-container（标题「恭喜完成！」）
      hasComplete: !!document.querySelector(".celebration-container"),
      mark: (document.querySelector(".celebration-container") || {}).className || null,
      h1: (document.querySelector("h1, h2") || {}).textContent || null,
      chinese: (document.querySelector(".chinese-prompt") || {}).textContent || null,
    };
  },
};
"ok"
`;

/** 把「中文提示 → 英文原句」的对照表拉到页面里（接口顺序可能被打乱，只能靠中文对齐）。 */
const LOAD_MAP = `
(async () => {
  const r = await fetch("/api/courses/sentences?lessonId=${LESSON}");
  const j = await r.json();
  const map = {};
  for (const s of j.sentences || []) map[(s.chinese || "").trim()] = s.english || "";
  window.__map = map;
  return Object.keys(map).length;
})()
`;

const W = Number(process.argv[2] ?? 390)
const H = Number(process.argv[3] ?? 844)

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/** 极简 CDP 客户端（Node 自带 WebSocket，不引入依赖）。 */
class Cdp {
  constructor(url) {
    this.ws = new WebSocket(url)
    this.id = 0
    this.pending = new Map()
    this.listeners = []
  }

  async ready() {
    // 分发器必须在 ready() 里就挂上：若等第一次 on() 才挂，之前任何
    // `await send(...)` 都永远拿不到响应，表现成「进程卡住、没有任何输出」。
    this.ws.addEventListener("message", (ev) => {
      const msg = JSON.parse(String(ev.data))
      if (msg.id && this.pending.has(msg.id)) {
        this.pending.get(msg.id)(msg.result)
        this.pending.delete(msg.id)
        return
      }
      for (const fn of this.listeners) fn(msg)
    })
    await new Promise((res, rej) => {
      this.ws.addEventListener("open", () => res())
      this.ws.addEventListener("error", () => rej(new Error("CDP 连接失败")))
    })
  }

  send(method, params = {}) {
    const id = ++this.id
    return new Promise((res) => {
      this.pending.set(id, res)
      this.ws.send(JSON.stringify({ id, method, params }))
    })
  }

  on(fn) {
    this.listeners.push(fn)
  }

  close() {
    this.ws.close()
  }
}

const MEASURE = `(() => {
  const sel = {
    shell: '.practice-shell',
    header: '.cyber-header',
    main: '.cyber-main',
    promptWrap: '.mission-prompt-wrapper',
    prompt: '.chinese-prompt',
    image: '.full-sentence-image',
    inputs: '#inputContainer',
    footer: '.cyber-footer',
  }
  const box = (el) => {
    if (!el) return null
    const r = el.getBoundingClientRect()
    const cs = getComputedStyle(el)
    return {
      top: Math.round(r.top), bottom: Math.round(r.bottom),
      left: Math.round(r.left), right: Math.round(r.right),
      w: Math.round(r.width), h: Math.round(r.height),
      fs: cs.fontSize,
    }
  }
  const out = {}
  for (const [k, s] of Object.entries(sel)) out[k] = box(document.querySelector(s))
  out.viewport = { w: innerWidth, h: innerHeight, dpr: devicePixelRatio }
  out.coarse = matchMedia('(pointer: coarse)').matches
  out.noHover = matchMedia('(hover: none)').matches
  out.portrait = matchMedia('(orientation: portrait)').matches
  out.active = (document.activeElement && (document.activeElement.className || document.activeElement.tagName)) + ''
  out.slotFocus = !!document.querySelector('.word-input:focus')
  out.scrollTop = Math.round(document.querySelector('.practice-shell')?.scrollTop ?? 0)
  // 溢出元素：右边缘超出视口的（完成态在手机上曾整块横向溢出，截图里句子被切）
  out.overflow = [...document.querySelectorAll('.cyber-main *')].map((el) => {
    const r = el.getBoundingClientRect()
    return { cls: (el.className + '').slice(0, 50), tag: el.tagName, left: Math.round(r.left), right: Math.round(r.right), w: Math.round(r.width), sw: el.scrollWidth }
  }).filter((e) => e.right > innerWidth + 2 || e.left < -2).slice(0, 14)
  out.bodyScrollW = document.body.scrollWidth
  // 复习屏元素清单：class / 字号 / 盒子，用来决定「完成态到底哪一块太大」
  const lc = document.querySelector('.learning-container')
  out.review = lc ? [...lc.querySelectorAll('*')].filter((el) => {
    const r = el.getBoundingClientRect()
    return r.height > 0 && r.width > 0
  }).map((el) => {
    const st = getComputedStyle(el)
    const own = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent.trim()).join('')
    return { cls: (el.className + '').slice(0, 44), tag: el.tagName, fs: st.fontSize, w: Math.round(el.getBoundingClientRect().width), h: Math.round(el.getBoundingClientRect().height), t: own.slice(0, 18) }
  }).slice(0, 40) : null
  const main = document.querySelector('.cyber-main')
  if (main) {
    // 固定/绝对定位的子元素（如软键盘上的「确认」浮层）不参与流，量进去会把
    // 内容高度算大、把下方空占位算成负数。曾因此误判成「插入了一个隐形占位」。
    const kids = [...main.children].filter((c) => {
      const s = getComputedStyle(c)
      if (s.display === 'none' || s.position === 'fixed' || s.position === 'absolute') return false
      return c.getBoundingClientRect().height > 0
    })
    if (kids.length) {
      const first = kids[0].getBoundingClientRect()
      const last = kids[kids.length - 1].getBoundingClientRect()
      const m = main.getBoundingClientRect()
      out.spacerTop = Math.round(first.top - m.top)
      out.spacerBottom = Math.round(m.bottom - last.bottom)
      out.contentH = Math.round(last.bottom - first.top)
      const box = document.querySelector('.input-slots-container, .input-container')
      out.slotBox = box ? box.className + '' : null
      out.slots = box ? [...box.querySelectorAll('.word-input, .preview-input')].map((el) => {
        const r = el.getBoundingClientRect()
        const st = getComputedStyle(el)
        return {
          w: Math.round(r.width), h: Math.round(r.height), top: Math.round(r.top),
          fs: st.fontSize, pad: st.paddingLeft + '/' + st.paddingRight, minW: st.minWidth,
          txt: (el.value || el.textContent || '').trim().slice(0, 14),
        }
      }) : []
      const hdr = document.querySelector('.cyber-header')
      out.headerKids = hdr ? [...hdr.querySelectorAll('*')].map((c) => {
        const r = c.getBoundingClientRect()
        const st = getComputedStyle(c)
        return {
          top: Math.round(r.top), bottom: Math.round(r.bottom), h: Math.round(r.height),
          fs: st.fontSize, cls: (c.className + '').slice(0, 60),
        }
      }).filter((c) => c.h > 0) : []
      out.children = kids.map((c) => {
        const r = c.getBoundingClientRect()
        return { top: Math.round(r.top), bottom: Math.round(r.bottom), h: Math.round(r.height), cls: c.className + '' }
      })
    }
  }
  return JSON.stringify(out)
})()`

async function main() {
  const chrome = spawn(
    CHROME,
    [
      "--headless=new",
      "--no-sandbox",
      "--disable-gpu",
      "--hide-scrollbars",
      `--remote-debugging-port=${CDP_PORT}`,
      `--user-data-dir=/tmp/chrome-layout-probe-${W}x${H}-${CDP_PORT}`,
      "about:blank",
    ],
    { stdio: "ignore" },
  )

  try {
    let page
    for (let i = 0; i < 60; i++) {
      try {
        const list = await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`).then((r) => r.json())
        page = list.find((t) => t.type === "page")
        if (page) break
      } catch {
        /* CDP 还没起来 */
      }
      await sleep(250)
    }
    if (!page) throw new Error("没找到 Chrome 页面 target")

    const cdp = new Cdp(page.webSocketDebuggerUrl)
    await cdp.ready()
    await cdp.send("Page.enable")
    await cdp.send("Runtime.enable")
    await cdp.send("Network.enable")
    await cdp.send("Emulation.setFocusEmulationEnabled", { enabled: true })

    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: W,
      height: H,
      deviceScaleFactor: 3,
      mobile: true,
      screenOrientation: { type: W >= H ? "landscapePrimary" : "portraitPrimary", angle: W >= H ? 90 : 0 },
    })
    await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 })

    // dev 的库指向线上，量布局不该往生产埋点里写数据
    await cdp.send("Fetch.enable", {
      patterns: [{ urlPattern: "*/api/analytics/*", requestStage: "Request" }],
    })
    cdp.on(async (msg) => {
      if (msg.method === "Fetch.requestPaused") {
        await cdp.send("Fetch.failRequest", { requestId: msg.params.requestId, errorReason: "Aborted" })
      }
    })

    // dev 登录旁路（NODE_ENV=development 下直接生效，见 CLAUDE.md）
    await cdp.send("Network.setCookie", {
      url: BASE,
      name: "typenow_session",
      value: `dev:${USER}`,
      path: "/",
    })

    await cdp.send("Page.navigate", { url: `${BASE}/home/learn/${COURSE}?lesson=${LESSON}` })

    let ready = false
    for (let i = 0; i < 90; i++) {
      const r = await cdp.send("Runtime.evaluate", {
        returnByValue: true,
        expression: `!!document.querySelector('#inputContainer') && !!document.querySelector('.chinese-prompt')`,
      })
      if (r?.result?.value === true) {
        ready = true
        break
      }
      await sleep(1000)
    }
    if (!ready) console.log("⚠️ 等练习页渲染超时，仍先量一次")

    await sleep(2500) // 等入场动画（sentence-image-in 0.6s + 余量）

    const report = async (label, shotPath) => {
      const res = await cdp.send("Runtime.evaluate", { returnByValue: true, expression: MEASURE })
      const data = JSON.parse(res.result.value)
      console.log(
        `\n=== ${label}｜${W}×${H}（coarse=${data.coarse} portrait=${data.portrait} ` +
          `active="${data.active}" slotFocus=${data.slotFocus} scrollTop=${data.scrollTop}）===`,
      )
      for (const k of ["shell", "header", "main", "promptWrap", "prompt", "image", "inputs", "footer"]) {
        const b = data[k]
        if (!b) {
          console.log(`  ${k.padEnd(10)} —（不存在）`)
          continue
        }
        console.log(
          `  ${k.padEnd(10)} top=${String(b.top).padStart(4)} bottom=${String(b.bottom).padStart(4)} ` +
            `w=${String(b.w).padStart(4)} h=${String(b.h).padStart(4)} fs=${b.fs}`,
        )
      }
      console.log(`  ── spacerTop=${data.spacerTop} contentH=${data.contentH} spacerBottom=${data.spacerBottom}`)
      if (process.env.DUMP === "1" && data.slots) {
        const rows = new Set(data.slots.map((s) => s.top))
        console.log(`  ── 输入槽：${data.slots.length} 个 / ${rows.size} 行 / 容器「${data.slotBox}」`)
        for (const s of data.slots.slice(0, 10)) {
          console.log(`     top=${String(s.top).padStart(4)} w=${String(s.w).padStart(3)} h=${s.h} fs=${s.fs.padStart(6)} pad=${s.pad.padStart(7)} minW=${s.minW.padStart(4)}  ${s.txt}`)
        }
      }
      if (process.env.DUMP === "1" && data.review) {
        console.log("── 复习屏元素（字号 / 盒子）")
        for (const e of data.review) {
          console.log(`     ${String(e.fs).padStart(7)} ${String(e.w).padStart(4)}x${String(e.h).padStart(3)} ${e.tag} ${e.cls} ${e.t}`)
        }
      }
      if (process.env.DUMP === "1" && data.overflow) {
        console.log(`  ── 横向溢出（body.scrollWidth=${data.bodyScrollW} vs 视口 ${W}）`)
        for (const e of data.overflow) {
          console.log(`     ${e.tag} left=${String(e.left).padStart(4)} right=${String(e.right).padStart(5)} w=${String(e.w).padStart(4)} scrollW=${String(e.sw).padStart(4)}  ${e.cls}`)
        }
      }
      if (process.env.DUMP === "1" && data.headerKids) {
        console.log("  ── .cyber-header 后代（top→bottom h= 字号 class）")
        for (const c of data.headerKids) {
          console.log(`     ${String(c.top).padStart(4)}→${String(c.bottom).padStart(4)} h=${String(c.h).padStart(3)} fs=${c.fs.padStart(6)}  ${c.cls}`)
        }
      }
      if (process.env.DUMP === "1" && data.children) {
        console.log("  ── .cyber-main 子元素（class / top→bottom / 高）")
        for (const c of data.children) {
          console.log(`     ${String(c.top).padStart(4)}→${String(c.bottom).padStart(4)} h=${String(c.h).padStart(4)}  ${c.cls}`)
        }
      }
      if (data.footer && data.inputs) {
        console.log(`  ── 输入区底 → 底栏顶空白：${data.footer.top - data.inputs.bottom}px`)
        if (data.promptWrap) {
          console.log(`  ── 顶栏底 → 提示顶空白：${data.promptWrap.top - (data.header?.bottom ?? 0)}px`)
        }
      }
      const shot = await cdp.send("Page.captureScreenshot", {
        format: "jpeg",
        quality: 82,
        captureBeyondViewport: false,
      })
      writeFileSync(shotPath, Buffer.from(shot.data, "base64"))
      console.log(`  截图：${shotPath}`)
    }

    await report("未聚焦（键盘未弹）", `/tmp/mobile-${W}x${H}.jpg`)

    // 聚焦第一个格子 → 触发 `:has(.word-input:focus)` 那条「内容压到顶部」分支。
    // CDP 弹不出真软键盘，这里验证的是焦点与布局联动，不是键盘实际高度。
    await cdp.send("Runtime.evaluate", {
      returnByValue: true,
      expression: `(() => { const el = document.querySelector('.word-input'); if (el) el.focus(); return !!el })()`,
    })
    await sleep(1200)
    await report("已聚焦（模拟键盘弹起）", `/tmp/mobile-${W}x${H}-focus.jpg`)

    if (STATE === "typing" || STATE === "done" || STATE === "lesson") {
      const drive = async (expression) => {
        const r = await cdp.send("Runtime.evaluate", { returnByValue: true, awaitPromise: true, expression })
        if (r?.exceptionDetails) throw new Error("页面内报错：" + JSON.stringify(r.exceptionDetails.text))
        return r?.result?.value
      }

      await drive(HELPERS)
      const mapped = await drive(LOAD_MAP)
      console.log(`\n── 接口里拉到 ${mapped} 条「中文→英文」对照`)

      // 正在输入态：真的按两个键（走 app 自己的 keydown 路径，不是直接设值）
      if (STATE === "typing") {
        await drive(`(() => {
          var ins = window.__p.editable();
          var el = ins[Math.min(2, ins.length - 1)];
          if (el) el.focus();
          return ins.length;
        })()`)
        await sleep(400)
        for (const ch of (process.env.TYPE_TEXT ?? "ab")) {
          await drive(`(() => {
            var el = document.activeElement;
            if (!el) return 0;
            el.dispatchEvent(new KeyboardEvent("keydown", { key: ${JSON.stringify(ch)}, bubbles: true }));
            return 1;
          })()`)
          await sleep(90)
        }
        await sleep(600)
        await report("正在输入态", `/tmp/mobile-${W}x${H}-typing.jpg`)
        cdp.close()
        chrome.kill("SIGKILL")
        return
      }

      const words = (english) =>
        english
          .split(/\s+/)
          .map((w) => w.replace(/^[^A-Za-z0-9']+|[^A-Za-z0-9']+$/g, ""))
          .filter(Boolean)

      const rounds = STATE === "lesson" ? 40 : 1
      let lastZh = null
      for (let i = 0; i < rounds; i++) {
        const st = await drive("window.__p.probeState()")
        // 课时完成态：既没有输入槽也没有复习屏 —— 只剩汇总页
        if (st.hasComplete || (!st.hasInputs && !st.hasReview)) {
          console.log(`\n── 已到课时完成态（第 ${i} 轮）`)
          break
        }
        // 复习屏：点「即将练习」的 Enter 徽标前进，等中文提示换成下一句
        if (st.hasReview) {
          await drive("window.__p.next()")
          const prev = st.chinese || lastZh || ""
          for (let k = 0; k < 20; k++) {
            await sleep(300)
            const now = await drive(
              "(function(){var e=document.querySelector('.chinese-prompt');return e?(e.textContent||'').trim():''})()",
            )
            if (now && now !== prev) break
          }
          continue
        }
        if (lastZh && st.chinese === lastZh) {
          await sleep(500)
          continue
        }
        const english = await drive(`(function () {
          var el = document.querySelector(".chinese-prompt");
          var zh = el ? (el.textContent || "").trim() : "";
          return window.__map[zh] || null;
        })()`)
        if (!english) {
          console.log(`  第 ${i + 1} 轮：中文提示在对照表里找不到（${st.chinese}），跳过`)
          lastZh = st.chinese
          await drive("window.__p.next()")
          await sleep(900)
          continue
        }
        const fill = await drive(`window.__p.fill(${JSON.stringify(words(english))})`)
        await sleep(250)
        await drive("window.__p.submit()")
        await sleep(1400)
        const after = await drive("window.__p.probeState()")
        console.log(
          `  第 ${i + 1} 轮：填入 ${fill.filled}/${fill.slots} 格，提交后 review=${after.hasReview} inputs=${after.hasInputs}`,
        )
        lastZh = st.chinese
        if (STATE === "done") {
          await report("完成态（提交后）", `/tmp/mobile-${W}x${H}-done.jpg`)
          break
        }
      }
      await report("课时完成态", `/tmp/mobile-${W}x${H}-lesson.jpg`)
      cdp.close()
      chrome.kill("SIGKILL")
      return
    }

    cdp.close()
  } finally {
    chrome.kill("SIGKILL")
  }
}

main().catch((e) => {
  console.error("失败:", e)
  process.exit(1)
})
