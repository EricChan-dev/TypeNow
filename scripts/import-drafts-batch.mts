/**
 * 批量把 /tmp/tb-drafts/*.json 导成正式课程（含封面裁切、发布）。
 *
 * 版本 key 由「学段 + 版本名」推导，学段带 54 的加 `54` 后缀；年级映射到 sub_category_key。
 * 封面用 PDF 第 1 页（左右各半的跨页）裁右半，再居中裁成 3:4。
 *
 * 可重复执行：库里已有同 version+grade+term 的「2026版」课程就跳过。
 *
 * 用法：tsx scripts/import-drafts-batch.mts [--limit=5] [--dry]
 */
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readdirSync, readFileSync, appendFileSync, statSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { config } from "dotenv"
import mysql from "mysql2/promise"

const __dirname = dirname(fileURLToPath(import.meta.url))
config({ path: join(__dirname, "..", ".env.local") })

const args = new Map(
  process.argv.slice(2).map((a) => {
    const [k, ...rest] = a.replace(/^--/, "").split("=")
    return [k, rest.join("=") || "true"]
  }),
)
const LIMIT = Number(args.get("limit") ?? 0)
const DRY = args.has("dry")
const FORCE = args.has("force")
const DRAFT_DIR = args.get("dir") ?? "/tmp/tb-drafts"
const COVER_DIR = "/tmp/tb-covers"
mkdirSync(COVER_DIR, { recursive: true })
const LOG = "/tmp/tb-import.log"

interface Draft {
  source: string
  stage: string
  edition: string
  grade: string
  term: string
  year: number
  pages: number
  chapters: { page: number; last?: number; name: string; sentences: { en: string; zh: string }[] }[]
}

/** 版本名 → 我们课程的 textbook_version key（顺序敏感：长词优先） */
function versionKey(stage: string, edition: string): string {
  const rules: [RegExp, string][] = [
    [/粤教沪外教/, "yuejiao_huwai"],
    [/鲁教湘教/, "lujiao_xiangjiao"],
    [/人教版（PEP）/, "pep"],
    [/人教版/, "pep"],
    [/一年级起点/, "pep_start1"],
    [/精通/, "pep_jt"],
    [/孙有中/, "fltrp_sun"],
    [/刘兆义/, "fltrp_liu"],
    [/桂诗春/, "fltrp_chen"],
    [/陈琳/, "fltrp_chen"],
    [/外研/, "fltrp"],
    [/译林/, "yilin"],
    [/冀教/, "hebei"],
    [/北师大/, "bnup"],
    [/沪外教/, "huwai"],
    [/沪教/, "shsj"],
    [/龚亚夫/, "jiaoke_gong"],
    [/教科版/, "jiaoke"],
    [/科普/, "kepu"],
    [/北京版/, "beijing"],
    [/清华/, "tsinghua"],
    [/湘少/, "xiangshao"],
    [/湘教/, "xiangjiao"],
    [/接力/, "jieli"],
    [/川教/, "chuanjiao"],
    [/闽教/, "minjiao"],
    [/陕旅/, "shaanlv"],
    [/辽宁师大/, "liaoshida"],
    [/重庆大学|重大/, "chongda"],
    [/鲁科/, "luke"],
    [/鲁教/, "lujiao"],
    [/粤教/, "yuejiao"],
    [/大同/, "datong"],
  ]
  const hit = rules.find(([re]) => re.test(edition))
  const base = hit ? hit[1] : "other"
  return stage.includes("54") ? `${base}54` : base
}

function gradeKey(grade: string): string {
  const map: Record<string, string> = {
    一年级: "grade_1",
    二年级: "grade_2",
    三年级: "grade_3",
    四年级: "grade_4",
    五年级: "grade_5",
    六年级: "grade_6",
    七年级: "grade_7",
    八年级: "grade_8",
    九年级: "grade_9",
    高中年级: "high_school",
  }
  return map[grade] ?? "grade_6"
}

