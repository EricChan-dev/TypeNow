#!/usr/bin/env node
/**
 * 2026 同步课上线前质量审计（只读）。
 *
 * 目的：把「导入残缺」的课从「书本来就薄」的课里区分出来，产出软删除候选清单。
 *
 * 判据（三条，各自独立、任一命中即候选 —— 但**都要人工过一眼**）：
 *   ① 句子数极少：整门课 < MIN_SENTENCES 句。一门课本同步课正常在 200 句以上，
 *      个位数基本等于导入中断（实测「外研社（桂诗春）四年级上册」只有 1 句）。
 *   ② 页码覆盖不全：课时标题里的页码（`正文 · p8-14`）最大页 < MIN_MAX_PAGE，
 *      且该课句子数也低于同年级中位数的一半 —— 只录了书的前几页。
 *   ③ 空壳：0 课时或 0 句子。
 *
 * 用页码而不是课时数做第二判据，是因为课时数可以被「一页一课」灌水，
 * 而页码是导入脚本从 PDF 真实取的，改不了。
 *
 * 用法：
 *   node scripts/audit-2026-course-quality.mjs                # 打印报告
 *   node scripts/audit-2026-course-quality.mjs --json <path>  # 额外写出候选 ID 清单
 */
import { createConnection } from "mysql2/promise"
import fs from "node:fs"

const MIN_SENTENCES = 40
const MIN_MAX_PAGE = 30

const jsonIdx = process.argv.indexOf("--json")
const jsonPath = jsonIdx >= 0 ? process.argv[jsonIdx + 1] : null

function databaseUrl() {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL
  const text = fs.readFileSync(".env.local", "utf8")
  const m = text.match(/^DATABASE_URL=(.*)$/m)
  if (!m) throw new Error("找不到 DATABASE_URL")
  return m[1].trim().replace(/^["']|["']$/g, "")
}

/** 从课时标题里取页码区间：`正文 · p8-14` / `UNIT 1 · p9`。取不到返回 null。 */
function pageRange(title) {
  const nums = [...String(title).matchAll(/p(\d+)(?:-(\d+))?/gi)]
  if (nums.length === 0) return null
  let min = Infinity
  let max = -Infinity
  for (const m of nums) {
    const a = Number(m[1])
    const b = m[2] ? Number(m[2]) : a
    min = Math.min(min, a)
    max = Math.max(max, b)
  }
  return { min, max }
}

const conn = await createConnection(databaseUrl())
try {
  const [courses] = await conn.query(
    `SELECT c.id, c.title, c.textbook_version, c.sub_category_key, c.is_published, c.learner_count
     FROM courses c
     WHERE c.deleted_at IS NULL
       AND c.title LIKE '%课本同步%' AND c.title LIKE '%2026%'
     ORDER BY c.sub_category_key, c.title`,
  )

  // 一次取全部课时与句数（不要 N+1：389 门 × 2 次子查询在 24 万句上会跑到超时）
  const [lessons] = await conn.query(
    `SELECT l.course_id, l.title, COUNT(s.id) AS sents
     FROM lessons l LEFT JOIN sentences s ON s.lesson_id = l.id
     WHERE l.deleted_at IS NULL
     GROUP BY l.course_id, l.id, l.title
     ORDER BY l.course_id, l.sort_order`,
  )

  const byCourse = new Map()
  for (const l of lessons) {
    const list = byCourse.get(l.course_id) ?? []
    list.push({ title: l.title, sents: Number(l.sents) })
    byCourse.set(l.course_id, list)
  }

  const rows = courses.map((c) => {
    const ls = byCourse.get(c.id) ?? []
    const sents = ls.reduce((a, b) => a + b.sents, 0)
    let maxPage = null
    for (const l of ls) {
      const r = pageRange(l.title)
      if (r && (maxPage === null || r.max > maxPage)) maxPage = r.max
    }
    return {
      id: c.id,
      title: c.title,
      version: c.textbook_version,
      grade: c.sub_category_key,
      published: Number(c.is_published) === 1,
      lessons: ls.length,
      sents,
      maxPage,
      sampleLessons: ls.map((l) => `${l.title}(${l.sents})`),
    }
  })

  // 同年级句中位数：用来判断「比同年级一半还薄」
  const byGrade = new Map()
  for (const r of rows) {
    const list = byGrade.get(r.grade) ?? []
    list.push(r.sents)
    byGrade.set(r.grade, list)
  }
  const median = (arr) => {
    if (arr.length === 0) return 0
    const s = [...arr].sort((a, b) => a - b)
    return s[Math.floor(s.length / 2)]
  }
  const gradeMedian = new Map([...byGrade].map(([g, list]) => [g, median(list)]))

  const flagged = []
  for (const r of rows) {
    const reasons = []
    if (r.lessons === 0) reasons.push("0课时")
    if (r.sents === 0) reasons.push("0句子")
    else if (r.sents < MIN_SENTENCES) reasons.push(`句子<${MIN_SENTENCES}（${r.sents}）`)
    const med = gradeMedian.get(r.grade) ?? 0
    if (r.maxPage !== null && r.maxPage < MIN_MAX_PAGE && r.sents < med / 2) {
      reasons.push(`页码止于p${r.maxPage}（同年级中位${med}句）`)
    }
    if (reasons.length > 0) flagged.push({ ...r, reasons })
  }

  flagged.sort((a, b) => a.sents - b.sents || (a.maxPage ?? 0) - (b.maxPage ?? 0))

  console.log(`\n2026 同步课质量审计`)
  console.log(`  总课数：${rows.length}`)
  console.log(`  句子数分级：`)
  const buckets = [
    ["0", (n) => n === 0],
    [`1-${MIN_SENTENCES - 1}`, (n) => n > 0 && n < MIN_SENTENCES],
    [`${MIN_SENTENCES}-99`, (n) => n >= MIN_SENTENCES && n < 100],
    ["100-299", (n) => n >= 100 && n < 300],
    ["300+", (n) => n >= 300],
  ]
  for (const [label, pred] of buckets) {
    console.log(`    ${label.padEnd(10)} ${rows.filter((r) => pred(r.sents)).length} 门`)
  }

  console.log(`\n候选软删除：${flagged.length} 门`)
  console.log(`  ${"句子".padStart(6)} ${"课时".padStart(4)} ${"止页".padStart(5)}  标题 / 命中原因`)
  for (const f of flagged) {
    const pg = f.maxPage === null ? "  - " : String(f.maxPage).padStart(4)
    console.log(`  ${String(f.sents).padStart(6)} ${String(f.lessons).padStart(4)} ${pg}  ${f.title}`)
    console.log(`  ${" ".repeat(17)}→ ${f.reasons.join("；")}`)
    if (f.sents < MIN_SENTENCES) console.log(`  ${" ".repeat(17)}  课时：${f.sampleLessons.join(" | ")}`)
  }

  if (jsonPath) {
    fs.writeFileSync(
      jsonPath,
      JSON.stringify(
        {
          at: new Date().toISOString(),
          criteria: { MIN_SENTENCES, MIN_MAX_PAGE },
          total: rows.length,
          flaggedCount: flagged.length,
          ids: flagged.map((f) => f.id),
          flagged: flagged.map((f) => ({
            id: f.id, title: f.title, sents: f.sents, lessons: f.lessons,
            maxPage: f.maxPage, reasons: f.reasons,
          })),
        },
        null,
        2,
      ),
      "utf8",
    )
    console.log(`\n候选清单已写出：${jsonPath}`)
  }
} finally {
  await conn.end()
}
