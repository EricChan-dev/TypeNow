import { createRequire } from "node:module"
import { execFileSync } from "node:child_process"
import fs from "node:fs"
import path from "node:path"

const ROOT = path.resolve(import.meta.dirname, "../..")
const requirePw = createRequire(
  path.join(ROOT, ".lab/OpenMAIC/node_modules/.pnpm/playwright@1.61.0/node_modules/playwright/index.js"),
)
const { chromium } = requirePw("playwright")

const CHROME_PATH = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
const BASE = "http://localhost:3000"
const REC_DIR = path.join(ROOT, "promo-pack-2026-12/assets/recordings")
const TMP_DIR = path.join(ROOT, ".acme-tmp/clean-clip01-rec")

const CLEAN_CSS = `
  nextjs-portal, #__next-build-watcher, [data-nextjs-toast], [data-nextjs-dialog-overlay] {
    display: none !important;
    opacity: 0 !important;
    visibility: hidden !important;
  }
  ::-webkit-scrollbar { width: 0px; height: 0px; }
`

function tokenizeWords(english) {
  return String(english || "")
    .replace(/[.,!?;:"“”()—–-]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
}

async function main() {
  fs.rmSync(TMP_DIR, { recursive: true, force: true })
  fs.mkdirSync(TMP_DIR, { recursive: true })

  const browser = await chromium.launch({ executablePath: CHROME_PATH, headless: true })
  const courseId = "3a5ab4a8-1f74-4358-9a48-3136808b5b47"
  const lessonId = "811119d3-b99a-4541-b1fa-ad68e56cab2f"

  const ctx = await browser.newContext({
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 1,
    hasTouch: false,
  })
  await ctx.addInitScript(
    ({ lid }) => {
      window.localStorage.setItem("typenow.practice.keyboardSkin", "cute-cat")
      window.localStorage.setItem(`typenow:fingering:${lid}`, "on")
      window.localStorage.setItem(`fingeringEnabled:${lid}`, "on")
    },
    { lid: lessonId },
  )

  const vp = await ctx.newPage()
  await vp.goto(`${BASE}/api/auth/dev-login`, { waitUntil: "domcontentloaded", timeout: 30_000 })
  await vp.waitForTimeout(800)

  const allSentences = await vp.evaluate(async (lid) => {
    const r = await fetch(`/api/courses/sentences?lessonId=${lid}`)
    const j = r.ok ? await r.json() : {}
    return j?.sentences || j?.data || (Array.isArray(j) ? j : [])
  }, lessonId)

  await vp.goto(`${BASE}/home/learn/${courseId}?lesson=${lessonId}&mode=dictation`, {
    waitUntil: "domcontentloaded",
    timeout: 45_000,
  })
  await vp.addStyleTag({ content: CLEAN_CSS }).catch(() => {})
  await vp.waitForSelector("input.word-input", { timeout: 25_000 })
  await vp.waitForTimeout(1500)
  await vp.keyboard.press("Escape").catch(() => {})

  const vSw = await vp.getAttribute('[title*="键盘指法"]', "data-on").catch(() => null)
  if (vSw === "false") {
    await vp.click('[title*="键盘指法"]').catch(() => {})
    await vp.waitForTimeout(350)
  }
  await vp.waitForSelector(".pk-skin-img, .pk-root", { timeout: 8000 }).catch(() => {})
  await vp.waitForTimeout(500)

  const client = await vp.context().newCDPSession(vp)
  const frames = []
  let idx = 0
  let stopped = false

  const firstFile = path.join(TMP_DIR, `f_${String(idx++).padStart(5, "0")}.jpg`)
  fs.writeFileSync(firstFile, await vp.screenshot({ type: "jpeg", quality: 94 }))
  frames.push({ file: firstFile, ts: Date.now() })

  client.on("Page.screencastFrame", async (evt) => {
    if (stopped) return
    const file = path.join(TMP_DIR, `f_${String(idx++).padStart(5, "0")}.jpg`)
    fs.writeFileSync(file, Buffer.from(evt.data, "base64"))
    frames.push({ file, ts: Date.now() })
    await client.send("Page.screencastFrameAck", { sessionId: evt.sessionId }).catch(() => {})
  })
  await client.send("Page.startScreencast", {
    format: "jpeg",
    quality: 94,
    maxWidth: 1920,
    maxHeight: 1080,
    everyNthFrame: 1,
  })

  await vp.waitForTimeout(300)
  for (let round = 0; round < 3; round++) {
    const curEn = await vp.evaluate((list) => {
      const txt = document.body.innerText || ""
      for (const s of list) {
        const zh = (s.chinese || s.zh || "").trim()
        if (zh && txt.includes(zh)) return s.english || s.en || ""
      }
      return ""
    }, allSentences)
    console.log(`[Clean Clip 01] Round ${round + 1} typing:`, curEn)
    const ws = tokenizeWords(curEn)
    const activeInput = await vp.$("input.word-input:not([readonly])")
    if (activeInput && ws.length > 0) {
      await activeInput.click().catch(() => {})
      await vp.waitForTimeout(140)
      for (let w = 0; w < ws.length; w++) {
        await vp.keyboard.type(ws[w], { delay: 50 })
        if (w < ws.length - 1) {
          await vp.keyboard.press("Space")
          await vp.waitForTimeout(85)
        }
      }
      await vp.waitForTimeout(180)
      // Enter 提交本句，展示逐词音标与释义结果页（注意：结果页绝不按 Enter，改按 Space 进入下一句，避免在无麦克风环境拉起口语弹窗！）
      await vp.keyboard.press("Enter")
      await vp.waitForTimeout(1150)
      const checkTxt = await vp.evaluate(() => document.body.innerText || "")
      if (checkTxt.includes("无法访问麦克风") || checkTxt.includes("SPEECH SCORE")) {
        await browser.close()
        throw new Error(`第 ${round + 1} 句提交后检测到口语弹窗！`)
      }
      if (round < 2) {
        await vp.keyboard.press("Space").catch(() => {})
        await vp.waitForTimeout(650)
      }
    }
  }

  // 安全检查：确保当前页面不存在「无法访问麦克风」或任何错误弹窗文字
  const pageText = await vp.evaluate(() => document.body.innerText || "")
  if (pageText.includes("无法访问麦克风") || pageText.includes("SPEECH SCORE")) {
    await browser.close()
    throw new Error("录制画面中检测到口语麦克风弹窗，中止生成！")
  }

  stopped = true
  await client.send("Page.stopScreencast").catch(() => {})
  const endTs = Date.now()
  const lines = []
  for (let i = 0; i < frames.length; i++) {
    const nextTs = i + 1 < frames.length ? frames[i + 1].ts : endTs
    const dur = Math.max(0.033, Math.min(1.2, (nextTs - frames[i].ts) / 1000))
    lines.push(`file '${frames[i].file}'`, `duration ${dur.toFixed(4)}`)
  }
  lines.push(`file '${frames[frames.length - 1].file}'`)
  const concatPath = path.join(TMP_DIR, "frames.txt")
  fs.writeFileSync(concatPath, lines.join("\n") + "\n")

  const outMp4 = path.join(REC_DIR, "rec-02-practice-typing.mp4")
  execFileSync(
    "ffmpeg",
    [
      "-y",
      "-v", "error",
      "-f", "concat",
      "-safe", "0",
      "-i", concatPath,
      "-vf", "fps=30,scale=1920:1080:force_original_aspect_ratio=decrease:flags=lanczos,pad=1920:1080:(ow-iw)/2:(oh-ih)/2:white,setsar=1",
      "-c:v", "libx264",
      "-preset", "fast",
      "-crf", "17",
      "-pix_fmt", "yuv420p",
      "-movflags", "+faststart",
      "-an",
      outMp4,
    ],
  )
  fs.rmSync(TMP_DIR, { recursive: true, force: true })
  await browser.close()
  console.log(`✓ 重新录制完成: ${outMp4} (${frames.length} 帧, ${(fs.statSync(outMp4).size / 1024).toFixed(0)} KB)`)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
