#!/usr/bin/env tsx
/**
 * 给**视频课**的句子补齐逐词数据（词性 / 音标 / 释义）。
 *
 * 用法：
 *   npx tsx scripts/backfill-video-words.ts                 # 全量，只出计划（dry-run）
 *   npx tsx scripts/backfill-video-words.ts --lesson <id>   # 只处理一集（dry-run）
 *   npx tsx scripts/backfill-video-words.ts --apply         # 按计划写库（先备份）
 *   npx tsx scripts/backfill-video-words.ts --apply --limit 20
 *
 * ── 为什么需要它 ────────────────────────────────────────────────────────────
 *
 * 2026-11 用户反馈「视频跟练里的句子没有词性等数据」。根因是这批课时的
 * `sentences.words` 是空的（NULL 或 `[]`）：句乐部那套数据里 `wordDetails`
 * 只在部分课时落进了 `words`，其余课时只导入了正文与时间轴。
 *
 * 表现：观看模式的完成态带只剩英文 + 颜色下划线，音标 / 词性 / 中文释义三格
 * 全空；点词查义也只能落到词典的通用义项（拿不到「本句中的意思」）。
 *
 * ── 为什么另起一个脚本，不直接用 analyze-words.ts ──────────────────────────
 *
 * `scripts/analyze-words.ts` 已经能补「words 为空」的句子，但它的范围参数是
 * **课程标题 LIKE**、且没有 dry-run / 备份：
 *   · 视频课的标题是「小猪佩奇（Peppa Pig）第一季」这种，按标题圈范围会把整季
 *     52 集一起扫进来（1200+ 句），无法只验一集；
 *   · 它直接 `UPDATE`，写库前没有任何留痕，事后无法回答「这句原来是什么样」。
 * 这个脚本按 `courses.content_type='video'` 圈范围、支持 `--lesson`、
 * 默认 dry-run、`--apply` 前把原值写进 `db-backup/`。
 *
 * ── 口径 ────────────────────────────────────────────────────────────────────
 *
 * 1. **只填空洞**：`words` 已有内容的句子一律不碰（哪怕模型能给出更漂亮的音标）。
 * 2. **对不上就不写**：模型返回的词序列必须和 `english` 的分词一一对应
 *    （数量相同、逐词归一化后相等）。视频课的正文里有 `It's` / `don't` / `Mr.`
 *    这类写法，模型偶尔会拆成两个词或吞掉标点 —— 那种结果写进去会让练习页
 *    的输入格与句子错位，宁可跳过并记进报告。
 * 3. **标点必须带 `pos: "标点"`**：练习页靠这个哨兵值决定不生成输入格
 *    （见 lib/word-align 的 PUNCT_SENTINEL）。
 */

import { config } from "dotenv"
import { join, dirname } from "path"
import { fileURLToPath } from "url"
import fs from "node:fs"
import mysql from "mysql2/promise"
import { llmCall } from "../src/lib/llm"
import { tokenizeEnglish } from "../src/lib/typing-compare"

const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)

config({ path: join(__dirname, "..", ".env.local") })

const argv = process.argv.slice(2)
const has = (f: string) => argv.includes(f)
const val = (f: string): string | undefined => {
  const i = argv.indexOf(f)
  return i > -1 ? argv[i + 1] : undefined
}

const APPLY = has("--apply")
const LESSON = val("--lesson")
const LIMIT = Number(val("--limit") ?? 0) || 0
const CONCURRENCY = Math.max(1, Number(val("--concurrency") ?? process.env.BACKFILL_WORDS_CONCURRENCY ?? 6))
const ROOT = join(__dirname, "..")
const BACKUP_DIR = join(ROOT, "db-backup")

interface WordToken {
  english: string
  chinese: string | null
  phonetic: string | null
  pos: string
}

/**
 * 与 `scripts/analyze-words.ts` 的 SYSTEM_PROMPT 同源（那边是全库补数据的入口，
 * 改口径要两处一起改）。词性取值表取自生产库里 `words[].pos` 的实际分布：
 * 中文全称（名词/动词…）与词典缩写（n./v./adj.）展示层都认得
 * （见 lib/annotated-sentence 的 POS_ALIAS_MAP），这里统一用中文全称。
 */
