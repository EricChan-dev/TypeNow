#!/usr/bin/env tsx
/**
 * 课时规模归一化：把「一节 200 句 / 隔壁一节 3 句」的课拉回 15~70 句的合理区间。
 *
 * Run: npx tsx scripts/normalize-lessons.ts [--apply] [--scope=标题LIKE] [--limit=N]
 *   默认 dry：只打印改造方案与前后分布，不写库；--apply 才落库（写库前自动备份）。
 *
 * 规则（为什么这么定）：
 *   - 大节**默认不拆**（产品拍板：大章节保持完整）。只有显式传 `--split`
 *     才会把 > MAX(70) 句的课节按 ~TARGET(45) 句均分。
 *   - 小节合并：< MIN(15) 句的相邻节按「单元前缀」聚组成 30~70 句。
 *     Unit 前缀相同才合并，避免把 Unit 1 和 Unit 3 混成一节；
 *     但来源本身一个 Unit 拆成多节（如「Unit 1 (1)(2)(3)」）正好合回一节。
 *   - 分级阅读（graded_reading）只拆不并：那里一节 = 一本绘本，
 *     把 5 本书合成一节会让「课时标题」失去意义（RAZ / 大猫都是这个结构）。
 *   - 空课时 / 合并掉的课时软删，句子、练习会话、收藏、导入记录的 lesson_id 一并迁移。
 */

import { config } from "dotenv"
import { join, dirname } from "path"
import { fileURLToPath } from "url"
import { randomUUID } from "crypto"
import mysql from "mysql2/promise"

const __dirname = dirname(fileURLToPath(import.meta.url))
config({ path: join(__dirname, "..", ".env.local") })

const APPLY = process.argv.includes("--apply")
const scopeArg = process.argv.find((a) => a.startsWith("--scope="))
const SCOPE = scopeArg ? scopeArg.split("=")[1] : null
const LIMIT = Number(process.argv.find((a) => a.startsWith("--limit="))?.split("=")[1] ?? 0)
/** 默认不拆大章节；`--split` 才启用拆分（历史行为）。 */
const ALLOW_SPLIT = process.argv.includes("--split")
/** 分片：--shard=i/n，按 courseId 前缀取模。多个进程并行跑不同分片，互不重叠。 */
const shardArg = process.argv.find((a) => a.startsWith("--shard="))
const [SHARD_INDEX, SHARD_COUNT] = shardArg ? shardArg.split("=")[1].split("/").map(Number) : [0, 1]

const MIN = 15 // 小于此值视为「小节」，参与合并
const MAX = 70 // 大于此值视为「大节」，必须拆分
const TARGET = 45 // 拆 / 并的目标规模

interface LessonRow {
  id: string
  courseId: string
  title: string
  sortOrder: number
  count: number
}

interface Part extends LessonRow {
  originId: string
  chunk: number
  chunks: number
  isNew: boolean
}

interface Group {
  lessons: Part[]
  count: number
  key: string | null
  isSplit: boolean
}

interface SplitOp {
  lesson: LessonRow
  chunks: number
  chunkSize: number
  parts: Part[]
}

interface MergeOp {
  survivor: Part
  absorb: Part[]
  title: string
  count: number
}

interface CoursePlan {
  courseId: string
  title: string
  categoryKey: string | null
  before: number[]
  after: number[]
  lessonCountBefore: number
  lessonCountAfter: number
  splitOps: SplitOp[]
  mergeOps: MergeOp[]
  final: Array<{ title: string; count: number }>
}

/** 标题里的单元前缀（小写归一用于比较，展示用首字母大写）。 */
function unitKey(title: string): { norm: string; display: string } | null {
  const m = title.match(
    /^\s*(starter(?:\s+unit\s*\d+)?|unit\s*\d+|module\s*\d+|chapter\s*\d+|part\s*\d+|lesson\s*\d+|book\s*\d+|review\s*units?\s*\d+(?:\s*[-—~至到]\s*\d+)?|recycle\s*\d+|第\s*\d+\s*[课单元])/i,
  )
  if (!m) return null
  const display = m[1].replace(/\s+/g, " ").replace(/(^|\s)\S/g, (c) => c.toUpperCase())
  return { norm: display.toLowerCase(), display }
}

