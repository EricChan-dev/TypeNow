/**
 * 修句子的两种导入残留：标点前多余空格、Markdown 标记被当正文。
 *
 * 用户 m01779「3的问题修一下」指的就是这两个 —— 它们不是某几门课的毛病，
 * 而是**全库层面的格式缺陷**：只算「标点前空格」就有 11 万多句，占全库 17%。
 * 用户在听写/拼图里必须照着敲 `boy , and` 和 `**overdraft**`，这直接毁体验。
 *
 * 归一化规则集中在 `src/lib/sentence-normalize.ts`（有单测），本脚本只负责
 * 扫库、备份、分批写回、复查。
 *
 * 用法：
 *   npx tsx scripts/fix-sentence-formatting.ts            # 预览
 *   npx tsx scripts/fix-sentence-formatting.ts --apply    # 写库
 */
import { config } from "dotenv"
import mysql from "mysql2/promise"
import fs from "node:fs"
import { normalizeSentenceText, detectDirty } from "../src/lib/sentence-normalize"

config({ path: ".env.local" })

const APPLY = process.argv.includes("--apply")
const BATCH = 300

/** 与 `detectDirty` 同口径的 SQL 预筛，只用来减少往返，最终判定仍在 JS 侧。 */
const DIRTY_WHERE = `(
     english REGEXP '[[:space:]]+[,.!?;:]'
  OR english REGEXP '\\\\([[:space:]]|[[:space:]]\\\\)'
  OR english LIKE '%**%'
  OR english REGEXP '__'
  OR english REGEXP '(^|\\\\n)[[:space:]]*#[[:space:]]'
  OR english REGEXP '[[:space:]]{2,}'
)`

type Row = { id: string; english: string }

async function main() {
  const pool = mysql.createPool(process.env.DATABASE_URL!)

  const [[cnt]] = await pool.query<any[]>(
    `SELECT COUNT(*) n FROM sentences WHERE ${DIRTY_WHERE}`
  )
  console.log(`SQL 预筛命中 ${cnt.n} 句，开始逐句归一…`)

  const [rows] = await pool.query<any[]>(
    `SELECT id, english FROM sentences WHERE ${DIRTY_WHERE}`
  )

  const changes: Array<{ id: string; before: string; after: string; kinds: string[] }> = []
  for (const r of rows) {
    const before = String(r.english)
    const after = normalizeSentenceText(before)
    if (!after || after === before) continue
    changes.push({
      id: String(r.id),
      before,
      after,
      kinds: detectDirty(before),
    })
  }

  const punct = changes.filter((c) => c.kinds.includes("punctSpace")).length
  const md = changes.filter((c) => c.kinds.includes("markdown")).length
  console.log(`需要改动 ${changes.length} 句（标点前空格 ${punct}，Markdown ${md}，同一句可能两者都有）`)

  console.log("\n样本（前 12 条）：")
  for (const c of changes.slice(0, 12)) {
    console.log(`  - ${c.before.slice(0, 80)}`)
    console.log(`  + ${c.after.slice(0, 80)}\n`)
  }

  if (!APPLY) {
    console.log("（预览模式，加 --apply 才写库）")
    await pool.end()
    return
  }

  // 备份成 JSONL：一行一条，几十万行也不会把内存吃穿
  const stamp = Date.now()
  const backupPath = `db-backup/sentence-format-fix-${stamp}.jsonl`
  fs.mkdirSync("db-backup", { recursive: true })
  const out = fs.createWriteStream(backupPath, "utf8")
  for (const c of changes) {
    out.write(JSON.stringify(c) + "\n")
  }
  await new Promise<void>((resolve, reject) =>
    out.end((err?: Error | null) => (err ? reject(err) : resolve()))
  )
  console.log(`\n备份 ${changes.length} 条到 ${backupPath}`)

  let done = 0
  for (let i = 0; i < changes.length; i += BATCH) {
    const batch = changes.slice(i, i + BATCH)
    // 一条语句改一批：CASE 比 N 次 UPDATE 少两个数量级的往返
    const sql = `UPDATE sentences SET english = CASE id ${batch
      .map(() => "WHEN ? THEN ?")
      .join(" ")} END WHERE id IN (${batch.map(() => "?").join(",")})`
    const params = [
      ...batch.flatMap((c) => [c.id, c.after]),
      ...batch.map((c) => c.id),
    ]
    await pool.query(sql, params)
    done += batch.length
    if (done % 6000 === 0 || done === changes.length) console.log(`  已写回 ${done}/${changes.length}`)
  }

  const [[left]] = await pool.query<any[]>(
    `SELECT COUNT(*) n FROM sentences WHERE ${DIRTY_WHERE}`
  )
  console.log(`\n复查：仍有 ${left.n} 句命中预筛（预期是「改不动的」那批，如只有空白差异）`)
  if (Number(left.n) > 0) {
    const [sample] = await pool.query<any[]>(
      `SELECT id, english FROM sentences WHERE ${DIRTY_WHERE} LIMIT 8`
    )
    for (const r of sample) console.log(`  残留：${String(r.english).slice(0, 90)}`)
  }

  await pool.end()
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