const SYSTEM_PROMPT = `你是英语语言学专家。请对英文句子逐词分析，返回 JSON 数组。

每项格式：{"english":"单词","chinese":"中文释义","phonetic":"/国际音标/","pos":"词性"}

词性只能用以下之一：
名词 / 动词 / 形容词 / 副词 / 代词 / 介词 / 并列连词 / 从属连词 / 感叹词 / 限定词 / 助动词 / 情态动词 / 专有名词 / 人名 / 数词 / 助词 / 不定式 / 冠词

标点符号固定格式：{"english":".","chinese":null,"phonetic":null,"pos":"标点"}

两条硬性要求：
1. 缩写算**一个词**，不要拆开：it's / don't / I'm / we've / you're 都是一项。
2. 标点**单独成项**（","、"."、"?"、"!"），紧跟在它前一个词后面，不要省略。
   **连缩写词尾的点也要单独成项**：Mr. 要输出 "Mr" 和 "." 两项，
   Mrs. / Dr. 同理（我们的分词把标点当独立一格，合成一项就对不上）。
   每个词/标点一项，顺序与原文完全一致。

只输出 JSON 数组，不要任何解释或 markdown。`

function extractJsonArray(raw: string): string {
  const block = raw.match(/```(?:json)?\s*([\s\S]*?)```/)
  if (block) return block[1].trim()
  const start = raw.indexOf("[")
  const end = raw.lastIndexOf("]")
  if (start !== -1 && end > start) return raw.slice(start, end + 1)
  return raw
}

/**
 * 期望的词序列 = 练习页判题用的那把刀（`tokenizeEnglish`）。
 * 不能用 `english.split(/\s+/)`：那样 `it's` 是一个词，而模型可能拆成
 * `it` + `'s`；反过来 `time , a` 里空格分隔的标点又会和正文的切分对不上。
 * 校验必须和落库后被 `alignWordsWithEnglish` 重新切分的口径一致。
 */
function tokensOf(english: string): string[] {
  return tokenizeEnglish(english)
}

/** 归一化：小写 + 去掉首尾标点，用来比对模型返回值与原文是否一一对应。 */
function norm(text: string): string {
  return text
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/^[^a-z0-9']+|[^a-z0-9']+$/g, "")
}

function isRateLimited(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err)
  return /\b429\b|rate limit|too many requests/i.test(msg)
}

async function askWords(english: string, chinese: string, attempts = 3): Promise<WordToken[]> {
  for (let i = 0; i < attempts; i++) {
    try {
      const raw = await llmCall({
        systemPrompt: SYSTEM_PROMPT,
        userMessage: `句子：${english}\n中文：${chinese}`,
        temperature: 0.2,
        feature: "backfill_video_words",
      })
      return JSON.parse(extractJsonArray(raw)) as WordToken[]
    } catch (err) {
      if (!isRateLimited(err) || i === attempts - 1) throw err
      await new Promise((r) => setTimeout(r, 1500 * 2 ** i))
    }
  }
  throw new Error("unreachable")
}

/**
 * 校验模型输出能否安全落库。
 * 返回 null 表示通过，否则返回一句人话原因（写进报告）。
 */
function validate(english: string, words: WordToken[]): string | null {
  const want = tokensOf(english)
  if (words.length !== want.length) {
    return `词数不一致：原文 ${want.length} / 模型 ${words.length}`
  }
  for (let i = 0; i < want.length; i++) {
    const a = norm(want[i])
    const b = norm(words[i].english ?? "")
    if (a !== b) return `第 ${i + 1} 个词对不上：${want[i]} ≠ ${words[i].english}`
  }
  for (const w of words) {
    if (typeof w.english !== "string" || !w.english) return "存在空词条"
    if (norm(w.english) === "" && w.pos !== "标点") {
      return `符号未标成「标点」：${w.english}`
    }
  }
  return null
}

