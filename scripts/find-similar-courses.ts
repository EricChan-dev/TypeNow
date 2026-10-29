/**
 * 找「特别雷同」的课程 —— 以**内容重合度**为主，标题只作辅证。
 *
 * 为什么不靠标题相似度：
 *   课本同步课的标题是模板化的（「【版本】X年级X册【课本同步】」），用字符相似度算，
 *   「人教版七年级上册」和「外研版七年级上册」相似度也很高，会把几百门课糊成一簇。
 *   标题只能用来「归类」，不能用来「判重」。
 *
 * 真正判重：两门课共有的句子数 / 两门课的并集句子数（Jaccard）。
 *   句子按 `SHA1(LOWER(TRIM(english)))` 归一，同句不同大小写/首尾空格算同一句。
 *
 * 实现说明：不走 SQL 自连接 —— MySQL 不允许同一张 **TEMPORARY** 表在一条语句里
 * 出现两次（`ER_CANT_REOPEN_TABLE`），而普通表又要建/删。这里把 63 万条
 * (课程, 句子哈希) 拉回 Node 里建倒排索引再配对，省掉 DDL，也快得多。
 *
 * 只读，不改库。用法：npx tsx scripts/find-similar-courses.ts
 */
import { config } from "dotenv"
import mysql from "mysql2/promise"

config({ path: ".env.local" })

const MIN_SHARED = 100 // 少于这么多共有句，不足以叫「雷同」
const MIN_JACCARD = 0.5 // 并集里一半以上重合才报
const MAX_FANOUT = 40 // 一句话出现在超过这么多门课里，多半是套话/模板句，跳过以免组合爆炸

async function main() {
  const pool = mysql.createPool(process.env.DATABASE_URL!)

  const [courses] = await pool.query<mysql.RowDataPacket[]>(
    `SELECT id, title, category_key AS cat, sub_category_key AS sub,
            textbook_version AS ver, is_published AS pub,
            learner_count AS learners, usage_count AS uses
       FROM courses WHERE deleted_at IS NULL`
  )
  const meta = new Map<string, any>()
  for (const c of courses) meta.set(String(c.id), c)
  console.log(`课程 ${courses.length} 门`)

  const t0 = Date.now()
  const [rows] = await pool.query<mysql.RowDataPacket[]>(
    `SELECT l.course_id AS cid, SHA1(LOWER(TRIM(s.english))) AS h
       FROM sentences s JOIN lessons l ON l.id = s.lesson_id
      WHERE l.deleted_at IS NULL`
  )
  console.log(`句子 ${rows.length} 行，用时 ${((Date.now() - t0) / 1000).toFixed(1)}s`)

  // 倒排索引：句子哈希 → 出现过它的课程（去重）
  const postings = new Map<string, string[]>()
  const seen = new Set<string>()
  const sizeOf = new Map<string, number>()
  for (const r of rows) {
    const cid = String(r.cid)
    const h = String(r.h)
    const k = `${h}\u0001${cid}`
    if (seen.has(k)) continue
    seen.add(k)
    sizeOf.set(cid, (sizeOf.get(cid) ?? 0) + 1)
    const list = postings.get(h)
    if (list) list.push(cid)
    else postings.set(h, [cid])
  }
  console.log(`去重后：${seen.size} 条（课程, 句子）关系，${postings.size} 个不同句子`)

  // 两两配对计数
  const pairs = new Map<string, number>()
  let skipped = 0
  for (const list of postings.values()) {
    if (list.length < 2) continue
    if (list.length > MAX_FANOUT) {
      skipped++
      continue
    }
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const [a, b] = list[i] < list[j] ? [list[i], list[j]] : [list[j], list[i]]
        const k = `${a}\u0001${b}`
        pairs.set(k, (pairs.get(k) ?? 0) + 1)
      }
    }
  }
  console.log(`候选课程对 ${pairs.size} 组（跳过 ${skipped} 个超高频句子）\n`)

  type Pair = { x: string; y: string; shared: number; jac: number }
  const scored: Pair[] = []
  for (const [k, shared] of pairs) {
    if (shared < MIN_SHARED) continue
    const [x, y] = k.split("\u0001")
    const nx = sizeOf.get(x) ?? shared
    const ny = sizeOf.get(y) ?? shared
    scored.push({ x, y, shared, jac: shared / (nx + ny - shared) })
  }
  scored.sort((a, b) => b.jac - a.jac)

  const dup = scored.filter((p) => p.jac >= MIN_JACCARD)
  const near = scored.filter((p) => p.jac < MIN_JACCARD && p.jac >= 0.2)

  const label = (id: string) => {
    const m = meta.get(id) ?? {}
    return {
      title: m.title ?? "(已删除)",
      cat: `${m.cat ?? "-"}/${m.sub ?? "-"}`,
      ver: m.ver ?? "-",
      learners: Number(m.learners) || 0,
      uses: Number(m.uses) || 0,
      pub: Number(m.pub) ? "已发布" : "未发布",
      n: sizeOf.get(id) ?? 0,
    }
  }

  console.log(`═════ 高度雷同（重合 ≥ ${MIN_JACCARD * 100}%）：${dup.length} 对 ═════\n`)
  for (const p of dup.slice(0, 60)) {
    const A = label(p.x)
    const B = label(p.y)
    console.log(`【重合 ${(p.jac * 100).toFixed(1)}% · 共有 ${p.shared} 句】`)
    console.log(`  A 「${A.title}」 ${A.n}句 · 学员${A.learners} · ${A.pub} · ${A.cat} ver=${A.ver}`)
    console.log(`    ${p.x}`)
    console.log(`  B 「${B.title}」 ${B.n}句 · 学员${B.learners} · ${B.pub} · ${B.cat} ver=${B.ver}`)
    console.log(`    ${p.y}`)
    console.log()
  }
  if (dup.length > 60) console.log(`…另有 ${dup.length - 60} 对未列出\n`)

  console.log(`═════ 部分雷同（重合 20%–${MIN_JACCARD * 100}%）：${near.length} 对，列前 20 ═════\n`)
  for (const p of near.slice(0, 20)) {
    const A = label(p.x)
    const B = label(p.y)
    console.log(`· ${(p.jac * 100).toFixed(1)}%（共有 ${p.shared} 句）`)
    console.log(`    「${A.title}」 ${A.n}句 · 学员${A.learners}`)
    console.log(`    「${B.title}」 ${B.n}句 · 学员${B.learners}`)
  }

  await pool.end()
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
