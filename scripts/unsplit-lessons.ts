#!/usr/bin/env tsx
/**
 * 撤销「大章节拆分」：把 `标题（1/N）…（N/N）` 的分段课节合回一节。
 *
 * Run: npx tsx scripts/unsplit-lessons.ts [--apply] [--scope=标题LIKE]
 *   默认 dry：只打印将被合并的组数与样例；--apply 才写库（写库前备份）。
 *
 * 背景：产品确认「大章节不要拆」。normalize-lessons 之前的 `--split` 行为
 * 把 >70 句的课节切成了多节（标题带 `（i/N）`）。本脚本按标题把同一 base 的
 * 分段合回一节，恢复原始标题，并保留此前的小节合并与 AI 补充句。
 *
 * 选择目标课节的顺序：
 *   1) 课程里已存在同名 base 课节（常见于被二次处理过的课）→ 用它当幸存者；
 *   2) 否则用 `（1/N）` 那节；再否则用编号最小的一节。
 * 其余分段按编号顺序追加到幸存者，句子总数不变。
 */

import { config } from "dotenv"
import { join, dirname } from "path"
import { fileURLToPath } from "url"
import mysql from "mysql2/promise"

const __dirname = dirname(fileURLToPath(import.meta.url))
config({ path: join(__dirname, "..", ".env.local") })

const APPLY = process.argv.includes("--apply")
/** 已有一份覆盖全部课程的前置备份时，重跑可跳过备份（`--no-backup`）。 */
const NO_BACKUP = process.argv.includes("--no-backup")
const shardArg = process.argv.find((a) => a.startsWith("--shard="))
const [SHARD_INDEX, SHARD_COUNT] = shardArg ? shardArg.split("=")[1].split("/").map(Number) : [0, 1]
const scopeArg = process.argv.find((a) => a.startsWith("--scope="))
const SCOPE = scopeArg ? scopeArg.split("=")[1] : null
const PART_RE = /^(.*)（(\d+)\/(\d+)）$/

interface Lesson {
  id: string
  courseId: string
  title: string
  sortOrder: number
  count: number
}
interface Part extends Lesson {
  n: number
  total: number
}
interface Plan {
  base: string
  target: Lesson
  absorb: Lesson[]
}

