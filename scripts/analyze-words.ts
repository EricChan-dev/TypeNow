#!/usr/bin/env tsx
/**
 * Batch-generate per-word phonetics + POS for all sentences where words IS NULL.
 * Run: pnpm analyze-words
 *
 * Idempotent: skips sentences that already have words.
 * Concurrency=10, ~same pace as split-sentences.
 */

import { config } from "dotenv"
import { join, dirname } from "path"
import { fileURLToPath } from "url"
import { drizzle } from "drizzle-orm/mysql2"
import mysql from "mysql2/promise"
import { isNull, eq, or, sql, like, and, inArray, desc } from "drizzle-orm"

const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)

config({ path: join(__dirname, "..", ".env.local") })

import { sentences, lessons, courses } from "../src/lib/db/schema"
import { llmCall } from "../src/lib/llm"

const pool = mysql.createPool(process.env.DATABASE_URL!)
const db = drizzle(pool, { schema: { sentences }, mode: "default" })

type Word = { english: string; chinese: string | null; phonetic: string | null; pos: string }

const SYSTEM_PROMPT = `你是英语语言学专家。请对英文句子逐词分析，返回 JSON 数组。

每项格式：{"english":"单词","chinese":"中文释义","phonetic":"/国际音标/","pos":"词性"}

词性只能用以下之一：
名词 / 动词 / 形容词 / 副词 / 代词 / 介词 / 并列连词 / 从属连词 / 感叹词 / 限定词 / 助动词 / 情态动词 / 专有名词 / 人名 / 数词 / 助词 / 不定式 / 冠词

标点符号固定格式：{"english":".","chinese":null,"phonetic":null,"pos":"标点"}

只输出 JSON 数组，不要任何解释或 markdown。`

function extractJsonArray(raw: string): string {
  const block = raw.match(/```(?:json)?\s*([\s\S]*?)```/)
  if (block) return block[1].trim()
  const start = raw.indexOf("[")
  const end = raw.lastIndexOf("]")
  if (start !== -1 && end > start) return raw.slice(start, end + 1)
  return raw
}

/** 上游 429 时退避重试：批量补数据时并发打满会触发限流，直接记失败等于白跑。 */
function isRateLimited(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err)
  return /\b429\b|rate limit|too many requests/i.test(msg)
}

async function analyzeWordsWithRetry(english: string, chinese: string, attempts = 3): Promise<Word[]> {
  for (let i = 0; i < attempts; i++) {
    try {
      return await analyzeWords(english, chinese)
    } catch (err) {
      if (!isRateLimited(err) || i === attempts - 1) throw err
      // 1.5s → 3s → 6s，给窗口一个自然恢复的机会
      await new Promise((r) => setTimeout(r, 1500 * 2 ** i))
    }
  }
  throw new Error("unreachable")
}

async function analyzeWords(english: string, chinese: string): Promise<Word[]> {
  const raw = await llmCall({
    systemPrompt: SYSTEM_PROMPT,
    userMessage: `句子：${english}\n中文：${chinese}`,
    temperature: 0.2,
  })
  return JSON.parse(extractJsonArray(raw)) as Word[]
}

async function runWithConcurrency<T>(
  items: T[],
  concurrency: number,
  fn: (item: T, index: number) => Promise<void>
): Promise<void> {
  let index = 0
  async function worker(): Promise<void> {
    while (index < items.length) {
      const i = index++
      await fn(items[i], i)
    }
  }
  await Promise.all(Array.from({ length: concurrency }, () => worker()))
}

