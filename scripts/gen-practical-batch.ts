/**
 * 实用英语 196 门封面放量（2026-10-28 用户批准方案）。
 *
 * 范围：practical 在架 245 门 − 已恢复旧图的 49 门 = 196 门。
 * 风格：六种等比例（约 33/风格）——
 *   photo（网络实拍，另由 gen-practical-photo-covers.py 合成）、
 *   cinema 电影海报写实 / flat 扁平商务 / water 手绘水彩 / anime 动画赛璐璐 / line 简笔画。
 * 标题：用户要求「多种形态、更夸张」→ 12 种版式 × 6 种配色，按 courseId 哈希轮换。
 *
 * 数据流：
 *   --step=distill   DeepSeek 逐课蒸馏「短副标题 + 场景」→ 结果缓存进 state.json
 *   --step=images    glm-image 出背景图（标题由模型画在图上）→ PNG 落 .covers-build/practical-batch/
 *   --step=compress  PNG → WebP（1440×960, q82）→ 供上传 OSS
 *
 * 用法：
 *   npx tsx scripts/gen-practical-batch.ts --step=distill
 *   npx tsx scripts/gen-practical-batch.ts --step=images --sleep-ms=8000
 *   npx tsx scripts/gen-practical-batch.ts --step=compress
 *   npx tsx scripts/gen-practical-batch.ts --step=images --only=<courseId>   # 单课重跑
 */
import fs from "node:fs"
import path from "node:path"
import { config as loadEnv } from "dotenv"

const ROOT = path.join(__dirname, "..")
loadEnv({ path: path.join(ROOT, ".env.local") })

const TODO_FILE = path.join(ROOT, ".covers-build", "practical-batch-todo.json")
const STATE_FILE = path.join(ROOT, ".covers-build", "practical-batch-state.json")
const PNG_DIR = path.join(ROOT, ".covers-build", "practical-batch")
const WEB_DIR = path.join(ROOT, "public", "images", "courses")

const CREATE_URL = "https://open.bigmodel.cn/api/paas/v4/images/generations"
const IMAGE_MODEL = "glm-image"
const SIZE = "1440x960"
const DEEPSEEK_URL = "https://api.deepseek.com/chat/completions"
const DISTILL_BATCH = 15

const STEP = (process.argv.find((a) => a.startsWith("--step=")) ?? "--step=images").slice(7)
const ONLY = process.argv.find((a) => a.startsWith("--only="))?.slice(7)
const SLEEP_MS = Number(process.argv.find((a) => a.startsWith("--sleep-ms="))?.slice("--sleep-ms=".length) ?? 8000)

type Item = { id: string; title: string; sub: string | null }
type Rec = Item & { style: string; main: string; subTitle?: string; scene?: string; variant?: number; color?: number }

const SUBCAT_MAIN: Record<string, string> = {
  movies_stories: "影视英语",
  classic_textbooks: "经典教材",
  grammar_vocab: "语法词汇",
  listening_speaking: "听说训练",
  daily_oral: "日常口语",
  business_career: "商务职场",
  travel_english: "旅行英语",
}

/** 六风格等比例分配：photo 先吃旅游/商务全部 + 电影类前 10；其余五风格轮转。 */
function assignStyles(items: Item[]): Rec[] {
  const photoSubs = new Set(["travel_english", "business_career"])
  const rec: Rec[] = items.map((it) => ({
    ...it,
    style: "",
    main: SUBCAT_MAIN[it.sub ?? ""] ?? "实用英语",
  }))
  let photoCount = 0
  for (const r of rec) {
    if (photoSubs.has(r.sub ?? "")) {
      r.style = "photo"
      photoCount++
    }
  }
  for (const r of rec) {
    if (photoCount >= 33) break
    if (r.sub === "movies_stories" && r.style === "") {
      r.style = "photo"
      photoCount++
    }
  }
  const aiStyles = ["cinema", "flat", "water", "anime", "line"]
  let k = 0
  for (const r of rec) {
    if (r.style === "photo") continue
    r.style = aiStyles[k % aiStyles.length]
    k++
  }
  return rec
}

