/**
 * 课程可见性工具 —— 批量「禁用」（下架）低质量课程，以及一键回滚。
 *
 * 为什么是 is_published = 0 而不是 deleted_at：
 *   `is_published` 是后台上架开关，所有对外查询（课程广场 / 我的课程 / 课程详情 /
 *   课时列表 / 句子接口）都以 `is_published = 1` 为前置条件，置 0 即从产品里彻底
 *   不可见；而 `deleted_at` 是软删除，语义更重且不可逆（`deletedBatch` 还会被
 *   清理任务盯上）。禁用是产品判断，应该随时能撤回。
 *
 * 三个集合与报告里给用户看的三类问题一一对应：
 *   s1 「形同听力」：句数 ≥30、>60 字符占比 ≥60%、均长 >50 —— 打字练习实际打不完
 *   s2 「第三方出版物/音频导入」：标题命中出版社/机构/真题/音频特征词
 *   s3 「标题差」：纯数字、占位词、过短、纯缩写、测试/副本
 *
 * 不含「有非法英文残句」的 26 门 —— 那是删 120 句脏数据就能修的问题，
 * 整门下架属于误伤。
 *
 * 用法：
 *   npx tsx scripts/course-visibility-tool.ts plan          # 只看要动哪些，不改库
 *   npx tsx scripts/course-visibility-tool.ts disable       # 备份 + 禁用
 *   npx tsx scripts/course-visibility-tool.ts restore <备份文件> [s1|s2|s3]
 */
import { config } from "dotenv"
import mysql from "mysql2/promise"
import fs from "node:fs"
import path from "node:path"

config({ path: ".env.local" })

const BACKUP_DIR = "db-backup"

const PLACEHOLDER = /^(学普通话|测试|测试用|test|temp|tmp|未命名|新建|副本|无标题|aaa+|111+|123|abc|asdf|wow)$/i
const CAPS_ABBR = /^[A-Z]{2,8}$/
/** 第三方出版物 / 机构 / 真题 / 音频的特征词。刻意保留「官方原版音频」这种自述。 */
const THIRD_PARTY =
  /Audio|音频|听力真题|走遍美国|Family Album|English ?Pod|TED|BBC|VOA|CNN|RAZ|牛津树|海尼曼|书虫|新概念|Cambridge|IELTS|雅思|托福|PTE|TK|四级|六级|考研|专四|专八|GRE|新东方|星火/

export function titleProblem(title: string): string | null {
  const s = title.trim()
  if (/^\d+$/.test(s)) return "纯数字"
  if (PLACEHOLDER.test(s)) return "占位词"
  if (s.length <= 2) return "标题过短"
  if (CAPS_ABBR.test(s)) return "纯字母缩写"
  if (/(副本|测试|test|temp|未命名)/i.test(s)) return "疑似测试课"
  if (/\(\d+\)$/.test(s)) return "重名副本"
  if (!/[\u4e00-\u9fa5]/.test(s)) return "无中文说明"
  return null
}

type Row = {
  id: string
  title: string
  cat: string | null
  sub: string | null
  pub: number
  learners: number
  uses: number
  sentences: number
  lessons: number
  avgLen: number
  longShare: number
}

async function loadRows(pool: mysql.Pool): Promise<Row[]> {
  const [courses] = await pool.query<any[]>(
    `SELECT id, title, category_key AS cat, sub_category_key AS sub,
            is_published AS pub, learner_count AS learners, usage_count AS uses
       FROM courses WHERE deleted_at IS NULL`
  )
  const [stats] = await pool.query<any[]>(
    `SELECT l.course_id AS cid,
            COUNT(DISTINCT l.id) AS lessons,
            COUNT(s.id) AS sentences,
            AVG(CHAR_LENGTH(s.english)) AS avgLen,
            SUM(CASE WHEN CHAR_LENGTH(s.english) > 60 THEN 1 ELSE 0 END) AS tooLong
       FROM lessons l LEFT JOIN sentences s ON s.lesson_id = l.id
      WHERE l.deleted_at IS NULL GROUP BY l.course_id`
  )
  const m = new Map<string, any>()
  for (const r of stats) m.set(String(r.cid), r)
  return courses.map((c: any) => {
    const s = m.get(String(c.id))
    const n = s ? Number(s.sentences) || 0 : 0
    return {
      id: String(c.id),
      title: String(c.title),
      cat: c.cat ?? null,
      sub: c.sub ?? null,
      pub: Number(c.pub) || 0,
      learners: Number(c.learners) || 0,
      uses: Number(c.uses) || 0,
      sentences: n,
      lessons: s ? Number(s.lessons) || 0 : 0,
      avgLen: s ? Number(s.avgLen) || 0 : 0,
      longShare: n ? (Number(s.tooLong) || 0) / n : 0,
    }
  })
}

function classify(rows: Row[]) {
  const s1 = new Set<string>()
  const s2 = new Set<string>()
  const s3 = new Set<string>()
  for (const r of rows) {
    if (r.pub !== 1) continue // 已下架的不重复处理
    if (r.sentences >= 30 && r.longShare >= 0.6 && r.avgLen > 50) s1.add(r.id)
    if (THIRD_PARTY.test(r.title)) s2.add(r.id)
    if (titleProblem(r.title)) s3.add(r.id)
  }
  return { s1, s2, s3 }
}

