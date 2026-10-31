/**
 * 同课时重复句子去重（软删除）。
 *
 * 背景（2026-11 体检）：同一课时内存在大量 `english` 完全相同的句子 ——
 * 全库 4,683 组、5,924 条冗余，涉及 145 门在架课程。用户练一节课会**把同一句
 * 练两遍**，这是内容导入时反复 upsert 留下的痕迹，不是设计。
 *
 * 口径：同 `lesson_id` 下 `LOWER(TRIM(english))` 相同即视为重复。
 *   · 只处理未软删的句子；已软删的不参与、也不会被"复活"。
 *   · 每组只留**一条**，保留哪条的规则见 `pickKeeper`（先看用户在练哪条，
 *     再看数据完整度，最后看 sort_order 小的）。
 *   · 被删的是软删（写 `deleted_at`），不是物理删除 —— 所有读路径本来就过滤
 *     软删，随时可以还原（备份 JSON 里有全部 id）。
 *
 * 用法：
 *   npx tsx scripts/dedupe-lesson-sentences.ts                 # 演练（默认只读）
 *   npx tsx scripts/dedupe-lesson-sentences.ts --apply         # 真正写库（先备份）
 *   npx tsx scripts/dedupe-lesson-sentences.ts --course <id>   # 只处理某门课
 *   npx tsx scripts/dedupe-lesson-sentences.ts --limit 50      # 只看前 N 组
 *
 * 护栏（任何一条命中就跳过该组，绝不猜）：
 *   1. 组内有多条**都有作答记录**时跳过：说明用户真的分两次练过，删哪条都在
 *      改历史，交给人判断。
 *   2. 保留条的选取优先"作答记录最多的那条"，避免把进度挪到新 id 上。
 *   3. `--apply` 必须先成功写出备份 JSON，写不出来就退出。
 */

import { createConnection, type Connection } from "mysql2/promise"
import fs from "node:fs"
import path from "node:path"

const ROOT = process.cwd()
const APPLY = process.argv.includes("--apply")
const courseIdx = process.argv.indexOf("--course")
const COURSE_ID = courseIdx > -1 ? process.argv[courseIdx + 1] : null
const limitIdx = process.argv.indexOf("--limit")
const LIMIT = limitIdx > -1 ? Number(process.argv[limitIdx + 1]) : 0