type StyleKey = "cinema" | "flat" | "water" | "anime" | "line"
const STYLE_TEXT: Record<StyleKey, string> = {
  cinema:
    "电影海报风格写实插画。强方向光影与青橙冷暖对比，剧照式构图，景深层次清楚，质感细腻，有故事感。",
  flat:
    "现代扁平插画风格。几何化造型，平涂上色，配色以蓝、青、浅灰为主，克制干净，构图简洁明快。",
  water: "手绘水彩插画风格。柔和晕染与纸纹质感，清新通透的淡彩色调，笔触轻盈自然。",
  anime: "日式动画赛璐璐风格。清晰线稿，分层平涂上色，明快高光，背景色彩饱满，像动画宣传海报。",
  line: "简约线稿简笔画风格。单色深灰细边，纯白背景，线条干净利落，造型圆润简洁，少量淡彩色块点缀，像手绘教学插图。",
}

/** 12 种标题版式（用户：多种形态、更夸张）。 */
const TITLE_VARIANTS: string[] = [
  "画面顶部（距上缘约 3%）一行醒目的大号中文标题「{label}」，字高约占画面高度的 22%，几乎横跨整幅、水平居中",
  "画面上部两行中文标题：第一行「{main}」字高约占 20%，第二行「{sub}」约占 13%，两行水平居中",
  "画面中部偏上（距上缘约 26%）一行大号中文标题「{label}」，字高约占 20%，水平居中",
  "画面左上角错落排列两行中文标题：「{main}」字高约占 22%、「{sub}」约占 13%，整体靠左",
  "画面右侧竖排一行大号中文标题「{label}」，字高约占 20%，副标题「{sub}」横排在左下方",
  "画面底部一行超大中文标题「{label}」，字高约占 28%，几乎压满整幅宽度，带约 6 度轻微倾斜",
  "画面中部偏上一行空心描边中文标题「{label}」，字高约占 26%，白色描边、内部浅色或透明",
  "画面上部一块横向圆角标签底色块，块上写大号中文标题「{label}」，字高约占 18%",
  "画面上部一行渐变彩色（橙到粉）大号中文标题「{label}」，字高约占 22%，带约 5 度倾斜",
  "画面左上角手写体大号中文标题「{label}」，字高约占 22%，旁边有一个手绘涂鸦圈住标题",
  "画面左上角倾斜约 8 度的大号中文标题「{label}」，字高约占 24%，像贴上去的",
  "画面底部一条半透明深色横条，横条上写大号中文标题「{label}」，字高约占 20%",
]

const TITLE_COLORS: string[] = [
  "纯白色，配深蓝色粗描边和轻微阴影",
  "亮橙色，配深蓝色粗描边",
  "深蓝色纯色平涂，不加描边",
  "奶油白，配深绿色粗描边",
  "渐变橙粉色，配白色粗描边",
  "亮黄色，配黑色粗描边",
]

const LEAVE = "画面中为标题文字留出一片相对简洁开阔的区域，该区域内的背景元素较少。"
const TAIL = "除上述标题外，画面中不出现任何其他文字、字母或数字。"
const NO_TEXT = "画面中的纸张、书本、笔记本、试卷、白板、黑板、卡片、屏幕一律为空白。"

function h(cid: string, salt: string, n: number): number {
  let x = 0x811c9dc5
  for (let i = 0; i < cid.length; i++) x = Math.imul(x ^ cid.charCodeAt(i), 0x01000193) >>> 0
  for (let i = 0; i < salt.length; i++) x = Math.imul(x ^ salt.charCodeAt(i), 0x01000193) >>> 0
  return x % n
}

