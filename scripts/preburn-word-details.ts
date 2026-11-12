#!/usr/bin/env tsx
/**
 * 单词详解批量预热（A 档：13 段全量）
 *
 * 背景：查词页的「详解」是 AI 逐词生成的（发音讲解 / 词性释义 / 分级例句 /
 * 搭配 / 短语 / 同反义词辨析 / 词族 / 易混词 / 学习提示 / 快速复习）。默认
 * **按需**生成（`?details=1`），用户在查词页点「展开详解」才花一次钱。
 * 这个脚本把高价值词提前烧好，让首访直接命中缓存。
 *
 * 词从哪来（`--source`）：
 *   · `lookups` —— `word_dictionary_cache` 里已经被查过的词（真实需求，优先级最高）
 *   · `wordbook` —— 用户生词本里的词（`wordbook_items`，去重后）
 *   · `common` —— ECDICT 词频前 N 个常用词（`--count`，默认 2000），用于把
 *     「用户还没查过、但迟早会查」的高频词提前备好
 *   · `both`（默认）—— lookups + wordbook 的并集，lookups 在前
 *
 * 用法：
 *   npx tsx scripts/preburn-word-details.ts                      # 干跑：只统计要烧多少、估成本
 *   npx tsx scripts/preburn-word-details.ts --apply --limit=5    # 冒烟
 *   npx tsx scripts/preburn-word-details.ts --apply              # 全量
 *   npx tsx scripts/preburn-word-details.ts --apply --force      # 连已是最新的也重生成（改 prompt 后用）
 *   env：WORD_DETAIL_CONCURRENCY=3（默认 3，别开太大：单次生成 ~2k in / ~1k out）
 *
 * ⚠️ 幂等 + 可中断：已是最新（prompt 版本 + 事实指纹都对得上）的词直接跳过，
 * 随时 Ctrl-C，重跑即续传。
 *
 * ⚠️ 为什么用动态 import：`src/lib/db` 在**模块初始化时**读 `DATABASE_URL`
 * （没有就导出 null），而 ESM 的 import 会在 `config()` 之前执行 —— 静态 import
 * 会导致脚本永远拿不到库。所以先 dotenv，再 `await import()`。
 */
import { config } from "dotenv"
import { readFileSync } from "fs"
import { join, dirname } from "path"
import { fileURLToPath } from "url"
import mysql from "mysql2/promise"

const __dirname = dirname(fileURLToPath(import.meta.url))
config({ path: join(__dirname, "..", ".env.local") })

const APPLY = process.argv.includes("--apply")
const FORCE = process.argv.includes("--force")

function argValue(name: string): string | null {
  const eq = process.argv.find((a) => a.startsWith(`--${name}=`))
  if (eq) return eq.slice(name.length + 3)
  const i = process.argv.indexOf(`--${name}`)
  return i !== -1 ? (process.argv[i + 1] ?? null) : null
}

const LIMIT = (() => {
  const raw = argValue("limit")
  if (raw === null) return Infinity
  const n = Number(raw)
  if (!Number.isFinite(n) || n < 1) throw new Error(`--limit 非法：${raw}（示例 --limit=5 或 --limit 5）`)
  return Math.trunc(n)
})()

const SOURCE = argValue("source") ?? "both"
if (!["lookups", "wordbook", "common", "both"].includes(SOURCE)) {
  throw new Error(`--source 只能是 lookups / wordbook / common / both，收到：${SOURCE}`)
}

/** `--source=common` 取多少个词（按 ECDICT 词频从高到低） */
const COMMON_COUNT = (() => {
  const raw = argValue("count")
  if (raw === null) return 2000
  const n = Number(raw)
  if (!Number.isFinite(n) || n < 1) throw new Error(`--count 非法：${raw}`)
  return Math.trunc(n)
})()

const CONCURRENCY = Math.max(
  1,
  Math.trunc(Number(process.env.WORD_DETAIL_CONCURRENCY ?? 3) || 3)
)

/** 单次生成的量级：~2k token in + ~1k out，DeepSeek flash 约 0.01 元/词 */
const COST_PER_WORD = 0.01

interface Candidate {
  word: string
  facts: {
    word: string
    phonetic: string | null
    phoneticUk: string | null
    translations: string[]
    pos: { pos: string; meaning: string }[]
    examples: { en: string; zh: string }[]
    forms: string[]
  }
}

function asStrings(v: unknown): string[] {
  if (Array.isArray(v)) return v.filter((x): x is string => typeof x === "string")
  if (typeof v === "string") {
    try {
      const parsed = JSON.parse(v)
      return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : []
    } catch {
      return []
    }
  }
  return []
}