function loadDatabaseUrl(): string {
  const text = fs.readFileSync(path.join(ROOT, ".env.local"), "utf8")
  const m = text.match(/^DATABASE_URL=(.*)$/m)
  if (!m) throw new Error(".env.local 里没有 DATABASE_URL")
  return m[1].trim().replace(/^["']|["']$/g, "")
}

interface Row {
  id: string
  lesson_id: string
  english: string
  sort_order: number | null
  has_words: number
  has_chunks: number
  has_structure: number
  has_dep: number
  records: number
}

/**
 * 选保留条：用户在练的那条优先（进度不挪窝），其次数据完整的那条，
 * 最后 sort_order 小的（列表顺序稳定）。
 */
export function pickKeeper(rows: Row[]): Row {
  return [...rows].sort((a, b) => {
    if (b.records !== a.records) return b.records - a.records
    const score = (r: Row) => r.has_words + r.has_chunks + r.has_structure + r.has_dep
    const d = score(b) - score(a)
    if (d !== 0) return d
    return (a.sort_order ?? 0) - (b.sort_order ?? 0)
  })[0]
}

async function main() {
  const conn: Connection = await createConnection(loadDatabaseUrl())
  const q = async <T = Record<string, unknown>>(sql: string, params?: unknown[]) =>
    (await conn.query(sql, params))[0] as T[]

  const courseFilter = COURSE_ID ? "AND c.id = ?" : ""
  const rows = await q<Row>(
    `
    SELECT s.id, s.lesson_id, s.english, s.sort_order,
      (COALESCE(JSON_LENGTH(s.words), 0) > 0) AS has_words,
      (COALESCE(JSON_LENGTH(s.chunks), 0) > 0) AS has_chunks,
      (COALESCE(JSON_LENGTH(s.sentence_structure), 0) > 0) AS has_structure,
      (s.dependency_analysis IS NOT NULL) AS has_dep,
      COALESCE(rc.cnt, 0) AS records
    FROM sentences s
    JOIN lessons l ON l.id = s.lesson_id
    JOIN courses c ON c.id = l.course_id
    /*
      作答记录用**一次聚合 join**，不要写成逐行的相关子查询：
      45 万句 × 每句查一次 practice_records 会跑到分钟级（实测 >5 分钟没出结果），
      聚合后只扫一遍表。
    */
    LEFT JOIN (
      SELECT sentence_id, COUNT(*) AS cnt FROM practice_records GROUP BY sentence_id
    ) rc ON rc.sentence_id = s.id
    WHERE s.deleted_at IS NULL AND l.deleted_at IS NULL AND c.deleted_at IS NULL
      ${courseFilter}
    ORDER BY s.lesson_id, LOWER(TRIM(s.english)), s.sort_order
    `,
    COURSE_ID ? [COURSE_ID] : undefined,
  )

  // 分组
  const groups = new Map<string, Row[]>()
  for (const r of rows) {
    const key = `${r.lesson_id}::${r.english.trim().toLowerCase()}`
    const list = groups.get(key)
    if (list) list.push(r)
    else groups.set(key, [r])
  }
  const dupGroups = [...groups.values()].filter((g) => g.length > 1)
  const target = LIMIT > 0 ? dupGroups.slice(0, LIMIT) : dupGroups

  const toDelete: Array<{ id: string; lesson_id: string; english: string; keeper: string }> = []
  const skipped: Array<{ key: string; reason: string; ids: string[] }> = []

  for (const g of target) {
    const keeper = pickKeeper(g)
    const others = g.filter((r) => r.id !== keeper.id)
    // 护栏 1：多条都有作答记录 → 交给人
    const withRecords = g.filter((r) => r.records > 0)
    if (withRecords.length > 1) {
      skipped.push({
        key: `${g[0].lesson_id} :: ${g[0].english}`,
        reason: "多条都有作答记录",
        ids: g.map((r) => r.id),
      })
      continue
    }
    for (const r of others) {
      toDelete.push({ id: r.id, lesson_id: r.lesson_id, english: r.english, keeper: keeper.id })
    }
  }

  console.log(`=== 同课时重复句子去重 ${APPLY ? "(APPLY 写库)" : "(演练，不写库)"} ===`)
  console.log(`扫描句子 ${rows.length} 条；重复组 ${dupGroups.length} 组`)
  console.log(`本次处理 ${target.length} 组 → 计划软删 ${toDelete.length} 条；跳过 ${skipped.length} 组`)
  for (const s of skipped.slice(0, 10)) console.log(`  跳过 [${s.reason}] ${s.key.slice(0, 80)}`)

  if (!APPLY) {
    console.log("\n示例（前 5 组）：")
    for (const g of target.slice(0, 5)) {
      const keeper = pickKeeper(g)
      console.log(`\n  ${g[0].english.slice(0, 70)}`)
      for (const r of g) console.log(`    ${r.id === keeper.id ? "保留" : "删除"} ${r.id} records=${r.records} ord=${r.sort_order}`)
    }
    console.log("\n演练结束。确认无误后加 --apply 执行（会先写备份）。")
    await conn.end()
    return
  }

  if (toDelete.length === 0) {
    console.log("没有需要处理的句子。")
    await conn.end()
    return
  }

  // 护栏 3：先备份，写不出来就退出
  fs.mkdirSync(path.join(ROOT, "db-backup"), { recursive: true })
  const stamp = new Date().toISOString().replace(/[:.]/g, "-")
  const file = path.join(ROOT, "db-backup", `dedupe-sentences-${stamp}.json`)
  fs.writeFileSync(
    file,
    JSON.stringify(
      {
        purpose: "同课时重复句子去重（软删除重复副本，保留一条）",
        operator: "dsh-agent",
        scope: COURSE_ID ? { courseId: COURSE_ID } : "all",
        deleted: toDelete,
        skipped,
      },
      null,
      2,
    ),
    "utf8",
  )
  console.log(`备份已写入 ${file}`)

  let affected = 0
  for (let i = 0; i < toDelete.length; i += 500) {
    const chunk = toDelete.slice(i, i + 500).map((r) => r.id)
    const [res] = await conn.query(
      `UPDATE sentences SET deleted_at = NOW() WHERE id IN (?) AND deleted_at IS NULL`,
      [chunk],
    )
    affected += (res as { affectedRows: number }).affectedRows
  }
  console.log(`已软删 ${affected} 条。还原：按备份里的 deleted[].id 执行 UPDATE sentences SET deleted_at=NULL WHERE id IN (...)`)

  const [after] = await q<{ n: number }>(
    `SELECT COUNT(*) n FROM (
       SELECT lesson_id, LOWER(TRIM(english)) k FROM sentences WHERE deleted_at IS NULL
       GROUP BY lesson_id, k HAVING COUNT(*) > 1
     ) t`,
  )
  console.log(`剩余重复组：${after.n}`)
  await conn.end()
}

/*
  只有被直接执行时才跑 main()。
  这样测试可以 `import { pickKeeper }` 验证保留规则，而不会顺手对生产库动手 ——
  「导入即写库」的脚本没法测，也没人敢改。
*/
const isEntry = process.argv[1]?.includes("dedupe-lesson-sentences") ?? false
if (isEntry) void main()
