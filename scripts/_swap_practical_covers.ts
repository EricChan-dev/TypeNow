/**
 * 一次性脚本：把「实用英语」分类里封面明显较差的课程换成 typlingo 对应主题的封面。
 *
 * 配对原则（人工挑选，不自动匹配）：两边课程**内容对象相同或高度相近**才算，
 * 只换封面不动标题；下载后用内容寻址存到 public/uploads/covers/，
 * 不热链对方 CDN（对方换图/删图我们就裂图）。
 */
import mysql from "mysql2/promise"
import { config } from "dotenv"
import { createHash } from "crypto"
import { writeFileSync, mkdirSync, existsSync } from "fs"
import { join } from "path"

config({ path: ".env.local" })

/** [我们的课程标题, typlingo 课程 id, typlingo 标题（仅用于审计）] */
const PAIRS: [string, number, string][] = [
  ["零基础日常口语表达900句", 22, "《走遍美国》经典口语500句"],
  ["英语高频口语短句1000句", 59, "生活全景英语口语1000句"],
  ["出国旅游必备85句英语口语", 13, "出国旅行应急万能英语"],
  ["英语旅游口语—住宿篇", 15, "酒店入住退房实用英语"],
  ["出国旅游", 17, "机场出入境通关必备英语"],
  ["外贸单词口语大全", 72, "外贸英语高频实用句型"],
  ["常用英语500句", 57, "美国人天天在用的英语口语 500 句"],
  ["【DK】商务英语Level 2", 76, "B2 Business Vantage 剑桥商务英语中级"],
  ["客舱播音", 89, "航空服务行业英语实务练习"],
  ["第一阶段 职场交际英语篇", 63, "办公室日常交流英语"],
  ["外贸英语", 78, "跨境外贸英语实战进阶"],
  ["涉外钻井工程英语培训教材", 84, "制造工业行业英语实务练习"],
  ["【DK】商务英语Level 1", 75, "B1 Business Preliminary 剑桥商务英语"],
]

async function main() {
  const apply = process.argv.includes("--apply")
  /*
    typlingo 课程封面清单用本地缓存（避免每次请求它们接口）。
    注意：下面 PAIRS 里的数字是 `/tmp/tl_sorted.json` 里的**下标**（挑图时用的
    就是那套编号），不是课程 id —— 早期版本直接把它当 id 查，结果一半课程
    「不在缓存清单里」。
  */
  const catalog = JSON.parse(
    (await import("fs")).readFileSync("/tmp/tl_sorted.json", "utf8")
  ) as { id: number; title: string; cover_url: string }[]
  const tlById = new Map(catalog.map((c, index) => [index, c]))

  const pool = mysql.createPool(process.env.DATABASE_URL!)
  const dir = join(process.cwd(), "public", "uploads", "covers")
  mkdirSync(dir, { recursive: true })

  const backup: unknown[] = []
  let changed = 0

  for (const [ourTitle, tlId, tlTitle] of PAIRS) {
    const tl = tlById.get(tlId)
    if (!tl) {
      console.log(`✗ typlingo 下标 #${tlId} 不在缓存清单里，跳过`)
      continue
    }
    const [rows] = await pool.query<mysql.RowDataPacket[]>(
      `SELECT id, title, cover_url FROM courses WHERE title = ? AND category_key='practical' AND deleted_at IS NULL LIMIT 1`,
      [ourTitle]
    )
    const row = rows[0]
    if (!row) {
      console.log(`✗ 我们这边找不到课程「${ourTitle}」，跳过`)
      continue
    }
    const res = await fetch(tl.cover_url)
    if (!res.ok) {
      console.log(`✗ 下载失败 ${tl.cover_url}（${res.status}）`)
      continue
    }
    const buf = Buffer.from(await res.arrayBuffer())
    const hash = createHash("sha256").update(buf).digest("hex").slice(0, 16)
    const name = `typlingo-${hash}.webp`
    const abs = join(dir, name)
    if (!existsSync(abs)) writeFileSync(abs, buf)
    const newUrl = `/uploads/covers/${name}`
    backup.push({
      courseId: row.id,
      title: row.title,
      oldCover: row.cover_url,
      newCover: newUrl,
      source: { typlingoId: tlId, title: tlTitle, url: tl.cover_url },
    })
    if (apply) {
      const [r] = await pool.query<mysql.ResultSetHeader>(
        `UPDATE courses SET cover_url = ? WHERE id = ? AND cover_url = ?`,
        [newUrl, row.id, row.cover_url]
      )
      if (r.affectedRows === 1) changed++
      else console.log(`  ! ${row.title} 封面已被别人改过，跳过`)
    }
    console.log(`${apply ? "✓" : "·"} ${row.title}  ←  ${tlTitle}  (${(buf.length / 1024).toFixed(0)}KB)`)
  }

  writeFileSync("docs/cover-replacement-practical-2026-11.json", JSON.stringify(backup, null, 1))
  console.log(`\n${apply ? `已更新 ${changed} 行` : "干跑，未写库"}；备份 → docs/cover-replacement-practical-2026-11.json`)
  await pool.end()
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