function printPlan(rows: Row[]) {
  const { s1, s2, s3 } = classify(rows)
  const union = new Set([...s1, ...s2, ...s3])
  const pick = (ids: Set<string>) => rows.filter((r) => ids.has(r.id))

  const report = (name: string, ids: Set<string>) => {
    const list = pick(ids).sort((a, b) => b.learners - a.learners)
    const learners = list.reduce((n, r) => n + r.learners, 0)
    console.log(`\n──── ${name}：${list.length} 门 · 涉及学员 ${learners.toLocaleString()}`)
    for (const r of list.slice(0, 12))
      console.log(`  ${r.title}  [句${r.sentences} · 均长${r.avgLen.toFixed(0)} · 学员${r.learners}]`)
    if (list.length > 12) console.log(`  …另 ${list.length - 12} 门`)
  }

  report("s1 形同听力", s1)
  report("s2 第三方出版物/音频", s2)
  report("s3 标题差", s3)

  const learners = rows.filter((r) => union.has(r.id)).reduce((n, r) => n + r.learners, 0)
  console.log(
    `\n合集（去重）：${union.size} 门 · 涉及学员 ${learners.toLocaleString()} · ` +
      `占已发布 ${rows.filter((r) => r.pub === 1).length} 门的 ${((union.size / rows.filter((r) => r.pub === 1).length) * 100).toFixed(1)}%`
  )
  console.log(
    `交集：s1∩s2 ${[...s1].filter((x) => s2.has(x)).length} · s1∩s3 ${[...s1].filter((x) => s3.has(x)).length} · s2∩s3 ${[...s2].filter((x) => s3.has(x)).length} · 三门都中 ${[...s1].filter((x) => s2.has(x) && s3.has(x)).length}`
  )
  return union
}

async function main() {
  const cmd = process.argv[2] ?? "plan"
  const pool = mysql.createPool(process.env.DATABASE_URL!)
  const rows = await loadRows(pool)

  if (cmd === "plan") {
    printPlan(rows)
    await pool.end()
    return
  }

  if (cmd === "disable") {
    const union = printPlan(rows)
    const targets = rows.filter((r) => union.has(r.id))
    const stamp = Date.now()

    fs.mkdirSync(BACKUP_DIR, { recursive: true })
    const backupFile = path.join(BACKUP_DIR, `course-disable-${stamp}.json`)
    const { s1, s2, s3 } = classify(rows)
    const payload = {
      createdAt: new Date().toISOString(),
      semantics: "is_published 0 = 已禁用（下架），恢复用 restore 子命令",
      courses: targets.map((r) => ({
        id: r.id,
        title: r.title,
        isPublished: r.pub,
        categoryKey: r.cat,
        subCategoryKey: r.sub,
        learnerCount: r.learners,
        usageCount: r.uses,
        sentences: r.sentences,
        tiers: [s1.has(r.id) && "s1", s2.has(r.id) && "s2", s3.has(r.id) && "s3"].filter(Boolean),
      })),
    }
    fs.writeFileSync(backupFile, JSON.stringify(payload, null, 2), "utf8")
    console.log(`\n备份已写入 ${backupFile}（${targets.length} 门）`)

    const ids = targets.map((r) => r.id)
    let done = 0
    for (let i = 0; i < ids.length; i += 100) {
      const batch = ids.slice(i, i + 100)
      const [res] = await pool.query<any>(
        `UPDATE courses SET is_published = 0 WHERE id IN (${batch.map(() => "?").join(",")})`,
        batch
      )
      done += Number(res.affectedRows) || 0
    }
    console.log(`已禁用 ${done} 门`)

    const [[chk]] = await pool.query<any[]>(
      `SELECT SUM(is_published = 0) disabled, SUM(is_published = 1) published
         FROM courses WHERE deleted_at IS NULL`
    )
    console.log(`复核：仍上架 ${Number(chk.published).toLocaleString()} 门 · 已下架 ${Number(chk.disabled).toLocaleString()} 门`)
    await pool.end()
    return
  }

  if (cmd === "restore") {
    const file = process.argv[3]
    const tier = process.argv[4]
    if (!file) {
      console.error("需要备份文件路径：restore <备份文件> [s1|s2|s3]")
      process.exit(1)
    }
    const payload = JSON.parse(fs.readFileSync(file, "utf8"))
    let list = payload.courses as any[]
    if (tier) list = list.filter((c) => (c.tiers ?? []).includes(tier))
    const ids = list.map((c) => c.id)
    for (let i = 0; i < ids.length; i += 100) {
      const batch = ids.slice(i, i + 100)
      await pool.query(
        `UPDATE courses SET is_published = 1 WHERE id IN (${batch.map(() => "?").join(",")})`,
        batch
      )
    }
    console.log(`已恢复上架 ${ids.length} 门${tier ? `（仅 ${tier}）` : ""}`)
    await pool.end()
    return
  }

  console.error(`未知子命令：${cmd}`)
  await pool.end()
  process.exit(1)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
