/**
 * 扫描本地已下载的教材 PDF，产出「要处理哪些书」的清单。
 *
 * 目录约定（用户从网盘整包下载后是这套结构）：
 *   教材下载/<学段>/英语/<版本>/<年级>/<册次>[/<20XX>年度]/<文件名>.pdf
 *
 * 同一版本+年级+册次可能有多份（2024/2025/2026 年度各一版），默认只保留**最新年度**，
 * 因为用户要的是「2026 年秋」在用的课本。旧年度的记录写在 `superseded` 里备查。
 *
 * 用法：tsx scripts/textbook-inventory.mts [--root=<dir>]
 */
import { execFileSync } from "node:child_process"
import { readdirSync, statSync, writeFileSync } from "node:fs"
import { basename, join } from "node:path"

const ROOT = process.argv.find((a) => a.startsWith("--root="))?.split("=")[1] ?? join(process.env.HOME!, "Downloads", "教材下载")

const STAGE_MAP: Record<string, string> = {
  "小学": "primary",
  "xiaoxue54": "primary54",
  "小学（五•四学制）": "primary54",
  "chuzhong": "junior",
  "初中": "junior",
  "chuzhong54": "junior54",
  "初中（五•四学制）": "junior54",
  "gaozhong": "senior",
  "高中": "senior",
}

interface Row {
  path: string
  stage: string
  edition: string
  grade: string
  term: string
  year: number
  sizeBytes: number
  pages: number
  textChars: number
  hasTextLayer: boolean
}

function walk(dir: string, out: string[]) {
  for (const name of readdirSync(dir)) {
    if (name.startsWith(".")) continue
    const p = join(dir, name)
    const st = statSync(p)
    if (st.isDirectory()) walk(p, out)
    else if (name.toLowerCase().endsWith(".pdf")) out.push(p)
  }
}

function pdfPages(path: string): number {
  try {
    const info = execFileSync("pdfinfo", [path], { encoding: "utf8", timeout: 30000 })
    const m = info.match(/^Pages:\s+(\d+)/m)
    return m ? Number(m[1]) : 0
  } catch {
    return 0
  }
}

// 只抽前 6 页判断有没有文字层：扫描件这 6 页也只有封面的零星字符
function textChars(path: string): number {
  try {
    return execFileSync("pdftotext", ["-f", "1", "-l", "6", "-layout", path, "-"], {
      encoding: "utf8",
      timeout: 60000,
      maxBuffer: 32 * 1024 * 1024,
    }).length
  } catch {
    return 0
  }
}

const files: string[] = []
walk(ROOT, files)

const rows: Row[] = []
for (const path of files) {
  const rel = path.slice(ROOT.length + 1).split("/")
  const stage = STAGE_MAP[rel[0]] ?? "unknown"
  const edition = rel[2] ?? "unknown"
  const grade = rel[3] ?? "unknown"
  const term = rel[4] ?? "unknown"
  const yearMatch = rel.slice(5).join("/").match(/(20\d\d)\s*年度/)
  const year = yearMatch ? Number(yearMatch[1]) : 0
  const chars = textChars(path)
  const pages = pdfPages(path)
  rows.push({
    path,
    stage,
    edition,
    grade,
    term,
    year,
    sizeBytes: statSync(path).size,
    pages,
    textChars: chars,
    hasTextLayer: chars > 2000,
  })
  process.stdout.write(`\r${rows.length}/${files.length} ${basename(path).slice(0, 30).padEnd(32)}`)
}
console.log()

// 同书多年度只留最新
const key = (r: Row) => `${r.stage}|${r.edition}|${r.grade}|${r.term}`
const best = new Map<string, Row>()
for (const r of rows) {
  const k = key(r)
  const cur = best.get(k)
  if (!cur || r.year > cur.year || (r.year === cur.year && r.textChars > cur.textChars)) best.set(k, r)
}
const keep = [...best.values()].sort((a, b) => a.stage.localeCompare(b.stage) || a.edition.localeCompare(b.edition))
const superseded = rows.filter((r) => best.get(key(r)) !== r)

const out = "/tmp/tb-inventory.json"
writeFileSync(out, JSON.stringify({ root: ROOT, all: rows, keep, superseded }, null, 1))

const stat = (arr: Row[], label: string) => {
  const text = arr.filter((r) => r.hasTextLayer).length
  console.log(`${label}: ${arr.length} 本，文字层 ${text}，扫描 ${arr.length - text}，合计 ${(arr.reduce((s, r) => s + r.sizeBytes, 0) / 1e9).toFixed(1)} GB`)
}
stat(rows, "全部 PDF")
stat(keep, "去重后保留")
stat(superseded, "被新年度替代")
console.log(`\n按学段：`)
for (const [k, v] of Object.entries(Object.groupBy(keep, (r) => r.stage))) console.log(`  ${k}: ${v!.length}`)
console.log(`\n写 ${out}`)