function asObjects(v: unknown): Record<string, unknown>[] {
  const parse = (input: unknown): unknown[] => {
    if (Array.isArray(input)) return input
    if (typeof input === "string") {
      try {
        const parsed = JSON.parse(input)
        return Array.isArray(parsed) ? parsed : []
      } catch {
        return []
      }
    }
    return []
  }
  return parse(v).filter((x): x is Record<string, unknown> => !!x && typeof x === "object")
}

async function main() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL not configured (.env.local)")
  const pool = mysql.createPool(process.env.DATABASE_URL)

  // 词源：按优先级拼，同一个词只保留第一次出现（lookups 在前 = 优先）
  const words: string[] = []
  const seen = new Set<string>()

  if (SOURCE === "lookups" || SOURCE === "both") {
    const [rows] = await pool.query<mysql.RowDataPacket[]>(
      `SELECT word FROM word_dictionary_cache ORDER BY created_at DESC`
    )
    for (const r of rows) {
      const w = String(r.word ?? "").trim().toLowerCase()
      if (w && !seen.has(w)) {
        seen.add(w)
        words.push(w)
      }
    }
    console.log(`词源 lookups：${words.length} 个`)
  }

  if (SOURCE === "wordbook" || SOURCE === "both") {
    const [rows] = await pool.query<mysql.RowDataPacket[]>(
      `SELECT DISTINCT word FROM wordbook_items ORDER BY word`
    )
    let added = 0
    for (const r of rows) {
      const w = String(r.word ?? "").trim().toLowerCase()
      if (w && !seen.has(w)) {
        seen.add(w)
        words.push(w)
        added++
      }
    }
    console.log(`词源 wordbook：新增 ${added} 个（累计 ${words.length}）`)
  }

  if (SOURCE === "common") {
    /*
      词表来自 ECDICT 的 seed 表（`db/seed/ecdict-words.tsv`，33k 行）：
      按 bnc / frq 两个词频序号的较小值升序，取前 N 个。

      为什么不用 `/api/dict/word` 现查词频：那要发 2000 次网络请求，而且
      我们只需要「哪些词是常用的」这一件事，TSV 里现成就有。
      过滤规则：纯字母（含连字符/撇号）、长度 ≥ 2 —— 排除 `a-b-c`、`aa` 这类。
    */
    const tsv = readFileSync(join(__dirname, "..", "db", "seed", "ecdict-words.tsv"), "utf8")
    const rows: { word: string; rank: number }[] = []
    for (const line of tsv.split("\n").slice(1)) {
      if (!line) continue
      const cols = line.split("\t")
      const w = (cols[0] ?? "").trim().toLowerCase()
      if (!/^[a-z][a-z'-]*$/.test(w) || w.length < 2) continue
      const bnc = Number(cols[7] ?? "")
      const frq = Number(cols[8] ?? "")
      const cand = [bnc, frq].filter((n) => Number.isFinite(n) && n > 0)
      if (cand.length === 0) continue
      rows.push({ word: w, rank: Math.min(...cand) })
    }
    rows.sort((a, b) => a.rank - b.rank || a.word.localeCompare(b.word))
    for (const r of rows) {
      if (words.length >= COMMON_COUNT) break
      if (!seen.has(r.word)) {
        seen.add(r.word)
        words.push(r.word)
      }
    }
    console.log(`词源 common：按词频取前 ${words.length} 个（--count ${COMMON_COUNT}）`)
  }

  if (words.length === 0) {
    console.log("没有候选词。先让人查几个词，或用 --source=wordbook。")
    await pool.end()
    return
  }

  /*
    词典事实这里自己查，不用 drizzle —— 脚本要能在 `db` 为 null 的环境外跑通，
    而且 `word_dictionary_cache` 的列名与 drizzle 属性名一一对应，SQL 更直观。
    分批查（每批 500）避免 IN 列表过长。
  */
  const factsByWord = new Map<string, Candidate["facts"]>()
  for (let i = 0; i < words.length; i += 500) {
    const chunk = words.slice(i, i + 500)
    const [rows] = await pool.query<mysql.RowDataPacket[]>(
      `SELECT word, phonetic, phonetic_uk, translations, pos, examples
         FROM word_dictionary_cache WHERE word IN (${chunk.map(() => "?").join(",")})`,
      chunk
    )
    for (const r of rows) {
      const w = String(r.word ?? "").trim().toLowerCase()
      const pos = asObjects(r.pos)
        .map((o) => ({
          pos: typeof o.pos === "string" ? o.pos : "",
          meaning: typeof o.meaning === "string" ? o.meaning : "",
        }))
        .filter((p) => p.pos && p.meaning)
      const examples = asObjects(r.examples)
        .map((o) => ({
          en: typeof o.en === "string" ? o.en : "",
          zh: typeof o.zh === "string" ? o.zh : "",
        }))
        .filter((e) => e.en)
      factsByWord.set(w, {
        word: w,
        phonetic: typeof r.phonetic === "string" ? r.phonetic : null,
        phoneticUk: typeof r.phonetic_uk === "string" ? r.phonetic_uk : null,
        translations: asStrings(r.translations).slice(0, 8),
        pos: pos.slice(0, 6),
        examples: examples.slice(0, 3),
        forms: [],
      })
    }
  }

  /*
    `--source=common` 的词大多没被查过，词典缓存里没有行 —— 这时用 ECDICT 兜底
    （音标 + 中文释义 + 变位）。模型本身认识这些常用词，事实少一点不影响质量；
    等哪天用户真查了、缓存里有词性与例句，指纹变化会自动触发一次重生成。
  */
  const { lookupEcdict } = await import("../src/lib/ecdict")

  const candidates: Candidate[] = words.map((w) => {
    const fromCache = factsByWord.get(w)
    if (fromCache) return { word: w, facts: fromCache }
    const ec = lookupEcdict(w)
    return {
      word: w,
      facts: {
        word: w,
        phonetic: ec?.phonetic ?? null,
        phoneticUk: null,
        translations: ec?.zh ?? [],
        pos: [],
        examples: [],
        forms: (ec?.forms ?? []).map((f) => f.word).slice(0, 10),
      },
    }
  })

  // 动态 import：见文件头「为什么用动态 import」
  const { ensureWordDetails, wordDetailSourceHash, WORD_DETAIL_PROMPT_VERSION } = await import(
    "../src/lib/word-details"
  )

  console.log(`prompt 版本：${WORD_DETAIL_PROMPT_VERSION}`)

  /*
    先算「有多少是最新的」。

    一次性把已就绪行的 (word, source_hash) 拉进内存再比对，而不是每个词查一次库：
    2000 个词逐个查要 3~5 分钟，全耗在往返上。哈希算法与
    `readFreshWordDetails` 完全一致（同一个 `wordDetailSourceHash`）。
  */
  const [readyRows] = await pool.query<mysql.RowDataPacket[]>(
    `SELECT word, source_hash FROM word_detail_cache
      WHERE status = 'ready' AND prompt_version = ?`,
    [WORD_DETAIL_PROMPT_VERSION]
  )
  const freshHash = new Map<string, string>()
  for (const r of readyRows) {
    freshHash.set(String(r.word).toLowerCase(), String(r.source_hash))
  }

  const todo: Candidate[] = []
  let fresh = 0
  for (const c of candidates) {
    if (todo.length >= LIMIT) break
    if (!FORCE && freshHash.get(c.word) === wordDetailSourceHash(c.facts)) {
      fresh++
      continue
    }
    todo.push(c)
  }

  console.log(
    `候选 ${candidates.length}，已最新 ${fresh}，待生成 ${todo.length}` +
      (LIMIT === Infinity ? "" : `（--limit ${LIMIT}）`)
  )
  console.log(`预估成本：¥${(todo.length * COST_PER_WORD).toFixed(2)}（${COST_PER_WORD} 元/词）`)

  if (!APPLY) {
    console.log("干跑结束。加 --apply 真正生成。")
    await pool.end()
    return
  }

  if (todo.length === 0) {
    console.log("没有需要生成的词。")
    await pool.end()
    return
  }

  let done = 0
  let failed = 0
  let cursor = 0
  const startedAt = Date.now()

  async function worker(): Promise<void> {
    for (;;) {
      const idx = cursor++
      if (idx >= todo.length) return
      const item = todo[idx]
      const details = await ensureWordDetails(item.facts, { force: FORCE })
      done++
      if (!details) {
        failed++
        console.log(`  ✗ ${item.word}（失败/内容不足）`)
      } else if (done % 10 === 0 || done === todo.length) {
        const elapsed = Math.round((Date.now() - startedAt) / 1000)
        console.log(`  ✓ ${done}/${todo.length}（${elapsed}s，失败 ${failed}）最新：${item.word}`)
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, todo.length) }, () => worker()))

  console.log(`\n完成：成功 ${done - failed}，失败 ${failed}，用时 ${Math.round((Date.now() - startedAt) / 1000)}s`)
  const [row] = await pool.query<mysql.RowDataPacket[]>(
    `SELECT COUNT(*) AS total, SUM(status='ready') AS ready, SUM(status='failed') AS failed
       FROM word_detail_cache`
  )
  console.log(
    `word_detail_cache：共 ${Number(row[0]?.total ?? 0)} 行（ready ${Number(row[0]?.ready ?? 0)}，failed ${Number(row[0]?.failed ?? 0)}）`
  )
  await pool.end()
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
