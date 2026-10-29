/**
 * 课程质量体检 —— 找「低质量课程」。
 *
 * 三类问题分开算，因为成因和修法完全不同：
 *
 *   A. 不可练：已发布但没有课时 / 课时是空的 / 句子没有中文 / 句子不含英文字母。
 *      这类课点进去是空壳，用户第一眼就流失。
 *   B. 形同听力：句子普遍过长（>60 字符占比高），打字练习根本打不完，
 *      但标题仍按「课」卖。这是「导了别人的音频稿」最典型的产物。
 *   C. 标题差：纯数字、占位词、过短、全大写缩写、带「副本/测试」。
 *
 * 只读。用法：npx tsx scripts/course-quality-audit.ts
 */
import { config } from "dotenv"
import mysql from "mysql2/promise"
import fs from "node:fs"

config({ path: ".env.local" })

const PLACEHOLDER = /^(学普通话|测试|测试用|test|temp|tmp|未命名|新建|副本|无标题|aaa+|111+|123|abc|asdf)$/i
const CAPS_ABBR = /^[A-Z]{2,8}$/

type Quality = {
  id: string
  title: string
  cat: string | null
  sub: string | null
  pub: number
  learners: number
  uses: number
  lessons: number
  sentences: number
  emptyLessons: number
  avgLen: number
  maxLen: number
  longShare: number
  noZh: number
  noLetters: number
  createdAt: string
}

