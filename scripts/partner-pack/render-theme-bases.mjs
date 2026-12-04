import { createRequire } from "node:module"
import { pathToFileURL } from "node:url"
import fs from "node:fs"
import path from "node:path"

const ROOT = path.resolve(import.meta.dirname, "../..")
const requirePw = createRequire(
  path.join(ROOT, ".lab/OpenMAIC/node_modules/.pnpm/playwright@1.61.0/node_modules/playwright/index.js"),
)
const { chromium } = requirePw("playwright")
const CHROME_PATH = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"

const OUT_DIR = path.join(ROOT, "public/poster/themes")
const TMP_HTML_DIR = path.join(ROOT, ".acme-tmp/poster-themes-html")
fs.mkdirSync(OUT_DIR, { recursive: true })
fs.mkdirSync(TMP_HTML_DIR, { recursive: true })

const fileUrl = (rel) => pathToFileURL(path.join(ROOT, rel)).href
const FONT_HEAVY = fileUrl("promo-remotion/public/fonts/MiSans-Heavy.otf")
const FONT_MEDIUM = fileUrl("promo-remotion/public/fonts/MiSans-Medium.otf")
const FONT_SMILEY = fileUrl("promo-remotion/public/fonts/SmileySans-Oblique.ttf")
const ICON_URL = fileUrl("public/brand/icon.png")

const THEMES = [
  {
    file: "theme-general.jpg",
    bgGrad: "linear-gradient(165deg, #0b132b 0%, #172a4f 48%, #1e40af 100%)",
    pillBg: "rgba(56,189,248,0.18)",
    pillBorder: "rgba(125,211,252,0.45)",
    pillColor: "#7dd3fc",
    pillText: "每天免费练 30 分钟 · 零门槛开练",
    title1: "游戏化学英语",
    title2: "像闯关一样上瘾",
    accent: "#38bdf8",
    shot: fileUrl("promo-pack-2026-12/assets/screenshots/14-pretty-kb-candy-ribbon.png"),
    art: fileUrl("promo-pack-2026-12/assets/ai-art/art-p02-cyber-cat-gamer.png"),
    chips: ["看中文敲英文整句", "逐词音标语法拆解", "1,100+ 门课程"],
  },
  {
    file: "theme-k12.jpg",
    bgGrad: "linear-gradient(165deg, #064e3b 0%, #0f766e 52%, #0369a1 100%)",
    pillBg: "rgba(253,224,71,0.18)",
    pillBorder: "rgba(253,224,71,0.45)",
    pillColor: "#fde047",
    pillText: "2026 新课标小初高同步 · 省心伴学",
    title1: "课本单元同步练",
    title2: "闯关默写不费妈",
    accent: "#fde047",
    shot: fileUrl("promo-pack-2026-12/assets/screenshots/06-textbook-2026.png"),
    art: fileUrl("promo-pack-2026-12/assets/ai-art/art-p03-pixar-sunny-study.png"),
    chips: ["2.2万+ 3D场景句图", "拼图+听写+跟读", "每天免费 30 分钟"],
  },
  {
    file: "theme-exam.jpg",
    bgGrad: "linear-gradient(165deg, #0f172a 0%, #1e1b4b 48%, #1d4ed8 100%)",
    pillBg: "rgba(96,165,250,0.20)",
    pillBorder: "rgba(147,197,253,0.45)",
    pillColor: "#93c5fd",
    pillText: "四六级 · 考研 · 雅思 · 翻译写作破局",
    title1: "告别看得懂写不出",
    title2: "敲整句打通输出闭环",
    accent: "#60a5fa",
    shot: fileUrl("promo-pack-2026-12/assets/screenshots/16-practice-learning-3d.png"),
    art: fileUrl("promo-pack-2026-12/assets/ai-art/art-p01-swiss-keycaps.png"),
    chips: ["句法主干即时拆解", "错句自动间隔复习", "真题高频句型覆盖"],
  },
  {
    file: "theme-speaking.jpg",
    bgGrad: "linear-gradient(165deg, #082f49 0%, #075985 50%, #0284c7 100%)",
    pillBg: "rgba(167,243,208,0.18)",
    pillBorder: "rgba(110,231,183,0.45)",
    pillColor: "#6ee7b7",
    pillText: "48 国际音标 + AI 口语实时打分",
    title1: "一句话四种练法",
    title2: "地道英语脱口而出",
    accent: "#6ee7b7",
    shot: fileUrl("promo-pack-2026-12/assets/screenshots/17-practice-speaking-3d.png"),
    art: fileUrl("promo-pack-2026-12/assets/ai-art/art-p04-glass-4modes.png"),
    chips: ["零基础 48 音标校准", "听写/拼图/精讲/跟读", "下班 15 分钟解压"],
  },
]

