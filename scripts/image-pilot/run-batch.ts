#!/usr/bin/env tsx
/**
 * 万张级批量生图：生成 → 压成 1248×702 webp → 传 OSS `sentences-v3/` → 删本地。
 *
 * 为什么不能像 run.ts 那样存本地：单张 2048×1152 PNG 约 3.2 MB，1 万张就是 32 GB，
 * 这台机器只剩 13 GiB。所以「生成即上传」，本地只留当前并发数那么几张。
 *
 * 为什么压成 webp 1248×702：和现有 sentences-v2 池同规格（gen-sentence-images.ts 的产出），
 * 运行时 <img> 直接能换源，不用改前端尺寸；一张约 200–400 KB，OSS 存储压力也小。
 *
 * 用法：
 *   PIXEL_BASE=... PIXEL_KEY=... PIXEL_CONC=96 \
 *   npx tsx scripts/image-pilot/run-batch.ts --prompts=/tmp/clean10k.json --limit=10000
 *
 * 断点续跑：results.jsonl 里已成功过的 stem 会被跳过（--force 可强制重做）。
 */
import { createHmac } from "node:crypto"
import { createRequire } from "node:module"
import fs from "node:fs"
import path from "node:path"
import { config as loadEnv } from "dotenv"

const ROOT = path.join(__dirname, "..", "..")
loadEnv({ path: path.join(ROOT, ".env.local") })

const require2 = createRequire(path.join(ROOT, "package.json"))
let sharp: any
try {
  sharp = require2("sharp")
} catch {
  sharp = createRequire(require2.resolve("next/package.json"))("sharp")
}

function arg(name: string): string | undefined {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`))
  return hit?.slice(name.length + 3)
}

const BASE = (process.env.PIXEL_BASE ?? "").replace(/\/+$/, "")
const KEY = process.env.PIXEL_KEY ?? ""
const MODEL = arg("model") ?? process.env.PIXEL_MODEL ?? "gpt-image-2"
const SIZE = process.env.PIXEL_SIZE ?? "2048x1152"
const CONC = Number(process.env.PIXEL_CONC ?? 96)
const RETRY = Number(process.env.PIXEL_RETRY ?? 2)
const LIMIT = Number(arg("limit") ?? 10000)
const OFFSET = Number(arg("offset") ?? 0)
const PROMPTS = arg("prompts") ?? "/tmp/clean10k.json"
const OUT_DIR = path.join(ROOT, "out", "batch")
const TMP_DIR = path.join(OUT_DIR, "tmp")
const RESULTS = path.join(OUT_DIR, "results.jsonl")
const PREFIX = process.env.OSS_PREFIX ?? "sentences-v3"
const BUCKET = process.env.OSS_BUCKET || "typenow-covers"
const OSS_HOST = `${BUCKET}.oss-cn-hangzhou.aliyuncs.com`
const FORCE = process.argv.includes("--force")
const LOCAL_ONLY = process.env.LOCAL_ONLY === "1"

fs.mkdirSync(TMP_DIR, { recursive: true })

const akId = (process.env.ALIYUN_ACCESS_KEY_ID ?? "").trim()
const akSecret = (process.env.ALIYUN_ACCESS_KEY_SECRET ?? "").trim()
if (!BASE || !KEY) throw new Error("缺少 PIXEL_BASE / PIXEL_KEY")
if (!akId || !akSecret) throw new Error("缺少 ALIYUN_ACCESS_KEY_ID / ALIYUN_ACCESS_KEY_SECRET")

// ── 与 src/lib/sentence-images.ts 完全同口径的 stem，保证运行时能命中 ──────────
function fnv1a32(str: string, seed: number): number {
  let h = seed >>> 0
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 16777619) >>> 0
  }
  return h >>> 0
}
function normalizeSentenceKey(sentence: string): string {
  return String(sentence ?? "")
    .replace(/[\u2018\u2019\u201B\u2032]/g, "'")
    .replace(/[\u201C\u201D\u201E\u2033]/g, '"')
    .toLowerCase()
    .replace(/[^a-z0-9' ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
}
function hashSentenceKey(key: string): string {
  const a = fnv1a32(key, 2166136261)
  const b = fnv1a32(key, (2166136261 ^ 0x9e3779b9) >>> 0)
  return (a.toString(16).padStart(8, "0") + b.toString(16).padStart(8, "0")).slice(0, 12)
}
const stemOf = (s: string) => {
  const k = normalizeSentenceKey(s)
  return k ? hashSentenceKey(k) : null
}

const STYLE =
  "3D 皮克斯风格动画，温暖明亮，柔和自然光，浅色干净背景，圆润可爱的角色，单一视觉中心，画面干净，无文字、无水印，16:9 横幅"

function buildPrompt(sentence: string): string {
  return `${STYLE}。画面内容：这句话描述的日常场景 —— “${sentence}”。硬性要求：①画面中只出现这句话里提到的人物和物品，不得自行添加其他人物或宠物；②人物的动作、朝向、数量必须与句子一致；③句子里的形容词或状态（胖、短、干净、乱、累、冷、热、断、湿、暗、挤、生气等）必须用画面明确表达；④画面里不要出现任何文字、字幕、标签。`
}

// ── OSS v1 签名（与 scripts/upload-word-images-oss.ts 同口径）────────────────
function ossAuth(verb: string, key: string, contentType: string, date: Date): string {
  const resource = `/${BUCKET}/${key}`
  const sts = `${verb}\n\n${contentType}\n${date.toUTCString()}\n${resource}`
  return `OSS ${akId}:${createHmac("sha1", akSecret).update(sts).digest("base64")}`
}

async function upload(key: string, body: Buffer, contentType: string): Promise<void> {
  for (let attempt = 0; attempt <= 2; attempt += 1) {
    const date = new Date()
    try {
      const res = await fetch(`https://${OSS_HOST}/${key}`, {
        method: "PUT",
        headers: {
          Date: date.toUTCString(),
          Authorization: ossAuth("PUT", key, contentType, date),
          "Content-Type": contentType,
        },
        body: new Uint8Array(body),
      })
      if (res.ok) return
      const text = await res.text()
      if (res.status < 500 && res.status !== 429) throw new Error(`OSS ${res.status} ${text.slice(0, 120)}`)
    } catch (e) {
      if (attempt === 2) throw e
    }
    await new Promise((r) => setTimeout(r, 800 * (attempt + 1)))
  }
}

