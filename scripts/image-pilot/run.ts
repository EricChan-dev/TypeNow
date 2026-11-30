#!/usr/bin/env tsx
/**
 * 100 张「3D 皮克斯风」试产脚本（配图重建计划的第一道闸门）。
 *
 * 为什么要先试产：现有句图来自外部池（sentences-v2），本地脚本产不出同款 3D；
 * 必须先在目标平台上确认「图生图 / 文生图」能把角色、光照、画幅复刻出来，
 * 再决定是否批量（批量 7 万张，风格跑偏的返工代价远大于 0.2 元试产）。
 *
 * 用法：
 *   PIXEL_BASE=https://your-endpoint PIXEL_KEY=sk-xxx \
 *   npx tsx scripts/image-pilot/run.ts                 # 跑全部 100 张
 *   ... npx tsx scripts/image-pilot/run.ts --only=1-10 # 只跑前 10 张
 *   ... npx tsx scripts/image-pilot/run.ts --model=gemini-3-pro-image
 *
 * 输出：
 *   out/image-pilot/<no>-<kind>-<slug>.png
 *   out/image-pilot/results.jsonl   每行 {no,kind,prompt,ok,url,ms,error}
 *
 * 平台契约（magic·art 文档）：
 *   POST {BASE}/v1/images/generations   {model, prompt, n, size, response_format}
 *   → 同步 {data:[{url|b64_json}]} 或 异步 {id|request_id, status}
 *   GET  {BASE}/v1/images/tasks/{id}    轮询到 status=completed
 *   兼容：POST {BASE}/v1beta/models/{model}:generateContent（Gemini 原生）
 */
import fs from "node:fs"
import path from "node:path"

const ROOT = path.join(__dirname, "..", "..")
const OUT = path.join(ROOT, process.env.PIXEL_OUT ?? path.join("out", "image-pilot"))
fs.mkdirSync(OUT, { recursive: true })

const BASE = (process.env.PIXEL_BASE ?? "").replace(/\/+$/, "")
const KEY = process.env.PIXEL_KEY ?? ""
const MODEL = arg("model") ?? process.env.PIXEL_MODEL ?? "gemini-3.1-flash-image"
const SIZE = process.env.PIXEL_SIZE ?? "1536x864"
const TEMPLATE = arg("template") ?? "v1"
const PROMPTS_FILE = arg("prompts") ?? "scripts/image-pilot/prompts.json"
const CONC = Number(process.env.PIXEL_CONC ?? 4)
const RETRY = Number(process.env.PIXEL_RETRY ?? 2)

