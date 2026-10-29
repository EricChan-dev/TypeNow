/**
 * 定向恢复：分级阅读全量 + 考试备考里质量较好的那一半。
 *
 * 背景（2026-10-28 批量禁用 340 门之后）：
 *   `s2` 的第三方特征词把「分级阅读」整类打掉了（牛津树/RAZ/海尼曼/书虫），
 *   `exam_prep` 也从 125 门掉到 19 门。用户决定：
 *     · 分级阅读 —— 全部恢复（内容是读物改编，风险低于出版物原文）
 *     · 考试备考 —— 只恢复一半，且要「高质量」的
 *
 * 「高质量」在这里是三个可计算的信号，不靠人工翻列表：
 *   1. 有人用：learner_count 高，说明内容确实对用户有用
 *   2. 打得动：均长 ≤ 45 字符，否则又是一门打字打不完的课
 *   3. 有体量：句数 ≥ 100，不至于三分钟点完
 * 并且**先硬性剔除**盗版风险最高的——标题自称 Audio / 音频 / 真题 / 官方 / 扫描，
 * 这类不管学员多少都不恢复。
 *
 * 用法：npx tsx scripts/restore-exam-and-graded.ts [--execute]
 *       不带 --execute 时只打印决策，不改库。
 */
import { config } from "dotenv"
import mysql from "mysql2/promise"
import fs from "node:fs"

config({ path: ".env.local" })

const BACKUP = "db-backup/course-disable-1793243423320.json"
const EXECUTE = process.argv.includes("--execute")

/** 不管分数多高都不恢复的：整本音频、真题、官方扫描件。 */
const PIRACY = /Audio|音频|真题|官方|扫描|PDF|影印/i

/** 标题本身有问题的（纯数字/占位/过短/纯缩写/副本），恢复也没人看得懂。 */
const BAD_TITLE = /^(学普通话|测试|测试用|test|temp|tmp|未命名|新建|副本|无标题|aaa+|111+|123|abc|asdf|wow)$/i

function titleBad(t: string): boolean {
  const s = t.trim()
  return (
    BAD_TITLE.test(s) ||
    /^\d+$/.test(s) ||
    s.length <= 2 ||
    /^[A-Z]{2,8}$/.test(s) ||
    /(副本|测试|test|temp|未命名)/i.test(s)
  )
}