/** PDF 第 1 页 → 3:4 封面 PNG */
function ensureCover(pdf: string, tag: string): string | null {
  const out = join(COVER_DIR, `${tag}.png`)
  if (existsSync(out) && statSync(out).size > 5000) return out
  const tmpPrefix = join(COVER_DIR, `${tag}-raw`)
  try {
    execFileSync("pdftoppm", ["-f", "1", "-l", "1", "-r", "110", "-png", pdf, tmpPrefix], { timeout: 120000 })
    const raw = readdirSync(COVER_DIR).find((f) => f.startsWith(`${tag}-raw`) && f.endsWith(".png"))
    if (!raw) return null
    const rawPath = join(COVER_DIR, raw)
    // 先裁右半（跨页时正文封面在右），再居中裁 3:4
    const dims = execFileSync("sips", ["-g", "pixelWidth", "-g", "pixelHeight", rawPath], { encoding: "utf8" })
    const w = Number(dims.match(/pixelWidth:\s*(\d+)/)?.[1] ?? 0)
    const h = Number(dims.match(/pixelHeight:\s*(\d+)/)?.[1] ?? 0)
    if (!w || !h) return null
    const half = Math.round(w / 2)
    execFileSync("cp", [rawPath, out])
    execFileSync("sips", ["-c", String(h), String(half), "--cropOffset", "0", "0", out], { stdio: "ignore" })
    const targetW = Math.round((h * 3) / 4)
    const offset = Math.max(0, Math.round((half - targetW) / 2))
    execFileSync("sips", ["-c", String(h), String(targetW), "--cropOffset", "0", String(offset), out], { stdio: "ignore" })
    execFileSync("sips", ["-Z", "900", out], { stdio: "ignore" })
    return out
  } catch (err) {
    appendFileSync(LOG, `cover-fail ${pdf} ${(err as Error).message}\n`)
    return null
  }
}

const drafts = readdirSync(DRAFT_DIR)
  .filter((f) => f.endsWith(".json"))
  .map((f) => {
    const body = JSON.parse(readFileSync(join(DRAFT_DIR, f), "utf8")) as Draft
    return { file: f, body }
  })
  .filter((d) => d.body.chapters?.length)
  .sort((a, b) => a.body.edition.localeCompare(b.body.edition) || a.body.grade.localeCompare(b.body.grade))

const db = await mysql.createConnection(process.env.DATABASE_URL!)
let imported = 0
let skipped = 0
let failed = 0
const todo = LIMIT ? drafts.slice(0, LIMIT) : drafts

for (const { file, body } of todo) {
  const vkey = versionKey(body.stage, body.edition)
  const gkey = gradeKey(body.grade)
  const title = `【${body.edition}】${body.grade}${body.term}【2026版课本同步】`
  try {
    const [exist] = await db.query<mysql.RowDataPacket[]>(
      `SELECT id FROM courses WHERE category_key='school_sync' AND textbook_version=? AND sub_category_key=? AND title LIKE ? AND deleted_at IS NULL LIMIT 1`,
      [vkey, gkey, `%${body.term}【2026版课本同步】`],
    )
    if (exist.length && !FORCE) {
      skipped++
      appendFileSync(LOG, `skip ${title}\n`)
      continue
    }
    if (exist.length && FORCE) {
      const oldId = exist[0].id as string
      const [ls] = await db.query<mysql.RowDataPacket[]>(`SELECT id FROM lessons WHERE course_id=?`, [oldId])
      for (const l of ls) await db.query(`DELETE FROM sentences WHERE lesson_id=?`, [l.id])
      await db.query(`DELETE FROM lessons WHERE course_id=?`, [oldId])
      await db.query(`DELETE FROM courses WHERE id=?`, [oldId])
      appendFileSync(LOG, `replace-old ${title} ${oldId}\n`)
    }
    const tag = createHash("md5").update(body.source).digest("hex").slice(0, 12)
    const cover = ensureCover(body.source, tag)
    const desc = `${body.edition} ${body.grade}${body.term}（2026版课本同步），按教材页序编排：${new Set(body.chapters.map((c) => c.name.split(" · ")[0])).size} 个单元、${body.chapters.length} 课时、${body.chapters.reduce((s, c) => s + c.sentences.length, 0)} 句。`
    const argv = [
      "tsx",
      "scripts/import-textbook-course.mts",
      `--draft=${join(DRAFT_DIR, file)}`,
      `--title=${title}`,
      `--version=${vkey}`,
      `--grade=${gkey}`,
      `--desc=${desc}`,
      "--apply",
      "--publish",
    ]
    if (cover) argv.splice(3, 0, `--cover=${cover}`)
    if (DRY) {
      console.log(`[dry] ${title} ${vkey}/${gkey} ${body.chapters.length}章`)
      continue
    }
    execFileSync("npx", argv, { cwd: join(__dirname, ".."), stdio: "pipe", timeout: 900000 })
    imported++
    appendFileSync(LOG, `ok ${title} ${vkey}/${gkey} ${body.chapters.length}章\n`)
    console.log(`[${imported}] ${title} ${body.chapters.length}章`)
  } catch (err) {
    failed++
    const msg = (err as Error).message.slice(0, 200)
    appendFileSync(LOG, `FAIL ${title} ${msg}\n`)
    console.log(`FAIL ${title}: ${msg}`)
  }
}

console.log(`导入完成：新增 ${imported}，跳过 ${skipped}，失败 ${failed}`)
await db.end()
