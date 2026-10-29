/**
 * 给已有视频课的句子补音标（`sentences.words[].phonetic`）。
 *
 * 为什么需要这个脚本：
 *   「五个字幕开关」里的音标层是句乐部那套脚手架的组成部分，但早期导入的
 *   课只有 pos / chinese，`phonetic` 全是 null —— 开关点开是一片空白，比
 *   没有这个开关更糟。这里把音标补上，并且**先查词库、再问模型**：
 *   `word_dictionary_cache` 是权威数据（有就直接用），查不到的才让模型给。
 *
 * 用法：
 *   npx tsx scripts/backfill-word-phonetics.ts --lesson <lessonId>
 *   npx tsx scripts/backfill-word-phonetics.ts --all-video [--dry]
 */

import mysql from "mysql2/promise"
import { chat, loadEnv } from "./lib/media-pipeline"

interface WordRow {
  english: string
  chinese?: string | null
  phonetic?: string | null
  pos?: string
}

function parseArgs(argv: string[]) {
  const out: { lesson?: string; allVideo: boolean; dry: boolean } = {
    allVideo: false,
    dry: false,
  }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === "--lesson") out.lesson = argv[++i]
    else if (a === "--all-video") out.allVideo = true
    else if (a === "--dry") out.dry = true
  }
  return out
}

/** 词库里一个词可能存了多种音标写法，取第一个非空的。 */
async function loadDictionary(
  conn: mysql.Connection,
  words: string[],
): Promise<Map<string, string>> {
  const map = new Map<string, string>()
  const uniq = [...new Set(words.map((w) => w.toLowerCase()).filter(Boolean))]
  for (let i = 0; i < uniq.length; i += 500) {
    const chunk = uniq.slice(i, i + 500)
    const [rows] = await conn.query(
      "select word, phonetic, phonetic_uk from word_dictionary_cache where word in (?)",
      [chunk],
    )
    for (const r of rows as Array<{ word: string; phonetic: string | null; phonetic_uk: string | null }>) {
      const p = (r.phonetic_uk ?? r.phonetic ?? "").trim()
      if (p) map.set(r.word.toLowerCase(), p)
    }
  }
  return map
}

const PUNCT_ONLY = /^[^A-Za-z0-9'’\-]+$/

function parseJsonArray(raw: string): unknown[] {
  const text = raw.trim().replace(/^```(?:json)?/i, "").replace(/```$/, "").trim()
  const start = text.indexOf("[")
  const end = text.lastIndexOf("]")
  if (start === -1 || end === -1) return []
  try {
    const parsed = JSON.parse(text.slice(start, end + 1))
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

/** 让模型一次性补一批句子的音标：每句输出一个与词表等长的数组。 */
async function enrichBatch(
  env: ReturnType<typeof loadEnv>,
  batch: Array<{ english: string; words: WordRow[] }>,
): Promise<string[][]> {
  const prompt = [
    "为下面每句英文台词里的每个词给出英式音标（IPA，用斜杠包裹，例如 /ˈpɛpə/）。",
    "注意：音标数组的长度和顺序必须与该句给出的词表完全一致，虚词、标点也要占位（标点给空字符串）。",
    "拿不准就留空字符串，不要编。",
    "",
    "只输出 JSON 数组，长度与句子数一致，不要解释、不要代码块：",
    '[[ "/.../" , "/..." ], [ "/.../" ]]',
    "",
    "句子与词表：",
    ...batch.map(
      (b, i) => `${i + 1}. ${b.english}\n   词表: ${b.words.map((w) => w.english).join(" | ")}`,
    ),
  ].join("\n")

  const arr = parseJsonArray(await chat(env, prompt, "qwen-plus"))
  if (arr.length !== batch.length) {
    throw new Error(`音标批返回 ${arr.length} 条，期望 ${batch.length}`)
  }
  return arr.map((item) =>
    Array.isArray(item) ? item.map((x) => String(x ?? "").trim()) : [],
  )
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  if (!args.lesson && !args.allVideo) {
    console.error("用法：--lesson <lessonId> | --all-video [--dry]")
    process.exit(1)
  }

  const env = loadEnv()
  const conn = await mysql.createConnection(process.env.DATABASE_URL!)

  const [lessonRows] = await conn.query(
    args.lesson
      ? "select id, title from lessons where id = ?"
      : "select l.id, l.title from lessons l join courses c on c.id = l.course_id where c.content_type = 'video'",
    args.lesson ? [args.lesson] : [],
  )
  const lessons = lessonRows as Array<{ id: string; title: string }>
  if (lessons.length === 0) {
    console.error("没找到视频课")
    process.exit(1)
  }

  for (const lesson of lessons) {
    const [rows] = await conn.query(
      "select id, english, words from sentences where lesson_id = ? order by sort_order",
      [lesson.id],
    )
    const sentences = (rows as Array<{ id: string; english: string; words: string | null }>).map(
      (r) => ({
        id: r.id,
        english: r.english,
        words: (typeof r.words === "string" ? JSON.parse(r.words) : (r.words ?? [])) as WordRow[],
      }),
    )
    if (sentences.length === 0) continue

    const allWords = sentences.flatMap((s) => s.words.map((w) => w.english)).filter((w) => !PUNCT_ONLY.test(w))
    const dict = await loadDictionary(conn, allWords)

    let filled = 0
    let missing = 0
    for (let i = 0; i < sentences.length; i += 12) {
      const batch = sentences.slice(i, i + 12)
      const need = batch.filter((s) =>
        s.words.some((w) => !w.phonetic && !PUNCT_ONLY.test(w.english)),
      )
      let llm: string[][] = []
      if (need.length > 0) {
        try {
          llm = await enrichBatch(env, need.map((s) => ({ english: s.english, words: s.words })))
        } catch (e) {
          console.warn(`  批次 ${i / 12 + 1} 模型失败，跳过：${(e as Error).message}`)
        }
      }

      for (const s of batch) {
        const llmIdx = need.indexOf(s)
        const phonetics = llmIdx >= 0 ? (llm[llmIdx] ?? []) : []
        const next = s.words.map((w, wi) => {
          const fromDict = dict.get(w.english.toLowerCase()) ?? ""
          const fromLlm = phonetics[wi] ?? ""
          const value = fromDict || fromLlm || w.phonetic || null
          if (value) filled += 1
          else missing += 1
          return { ...w, phonetic: value }
        })

        if (!args.dry) {
          await conn.query("update sentences set words = ? where id = ?", [
            JSON.stringify(next),
            s.id,
          ])
        }
      }
      process.stdout.write(`  ${lesson.title}: ${Math.min(i + 12, sentences.length)}/${sentences.length}\r`)
    }
    console.log(`\n✔ ${lesson.title}：${sentences.length} 句，有音标的词 ${filled}，仍缺 ${missing}`)
  }

  await conn.end()
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