async function main() {
  const pool = mysql.createPool(process.env.DATABASE_URL!)
  const backup = JSON.parse(fs.readFileSync(BACKUP, "utf8"))
  const all: any[] = backup.courses

  const graded = all.filter((c) => c.categoryKey === "graded_reading")
  const exam = all.filter((c) => c.categoryKey === "exam_prep")

  // 取回本次禁用课程的实时内容指标（句数/均长/过长占比）
  const examIds = exam.map((c) => c.id)
  const metrics = new Map<string, { sentences: number; avgLen: number; longShare: number }>()
  for (let i = 0; i < examIds.length; i += 200) {
    const batch = examIds.slice(i, i + 200)
    const [rows] = await pool.query<any[]>(
      `SELECT l.course_id cid, COUNT(s.id) n,
              AVG(CHAR_LENGTH(s.english)) avgLen,
              SUM(CHAR_LENGTH(s.english) > 60) / COUNT(s.id) longShare
         FROM lessons l LEFT JOIN sentences s ON s.lesson_id = l.id
        WHERE l.deleted_at IS NULL AND l.course_id IN (${batch.map(() => "?").join(",")})
        GROUP BY l.course_id`,
      batch
    )
    for (const r of rows)
      metrics.set(String(r.cid), {
        sentences: Number(r.n) || 0,
        avgLen: Number(r.avgLen) || 0,
        longShare: Number(r.longShare) || 0,
      })
  }

  type Scored = { c: any; m: any; score: number; tag: string }
  const scored: Scored[] = exam.map((c) => {
    const m = metrics.get(c.id) ?? { sentences: 0, avgLen: 0, longShare: 0 }
    const learners = Number(c.learnerCount) || 0
    let score = Math.log10(learners + 1) * 10 // 学员是主信号（10 分/数量级）
    if (m.avgLen > 0 && m.avgLen <= 45) score += 6 // 打得动
    else if (m.avgLen <= 60) score += 3
    else if (m.avgLen > 90) score -= 4 // 又臭又长
    if (m.sentences >= 300) score += 3
    else if (m.sentences >= 100) score += 2
    else if (m.sentences < 50) score -= 3
    if (m.longShare > 0.6) score -= 4
    if (titleBad(c.title)) score -= 8
    return { c, m, score, tag: "" }
  })

  // 硬性剔除只有一条：整本音频/真题/官方扫描件，给多少分都不恢复。
  // 「句子过长」「标题差」不剔除、只在评分里扣分 —— 它们决定排序，不该把
  // 半个分类直接判死（否则 95 门里只剩 12 门，达不到「恢复一半」）。
  const eligible: Scored[] = []
  for (const s of scored) {
    if (PIRACY.test(s.c.title)) {
      s.tag = "剔除:盗版/音频"
      continue
    }
    if (titleBad(s.c.title)) s.tag = "提示:标题差"
    else if (s.m.avgLen > 70) s.tag = "提示:句子过长"
    eligible.push(s)
  }

  eligible.sort((a, b) => b.score - a.score)
  const half = Math.ceil(exam.length / 2)
  const keep = eligible.slice(0, half)
  const drop = eligible.slice(half)

  const fmt = (s: Scored) =>
    `  ${String(s.score.toFixed(1)).padStart(5)}  ${s.c.title}  [句${s.m.sentences} · 均长${s.m.avgLen.toFixed(0)} · 学员${s.c.learnerCount}]`

  console.log(`备份中共 ${all.length} 门；分级阅读 ${graded.length} 门，考试备考 ${exam.length} 门`)
  console.log(`\n──── 考试备考：恢复 ${keep.length} 门（总数的一半 ${half}）`)
  for (const s of keep) console.log(fmt(s))
  console.log(`\n──── 考试备考：保持下架 ${drop.length} 门`)
  for (const s of drop) console.log(fmt(s))
  console.log(`\n──── 考试备考：硬性剔除 ${scored.filter((s) => s.tag).length} 门`)
  for (const s of scored.filter((s) => s.tag)) console.log(`  [${s.tag}] ${s.c.title}  [学员${s.c.learnerCount}]`)

  const restoreIds = [...graded.map((c) => c.id), ...keep.map((s) => s.c.id)]
  console.log(`\n合计恢复 ${restoreIds.length} 门（分级阅读 ${graded.length} + 考试备考 ${keep.length}）`)

  if (!EXECUTE) {
    console.log("\n[dry-run] 未改库。加 --execute 执行。")
    await pool.end()
    return
  }

  for (let i = 0; i < restoreIds.length; i += 100) {
    const batch = restoreIds.slice(i, i + 100)
    await pool.query(
      `UPDATE courses SET is_published = 1 WHERE id IN (${batch.map(() => "?").join(",")})`,
      batch
    )
  }
  console.log(`\n已恢复上架 ${restoreIds.length} 门`)

  const [rows] = await pool.query<any[]>(
    `SELECT COALESCE(category_key,'(空)') cat, SUM(is_published=1) pub, SUM(is_published=0) off
       FROM courses WHERE deleted_at IS NULL GROUP BY cat ORDER BY pub DESC`
  )
  console.log("\n分类复核（在架 / 下架）：")
  for (const r of rows) console.log(`  ${String(r.cat).padEnd(16)} ${String(r.pub).padStart(4)} / ${String(r.off).padStart(4)}`)
  const [[t]] = await pool.query<any[]>(
    `SELECT SUM(is_published=1) pub, SUM(is_published=0) off FROM courses WHERE deleted_at IS NULL`)
  console.log(`\n合计：在架 ${t.pub} / 下架 ${t.off}`)

  await pool.end()
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
