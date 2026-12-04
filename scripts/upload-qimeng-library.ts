#!/usr/bin/env tsx
/**
 * 把「英语启蒙UXA」素材库整包上传到 OSS，目录与文件名全部转成英文。
 *
 * Run: npx tsx scripts/upload-qimeng-library.ts            # dry-run：写清单 + 报统计
 *      npx tsx scripts/upload-qimeng-library.ts --apply    # 真上传（可反复跑，已传的会跳过）
 *      npx tsx scripts/upload-qimeng-library.ts --limit 10 # 只处理前 N 个（试跑）
 *
 * ── 为什么单独一个前缀 ──────────────────────────────────────────────────────
 *
 * 用的是同一个 bucket（typenow-covers），但前缀 `qimeng/library/` 与产线内容
 * 隔开：这批是参考素材，不是最终要上架的内容，哪天要清空只会动这一个前缀。
 *
 * ── 命名规则 ────────────────────────────────────────────────────────────────
 *
 * `qimeng/library/<季>/<方向>/<编号>-<英文标题>.<ext>`
 * 例：`qimeng/library/season-06-nov/landscape/262-kitchen-appliances.mp4`
 *
 * 中文标题→英文 slug 的映射来自 `.tmp-qm/slug-map.json`（逐条人工/模型翻译）。
 * 映射缺失时退化成「只留编号」，不会传出中文 key，避免 URL 里出现百分号编码。
 *
 * ── 断点续传 ────────────────────────────────────────────────────────────────
 *
 * 上传前先 HEAD：远端大小与本地一致就跳过。所以中断后重跑不会重复传 56GB。
 * 大文件走 curl 流式上传（`--upload-file`），不把整个文件读进内存。
 */

import { config } from "dotenv"
import { createHmac } from "crypto"
import { spawn } from "child_process"
import { readFileSync, writeFileSync, existsSync } from "fs"
import { readdir, stat } from "fs/promises"
import { dirname, extname, join, relative, sep } from "path"
import { fileURLToPath } from "url"

const __dirname = dirname(fileURLToPath(import.meta.url))
const ROOT = join(__dirname, "..")
config({ path: join(ROOT, ".env.local") })

const APPLY = process.argv.includes("--apply")
const LIMIT = (() => {
  const i = process.argv.indexOf("--limit")
  return i > -1 ? Number(process.argv[i + 1]) || 0 : 0
})()

export const SRC = "/Users/opay-20260168/Downloads/喵学社资料/英语启蒙UXA（持续更新）"
const MAP_FILE = join(ROOT, ".tmp-qm/slug-map.json")
const MANIFEST = join(ROOT, ".tmp-qm/library-manifest.csv")
const LOG = join(ROOT, ".tmp-qm/library-upload.log")

export const BUCKET = process.env.OSS_BUCKET || "typenow-covers"
export const HOST = process.env.OSS_MEDIA_BASE || "https://cdn.typenow.cn"
const OSS_ENDPOINT = `${BUCKET}.oss-cn-hangzhou.aliyuncs.com`
export const PREFIX = "qimeng/library"
const CONCURRENCY = 8

/** 目录名 → 英文段。键是相对 SRC 的路径（用 `/` 分隔）。 */
export const DIRS: Record<string, string> = {
  "英语启蒙-第一期（5-6月）": "season-01-may-jun",
  "英语启蒙-第二期（7月）": "season-02-jul",
  "英语启蒙-第三期（8月）": "season-03-aug",
  "英语启蒙-第四期（9月）": "season-04-sep",
  "05 英语启蒙-第五期（10月）": "season-05-oct",
  "06 英语启蒙-第六期（11月）": "season-06-nov",
  "07 英语启蒙-第七期（12月）": "season-07-dec",
  "08 英语启蒙-第八期（1月）": "season-08-jan",
  "09 英语启蒙-第九期（2月）": "season-09-feb",
  "06 新·全横屏视频": "season-06b-landscape",
  "第一波更新": "wave-01",
  "Frankの启迪小屋": "frank-studio",
  // 方向
  "横版": "landscape",
  "横屏": "landscape",
  "竖版": "portrait",
  "竖屏": "portrait",
  "03 横版": "landscape",
  "04 横版": "landscape",
  "03 竖版": "portrait",
  "04 竖版": "portrait",
}

export const TYPES: Record<string, string> = {
  ".mp4": "video/mp4",
  ".mov": "video/quicktime",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
}

const akId = process.env.ALIYUN_ACCESS_KEY_ID?.trim()
const akSecret = process.env.ALIYUN_ACCESS_KEY_SECRET?.trim()

/** OSS v1 签名：Content-Type 参与签名，必须与 curl 实际发出的完全一致。 */
function ossAuth(verb: string, key: string, contentType: string, date: Date): string {
  const resource = `/${BUCKET}/${key}`
  const sts = `${verb}\n\n${contentType}\n${date.toUTCString()}\n${resource}`
  return `OSS ${akId}:${createHmac("sha1", akSecret as string).update(sts).digest("base64")}`
}

