/**
 * 封面风格样张生成器（方向②：多风格示例供挑选）。
 *
 * 背景：2026-10-26 用户要求「实用英语封面要么用主题相关的网络海报资源，要么按
 * 哇学社风格多种风格各出一张示例」。本脚本不动库、不进 public/，只产样张到
 * .covers-build/style-samples/，供人工挑选风格后再决定放量方式。
 *
 * 复用 gen-exam-covers.ts 的管线约定：
 *   · glm-image（0.1 元/张）+ 提示词内画标题（5 版式 × 5 配色的 t=0/c=0 变体）
 *   · 「留白 + 标题 + 除标题外无文字」三段式约束
 *   · 节流 8s（避免把账户打进 1302 惩罚窗口）
 *
 * 用法：
 *   npx tsx scripts/gen-cover-style-samples.ts                 # 4 种风格全跑
 *   npx tsx scripts/gen-cover-style-samples.ts --only=cinema   # 只跑指定风格
 */
import fs from "node:fs"
import path from "node:path"
import { config as loadEnv } from "dotenv"

const ROOT = path.join(__dirname, "..")
loadEnv({ path: path.join(ROOT, ".env.local") })

const IMAGE_URL = "https://open.bigmodel.cn/api/paas/v4/images/generations"
const IMAGE_MODEL = "glm-image"
const SIZE = "1440x960"
const OUT_DIR = path.join(ROOT, ".covers-build", "style-samples")

const SLEEP_MS = Number(
  process.argv.find((a) => a.startsWith("--sleep-ms="))?.slice("--sleep-ms=".length) ?? 8000,
)
const ONLY = process.argv.find((a) => a.startsWith("--only="))?.slice("--only=".length)

/** 样张课程：从 TSV 里挑的真实在架课（新闻听力向，场景好写、主题明确）。 */
const COURSE = {
  title: "100篇新闻英语【听力】-BBC新闻",
  main: "新闻英语听力",
  sub: "BBC 精听",
  scene:
    "一位年轻的中国上班族在清晨的地铁车厢里戴着耳机，手持手机听英语新闻，车厢明亮，车窗外透入晨光",
}

/** 4 种候选风格 —— 每种一张样张。 */
const STYLES: { key: string; label: string; text: string }[] = [
  {
    key: "cinema",
    label: "A 电影海报写实风",
    text:
      "电影海报风格写实插画。强方向光影与青橙冷暖对比，剧照式构图，景深层次清楚，质感细腻，有故事感。",
  },
  {
    key: "flat",
    label: "B 扁平商务插画风",
    text:
      "现代扁平插画风格。几何化造型，平涂上色，配色以蓝、青、浅灰为主，克制干净，构图简洁明快。",
  },
  {
    key: "water",
    label: "C 手绘水彩风",
    text:
      "手绘水彩插画风格。柔和晕染与纸纹质感，清新通透的淡彩色调，笔触轻盈自然。",
  },
  {
    key: "anime",
    label: "D 动画赛璐璐风",
    text:
      "日式动画赛璐璐风格。清晰线稿，分层平涂上色，明快高光，背景色彩饱满，像动画宣传海报。",
  },
  {
    key: "line",
    label: "E 简笔画风",
    text:
      "简约线稿简笔画风格。单色深灰细线勾边，纯白背景，线条干净利落，造型圆润简洁，少量淡彩色块点缀，像手绘教学插图。",
  },
]

const LEAVE = "画面中为标题文字留出一片相对简洁开阔的区域，该区域内的背景元素较少。"
const TAIL = "除上述标题外，画面中不出现任何其他文字、字母或数字。"

function buildPrompt(style: string, main: string, sub: string, scene: string): string {
  const label = sub ? `${main} ${sub}` : main
  const pos = `画面顶部（从上边缘往下约 3% 处）有一行醒目的大号中文标题「${label}」，字高约占画面高度的 19%，几乎横跨整幅、水平居中`
  const cols = "圆润粗体，纯白色，配深蓝色粗描边和轻微阴影"
  return `${style}主体：${scene}${LEAVE}${pos}，${cols}。${TAIL}`
}

function zhipuKey(): string {
  const key = process.env.ZHIPU_API_KEY?.trim()
  if (!key) throw new Error("在 .env.local 里找不到 ZHIPU_API_KEY")
  return key
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function genImage(prompt: string): Promise<Buffer> {
  const res = await fetch(IMAGE_URL, {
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
  if (!imgRes.ok) throw new Error(`下载图片失败 HTTP ${imgRes.status}`)
  return Buffer.from(await imgRes.arrayBuffer())
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true })
  const list = ONLY ? STYLES.filter((s) => s.key === ONLY) : STYLES
  const manifest: string[] = []
  for (const s of list) {
    const out = path.join(OUT_DIR, `${COURSE.main}-${s.key}.png`)
    if (fs.existsSync(out)) {
      console.log(`跳过已存在 ${out}`)
    } else {
      const prompt = buildPrompt(s.text, COURSE.main, COURSE.sub, COURSE.scene)
      console.log(`生成 ${s.label} …`)
      try {
        fs.writeFileSync(out, await genImage(prompt))
        console.log(`  完成 ${out} (${(fs.statSync(out).size / 1024).toFixed(0)}KB)`)
      } catch (e: any) {
        console.error(`  失败 ${s.key}: ${e.message}`)
      }
      await sleep(SLEEP_MS)
    }
    if (fs.existsSync(out)) manifest.push(`${s.label}\t${path.basename(out)}`)
  }
  fs.writeFileSync(path.join(OUT_DIR, "MANIFEST.txt"), manifest.join("\n") + "\n")
  console.log("全部完成，样张在 " + OUT_DIR)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