async function main() {
  const dbUrl = (() => {
    const text = fs.readFileSync(join(ROOT, ".env.local"), "utf8")
    const m = text.match(/^DATABASE_URL=(.*)$/m)
    if (!m) throw new Error(".env.local 里没有 DATABASE_URL")
    return m[1].trim().replace(/^["']|["']$/g, "")
  })()

  const conn = await mysql.createConnection(dbUrl)
  try {
    const params: unknown[] = []
    let where = `
      c.content_type = 'video'
      AND c.deleted_at IS NULL AND l.deleted_at IS NULL AND s.deleted_at IS NULL
      AND (s.words IS NULL OR JSON_LENGTH(coalesce(s.words,'[]')) = 0)`
    if (LESSON) {
      where += ` AND s.lesson_id = ?`
      params.push(LESSON)
    }
    const [rows] = await conn.query(
      `SELECT s.id, s.english, s.chinese, s.words_count, l.title AS lesson_title, c.title AS course_title
       FROM sentences s
       JOIN lessons l ON l.id = s.lesson_id
       JOIN courses c ON c.id = l.course_id
       WHERE ${where}
       ORDER BY c.title, l.sort_order, s.sort_order
       ${LIMIT > 0 ? `LIMIT ${LIMIT}` : ""}`,
      params,
    )
    const pending = rows as Array<{
      id: string
      english: string | null
      chinese: string | null
      words_count: number | null
      lesson_title: string
      course_title: string
    }>

    console.log(`\n📖 视频课逐词数据回填`)
    console.log(`   范围: ${LESSON ? `lesson ${LESSON}` : "全部视频课"}`)
    console.log(`   待补: ${pending.length} 句`)
    console.log(`   模式: ${APPLY ? "APPLY（写库）" : "dry-run（只跑模型、不写库）"}`)
    console.log(`   并发: ${CONCURRENCY}\n`)

    if (pending.length === 0) {
      console.log("✅ 没有需要补的句子")
      return
    }

    const plan: Array<{ id: string; english: string; words: WordToken[]; wordsCount: number }> = []
    const skipped: Array<{ id: string; english: string; reason: string }> = []

    let cursor = 0
    let done = 0
    async function worker() {
      while (cursor < pending.length) {
        const row = pending[cursor++]
        const english = row.english ?? ""
        try {
          const words = await askWords(english, row.chinese ?? "")
          const reason = validate(english, words)
          if (reason) {
            skipped.push({ id: row.id, english, reason })
          } else {
            const wordsCount = words.filter((w) => w.pos !== "标点").length
            plan.push({ id: row.id, english, words, wordsCount })
          }
        } catch (err) {
          skipped.push({ id: row.id, english, reason: err instanceof Error ? err.message : String(err) })
        }
        done++
        if (done % 25 === 0 || done === pending.length) {
          console.log(`  [${done}/${pending.length}] 通过 ${plan.length} / 跳过 ${skipped.length}`)
        }
      }
    }
    await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()))

    fs.mkdirSync(BACKUP_DIR, { recursive: true })
    const stamp = new Date().toISOString().replace(/[:.]/g, "-")
    const planPath = join(BACKUP_DIR, `video-words-${stamp}.json`)
    fs.writeFileSync(planPath, JSON.stringify({ lesson: LESSON ?? null, plan, skipped }, null, 2))
    console.log(`\n📝 计划已写出：${planPath}`)

    if (!APPLY) {
      console.log(`\n（dry-run）通过 ${plan.length} 句、跳过 ${skipped.length} 句。加 --apply 写库。`)
      if (skipped.length) {
        console.log("跳过示例：")
        for (const s of skipped.slice(0, 10)) console.log(`  · ${s.english.slice(0, 48)} → ${s.reason}`)
      }
      return
    }

    // 写库前把原值也存一份（都是空值，留痕是为了「这 43 句原本是空的」可核对）
    const ids = plan.map((p) => p.id)
    const [before] = await conn.query(
      `SELECT id, words, words_count FROM sentences WHERE id IN (${ids.map(() => "?").join(",")})`,
      ids,
    )
    fs.writeFileSync(
      join(BACKUP_DIR, `video-words-before-${stamp}.json`),
      JSON.stringify(before, null, 2),
    )

    let written = 0
    for (const item of plan) {
      await conn.query(`UPDATE sentences SET words = ?, words_count = ? WHERE id = ?`, [
        JSON.stringify(item.words),
        item.wordsCount,
        item.id,
      ])
      written++
      if (written % 100 === 0) console.log(`  已写 ${written}/${plan.length}`)
    }
    console.log(`\n✅ 写库完成：${written} 句（跳过 ${skipped.length}）`)
  } finally {
    await conn.end()
  }
}

main().catch((err) => {
  console.error("Fatal error:", err)
  process.exit(1)
})