async function main(): Promise<void> {
  const url = new URL(process.env.DATABASE_URL!)
  const conn = await mysql.createConnection({
    host: url.hostname,
    port: Number(url.port || 3306),
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: url.pathname.replace(/^\//, ""),
    multipleStatements: false,
  })

  const [courseRows] = await conn.query(
    `SELECT DISTINCT c.id, c.title FROM courses c
     JOIN lessons l ON l.course_id = c.id AND l.deleted_at IS NULL
     WHERE c.deleted_at IS NULL AND l.title REGEXP '（[0-9]+/[0-9]+）$'` +
      (SCOPE ? ` AND c.title LIKE ?` : ""),
    SCOPE ? [`%${SCOPE}%`] : [],
  )
  const courses = (courseRows as Array<{ id: string; title: string }>).filter(
    (c) => parseInt(c.id.slice(0, 8), 16) % Math.max(1, SHARD_COUNT) === SHARD_INDEX,
  )
  if (courses.length === 0) {
    console.log("没有需要撤销拆分的课程。")
    await conn.end()
    return
  }

  const courseIds = courses.map((c) => c.id)
  const [lessonRows] = await conn.query(
    `SELECT l.id, l.course_id AS courseId, l.title, l.sort_order AS sortOrder, COUNT(s.id) AS count
     FROM lessons l
     LEFT JOIN sentences s ON s.lesson_id = l.id AND s.deleted_at IS NULL
     WHERE l.deleted_at IS NULL AND l.course_id IN (${courseIds.map(() => "?").join(",")})
     GROUP BY l.id`,
    courseIds,
  )
  const byCourse = new Map<string, Lesson[]>()
  for (const r of lessonRows as Lesson[]) {
    r.count = Number(r.count)
    r.sortOrder = Number(r.sortOrder)
    if (!byCourse.has(r.courseId)) byCourse.set(r.courseId, [])
    byCourse.get(r.courseId)!.push(r)
  }

  const coursePlans: Array<{ courseId: string; title: string; plans: Plan[] }> = []
  for (const c of courses) {
    const lessons = (byCourse.get(c.id) ?? []).sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id))
    const baseLessons = new Map<string, Lesson>()
    for (const l of lessons) {
      if (!PART_RE.test(l.title)) baseLessons.set(l.title.trim().toLowerCase(), l)
    }
    const partsByBase = new Map<string, Part[]>()
    for (const l of lessons) {
      const m = l.title.match(PART_RE)
      if (!m) continue
      const base = m[1].trim()
      if (!partsByBase.has(base)) partsByBase.set(base, [])
      partsByBase.get(base)!.push({ ...l, n: Number(m[2]), total: Number(m[3]) })
    }
    const plans: Plan[] = []
    for (const [base, parts] of partsByBase) {
      parts.sort((a, b) => a.n - b.n)
      const baseLesson = baseLessons.get(base.toLowerCase())
      // 按原 sort_order 选幸存者，保证恢复后的句子顺序仍是 1→2→3→4。
      // 只按「base 优先」会得到 base(3+4) + part1 + part2 这种乱序。
      const candidates: Lesson[] = [...(baseLesson ? [baseLesson] : []), ...parts]
      candidates.sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id))
      const target = candidates[0]
      plans.push({ base, target, absorb: candidates.slice(1) })
    }
    if (plans.length) coursePlans.push({ courseId: c.id, title: c.title, plans })
  }

  const totalGroups = coursePlans.reduce((a, c) => a + c.plans.length, 0)
  const totalAbsorb = coursePlans.reduce((a, c) => a + c.plans.reduce((x, p) => x + p.absorb.length, 0), 0)
  console.log(`\n🧩 Unsplit Lessons ${APPLY ? "(APPLY)" : "(DRY 预览)"}  scope=${SCOPE ?? "全库"}`)
  console.log(
    `   课程 ${coursePlans.length} 门，分段组 ${totalGroups} 个，将合并掉 ${totalAbsorb} 节课时` +
      (SHARD_COUNT > 1 ? `（shard ${SHARD_INDEX}/${SHARD_COUNT}）` : ""),
  )

  const sample = coursePlans.slice(0, 6)
  for (const c of sample) {
    console.log(`\n▸ ${c.title}`)
    console.table(
      c.plans.slice(0, 6).map((p) => ({
        恢复标题: p.base.slice(0, 42),
        幸存者: p.target.title.slice(0, 30),
        合并: p.absorb.length,
        合并后句数: p.target.count + p.absorb.reduce((a, x) => a + x.count, 0),
      })),
    )
  }

  if (!APPLY) {
    console.log("\n📋 预览完成，未写库。加 --apply 落库。\n")
    await conn.end()
    return
  }

  // ── 备份（逐课程流式写，避免大 JSON 占内存）────────────────────────────────
  const stamp = new Date().toISOString().replace(/[:.]/g, "-")
  if (NO_BACKUP) {
    console.log("\n🗄  已跳过备份（--no-backup），使用此前 unsplit-before-*.jsonl。")
  } else {
    const { mkdir } = await import("fs/promises")
    const { createWriteStream } = await import("fs")
    const { once } = await import("events")
    const backupDir = join(__dirname, "..", "db-backup")
    await mkdir(backupDir, { recursive: true })
    const backupPath = join(backupDir, `unsplit-before-${stamp}.jsonl`)
    const out = createWriteStream(backupPath, { encoding: "utf8" })
    const write = async (line: string) => {
      if (!out.write(line)) await once(out, "drain")
    }
    const [backupLessons] = await conn.query(
      `SELECT id, course_id AS courseId, title, sort_order AS sortOrder FROM lessons
       WHERE deleted_at IS NULL AND course_id IN (${courseIds.map(() => "?").join(",")})`,
      courseIds,
    )
    await write(`${JSON.stringify({ type: "lessons", rows: backupLessons })}\n`)
    let backupSentences = 0
    for (const cid of courseIds) {
      const [rows] = await conn.query(
        `SELECT s.id, s.lesson_id AS lessonId, s.sort_order AS sortOrder FROM sentences s
         JOIN lessons l ON l.id = s.lesson_id
         WHERE s.deleted_at IS NULL AND l.deleted_at IS NULL AND l.course_id = ?`,
        [cid],
      )
      backupSentences += (rows as unknown[]).length
      await write(`${JSON.stringify({ type: "course", courseId: cid, sentences: rows })}\n`)
    }
    await new Promise<void>((resolve, reject) => out.end((err?: Error | null) => (err ? reject(err) : resolve())))
    console.log(`\n🗄  备份 ${(backupLessons as unknown[]).length} 节课 / ${backupSentences} 句 → ${backupPath}`)
  }

  // 会话/收藏/导入记录整表读内存，按主键改挂（这三张表没有 lesson_id 索引）。
  const [sessionRows] = await conn.query(`SELECT id, lesson_id AS lessonId FROM practice_sessions`)
  const [favoriteRows] = await conn.query(
    `SELECT id, lesson_id AS lessonId FROM sentence_favorites WHERE lesson_id IS NOT NULL`,
  )
  const [importRows] = await conn.query(
    `SELECT id, lesson_id AS lessonId FROM material_imports WHERE lesson_id IS NOT NULL`,
  )
  const refRows = [
    { table: "practice_sessions", rows: sessionRows as Array<{ id: string; lessonId: string }>, ignore: true },
    { table: "sentence_favorites", rows: favoriteRows as Array<{ id: string; lessonId: string }>, ignore: false },
    { table: "material_imports", rows: importRows as Array<{ id: string; lessonId: string }>, ignore: false },
  ]

  const batchUpdate = async (
    table: string,
    idColumn: string,
    valueColumn: string,
    pairs: Array<{ id: string; value: number }>,
  ) => {
    for (let i = 0; i < pairs.length; i += 200) {
      const chunk = pairs.slice(i, i + 200)
      const cases = chunk.map(() => `WHEN ? THEN ?`).join(" ")
      const params: Array<string | number> = []
      for (const p of chunk) params.push(p.id, p.value)
      params.push(...chunk.map((p) => p.id))
      await conn.query(
        `UPDATE ${table} SET ${valueColumn} = CASE ${idColumn} ${cases} END WHERE ${idColumn} IN (${chunk
          .map(() => "?")
          .join(",")})`,
        params,
      )
    }
  }

  const renumberSentences = async (lessonId: string): Promise<number> => {
    const [rows] = await conn.query(
      `SELECT id, sort_order AS sortOrder FROM sentences WHERE lesson_id = ? AND deleted_at IS NULL ORDER BY sort_order, id`,
      [lessonId],
    )
    const list = rows as Array<{ id: string; sortOrder: number }>
    const pairs = list.map((r, i) => ({ id: r.id, value: i })).filter((p, i) => list[i].sortOrder !== p.value)
    if (pairs.length) await batchUpdate("sentences", "id", "sort_order", pairs)
    return list.length
  }

  let done = 0
  for (const course of coursePlans) {
    await conn.beginTransaction()
    try {
      for (const plan of course.plans) {
        if (plan.absorb.length) {
          const absorbIds = plan.absorb.map((p) => p.id)
          const cases = plan.absorb.map(() => "WHEN ? THEN ?").join(" ")
          const params: Array<string | number> = [plan.target.id]
          plan.absorb.forEach((p, i) => params.push(p.id, (i + 1) * 100_000))
          params.push(...absorbIds)
          await conn.query(
            `UPDATE sentences SET lesson_id = ?, sort_order = COALESCE(sort_order, 0) + CASE lesson_id ${cases} ELSE 0 END
             WHERE lesson_id IN (${absorbIds.map(() => "?").join(",")})`,
            params,
          )
          await renumberSentences(plan.target.id)
          await conn.query(`UPDATE lessons SET deleted_at = NOW(3), deleted_batch = ? WHERE id IN (${absorbIds.map(() => "?").join(",")})`, [
            `unsplit-${stamp}`,
            ...absorbIds,
          ])
        }
        if (plan.target.title !== plan.base) {
          await conn.query(`UPDATE lessons SET title = ? WHERE id = ?`, [plan.base, plan.target.id])
        }
      }

      // 历史记录改挂（按主键逐行）
      const remap = new Map<string, string>()
      for (const plan of course.plans) for (const p of plan.absorb) remap.set(p.id, plan.target.id)
      if (remap.size) {
        for (const ref of refRows) {
          for (const row of ref.rows) {
            const to = remap.get(row.lessonId)
            if (!to) continue
            await conn.query(`UPDATE ${ref.ignore ? "IGNORE " : ""}${ref.table} SET lesson_id = ? WHERE id = ?`, [to, row.id])
            row.lessonId = to
          }
        }
      }

      const [alive] = await conn.query(
        `SELECT id FROM lessons WHERE course_id = ? AND deleted_at IS NULL ORDER BY sort_order, id`,
        [course.courseId],
      )
      await batchUpdate("lessons", "id", "sort_order", (alive as Array<{ id: string }>).map((r, i) => ({ id: r.id, value: i })))

      await conn.commit()
      done++
      console.log(`  ✓ [${done}/${coursePlans.length}] ${course.title.slice(0, 36)}  合并 ${course.plans.reduce((a, p) => a + p.absorb.length, 0)} 节`)
    } catch (err) {
      await conn.rollback()
      console.error(`✗ 课程失败（已回滚）：${course.title}`, err)
      throw err
    }
  }

  console.log(`\n✅ 完成：${done} 门课程。大章节已恢复，小节合并与 AI 补充句保留。`)
  await conn.end()
}

main().catch((err) => {
  console.error("Fatal:", err)
  process.exit(1)
})
