/**
 * 扫描版教材 PDF → 逐页文本（喂给 build-textbook-drafts.mts）。
 *
 * 只做 OCR，不做切句：产出 `/tmp/tb-ocr/<md5>.txt`，页与页之间用 \\f 分隔，
 * 与 pdftotext 的输出格式一致，所以后续流水线不用区分来源。
 *
 * 渲染 200dpi 灰度 + tesseract(eng) 只认英文；中文行 tesseract 会拆成单字，靠
 * build 阶段的 CJK 比例过滤掉。每本书内 4 页并发、书与书之间 3 本并发。
 *
 * 用法：tsx scripts/ocr-textbook.mts [--limit=3] [--concurrency=3]
 */
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, appendFileSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { config } from "dotenv"

const __dirname = dirname(fileURLToPath(import.meta.url))
config({ path: join(__dirname, "..", ".env.local") })

const args = new Map(
  process.argv.slice(2).map((a) => {
    const [k, ...rest] = a.replace(/^--/, "").split("=")
    return [k, rest.join("=") || "true"]
  }),
)
const LIMIT = Number(args.get("limit") ?? 0)
const CONCURRENCY = Number(args.get("concurrency") ?? 3)
const PAGES_IN_FLIGHT = 5
const OCR_DIR = "/tmp/tb-ocr"
mkdirSync(OCR_DIR, { recursive: true })
const LOG = "/tmp/tb-ocr.log"

const INV = JSON.parse(readFileSync("/tmp/tb-inventory.json", "utf8")) as {
  keep: { path: string; stage: string; edition: string; grade: string; term: string; pages: number; hasTextLayer: boolean }[]
}

const PATHS_FILE = args.get("paths")
let books = INV.keep.filter((b) => !b.hasTextLayer)
if (PATHS_FILE && existsSync(PATHS_FILE)) {
  const want = new Set(readFileSync(PATHS_FILE, "utf8").split("\n").filter(Boolean))
  books = INV.keep.filter((b) => want.has(b.path))
}
if (LIMIT) books = books.slice(0, LIMIT)
console.log(`待 OCR ${books.length} 本，书并发 ${CONCURRENCY}，每本页并发 ${PAGES_IN_FLIGHT}`)

async function ocrBook(book: (typeof books)[number]) {
  const md5 = createHash("md5").update(book.path).digest("hex").slice(0, 12)
  const out = join(OCR_DIR, `${md5}.txt`)
  if (existsSync(out)) return { skipped: true as const, pages: 0 }

  const work = join(OCR_DIR, `work-${md5}`)
  rmSync(work, { recursive: true, force: true })
  mkdirSync(work, { recursive: true })
  const total = book.pages || 120

  try {
    // 一次渲染全部页（200dpi 灰度 PNG），再并发 OCR
    execFileSync("pdftoppm", ["-r", "150", "-gray", "-png", book.path, join(work, "p")], {
      timeout: 60 * 60 * 1000,
      maxBuffer: 64 * 1024 * 1024,
    })
    const files = readdirSync(work).filter((f) => f.endsWith(".png")).sort()
    const texts = new Array(files.length).fill("")
    let idx = 0
    async function pageWorker() {
      while (idx < files.length) {
        const i = idx++
        const f = join(work, files[i])
        try {
          // 注意：这台机器上 tesseract 直接读路径会 fopen 失败（沙箱限制），
          // 走 stdin 传字节就正常，别改成传文件名。
          texts[i] = execFileSync("tesseract", ["stdin", "stdout", "-l", "eng", "--psm", "3"], {
            input: readFileSync(f),
            encoding: "utf8",
            timeout: 120000,
            maxBuffer: 32 * 1024 * 1024,
            stdio: ["pipe", "pipe", "ignore"],
          })
        } catch {
          texts[i] = ""
        }
        rmSync(f, { force: true })
      }
    }
    await Promise.all(Array.from({ length: PAGES_IN_FLIGHT }, () => pageWorker()))
    const joined = texts
      .map((t) =>
        t
          .split("\n")
          .map((l) => l.replace(/\s+/g, " ").trim())
          .filter(Boolean)
          .join("\n"),
      )
      .join("\f")
    writeFileSync(out, joined)
    return { skipped: false as const, pages: files.length, total }
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

const queue = [...books]
let done = 0
let failed = 0
async function worker() {
  while (queue.length) {
    const book = queue.shift()!
    const label = `${book.stage}/${book.edition}/${book.grade}/${book.term}`
    const t0 = Date.now()
    try {
      const r = await ocrBook(book)
      done++
      const msg = `${r.skipped ? "skip" : "ok"} ${label} ${r.skipped ? "" : `${r.pages}页`} ${((Date.now() - t0) / 1000).toFixed(0)}s`
      appendFileSync(LOG, msg + "\n")
      console.log(`[${done + failed}/${books.length}] ${msg}`)
    } catch (err) {
      failed++
      appendFileSync(LOG, `FAIL ${label} ${(err as Error).message.slice(0, 160)}\n`)
      console.log(`FAIL ${label} ${(err as Error).message.slice(0, 160)}`)
    }
  }
}
await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()))
console.log(`OCR 完成 ${done}，失败 ${failed}`)