async function main() {
  const pool = mysql.createPool(process.env.DATABASE_URL!)

  const [courses] = await pool.query<mysql.RowDataPacket[]>(
    `SELECT id, title, category_key AS cat, sub_category_key AS sub,
            is_published AS pub, learner_count AS learners, usage_count AS uses,
            DATE_FORMAT(created_at, '%Y-%m-%d') AS createdAt
       FROM courses WHERE deleted_at IS NULL`
  )

  console.log(`课程 ${courses.length} 门，统计每条课的句量与句长…`)
  const t0 = Date.now()
  const [stats] = await pool.query<mysql.RowDataPacket[]>(
    `SELECT l.course_id AS cid,
            COUNT(DISTINCT l.id) AS lessons,
            COUNT(s.id) AS sentences,
            SUM(CASE WHEN s.id IS NULL THEN 1 ELSE 0 END) AS emptyLessons,
            AVG(CHAR_LENGTH(s.english)) AS avgLen,
            MAX(CHAR_LENGTH(s.english)) AS maxLen,
            SUM(CASE WHEN CHAR_LENGTH(s.english) > 60 THEN 1 ELSE 0 END) AS tooLong,
            SUM(CASE WHEN s.chinese IS NULL OR TRIM(s.chinese) = '' THEN 1 ELSE 0 END) AS noZh,
            SUM(CASE WHEN s.english NOT REGEXP '[A-Za-z]' THEN 1 ELSE 0 END) AS noLetters
       FROM lessons l LEFT JOIN sentences s ON s.lesson_id = l.id
      WHERE l.deleted_at IS NULL
      GROUP BY l.course_id`
  )
  console.log(`用时 ${((Date.now() - t0) / 1000).toFixed(1)}s`)

  const byCourse = new Map<string, any>()
  for (const r of stats) byCourse.set(String(r.cid), r)

  const rows: Quality[] = courses.map((c: any) => {
    const s = byCourse.get(String(c.id))
    const n = s ? Number(s.sentences) || 0 : 0
    return {
      id: String(c.id),
      title: String(c.title),
      cat: c.cat ?? null,
      sub: c.sub ?? null,
      pub: Number(c.pub) || 0,
      learners: Number(c.learners) || 0,
      uses: Number(c.uses) || 0,
      lessons: s ? Number(s.lessons) || 0 : 0,
      sentences: n,
      emptyLessons: s ? Number(s.emptyLessons) || 0 : 0,
      avgLen: s ? Number(s.avgLen) || 0 : 0,
      maxLen: s ? Number(s.maxLen) || 0 : 0,
      longShare: n ? (Number(s.tooLong) || 0) / n : 0,
      noZh: s ? Number(s.noZh) || 0 : 0,
      noLetters: s ? Number(s.noLetters) || 0 : 0,
      createdAt: String(c.createdAt ?? ""),
    }
  })

  const pub = rows.filter((r) => r.pub === 1)
  console.log(`\n其中已发布 ${pub.length} 门\n`)

  // ── A. 不可练 ────────────────────────────────────────────────
  const noLessons = pub.filter((r) => r.lessons === 0)
  const noSentences = pub.filter((r) => r.lessons > 0 && r.sentences === 0)
  const allEmptyLessons = pub.filter((r) => r.lessons > 0 && r.sentences > 0 && r.emptyLessons === r.lessons)
  const noZhHeavy = pub.filter((r) => r.sentences > 0 && r.noZh / r.sentences > 0.3)
  const noLetters = pub.filter((r) => r.noLetters > 0)

  const section = (name: string, list: Quality[], note: string) => {
    console.log(`\n───── ${name}：${list.length} 门 ${note}`)
    for (const r of list.slice(0, 30)) {
      console.log(
        `  ${r.title}  [课时${r.lessons} · 句${r.sentences} · 学员${r.learners} · ${r.cat}/${r.sub}]  ${r.id}`
      )
    }
    if (list.length > 30) console.log(`  …另 ${list.length - 30} 门`)
  }

  section("A1 已发布但一个课时都没有", noLessons, "（点进去是空课）")
  section("A2 有课时但一句都没有", noSentences, "（练习无从开始）")
  section("A3 所有课时都是空的", allEmptyLessons, "")
  section("A4 超过三成句子没有中文", noZhHeavy, "（默写/连词成句的对照答案缺失）")
  section("A5 存在不含英文字母的句子", noLetters, "（导数据残留）")

  // ── B. 形同听力 ──────────────────────────────────────────────
  const listening = pub
    .filter((r) => r.sentences >= 30 && r.longShare >= 0.6 && r.avgLen > 50)
    .sort((a, b) => b.longShare - a.longShare)
  console.log(`\n───── B 句子普遍过长（>60 字符占比 ≥60% 且均长 >50）：${listening.length} 门`)
  console.log("     这些课打字练习一遍要几分钟，实际形态是听力稿")
  for (const r of listening.slice(0, 30)) {
    console.log(
      `  ${r.title}  [句${r.sentences} · 均长${r.avgLen.toFixed(0)} · 最长${r.maxLen} · 过长占${(r.longShare * 100).toFixed(0)}% · 学员${r.learners}]  ${r.id}`
    )
  }
  if (listening.length > 30) console.log(`  …另 ${listening.length - 30} 门`)

  // ── C. 标题差 ────────────────────────────────────────────────
  const badTitle = (t: string): string | null => {
    const s = t.trim()
    if (/^\d+$/.test(s)) return "纯数字"
    if (PLACEHOLDER.test(s)) return "占位词"
    if (s.length <= 2) return "标题过短"
    if (CAPS_ABBR.test(s)) return "纯字母缩写"
    if (/(副本|测试|test|temp|未命名)/i.test(s)) return "疑似测试课"
    if (/\(\d+\)$/.test(s)) return "重名副本"
    if (/[\u4e00-\u9fa5]*[a-zA-Z]{1,2}[\u4e00-\u9fa5]*$/.test(s) && /^[a-z0-9\s]+$/i.test(s)) return "无中文说明"
    return null
  }
  const titles = pub
    .map((r) => ({ r, why: badTitle(r.title) }))
    .filter((x) => x.why) as Array<{ r: Quality; why: string }>
  const byWhy = new Map<string, number>()
  for (const t of titles) byWhy.set(t.why, (byWhy.get(t.why) ?? 0) + 1)
  console.log(`\n───── C 标题有问题：${titles.length} 门`)
  console.log("  " + [...byWhy.entries()].map(([k, v]) => `${k} ${v}`).join(" / "))
  for (const t of titles.slice(0, 40)) {
    console.log(`  [${t.why}] 「${t.r.title}」 [句${t.r.sentences} · 学员${t.r.learners}]  ${t.r.id}`)
  }

  // ── 导出 ────────────────────────────────────────────────────
  const csv = [
    "标题,问题,句数,课时数,空课时数,均句长,过长占比,无中文句,学员数,使用数,分类,子分类,课程ID",
    ...rows
      .map((r) => {
        const problems: string[] = []
        if (r.pub === 0) problems.push("未发布")
        if (r.pub === 1 && r.lessons === 0) problems.push("无课时")
        if (r.pub === 1 && r.lessons > 0 && r.sentences === 0) problems.push("无句子")
        if (r.sentences > 0 && r.noZh / r.sentences > 0.3) problems.push("缺中文")
        if (r.noLetters > 0) problems.push("非英文句")
        if (r.sentences >= 30 && r.longShare >= 0.6 && r.avgLen > 50) problems.push("形同听力")
        const why = badTitle(r.title)
        if (why) problems.push(`标题:${why}`)
        if (!problems.length) return null
        return [
          `"${r.title.replace(/"/g, '""')}"`,
          `"${problems.join(";")}"`,
          r.sentences,
          r.lessons,
          r.emptyLessons,
          r.avgLen.toFixed(1),
          (r.longShare * 100).toFixed(1) + "%",
          r.noZh,
          r.learners,
          r.uses,
          r.cat ?? "",
          r.sub ?? "",
          r.id,
        ].join(",")
      })
      .filter(Boolean),
  ].join("\n")
  fs.writeFileSync("/tmp/course-quality.csv", csv, "utf8")
  console.log(`\n清单已写入 /tmp/course-quality.csv`)

  await pool.end()
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
