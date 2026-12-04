/**
 * 2026 同步课发布门槛 v3（重跑版，b46 v2 的可复现重建）
 * 门槛：lessons≥8 && (canonical|good)/lessons≥60% && plan bodyPages 完整性（maxP≥bodyEnd-5）
 * good = 标题前缀^(Unit|UNIT|Lesson|Module|Topic|Starter|Review|Reading|Project|Warm|Fun|Revision|【句子】Unit)
 *        且不含「正文」且 '·' 段 <4；canonical = 计划改名产物（Unit/Lesson … · pN-M）。
 * 用法：npx tsx scripts/publish-gate-2026.mts [--publish]
 */
import { config } from "dotenv"
config({ path: ".env.local" })
import mysql from "mysql2/promise"
import fs from "node:fs"
import path from "node:path"

const GOOD_RE = /^(Unit|UNIT|Lesson|Module|Topic|Starter|Review|Reading|Project|Warm|Fun|Revision|【句子】Unit)/
const isGood = (t: string) => GOOD_RE.test(t) && !t.includes("正文") && t.split("·").length < 5
const isCanonical = (t: string) => /^(Unit|Lesson|Module|Topic)\b.* · p\d+-\d+$/.test(t) || /^【句子】Unit/.test(t)
const tailPage = (t: string) => {
  const m = t.match(/p(\d+)-(\d+)\s*$/)
  return m ? Number(m[2]) : null
}

const conn = await mysql.createConnection(process.env.DATABASE_URL!)
const [courses] = await conn.query<any[]>(
  `SELECT id, title, cover_url FROM courses WHERE edition_tag='2026' AND category_key='school_sync' AND content_type='text' AND deleted_at IS NULL`
)
const [lessons] = await conn.query<any[]>(
  `SELECT course_id, title FROM lessons WHERE deleted_at IS NULL AND course_id IN (SELECT id FROM courses WHERE edition_tag='2026' AND category_key='school_sync' AND content_type='text' AND deleted_at IS NULL)`
)
await conn.end()

const planRaw = JSON.parse(fs.readFileSync(process.argv[2] ?? "db-backup/retitle-plan-20261202024247.json", "utf8"))
const planById = new Map<string, { bodyPages?: [number, number]; unitCount?: number }>()
for (const e of planRaw.plan ?? []) if (e.course?.id) planById.set(e.course.id, e)

const baseline: string[] = JSON.parse(fs.readFileSync("db-backup/publish-batches-20261202023214.json", "utf8")).ids
const baselineSet = new Set(baseline)

const byCourse = new Map<string, string[]>()
for (const l of lessons) (byCourse.get(l.course_id) ?? byCourse.set(l.course_id, []).get(l.course_id)!).push(l.title)

const rows = courses.map((c) => {
  const titles = byCourse.get(c.id) ?? []
  const good = titles.filter(isGood).length
  const canon = titles.filter(isCanonical).length
  const maxP = Math.max(-1, ...titles.map((t) => tailPage(t) ?? -1))
  const plan = planById.get(c.id)
  const bodyEnd = plan?.bodyPages?.[1]
  const complete = bodyEnd == null ? true : maxP >= bodyEnd - 5
  const ratio = Math.max(canon, good) / Math.max(1, titles.length)
  const pass = titles.length >= 8 && ratio >= 0.6 && complete
  const reason = pass ? "ok"
    : titles.length < 8 ? `课时过少(${titles.length})`
    : ratio < 0.6 ? `标题差(${Math.round(ratio * 100)}%)`
    : `残缺(maxP=${maxP}<${bodyEnd}-5)`
  return { id: c.id, title: c.title, lessons: titles.length, good, canon, maxP, bodyEnd: bodyEnd ?? null, ratio: Math.round(ratio * 100), pass, reason, inBaseline: baselineSet.has(c.id), cover: !!c.cover_url }
})
const passed = rows.filter((r) => r.pass)
const failed = rows.filter((r) => !r.pass)
const newPass = passed.filter((r) => !r.inBaseline)
const dropped = baseline.filter((id) => !rows.find((r) => r.id === id)?.pass)
console.log(`共 ${rows.length} 门 | 门槛通过 ${passed.length} | 未过 ${failed.length}`)
console.log(`相对 baseline(206)：新通过 ${newPass.length} 门：`)
for (const r of newPass) console.log(`  + ${r.title}（lessons=${r.lessons} good=${r.good}% ratio=${r.ratio}% maxP=${r.maxP}${r.bodyEnd ? ` bodyEnd=${r.bodyEnd}` : ""}）`)
console.log(`baseline 内现被拒 ${dropped.length} 门：`)
for (const id of dropped) { const r = rows.find((x) => x.id === id); if (r) console.log(`  - ${r.title} → ${r.reason}`) }
const failGroups = new Map<string, number>()
for (const r of failed) failGroups.set(r.reason.split("(")[0], (failGroups.get(r.reason.split("(")[0]) ?? 0) + 1)
console.log("未过分组：", [...failGroups].map(([k, v]) => `${k}×${v}`).join(" / "))
const ts = new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14)
fs.writeFileSync(`db-backup/publish-gate-${ts}.json`, JSON.stringify({ ts, passed: passed.map((r) => r.id), failed }, null, 2))
console.log(`明细 → db-backup/publish-gate-${ts}.json`)
if (process.argv.includes("--publish")) {
  const ids = passed.map((r) => r.id)
  const undo = { ts, action: "publish", prev: {} as Record<string, any>, ids }
  const c2 = await mysql.createConnection(process.env.DATABASE_URL!)
  const [cur] = await c2.query<any[]>(`SELECT id, is_published, published_at FROM courses WHERE id IN (?)`, [ids])
  for (const r of cur) undo.prev[r.id] = { is_published: r.is_published, published_at: r.published_at }
  await c2.query(`UPDATE courses SET is_published=1, published_at=COALESCE(published_at, NOW()) WHERE id IN (?)`, [ids])
  await c2.end()
  fs.writeFileSync(`db-backup/publish-batches-${ts}.json`, JSON.stringify(undo))
  console.log(`已发布 ${ids.length} 门 → 撤回文件 db-backup/publish-batches-${ts}.json`)
}