function arg(name: string): string | undefined {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`))
  return hit?.slice(name.length + 3)
}

if (!BASE || !KEY) {
  console.error("缺少 PIXEL_BASE / PIXEL_KEY：请用控制台「复制连接信息」得到的接口地址（不以 /v1 结尾）与完整 Key。")
  process.exit(1)
}

/** 风格串：3D 皮克斯，与 sentences-v2 现有池对齐。 */
const STYLE =
  "3D 皮克斯风格动画，温暖明亮，柔和自然光，浅色干净背景，圆润可爱的角色，单一视觉中心，画面干净，无文字、无水印，16:9 横幅"

interface Item {
  no: number
  kind: "sentence" | "word"
  en?: string
  word?: string
  scene: string
}

function buildPrompt(it: Item): string {
  // 词图：单体、无场景、纯色浅底（避免再出「奶好」这类文字卡）
  if (it.kind === "word") {
    return `${STYLE}。主体：${it.scene}。要求：只画一个主体，居中，占画面 60%~70%，纯浅色背景，不要场景、不要文字、不要多个物体。`
  }
  if (TEMPLATE === "v2") {
    // v2：修 v1 试产暴露的两类问题——自行添加人物、形容词没画出来
    return `${STYLE}。画面内容：${it.scene}。硬性要求：①画面中只出现上面提到的人物和物品，不得自行添加其他人物或宠物；②人物的动作、朝向、数量必须与描述一致；③描述里出现的形容词或状态（胖、短、干净、乱、累、冷、热、断、湿、暗、挤、生气等）必须用画面明确表达出来；④画面里不要出现任何文字、字幕、标签。`
  }
  return `${STYLE}。画面：${it.scene}。要求：一个清晰的生活场景，人物是同一套卡通角色（小男孩 / 小女孩 / 妈妈），动作一眼可读，不要文字。`
}

const slug = (s: string) =>
  s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40)

async function post(url: string, body: unknown): Promise<Response> {
  return fetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
}

async function get(url: string): Promise<Response> {
  return fetch(url, { headers: { Authorization: `Bearer ${KEY}` } })
}

function extractImages(json: any): string[] {
  const out: string[] = []
  const push = (v: unknown) => {
    if (typeof v === "string" && v.length > 32) out.push(v)
  }
  for (const d of json?.data ?? []) {
    push(d?.url)
    if (typeof d?.b64_json === "string") out.push(`data:image/png;base64,${d.b64_json}`)
  }
  for (const c of json?.candidates ?? []) {
    for (const p of c?.content?.parts ?? []) {
      if (typeof p?.inlineData?.data === "string") {
        out.push(`data:${p.inlineData.mimeType ?? "image/png"};base64,${p.inlineData.data}`)
      }
    }
  }
  return out
}

async function saveImage(src: string, file: string): Promise<void> {
  if (src.startsWith("data:")) {
    const b64 = src.slice(src.indexOf(",") + 1)
    fs.writeFileSync(file, Buffer.from(b64, "base64"))
    return
  }
  const res = await fetch(src)
  if (!res.ok) throw new Error(`下载失败 ${res.status}`)
  fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()))
}

async function generate(it: Item): Promise<{ ok: boolean; url?: string; error?: string }> {
  const prompt = buildPrompt(it)
  const name = `${String(it.no).padStart(3, "0")}-${it.kind}-${slug(it.word ?? it.en ?? String(it.no))}.png`
  const file = path.join(OUT, name)
  if (fs.existsSync(file) && !process.argv.includes("--force")) return { ok: true, url: file }

  const body = { model: MODEL, prompt, n: 1, size: SIZE, response_format: "url" }
  let res = await post(`${BASE}/v1/images/generations`, body)

  // 平台若只开放 Gemini 原生接口，回退到 generateContent
  if (res.status === 404) {
    res = await post(`${BASE}/v1beta/models/${MODEL}:generateContent`, {
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { responseModalities: ["IMAGE"] },
    })
  }
  const text = await res.text()
  if (!res.ok) return { ok: false, error: `HTTP ${res.status} ${text.slice(0, 200)}` }

  let json: any
  try {
    json = JSON.parse(text)
  } catch {
    return { ok: false, error: `非 JSON 响应 ${text.slice(0, 120)}` }
  }

  let imgs = extractImages(json)
  const taskId = json?.id ?? json?.request_id ?? json?.data?.[0]?.id
  if (imgs.length === 0 && taskId) {
    for (let i = 0; i < 60; i += 1) {
      await new Promise((r) => setTimeout(r, 3000))
      const q = await get(`${BASE}/v1/images/tasks/${taskId}`)
      const qj = await q.json().catch(() => null)
      imgs = extractImages(qj)
      const st = String(qj?.status ?? qj?.data?.status ?? "").toLowerCase()
      if (imgs.length > 0) break
      if (st === "failed" || st === "error") return { ok: false, error: `任务失败 ${JSON.stringify(qj).slice(0, 200)}` }
    }
  }
  if (imgs.length === 0) return { ok: false, error: `无图片字段 ${text.slice(0, 200)}` }

  await saveImage(imgs[0], file)
  return { ok: true, url: file }
}

async function main() {
  const items: Item[] = JSON.parse(fs.readFileSync(path.join(ROOT, PROMPTS_FILE), "utf8"))
  const only = arg("only")
  const picked = only
    ? items.filter((it) => {
        const [a, b] = only.split("-").map(Number)
        return it.no >= a && it.no <= (b || a)
      })
    : items
  console.log(`模型 ${MODEL}，共 ${picked.length} 张，并发 ${CONC}，输出 ${OUT}`)

  const log = fs.createWriteStream(path.join(OUT, "results.jsonl"), { flags: "a" })
  let done = 0
  let failed = 0
  let cursor = 0

  const worker = async () => {
    for (;;) {
      const i = cursor++
      if (i >= picked.length) return
      const it = picked[i]
      const t0 = Date.now()
      let r: { ok: boolean; url?: string; error?: string } = { ok: false, error: "unknown" }
      for (let attempt = 0; attempt <= RETRY; attempt += 1) {
        try {
          r = await generate(it)
          if (r.ok) break
        } catch (e) {
          r = { ok: false, error: String(e).slice(0, 200) }
        }
        await new Promise((res) => setTimeout(res, 1500 * (attempt + 1)))
      }
      done += 1
      if (!r.ok) failed += 1
      log.write(JSON.stringify({ ...it, ok: r.ok, url: r.url, ms: Date.now() - t0, error: r.error }) + "\n")
      console.log(`${r.ok ? "✅" : "❌"} ${it.no} ${it.kind} ${it.word ?? it.en} ${Date.now() - t0}ms ${r.error ?? ""}`)
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONC, picked.length) }, worker))
  log.end()
  console.log(`完成 ${done}，失败 ${failed}`)
  if (failed) process.exitCode = 2
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
