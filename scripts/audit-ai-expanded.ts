#!/usr/bin/env tsx
/**
 * 抽检 AI 补充句（tags 含 ai-expanded）与所在课时原有内容的词汇重合度。
 *
 * Run: npx tsx scripts/audit-ai-expanded.ts [--since=2026-10-18] [--course=课程标题LIKE]
 *
 * 这不是「事实校验」，只是发现「离题/没复用本课词汇」的弱信号：
 *   · 重合度 = 生成句实词中，在本课时原有句子里出现过的比例；
 *   · 0 重合不一定是错句（可能是合理的新练习句），但值得人工看一眼；
 *   · 教材同步课若要强一致，应该把官方单元词表作为硬约束再生成，见文末说明。
 */

import { config } from "dotenv"
import { join, dirname } from "path"
import { fileURLToPath } from "url"
import mysql from "mysql2/promise"

const __dirname = dirname(fileURLToPath(import.meta.url))
config({ path: join(__dirname, "..", ".env.local") })

const args = process.argv.slice(2)
const since = args.find((a) => a.startsWith("--since="))?.split("=")[1] ?? "1970-01-01"
const courseLike = args.find((a) => a.startsWith("--course="))?.split("=")[1] ?? null

/** 只保留实词，避免 the/is/and 这类虚词把重合度虚抬上去。 */
const STOP = new Set(
  "a an the and or but if because so to of in on at by for with from as is are was were be been being am do does did have has had i you he she it we they my your his her its our their this that these those there here what who when where why how not no yes can could will would shall should may might must".split(
    " ",
  ),
)
const contentWords = (s: string): string[] =>
  s
    .toLowerCase()
    .replace(/[^a-z' ]+/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 1 && !STOP.has(w))

interface Row {
  id: string
  lessonId: string
  english: string
  courseTitle?: string
  lessonTitle?: string
}

async function main(): Promise<void> {
  const url = new URL(process.env.DATABASE_URL!)
  const conn = await mysql.createConnection({
    host: url.hostname,
    port: Number(url.port || 3306),
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: url.pathname.replace(/^\//, ""),
  })

  const ai = (
    await conn.query(
      `SELECT s.id, s.lesson_id AS lessonId, s.english, c.title AS courseTitle, l.title AS lessonTitle
       FROM sentences s
       JOIN lessons l ON l.id = s.lesson_id
       JOIN courses c ON c.id = l.course_id
       WHERE s.deleted_at IS NULL AND l.deleted_at IS NULL
         AND json_contains(s.tags, '"ai-expanded"')
         AND s.created_at >= ?
         ${courseLike ? "AND c.title LIKE ?" : ""}`,
      courseLike ? [since, `%${courseLike}%`] : [since],
    )
  )[0] as Row[]

  if (ai.length === 0) {
    console.log("没有匹配的 ai-expanded 句子。")
    await conn.end()
    return
  }

  const lessonIds = [...new Set(ai.map((r) => r.lessonId))]
  const base = (
    await conn.query(
      `SELECT lesson_id AS lessonId, english FROM sentences
       WHERE deleted_at IS NULL AND coalesce(json_contains(tags, '"ai-expanded"'), 0) = 0
         AND lesson_id IN (${lessonIds.map(() => "?").join(",")})`,
      lessonIds,
    )
  )[0] as Array<{ lessonId: string; english: string }>

  const vocab = new Map<string, Set<string>>()
  for (const b of base) {
    let set = vocab.get(b.lessonId)
    if (!set) vocab.set(b.lessonId, (set = new Set()))
    for (const w of contentWords(b.english)) set.add(w)
  }

  const buckets = { zero: 0, under20: 0, under50: 0, under80: 0, high: 0 }
  let sum = 0
  const suspicious: Row[] = []
  for (const r of ai) {
    const v = vocab.get(r.lessonId) ?? new Set<string>()
    const ws = [...new Set(contentWords(r.english))]
    const hit = ws.filter((w) => v.has(w)).length
    const ratio = ws.length ? hit / ws.length : 0
    sum += ratio
    if (hit === 0) buckets.zero++
    if (ratio < 0.2) buckets.under20++
    else if (ratio < 0.5) buckets.under50++
    else if (ratio < 0.8) buckets.under80++
    else buckets.high++
    if (ratio < 0.2 && suspicious.length < 10) suspicious.push(r)
  }

  const aiSentences = await conn.query(
    `SELECT COUNT(*) AS n FROM sentences WHERE deleted_at IS NULL AND json_contains(tags, '"ai-expanded"') AND created_at >= ?`,
    [since],
  )
  console.log(`\n🔎 AI 补充句词汇重合度  范围：created_at >= ${since}${courseLike ? ` / 课程 ~ ${courseLike}` : ""}`)
  console.log(
    `   抽检 ${ai.length} 句（库内该时间后 ai-expanded 共 ${(aiSentences[0] as Array<{ n: number }>)[0].n} 句），涉及 ${lessonIds.length} 个课时`,
  )
  console.log(`   平均实词重合度 ${(sum / ai.length).toFixed(2)}`)
  console.log("   分布：", buckets)
  if (suspicious.length) {
    console.log("\n   重合度 <20% 的样例（建议人工看一眼）：")
    for (const r of suspicious) {
      console.log(`   · ${r.courseTitle} / ${r.lessonTitle}`)
      console.log(`     ${r.english}`)
    }
  }
  console.log(
    "\n   说明：这是弱信号，不是事实校验。要保证教材一致，需把官方单元词表作为硬约束（生成时必须命中目标词），\n" +
      "   或对教材同步课只使用授权原文/官方词表重建，AI 仅做练习句扩写并在后台逐句审核。\n",
  )
  await conn.end()
}

main().catch((err) => {
  console.error("Fatal:", err)
  process.exit(1)
})