function buildPrompt(r: Rec): string {
  const label = r.subTitle ? `${r.main} ${r.subTitle}` : r.main
  const tpl = TITLE_VARIANTS[r.variant ?? 0]
    .replace("{label}", label)
    .replace("{main}", r.main)
    .replace("{sub}", r.subTitle ?? "")
  const color = TITLE_COLORS[r.color ?? 0]
  const style = STYLE_TEXT[(r.style as StyleKey) ?? "flat"] ?? STYLE_TEXT.flat
  return `${style}主体：${r.scene}${LEAVE}${tpl}，${color}。${NO_TEXT}${TAIL}`
}

function zhipuKey(): string {
  const k = process.env.ZHIPU_API_KEY?.trim()
  if (!k) throw new Error("缺少 ZHIPU_API_KEY")
  return k
}
function deepseekKey(): string {
  const k = process.env.DEEPSEEK_API_KEY?.trim()
  if (!k) throw new Error("缺少 DEEPSEEK_API_KEY")
  return k
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

function loadItems(): Item[] {
  return JSON.parse(fs.readFileSync(TODO_FILE, "utf8")) as Item[]
}
function loadState(): Rec[] {
  if (fs.existsSync(STATE_FILE)) return JSON.parse(fs.readFileSync(STATE_FILE, "utf8")) as Rec[]
  const rec = assignStyles(loadItems())
  fs.writeFileSync(STATE_FILE, JSON.stringify(rec, null, 1))
  return rec
}
function saveState(rec: Rec[]) {
  fs.writeFileSync(STATE_FILE, JSON.stringify(rec, null, 1))
}

async function distill(rec: Rec[]) {
  const todo = rec.filter((r) => r.style !== "photo" && (!r.scene || !r.subTitle))
  console.log(`蒸馏 ${todo.length} 门（已有场景跳过）`)
  for (let i = 0; i < todo.length; i += DISTILL_BATCH) {
    const batch = todo.slice(i, i + DISTILL_BATCH)
    const lines = batch.map((r, j) => `${j}. 标题：${r.title}｜子类：${r.sub ?? "实用英语"}`)
    const prompt = `你是英语实用口语/职场课程封面的文案编辑。给定课程标题与子类别，为每门课产出：sub（0~10 个字的内容词，如「BBC 精听」「机场值机」「职场邮件」「影视经典」；课程本身综合泛化时给空字符串）和 scene（30~60 字的中文插画场景描述，主体是成年学习者或职场人士，绝不出现幼儿/小学生；场景限定在真实生活或工作场景：咖啡馆点单、机场值机、会议室汇报、街头问路、超市购物、家中厨房、影院观影、旅行途中；要有具体动作与道具，与课程内容呼应，各课程之间不同。绝对不能出现「字幕/屏幕上的字/招牌上的字/写着字」；若出现手机/菜单/招牌/屏幕，必须说明是空白的。不要描述任何文字、字母、数字）。\n\n${lines.join("\n")}\n\n只输出 JSON 数组，每项 {"i":序号,"sub":"...","scene":"..."}，不要任何解释。`
    const res = await fetch(DEEPSEEK_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${deepseekKey()}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "deepseek-chat",
        messages: [{ role: "user", content: prompt }],
        temperature: 0.7,
        max_tokens: 4000,
      }),
      signal: AbortSignal.timeout(120_000),
    })
    const json: any = await res.json().catch(() => null)
    if (!res.ok) throw new Error(`DeepSeek HTTP ${res.status} ${JSON.stringify(json).slice(0, 200)}`)
    const text = json?.choices?.[0]?.message?.content ?? ""
    const m = text.match(/\[[\s\S]*\]/)
    if (!m) throw new Error(`蒸馏输出无法解析: ${text.slice(0, 200)}`)
    const arr = JSON.parse(m[0]) as { i: number; sub: string; scene: string }[]
    for (const a of arr) {
      const r = batch[a.i]
      if (!r) continue
      r.subTitle = (a.sub ?? "").trim()
      r.scene = (a.scene ?? "").trim()
    }
    saveState(rec)
    console.log(`  已蒸馏 ${Math.min(i + DISTILL_BATCH, todo.length)}/${todo.length}`)
    await sleep(1000)
  }
  for (const r of rec) {
    if (r.style === "photo") continue
    if (r.variant === undefined) r.variant = h(r.id, "T", TITLE_VARIANTS.length)
    if (r.color === undefined) r.color = h(r.id, "C", TITLE_COLORS.length)
  }
  saveState(rec)
  console.log("蒸馏完成")
}