export function loadSlugMap(): Record<string, string> {
  if (!existsSync(MAP_FILE)) {
    console.warn(`⚠ 没有 ${MAP_FILE}，文件名将退化为「编号」`)
    return {}
  }
  return JSON.parse(readFileSync(MAP_FILE, "utf8")) as Record<string, string>
}

/** 标题 → slug。保留标题里的编号前缀（262 / 02 / 10）。 */
function slugifyTitle(title: string, map: Record<string, string>): string {
  const m = title.match(/^(\d{1,4})\s*(.*)$/)
  const num = m?.[1] ?? ""
  const rest = (m?.[2] ?? title).trim()
  const mapped = map[rest] ?? map[title] ?? ""
  const base = mapped || rest.replace(/[^\x00-\x7F]/g, "").trim()
  const slug = `${num}${num && base ? "-" : ""}${base}`
    .replace(/[^a-zA-Z0-9-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .toLowerCase()
  return slug || (num ? num : "untitled")
}

export async function walk(dir: string, out: string[] = []): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true })
  for (const e of entries) {
    if (e.name.startsWith(".") || e.name === "__MACOSX") continue
    const full = join(dir, e.name)
    if (e.isDirectory()) await walk(full, out)
    else if (!e.name.endsWith(".downloading")) out.push(full)
  }
  return out
}

export interface Job {
  local: string
  key: string
  size: number
  type: string
}

export function buildKey(relPath: string, map: Record<string, string>): string | null {
  const parts = relPath.split(sep)
  const file = parts.pop() as string
  const ext = extname(file).toLowerCase()
  if (!TYPES[ext]) return null // .DS_Store / PanD 之类直接跳过

  const dirSegs = parts.map((p) => DIRS[p] ?? p.replace(/[^\x00-\x7F]/g, "").trim().replace(/\s+/g, "-").toLowerCase())
  const title = file.slice(0, file.length - ext.length)
  const slug = slugifyTitle(title, map)
  return [PREFIX, ...dirSegs.filter(Boolean), `${slug}${ext}`].join("/")
}

export function head(key: string): Promise<number | null> {
  return new Promise((resolve, reject) => {
    const date = new Date()
    const p = spawn("curl", [
      "-s", "-I", "-o", "/dev/null", "-w", "%{http_code} %{size_download} %{header_json}",
      "-X", "HEAD",
      "-H", `Date: ${date.toUTCString()}`,
      "-H", `Authorization: ${ossAuth("HEAD", key, "", date)}`,
      `https://${OSS_ENDPOINT}/${key}`,
    ])
    let out = ""
    p.stdout.on("data", (d) => (out += d))
    p.on("error", reject)
    p.on("close", () => {
      const code = Number(out.split(" ")[0])
      if (code === 404) return resolve(null)
      if (code !== 200) return resolve(null)
      try {
        const headers = JSON.parse(out.slice(out.indexOf("{")))
        const len = headers["content-length"]?.[0]
        resolve(len ? Number(len) : null)
      } catch {
        resolve(null)
      }
    })
  })
}

export function put(job: Job): Promise<void> {
  return new Promise((resolve, reject) => {
    const date = new Date()
    const p = spawn("curl", [
      "-s", "-S",
      "--fail-with-body",
      "-X", "PUT",
      "--upload-file", job.local,
      "-H", `Date: ${date.toUTCString()}`,
      "-H", `Content-Type: ${job.type}`,
      "-H", "Cache-Control: public, max-age=604800",
      "-H", `Authorization: ${ossAuth("PUT", job.key, job.type, date)}`,
      `https://${OSS_ENDPOINT}/${job.key}`,
    ])
    let err = ""
    p.stderr.on("data", (d) => (err += d))
    p.on("error", reject)
    p.on("close", (code) => (code === 0 ? resolve() : reject(new Error(err.trim() || `curl exit ${code}`))))
  })
}