/** 去掉标题尾部的序号（1-01 / -03 / (2) / （1/2）），用于拼合并后的标题。 */
function stripIndex(title: string): string {
  return title
    .replace(/（\d+\/\d+）\s*$/, "")
    .replace(/[\s\-_]*[(（]\d+[)）]\s*$/, "")
    .replace(/[\s\-_]*\d+(?:\s*[-–—]\s*\d+)*\s*$/, "")
    .replace(/[\s\-_]+$/, "")
    .trim()
}

function commonPrefix(titles: string[]): string {
  if (titles.length === 0) return ""
  if (titles.length === 1) return titles[0].replace(/[-—\s]*【[^】]*】\s*$/, "").trim()
  let prefix = titles[0]
  for (const t of titles.slice(1)) {
    let i = 0
    while (i < prefix.length && i < t.length && prefix[i] === t[i]) i++
    prefix = prefix.slice(0, i)
  }
  return prefix.replace(/[\s\-—_,，:：]*[【(（]?\s*$/, "").trim()
}

const GENERIC_PREFIX = /^(chapter|unit|module|lesson|part|book|starter|review|recycle|第\d+[课单元])$/i

function bucketTitle(bucket: Group[]): string {
  const lessons = bucket.flatMap((g) => g.lessons)
  if (bucket.length === 1) {
    const p = commonPrefix(bucket[0].lessons.map((l) => stripIndex(l.title)))
    if (p.length >= 3 && !GENERIC_PREFIX.test(p)) return p
    return stripIndex(bucket[0].lessons[0].title)
  }
  const p = commonPrefix(lessons.map((l) => stripIndex(l.title)))
  if (p.length >= 3 && !GENERIC_PREFIX.test(p)) return p
  // 跨单元：用「首节 ~ 末节」，比一串前缀更好认。
  return `${stripIndex(lessons[0].title).slice(0, 28)} ~ ${stripIndex(lessons[lessons.length - 1].title).slice(0, 28)}`
}

function planCourse(courseId: string, title: string, categoryKey: string | null, lessons: LessonRow[]): CoursePlan {
  const before = lessons.map((l) => l.count)
  const splitOnly = categoryKey === "graded_reading"
  const splitOps: SplitOp[] = []
  const parts: Part[] = []
  // 同一门课里标题不能重复（用户看到两节「Unit 1 Animal friends」会以为重复了）。
  const usedTitles = new Set<string>()
  const uniqueTitle = (base: string): string => {
    const clean = base.trim() || "未命名"
    if (!usedTitles.has(clean)) {
      usedTitles.add(clean)
      return clean
    }
    let i = 2
    while (usedTitles.has(`${clean}（${i}）`)) i++
    const t = `${clean}（${i}）`
    usedTitles.add(t)
    return t
  }

  for (const l of lessons) {
    if (ALLOW_SPLIT && l.count > MAX) {
      const chunks = Math.ceil(l.count / TARGET)
      const chunkSize = Math.ceil(l.count / chunks)
      const originParts: Part[] = []
      for (let i = 0; i < chunks; i++) {
        originParts.push({
          ...l,
          id: i === 0 ? l.id : randomUUID(),
          title: uniqueTitle(`${l.title}（${i + 1}/${chunks}）`),
          sortOrder: l.sortOrder * 100 + i,
          count: i === chunks - 1 ? l.count - chunkSize * (chunks - 1) : chunkSize,
          originId: l.id,
          chunk: i,
          chunks,
          isNew: i > 0,
        })
      }
      splitOps.push({ lesson: l, chunks, chunkSize, parts: originParts })
      parts.push(...originParts)
    } else {
      parts.push({ ...l, originId: l.id, chunk: 0, chunks: 1, isNew: false })
    }
  }

  // 1) 先按「同一个原始课时拆出的分段」或「相邻同单元前缀」聚组
  const groups: Group[] = []
  for (const p of parts) {
    if (p.chunk > 0) {
      groups[groups.length - 1].lessons.push(p)
      groups[groups.length - 1].count += p.count
      continue
    }
    const k = unitKey(p.title)
    const prev = groups[groups.length - 1]
    if (prev && !prev.isSplit && k && prev.key === k.norm && p.chunks === 1) {
      prev.lessons.push(p)
      prev.count += p.count
    } else {
      groups.push({ lessons: [p], count: p.count, key: k?.norm ?? null, isSplit: p.chunks > 1 })
    }
  }

  // 1.5) 单元组可能很大（一个 Chapter 十几节小段）：按 ~TARGET 先切成子组。
  //      不切的话，组要么整组 >70 句，要么被 cap 拆出一个孤零零的小组。
  const normGroups: Group[] = []
  for (const g of groups) {
    if (g.count <= MAX) {
      normGroups.push(g)
      continue
    }
    let cur: Part[] = []
    let curCount = 0
    const push = () => {
      if (cur.length) {
        normGroups.push({ lessons: cur, count: curCount, key: g.key, isSplit: false })
        cur = []
        curCount = 0
      }
    }
    for (const l of g.lessons) {
      if (curCount > 0 && curCount + l.count > MAX) push()
      cur.push(l)
      curCount += l.count
      if (curCount >= TARGET) push()
    }
    push()
  }
  const groups2 = normGroups

  // 2) 贪心成桶（30~70 句），单独成组的大节保持原样
  const buckets: Group[][] = []
  let current: Group[] = []
  let currentCount = 0
  const flush = () => {
    if (current.length) {
      buckets.push(current)
      current = []
      currentCount = 0
    }
  }
  for (const g of groups2) {
    if (currentCount > 0 && currentCount + g.count > MAX) flush()
    current.push(g)
    currentCount += g.count
    if (currentCount >= TARGET) flush()
  }
  if (current.length) {
    if (currentCount < MIN && buckets.length > 0) {
      const prev = buckets[buckets.length - 1]
      const prevHasSplit = prev.some((g) => g.isSplit)
      const prevCount = prev.reduce((a, g) => a + g.count, 0)
      if (!prevHasSplit && prevCount + currentCount <= MAX) {
        prev.push(...current)
      } else if (!prevHasSplit) {
        // 塞不进上一桶就让它独立成节。宁可留一个偏小的尾节，
        // 也不要把上一桶撑到 70 句以上（那正是这次要修的问题）。
        buckets.push(current)
      } else {
        // 上一桶是拆分出来的大节，不能为了凑数再并回去（否则刚拆完又合上）。
        buckets.push(current)
      }
    } else buckets.push(current)
  }

  // 3) 多组桶 → 合并；分级阅读一节课 = 一本书，不做合并
  const mergeOps: MergeOp[] = []
  const after: number[] = []
  const final: Array<{ title: string; count: number }> = []
  for (const bucket of buckets) {
    const count = bucket.reduce((a, g) => a + g.count, 0)
    if (bucket.length === 1 && bucket[0].isSplit) {
      // 拆分后的桶按实际分段记录，桶总句数仍是拆分前的原值。
      for (const l of bucket[0].lessons) {
        after.push(l.count)
        final.push({ title: l.title, count: l.count })
      }
      continue
    }
    if (bucket.some((g) => g.isSplit)) throw new Error(`拆分桶混入了其他组：${title}`)
    after.push(count)
    const flat = bucket.flatMap((g) => g.lessons)
    const t = uniqueTitle(bucketTitle(bucket))
    final.push({ title: t, count })
    // 只有「桶里确实有 <MIN 的小节」才合并。
    // 这条同时保证幂等：已经归一到 15~70 的课重跑时不会再被 36+34 这种
    // 「凑目标」逻辑二次合并（之前重复跑会生成「（5）」这种怪标题）。
    if (splitOnly || flat.length <= 1 || !flat.some((l) => l.count < MIN)) continue
    mergeOps.push({ survivor: flat[0], absorb: flat.slice(1), title: t, count })
  }

  return {
    courseId,
    title,
    categoryKey,
    before,
    after,
    lessonCountBefore: lessons.length,
    lessonCountAfter: after.length,
    splitOps,
    mergeOps,
    final,
  }
}

function histogram(counts: number[]): Record<string, number> {
  const h: Record<string, number> = { "0": 0, "1-4": 0, "5-9": 0, "10-14": 0, "15-29": 0, "30-69": 0, "70+": 0 }
  for (const c of counts) {
    if (c === 0) h["0"]++
    else if (c < 5) h["1-4"]++
    else if (c < 10) h["5-9"]++
    else if (c < 15) h["10-14"]++
    else if (c < 30) h["15-29"]++
    else if (c <= MAX) h["30-69"]++
    else h["70+"]++
  }
  return h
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
    `SELECT id, title, category_key AS categoryKey FROM courses
     WHERE is_published = 1 AND deleted_at IS NULL ${SCOPE ? "AND title LIKE ?" : ""} ORDER BY title`,
    SCOPE ? [`%${SCOPE}%`] : [],
  )
  const courses = (courseRows as Array<{ id: string; title: string; categoryKey: string | null }>).filter(
    (c) => parseInt(c.id.slice(0, 8), 16) % Math.max(1, SHARD_COUNT) === SHARD_INDEX,
  )

  // 只统计本分片的课程：全表 GROUP BY 在 10 个并发进程下会互相拖到 50 秒以上，
  // 按 course_id 收窄后能走 idx_lessons_course_id，单个分片是秒级。
  const [lessonRows] = await conn.query(
    `SELECT l.id, l.course_id AS courseId, l.title, l.sort_order AS sortOrder, COUNT(s.id) AS count
     FROM lessons l
     LEFT JOIN sentences s ON s.lesson_id = l.id AND s.deleted_at IS NULL
     WHERE l.deleted_at IS NULL AND l.course_id IN (${courses.map(() => "?").join(",") || "NULL"})
     GROUP BY l.id`,
    courses.map((c) => c.id),
  )
  const byCourse = new Map<string, LessonRow[]>()
  for (const r of lessonRows as LessonRow[]) {
    r.count = Number(r.count)
    r.sortOrder = Number(r.sortOrder)
    if (!byCourse.has(r.courseId)) byCourse.set(r.courseId, [])
    byCourse.get(r.courseId)!.push(r)
  }

  const allPlans: CoursePlan[] = []
  let skippedEmpty = 0
  for (const c of courses) {
    const lessons = (byCourse.get(c.id) ?? []).sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id))
    if (lessons.length === 0) {
      skippedEmpty++
      continue
    }
    const plan = planCourse(c.id, c.title, c.categoryKey, lessons)
    if (plan.splitOps.length || plan.mergeOps.length) allPlans.push(plan)
  }
  const plans = allPlans.filter(
    (p) => parseInt(p.courseId.slice(0, 8), 16) % Math.max(1, SHARD_COUNT) === SHARD_INDEX,
  )
  const toApply = LIMIT > 0 ? plans.slice(0, LIMIT) : plans

  console.log(`\n🧱 Normalize Lessons ${APPLY ? "(APPLY)" : "(DRY 预览)"}  scope=${SCOPE ?? "全库"}`)
  console.log(
    `   已发布课程 ${courses.length} 门（无课时 ${skippedEmpty} 门），需要改造 ${plans.length} 门` +
      (SHARD_COUNT > 1 ? `（shard ${SHARD_INDEX}/${SHARD_COUNT}）` : ""),
  )
  console.log(
    `   小节合并阈值：< ${MIN} 句；大章节默认保留` +
      (ALLOW_SPLIT ? `（--split 时 > ${MAX} 句才拆）` : "（不拆分）") +
      `，合并目标 ${TARGET} 句`,
  )

  const beforeAll = plans.flatMap((p) => p.before)
  const afterAll = plans.flatMap((p) => p.after)
  console.log("\n受影响课程内课时规模分布：")
  console.table({ before: histogram(beforeAll), after: histogram(afterAll) })
  console.log(
    `课时数：${beforeAll.length} → ${afterAll.length}（净减 ${beforeAll.length - afterAll.length}）  ` +
      `拆分数：${plans.reduce((a, p) => a + p.splitOps.length, 0)} 节  合并数：${plans.reduce((a, p) => a + p.mergeOps.length, 0)} 组`,
  )

  const preview = [...plans]
    .sort((a, b) => b.lessonCountBefore - b.lessonCountAfter - (a.lessonCountBefore - a.lessonCountAfter))
    .slice(0, 12)
  console.log("\n改造量最大的课程：")
  console.table(
    preview.map((p) => ({
      课程: p.title.slice(0, 28),
      品类: p.categoryKey ?? "-",
      课时: `${p.lessonCountBefore}→${p.lessonCountAfter}`,
      拆分: p.splitOps.length,
      合并: p.mergeOps.length,
      最小句数: `${Math.min(...p.before)}→${Math.min(...p.after)}`,
      最大句数: `${Math.max(...p.before)}→${Math.max(...p.after)}`,
    })),
  )

  if (SCOPE && plans.length) {
    for (const p of plans.slice(0, 3)) {
      console.log(`\n▸ ${p.title}（${p.lessonCountBefore} → ${p.lessonCountAfter} 节）`)
      console.table(p.final.slice(0, 20).map((f, i) => ({ 序: i + 1, 标题: f.title.slice(0, 48), 句数: f.count })))
      if (p.final.length > 20) console.log(`  … 共 ${p.final.length} 节`)
    }
  }

  if (toApply.length === 0) {
    console.log("\n✅ 当前分片没有待改造课程。\n")
    await conn.end()
    return
  }

  if (!APPLY) {
    console.log("\n📋 预览完成，未写库。加 --apply 落库。\n")
    await conn.end()
    return
  }

  // ── 备份 ────────────────────────────────────────────────────────────────────
  const { mkdir } = await import("fs/promises")
  const { createWriteStream } = await import("fs")
  const { once } = await import("events")
  const backupDir = join(__dirname, "..", "db-backup")
  await mkdir(backupDir, { recursive: true })
  const stamp = new Date().toISOString().replace(/[:.]/g, "-")
  const backupPath = join(backupDir, `lessons-before-${stamp}.jsonl`)
  const affectedCourseIds = toApply.map((p) => p.courseId)

  // 逐课程流式备份：整库 48 万句一次性 JSON.stringify 会吃掉几百 MB 内存，
  // 上一次 apply 就是在这之后被 OOM 杀掉的（进程消失、无堆栈）。
  const out = createWriteStream(backupPath, { encoding: "utf8" })
  const write = async (line: string) => {
    if (!out.write(line)) await once(out, "drain")
  }
  const [lessonBackup] = await conn.query(
    `SELECT id, course_id AS courseId, title, sort_order AS sortOrder
     FROM lessons WHERE deleted_at IS NULL AND course_id IN (${affectedCourseIds.map(() => "?").join(",")})`,
    affectedCourseIds,
  )
  await write(`${JSON.stringify({ type: "lessons", rows: lessonBackup })}\n`)
  let backedUpSentences = 0
  for (let i = 0; i < affectedCourseIds.length; i++) {
    const cid = affectedCourseIds[i]
    const [rows] = await conn.query(
      `SELECT s.id, s.lesson_id AS lessonId, s.sort_order AS sortOrder FROM sentences s
       JOIN lessons l ON l.id = s.lesson_id
       WHERE s.deleted_at IS NULL AND l.deleted_at IS NULL AND l.course_id = ?`,
      [cid],
    )
    backedUpSentences += (rows as unknown[]).length
    await write(`${JSON.stringify({ type: "course", courseId: cid, sentences: rows })}\n`)
    if (i % 50 === 0) process.stdout.write(`  … 备份 ${i + 1}/${affectedCourseIds.length} 门\r`)
  }
  await new Promise<void>((resolve, reject) => out.end((err?: Error | null) => (err ? reject(err) : resolve())))
  console.log(`\n🗄  备份 ${(lessonBackup as unknown[]).length} 节课 / ${backedUpSentences} 句 → ${backupPath}`)

  // 练习会话/收藏/导入记录只有几十行，整表读进内存后按主键逐行改挂。
  // 千万不要在合并循环里写 `WHERE lesson_id IN (...)`：这三张表没有 lesson_id
  // 索引，UPDATE 会全表扫描并持有间隙锁，多个并发课程任务会互相等锁（实测 20s/条）。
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

  // ── 写库 ────────────────────────────────────────────────────────────────────
  const batchUpdate = async (
    table: string,
    idColumn: string,
    valueColumn: string,
    pairs: Array<{ id: string; value: number }>,
    extraWhere = "",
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
          .join(",")}) ${extraWhere}`,
        params,
      )
    }
  }

  /** 把某节课的句子 sort_order 重排为 0..n-1（只有不连续时才写）。 */
  const renumberSentences = async (lessonId: string): Promise<number> => {
    const [rows] = await conn.query(
      `SELECT id, sort_order AS sortOrder FROM sentences WHERE lesson_id = ? AND deleted_at IS NULL ORDER BY sort_order, id`,
      [lessonId],
    )
    const list = rows as Array<{ id: string; sortOrder: number }>
    const pairs = list
      .map((r, i) => ({ id: r.id, value: i }))
      .filter((p, i) => list[i].sortOrder !== p.value)
    if (pairs.length) await batchUpdate("sentences", "id", "sort_order", pairs)
    return list.length
  }

  let done = 0
  for (const plan of toApply) {
    await conn.beginTransaction()
    try {
      // 1) 拆分
      // 先把整门课的 sort_order 拉开成 100 的间隔，拆出来的分段才能插在原位置
      // 之间（否则 split 的 *100 会把这一节甩到课程末尾）。
      if (plan.splitOps.length) {
        await conn.query(`UPDATE lessons SET sort_order = sort_order * 100 WHERE course_id = ? AND deleted_at IS NULL`, [
          plan.courseId,
        ])
      }
      for (const op of plan.splitOps) {
        const total = await renumberSentences(op.lesson.id)
        if (total !== op.lesson.count) throw new Error(`句子数变动：${op.lesson.id} ${total}≠${op.lesson.count}`)
        await conn.query(`UPDATE lessons SET title = ?, sort_order = ? WHERE id = ?`, [
          op.parts[0].title,
          op.lesson.sortOrder * 100,
          op.lesson.id,
        ])
        for (let i = 1; i < op.chunks; i++) {
          const part = op.parts[i]
          await conn.query(`INSERT INTO lessons (id, course_id, title, sort_order, created_at) VALUES (?, ?, ?, ?, NOW())`, [
            part.id,
            plan.courseId,
            part.title,
            op.lesson.sortOrder * 100 + i,
          ])
          await conn.query(
            `UPDATE sentences SET lesson_id = ?, sort_order = COALESCE(sort_order, 0) - ? WHERE lesson_id = ? AND sort_order >= ? AND sort_order < ?`,
            [part.id, op.chunkSize * i, op.lesson.id, op.chunkSize * i, op.chunkSize * (i + 1)],
          )
        }
      }

      // 2) 合并
      for (const op of plan.mergeOps) {
        // 一条 UPDATE 把整组课时改挂完：给每个被并入的课时一个 10 万的排序间隔，
        // 相对顺序不变且必然排在幸存者现有句子之后；最后统一重排一次。
        // 逐节更新会在 150 节的课上产生 150 条语句，远程库上慢到不可接受。
        const absorbIds = op.absorb.map((l) => l.id)
        const cases = op.absorb.map(() => "WHEN ? THEN ?").join(" ")
        const params: Array<string | number> = [op.survivor.id]
        op.absorb.forEach((l, i) => params.push(l.id, (i + 1) * 100_000))
        params.push(...absorbIds)
        await conn.query(
          `UPDATE sentences SET lesson_id = ?, sort_order = COALESCE(sort_order, 0) + CASE lesson_id ${cases} ELSE 0 END
           WHERE lesson_id IN (${absorbIds.map(() => "?").join(",")})`,
          params,
        )
        await renumberSentences(op.survivor.id)
        const ids = op.absorb.map((l) => l.id)
        if (ids.length) {
          const ph = ids.map(() => "?").join(",")
          await conn.query(`UPDATE lessons SET deleted_at = NOW(3), deleted_batch = ? WHERE id IN (${ph})`, [
            `normalize-${stamp}`,
            ...ids,
          ])
        }
        await conn.query(`UPDATE lessons SET title = ? WHERE id = ?`, [op.title, op.survivor.id])
      }

      // 2.5) 把历史练习会话/收藏/导入记录改挂到幸存课时（按主键，逐行）
      if (plan.mergeOps.length) {
        const courseRemap = new Map<string, string>()
        for (const op of plan.mergeOps) {
          for (const l of op.absorb) courseRemap.set(l.id, op.survivor.id)
        }
        for (const ref of refRows) {
          for (const row of ref.rows) {
            const to = courseRemap.get(row.lessonId)
            if (!to) continue
            await conn.query(
              `UPDATE ${ref.ignore ? "IGNORE " : ""}${ref.table} SET lesson_id = ? WHERE id = ?`,
              [to, row.id],
            )
            row.lessonId = to
          }
        }
      }

      // 3) 课程内课时重排
      const [alive] = await conn.query(
        `SELECT id FROM lessons WHERE course_id = ? AND deleted_at IS NULL ORDER BY sort_order, id`,
        [plan.courseId],
      )
      const order = (alive as Array<{ id: string }>).map((r, i) => ({ id: r.id, value: i }))
      await batchUpdate("lessons", "id", "sort_order", order)

      await conn.commit()
      done++
      console.log(`  ✓ [${done}/${toApply.length}] ${plan.title.slice(0, 32)}  ${plan.lessonCountBefore}→${plan.lessonCountAfter} 节`)
    } catch (err) {
      await conn.rollback()
      console.error(`✗ 课程失败（已回滚）：${plan.title}`, err)
      throw err
    }
  }

  console.log(`\n✅ 完成：${done} 门课程`)
  await conn.end()
}

main().catch((err) => {
  console.error("Fatal:", err)
  process.exit(1)
})