async function main(): Promise<void> {
  // 并发可调：大批量补数据时上游会 429，脚本层面给一个旋钮（环境变量或第二个参数）。
  const CONCURRENCY = Math.max(1, Number(process.env.ANALYZE_WORDS_CONCURRENCY ?? process.argv[3] ?? 10))

  // 可选范围参数：argv[2] 是课程标题的 LIKE 子串（如「课本同步」）。
  // 不传 = 全库。全库待补约 12.6 万句（words IS NULL 9,075 + 空数组 117,567），
  // 直接跑是一整天的 LLM 调用 —— 所以补数据一律带范围跑。
  const scope = process.argv[2]?.trim() || null

  // --top=N：按 learner_count 取热度前 N 门已发布课程（与 analyze-structure /
  // analyze-chunks 同一口径），用于「Top 50 / Top 100」这类分级补齐。
  // 与 scope 互斥：给了 --top 就当没给标题子串，避免两个范围叠加出一个空集。
  const topArg = process.argv.find((a) => a.startsWith("--top="))
  const topN = topArg ? Number(topArg.split("=")[1]) : 0
  const titleScope = topN > 0 ? null : scope
  let topCourseIds: string[] | null = null
  if (topN > 0) {
    const rows = await db
      .select({ id: courses.id })
      .from(courses)
      .where(and(isNull(courses.deletedAt), eq(courses.isPublished, 1)))
      .orderBy(desc(courses.learnerCount), courses.id)
      .limit(topN)
    topCourseIds = rows.map((r) => r.id)
  }

  // 待补 = words IS NULL **或空数组**。空数组是课本同步批量导入留下的
  // （导入管线没跑逐词分析），原来的 isNull 条件永远跳过它们 —— 而复习屏
  // 正是拿这批句子在裸奔（用户反馈 m22433：练完没有词性/音标/释义）。
  const pendingWhere = or(
    isNull(sentences.words),
    sql`JSON_LENGTH(${sentences.words}) = 0`
  )
  const pendingQuery = db
    .select({ id: sentences.id, english: sentences.english, chinese: sentences.chinese })
    .from(sentences)
  // ⚠️ 三种范围（全库 / 标题子串 / --top=N）都必须 join lessons/courses：
  // 软删的句子（线上 4 万条）和软删的课/课时混进来就是白花模型调用；
  // 更要紧的是**下架课**（is_published = 0）——用户根本看不到，给它们补音标
  // 是纯烧钱的死数据。线上实测（2026-10-29）下架课占全库待补量的四成。
  // 所以不再走「全库就不 join」的快捷分支，省两次 join 换 41% 的浪费不值得。
  const pending = await pendingQuery
    .innerJoin(lessons, eq(sentences.lessonId, lessons.id))
    .innerJoin(courses, eq(lessons.courseId, courses.id))
    .where(
      and(
        pendingWhere,
        isNull(sentences.deletedAt),
        isNull(lessons.deletedAt),
        isNull(courses.deletedAt),
        eq(courses.isPublished, 1),
        titleScope ? like(courses.title, `%${titleScope}%`) : undefined,
        topCourseIds ? inArray(courses.id, topCourseIds) : undefined
      )
    )

  console.log(`\n📖 Analyze Words Script`)
  console.log(
    `   Scope: ${
      topN > 0
        ? `Top ${topN} 课（按 learner_count，共 ${topCourseIds?.length ?? 0} 门）`
        : titleScope
          ? `标题含「${titleScope}」`
          : "全库（仅已发布课程）"
    }`
  )
  console.log(`   Pending (no words): ${pending.length}`)
  console.log(`   Concurrency: ${CONCURRENCY}`)
  console.log(`   Estimated time: ~${Math.ceil(pending.length / CONCURRENCY * 8 / 60)} minutes\n`)

  if (pending.length === 0) {
    console.log("✅ All sentences already have words!")
    await pool.end()
    return
  }

  let done = 0
  let failed = 0
  const startTime = Date.now()

  await runWithConcurrency(pending, CONCURRENCY, async (s, i) => {
    try {
      const words = await analyzeWordsWithRetry(s.english ?? "", s.chinese ?? "")
      const wordsCount = words.filter((w) => w.pos !== "标点").length
      await db.update(sentences).set({ words, wordsCount }).where(eq(sentences.id, s.id))
      done++
      if (done % 50 === 0 || done <= 10) {
        const elapsed = Math.round((Date.now() - startTime) / 1000)
        const rate = done / elapsed
        const remaining = Math.round((pending.length - done) / rate)
        console.log(`  [${done}/${pending.length}] ✓ ~${Math.ceil(remaining / 60)}min left`)
      }
    } catch (err) {
      failed++
      if (failed <= 20) {
        console.error(`  FAIL [${i}] ${s.english?.slice(0, 50)}: ${err instanceof Error ? err.message : err}`)
      }
    }
  })

  const elapsed = Math.round((Date.now() - startTime) / 1000)
  console.log(`\n✅ Analyze complete!`)
  console.log(`   Done:    ${done}`)
  console.log(`   Failed:  ${failed}`)
  console.log(`   Elapsed: ${Math.floor(elapsed / 60)}m ${elapsed % 60}s`)

  await pool.end()
}

main().catch((err) => {
  console.error("Fatal error:", err)
  process.exit(1)
})