function buildHtml(t) {
  return `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"/><style>
    @font-face { font-family: 'MiSansHeavy'; src: url('${FONT_HEAVY}') format('opentype'); }
    @font-face { font-family: 'MiSansMed'; src: url('${FONT_MEDIUM}') format('opentype'); }
    @font-face { font-family: 'SmileySans'; src: url('${FONT_SMILEY}') format('truetype'); }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body { width: 750px; height: 1334px; overflow: hidden; font-family: 'MiSansMed', 'PingFang SC', sans-serif; }
    .canvas {
      width: 750px; height: 1334px; position: relative; overflow: hidden;
      background: ${t.bgGrad}; color: #fff;
    }
    .art-bg {
      position: absolute; right: -18px; top: 68px; width: 290px; height: 290px;
      object-fit: cover; border-radius: 32px; opacity: 0.34;
      transform: rotate(6deg);
      border: 2px solid rgba(255,255,255,0.20);
      box-shadow: 0 20px 50px rgba(0,0,0,0.38);
    }
    .glow {
      position: absolute; left: -120px; top: -120px; width: 440px; height: 440px;
      border-radius: 50%; background: radial-gradient(circle, rgba(255,255,255,0.16), transparent 70%);
    }
    .glow-btm {
      position: absolute; right: -100px; bottom: -100px; width: 420px; height: 420px;
      border-radius: 50%; background: radial-gradient(circle, rgba(255,255,255,0.12), transparent 70%);
    }
    .top { position: relative; z-index: 2; padding: 44px 48px 0; }
    .brand-row { display: flex; align-items: center; gap: 13px; margin-bottom: 22px; }
    .brand-row img { width: 46px; height: 46px; border-radius: 13px; box-shadow: 0 8px 20px rgba(0,0,0,0.28); background: #fff; }
    .brand-name { font-family: 'SmileySans', 'MiSansHeavy', sans-serif; font-size: 33px; letter-spacing: 1px; }
    .pill {
      display: inline-block; padding: 7px 18px; border-radius: 999px;
      background: ${t.pillBg}; border: 1px solid ${t.pillBorder}; color: ${t.pillColor};
      font-size: 19px; font-weight: 700; margin-bottom: 16px;
    }
    h1 { font-family: 'MiSansHeavy', sans-serif; font-size: 52px; line-height: 1.18; letter-spacing: -0.5px; text-shadow: 0 6px 22px rgba(0,0,0,0.28); }
    h1 .hl { color: ${t.accent}; display: block; margin-top: 4px; }
    .shot-card {
      margin: 24px 48px 0; position: relative; z-index: 2;
      border-radius: 20px; overflow: hidden;
      border: 2px solid rgba(255,255,255,0.26);
      box-shadow: 0 22px 48px rgba(0,0,0,0.42);
      height: 336px; background: #0f172a;
    }
    .shot-bar {
      height: 26px; background: rgba(15,23,42,0.94);
      border-bottom: 1px solid rgba(255,255,255,0.1);
      display: flex; align-items: center; padding: 0 12px; gap: 6px;
    }
    .dot { width: 8px; height: 8px; border-radius: 50%; }
    .shot-url { margin-left: 8px; font-size: 11px; color: rgba(255,255,255,0.7); font-weight: 600; }
    .shot-card img { width: 100%; height: 310px; object-fit: cover; object-position: center top; display: block; }
    .chips {
      margin: 18px 48px 0; display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; position: relative; z-index: 2;
    }
    .chip {
      padding: 11px 8px; border-radius: 13px; text-align: center; white-space: nowrap;
      background: rgba(255,255,255,0.14); border: 1px solid rgba(255,255,255,0.20);
      font-size: 15px; font-weight: 700; color: #ffffff;
    }
    /* 下半区（y=816..1264）由前端动态绘制高对比纯白专属二维码名片卡 */
    .tray-hint {
      position: absolute; left: 48px; right: 48px; bottom: 24px; text-align: center;
      font-size: 17px; color: rgba(255,255,255,0.72); letter-spacing: 0.5px;
    }
  </style></head><body>
    <div class="canvas">
      <div class="glow"></div>
      <div class="glow-btm"></div>
      <img class="art-bg" src="${t.art}" alt="" />
      <div class="top">
        <div class="brand-row">
          <img src="${ICON_URL}" alt="" />
          <span class="brand-name">喵学未来</span>
        </div>
        <div class="pill">${t.pillText}</div>
        <h1>${t.title1}<span class="hl">${t.title2}</span></h1>
      </div>
      <div class="shot-card">
        <div class="shot-bar">
          <span class="dot" style="background:#ef4444"></span>
          <span class="dot" style="background:#f59e0b"></span>
          <span class="dot" style="background:#10b981"></span>
          <span class="shot-url">喵学未来 · 实拍练习界面</span>
        </div>
        <img src="${t.shot}" alt="" />
      </div>
      <div class="chips">${t.chips.map((c) => `<span class="chip">✓ ${c}</span>`).join("")}</div>
      <div class="tray-hint">喵学未来 · AI 驱动的中译英整句输出练习平台</div>
    </div>
  </body></html>`
}

const browser = await chromium.launch({ executablePath: CHROME_PATH, headless: true })
const context = await browser.newContext({ viewport: { width: 750, height: 1334 }, deviceScaleFactor: 1.5 })
const page = await context.newPage()

for (const t of THEMES) {
  const htmlPath = path.join(TMP_HTML_DIR, `${t.file}.html`)
  fs.writeFileSync(htmlPath, buildHtml(t), "utf8")
  await page.goto(pathToFileURL(htmlPath).href, { waitUntil: "load" })
  await page.evaluate(() => document.fonts.ready)
  const broken = await page.evaluate(() =>
    Array.from(document.images)
      .filter((img) => !img.complete || img.naturalWidth === 0)
      .map((img) => img.src),
  )
  if (broken.length > 0) {
    throw new Error(`Broken images in ${t.file}: ${broken.join(", ")}`)
  }
  const outPath = path.join(OUT_DIR, t.file)
  await page.screenshot({ path: outPath, type: "jpeg", quality: 84 })
  const kb = (fs.statSync(outPath).size / 1024).toFixed(1)
  console.log(`✓ ${t.file} (${kb} KB)`)
}

await browser.close()
