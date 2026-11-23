/**
 * 把「沪教版（五四制）」课程从 `shsj` 里拆出来（--apply 才写库）。
 *
 * 2026-11 导入 2026 教材时，`shsj54` 被并进了 `shsj`，而两套书的标题都是
 * 「【沪教版】X年级X册【2026版课本同步】」，于是同名两门课（一门 11 课时、
 * 一门 13 课时）。这里按课时数对照草稿（`/tmp/tb-drafts/*.json` 的 chapters）
 * 判断哪一门是五四制。
 */
import mysql from "mysql2/promise"
import fs from "node:fs"
import path from "node:path"

const APPLY = process.argv.includes("--apply")
const uri = process.env.TARGET || process.env.DATABASE_URL
const conn = await mysql.createConnection({ uri })

const [dups] = await conn.query(
  `SELECT title, COUNT(*) n FROM courses
    WHERE category_key='school_sync' AND title LIKE '%2026%' AND textbook_version='shsj'
    GROUP BY title HAVING n > 1`,
)
console.log("重复组", dups.length)

// 草稿：source 路径里带 chuzhong54 的即五四制
const draftChapters = { "54": new Map(), "63": new Map() }
for (const f of fs.readdirSync("/tmp/tb-drafts")) {
  if (!f.endsWith(".json")) continue
  const d = JSON.parse(fs.readFileSync(path.join("/tmp/tb-drafts", f), "utf8"))
  if (!/沪教/.test(d.edition) || !d.source.includes("/沪教版/")) continue
  const kind = d.stage.endsWith("54") ? "54" : "63"
  draftChapters[kind].set(`${d.grade}|${d.term}`, d.chapters.length)
}

let changed = 0
for (const { title } of dups) {
  const [rows] = await conn.query(
    `SELECT c.id, c.title,
            (SELECT COUNT(*) FROM lessons l WHERE l.course_id = c.id) lessons
       FROM courses c WHERE c.title = ?`, [title],
  )
  const m = title.match(/】([^【]+?)【/)?.[1] ?? ""
  const km = m.match(/([一二三四五六七八九])年级(上册|下册|全一册)/)
  const gk = km ? `${km[1]}年级` : ""
  const tk = km ? km[2] : ""
  const k54 = draftChapters["54"].get(`${gk}|${tk}`)
  const k63 = draftChapters["63"].get(`${gk}|${tk}`)
  const hit54 = rows.find((r) => r.lessons === k54)
  const hit63 = rows.find((r) => r.lessons === k63)
  console.log(`${title}\n  课时 ` + rows.map((r) => `${r.lessons}`).join(" / ") + `  草稿 63=${k63} 54=${k54}  判定54=${hit54?.id ?? "?"}`)
  if (!hit54 || hit54.id === hit63?.id) { console.log("  ! 无法判定，跳过"); continue }
  if (!APPLY) continue
  await conn.query(
    "UPDATE courses SET textbook_version='shsj54', title=?, sub_category_key=sub_category_key WHERE id=?",
    [title.replace("【沪教版】", "【沪教版（五四制）】"), hit54.id],
  )
  changed++
}
console.log(APPLY ? `已改 ${changed}` : "dry-run")
await conn.end()