/** 扫描源目录，算出「每个本地文件 → 一个 OSS key」。上传和目录页共用这一份逻辑。 */
export async function buildJobs() {
  const map = loadSlugMap()
  const all = await walk(SRC)
  const jobs: Job[] = []
  let skippedType = 0
  let unmapped = 0
  let skippedFresh = 0
  const MIN_AGE_MS = 120_000
  // 不同中文标题可能翻成同一个 slug（「动物」和「Animals」都是 animals）。
  // 同目录下重名会互相覆盖，这里按出现顺序补 -2 / -3，保证一个文件一个 key。
  const used = new Map<string, number>()

  for (const local of all) {
    const rel = relative(SRC, local)
    const key = buildKey(rel, map)
    if (!key) {
      skippedType++
      continue
    }
    const st = await stat(local)
    // 正在下载的文件大小还在变，传上去就是半截片子。留 2 分钟冷却。
    if (Date.now() - st.mtimeMs < MIN_AGE_MS) {
      skippedFresh++
      continue
    }
    const title = rel.split(sep).pop() as string
    const plain = title.slice(0, title.length - extname(title).length).replace(/^\d+\s*/, "").trim()
    if (!map[plain]) unmapped++
    let finalKey = key
    const ext = extname(key)
    const stem = key.slice(0, key.length - ext.length)
    const n = used.get(key) ?? 0
    used.set(key, n + 1)
    if (n > 0) finalKey = `${stem}-${n + 1}${ext}`

    jobs.push({ local, key: finalKey, size: st.size, type: TYPES[extname(local).toLowerCase()] })
  }

  return { jobs, skippedType, unmapped, skippedFresh }
}

async function main() {
  if (APPLY && (!akId || !akSecret)) {
    throw new Error("缺少 ALIYUN_ACCESS_KEY_ID / ALIYUN_ACCESS_KEY_SECRET")
  }

  const { jobs, skippedType, unmapped, skippedFresh } = await buildJobs()
  const totalBytes = jobs.reduce((a, j) => a + j.size, 0)
  const totalMB = totalBytes / 1024 / 1024
  const jobs2 = LIMIT ? jobs.slice(0, LIMIT) : jobs
  console.log(`源 ${SRC}`)
  console.log(
    `待传 ${jobs.length} 个文件，${(totalMB / 1024).toFixed(2)}GB；非媒体 ${skippedType} 个、` +
      `刚下载 ${skippedFresh} 个（<2 分钟）已跳过；文件名未映射 ${unmapped} 个`,
  )
  console.log(`目标 oss://${BUCKET}/${PREFIX}/\n`)

  // 清单：无论 dry-run 还是真传都写一份，后面查库/对账都用它
  const csv = ["local,key,size_bytes", ...jobs.map((j) => `"${j.local}","${j.key}",${j.size}`)].join("\n")
  writeFileSync(MANIFEST, csv, "utf8")
  console.log(`清单已写：${MANIFEST}`)
  console.log("样例：")
  for (const j of jobs.slice(0, 5)) console.log(`  ${j.key}`)

  if (!APPLY) {
    console.log("\n（dry-run，未上传；加 --apply 执行）")
    return
  }

  let done = 0
  let skipped = 0
  let failed = 0
  let bytes = 0
  const started = Date.now()
  const logLines: string[] = []

  const queue = [...jobs2]
  async function worker(id: number) {
    for (;;) {
      const job = queue.shift()
      if (!job) return
      const remote = await head(job.key).catch(() => null)
      if (remote === job.size) {
        skipped++
        done++
        if (done % 25 === 0) console.log(`[${id}] ${done}/${jobs2.length} 已跳过 ${skipped}`)
        continue
      }
      try {
        await put(job)
        done++
        bytes += job.size
        if (done % 10 === 0 || done === jobs2.length) {
          const mb = bytes / 1024 / 1024
          const sec = (Date.now() - started) / 1000
          console.log(
            `[${done}/${jobs2.length}] ${mb.toFixed(0)}MB  ${(mb / sec).toFixed(1)}MB/s  跳过 ${skipped} 失败 ${failed}`,
          )
        }
      } catch (e) {
        failed++
        const msg = `FAIL ${job.key} :: ${e instanceof Error ? e.message : e}`
        logLines.push(msg)
        console.error(msg)
      }
    }
  }

  await Promise.all(Array.from({ length: CONCURRENCY }, (_, i) => worker(i)))

  // 清单也传一份到 OSS，跟着数据走：日后只看 bucket 就知道这批素材怎么对应
  try {
    await put({
      local: MANIFEST,
      key: `${PREFIX}/_manifest.csv`,
      size: readFileSync(MANIFEST).length,
      type: "text/csv; charset=utf-8",
    })
    console.log(`清单已上传：${PREFIX}/_manifest.csv`)
  } catch (e) {
    console.warn(`清单上传失败（不影响素材）：${e instanceof Error ? e.message : e}`)
  }
  if (logLines.length) writeFileSync(LOG, logLines.join("\n"), "utf8")
  console.log(
    `\n完成：成功 ${done - skipped}，跳过 ${skipped}，失败 ${failed}，用时 ${((Date.now() - started) / 60000).toFixed(1)} 分钟`,
  )
  if (failed) {
    console.log(`失败清单见 ${LOG}，修好后重跑即可（会跳过已成功的）`)
    process.exit(1)
  }
}

// 只有直接执行这个脚本时才跑上传；被 index 脚本 import 时不要触发
if (process.argv[1]?.includes("upload-qimeng-library")) {
  main().catch((e) => {
    console.error(e instanceof Error ? e.message : e)
    process.exit(1)
  })
}