async function genImage(prompt: string): Promise<Buffer> {
  const res = await fetch(CREATE_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${zhipuKey()}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: IMAGE_MODEL, prompt, size: SIZE, watermark_enabled: false }),
    signal: AbortSignal.timeout(180_000),
  })
  const json: any = await res.json().catch(() => null)
  if (!res.ok) {
    const code = json?.error?.code
    if (code === "1301") throw new Error(`CONTENT_FILTER: ${(json?.error?.message ?? "").slice(0, 120)}`)
    if (res.status === 429) throw new Error("RATE_LIMIT")
    throw new Error(`HTTP ${res.status} ${JSON.stringify(json).slice(0, 200)}`)
  }
  const url = json?.data?.[0]?.url
  if (!url) throw new Error(`响应无图片：${JSON.stringify(json).slice(0, 200)}`)
  const imgRes = await fetch(url, { signal: AbortSignal.timeout(120_000) })
  if (!imgRes.ok) throw new Error(`下载失败 HTTP ${imgRes.status}`)
  return Buffer.from(await imgRes.arrayBuffer())
}

async function images(rec: Rec[]) {
  fs.mkdirSync(PNG_DIR, { recursive: true })
  const todo = rec.filter(
    (r) => r.style !== "photo" && r.scene && (!ONLY || r.id === ONLY) && !fs.existsSync(path.join(PNG_DIR, `${r.id}.png`)),
  )
  console.log(`出图 ${todo.length} 门`)
  let ok = 0, fail = 0
  for (const r of todo) {
    try {
      const prompt = buildPrompt(r)
      fs.writeFileSync(path.join(PNG_DIR, `${r.id}.png`), await genImage(prompt))
      ok++
      if (ok % 10 === 0) console.log(`  进度 ${ok}/${todo.length}`)
    } catch (e: any) {
      fail++
      console.error(`  ✗ ${r.id}「${r.title.slice(0, 16)}」: ${e.message.slice(0, 120)}`)
    }
    await sleep(SLEEP_MS)
  }
  console.log(`出图完成：成功 ${ok}，失败 ${fail}（可重跑，已存在的会跳过）`)
}

async function compress() {
  const { createRequire } = await import("node:module")
  const cwdRequire = createRequire(path.join(ROOT, "scripts", ".resolve-anchor.cjs"))
  const nextRequire = createRequire(cwdRequire.resolve("next/package.json"))
  const sharp = nextRequire("sharp") as typeof import("sharp")
  fs.mkdirSync(WEB_DIR, { recursive: true })
  const pngs = fs.readdirSync(PNG_DIR).filter((f) => f.endsWith(".png"))
  let n = 0
  for (const f of pngs) {
    const id = f.replace(/\.png$/, "")
    const out = path.join(WEB_DIR, `${id}.webp`)
    await sharp(path.join(PNG_DIR, f)).resize(1440, 960, { fit: "cover" }).webp({ quality: 82 }).toFile(out)
    n++
  }
  console.log(`压缩完成 ${n} 张 → ${WEB_DIR}`)
}

;(async () => {
  const rec = loadState()
  if (STEP === "distill") await distill(rec)
  else if (STEP === "images") await images(rec)
  else if (STEP === "compress") await compress()
  else throw new Error(`未知 --step=${STEP}`)
})().catch((e) => {
  console.error("ERR", e.message)
  process.exit(1)
})