async function toWebp(raw: Buffer): Promise<Buffer> {
  return sharp(raw).resize(1248, 702, { fit: "cover" }).webp({ quality: 82 }).toBuffer()
}

async function runOne(no: number, sentence: string): Promise<void> {
  const stem = stemOf(sentence)
  if (!stem) throw new Error("空句子")
  const key = `${PREFIX}/${stem}.webp`

  const body = { model: MODEL, prompt: buildPrompt(sentence), n: 1, size: SIZE, response_format: "url" }
  const res = await fetch(`${BASE}/v1/images/generations`, {
    method: "POST",
    headers: { Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
  const text = await res.text()
  if (!res.ok) throw new Error(`HTTP ${res.status} ${text.slice(0, 160)}`)
  const json: any = JSON.parse(text)
  let src: string | null = null
  for (const d of json?.data ?? []) {
    if (typeof d?.url === "string") src = d.url
    else if (typeof d?.b64_json === "string") src = `data:image/png;base64,${d.b64_json}`
    if (src) break
  }
  if (!src) throw new Error(`无图片字段 ${text.slice(0, 140)}`)

  const raw = src.startsWith("data:")
    ? Buffer.from(src.slice(src.indexOf(",") + 1), "base64")
    : Buffer.from(await (await fetch(src)).arrayBuffer())
  const webp = await toWebp(raw)
  if (LOCAL_ONLY) {
    const dir = path.join(OUT_DIR, "preview")
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, `${String(no).padStart(3, "0")}-${stem}.webp`), webp)
    return
  }
  await upload(key, webp, "image/webp")
}

async function main() {
  const rawJson = JSON.parse(fs.readFileSync(PROMPTS, "utf8"))
  const sentences: string[] = (Array.isArray(rawJson) ? rawJson : rawJson.items ?? [])
    .map((x: any) => (typeof x === "string" ? x : x.en ?? x.english ?? x.sentence ?? ""))
    .filter((s: string) => s && s.trim().length > 0)

  const done = new Set<string>()
  if (fs.existsSync(RESULTS) && !FORCE) {
    for (const line of fs.readFileSync(RESULTS, "utf8").split("\n")) {
      if (!line.trim()) continue
      try {
        const r = JSON.parse(line)
        if (r.ok && r.stem) done.add(r.stem)
      } catch {}
    }
  }

  const picked = sentences.slice(OFFSET, OFFSET + LIMIT).filter((s) => {
    const stem = stemOf(s)
    return stem ? !done.has(stem) : false
  })

  console.log(`模型 ${MODEL}｜并发 ${CONC}｜待跑 ${picked.length} 条（已跳过 ${done.size}）｜上传 ${PREFIX}/｜日志 ${RESULTS}`)

  const log = fs.createWriteStream(RESULTS, { flags: "a" })
  let cursor = 0
  let ok = 0
  let fail = 0
  let consecutiveFail = 0
  const t0 = Date.now()

  const worker = async () => {
    for (;;) {
      const i = cursor++
      if (i >= picked.length) return
      const sentence = picked[i]
      const stem = stemOf(sentence)!
      const started = Date.now()
      let err: string | null = null
      for (let attempt = 0; attempt <= RETRY; attempt += 1) {
        try {
          await runOne(i, sentence)
          err = null
          break
        } catch (e) {
          err = String(e).slice(0, 200)
          await new Promise((r) => setTimeout(r, 1200 * (attempt + 1)))
        }
      }
      const ms = Date.now() - started
      if (err) {
        fail += 1
        consecutiveFail += 1
        log.write(JSON.stringify({ no: i + 1, en: sentence, stem, ok: false, ms, error: err }) + "\n")
        if (consecutiveFail >= 10) {
          console.error(`!! 连续 ${consecutiveFail} 失败，熔断退出：${err}`)
          log.end()
          process.exit(3)
        }
      } else {
        ok += 1
        consecutiveFail = 0
        log.write(JSON.stringify({ no: i + 1, en: sentence, stem, key: `${PREFIX}/${stem}.webp`, ok: true, ms, bytes: 0 }) + "\n")
      }
      const total = ok + fail
      if (total % 25 === 0 || total === picked.length) {
        const mins = (Date.now() - t0) / 60000
        console.log(`进度 ${total}/${picked.length}｜成功 ${ok} 失败 ${fail}｜${(total / mins).toFixed(1)} 张/分｜剩余约 ${((picked.length - total) / Math.max(total / mins, 0.1)).toFixed(0)} 分`)
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(CONC, picked.length) }, worker))
  log.end()
  console.log(`完成：成功 ${ok}，失败 ${fail}，耗时 ${((Date.now() - t0) / 60000).toFixed(1)} 分钟`)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
