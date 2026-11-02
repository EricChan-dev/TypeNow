#!/usr/bin/env tsx
/**
 * 体检：练习页里「预填且只读」的槽位到底有哪些、各自凭什么被判定成预填。
 *
 * 用法：
 *   npx tsx scripts/audit-prefilled.ts                 # 汇总 + 可疑清单
 *   npx tsx scripts/audit-prefilled.ts --json out.json # 另存全量明细
 *   npx tsx scripts/audit-prefilled.ts --course <id>   # 只扫一门课
 *
 * ── 预填的两条来源 ──────────────────────────────────────────────────────────
 *
 * 练习页的只读槽来自 `buildSlotHints` + `isAutoFilledToken`：
 *   1. **含数字的词**（日期/价格/数量）—— `isAutoFilledToken`；
 *   2. **人名** —— 三条任一成立（见 lib/dictation-tokens 的 `buildSlotHints`）：
 *      a. 本句词性写着 `人名` / `PROPN_PERSON`；
 *      b. 命中跨句人名表 `person-names.ts`（`isKnownPersonName`，**不看词性**）；
 *      c. 没有词性时，句中首字母大写的兜底。
 *
 * 本脚本按 a/b/c 分别计数，并把「b 命中、但这一句该词的词性明确是**普通词**」
 * 的单拎出来 —— 那正是 `big` 这类误预填：`person-names.ts` 是 2026-10 的快照，
 * 里面的 `big` 来自 `Big Ben` / 课文里那只叫 Big 的狗，而它在单词课里是 ADJ，
 * 于是「形容词 big」被当成名字直接填好了。
 *
 * 只读：不写库。
 */

import { config } from "dotenv"
import { join, dirname } from "path"
import { fileURLToPath } from "url"
import fs from "node:fs"
import mysql from "mysql2/promise"
import {
  buildSlotHints,
  cleanWordForNameLookup,
  isAutoFilledToken,
  PERSON_NAME_POS,
  splitPracticeWords,
} from "../src/lib/dictation-tokens"
import { isKnownPersonName } from "../src/lib/person-names"
import { WORD_SENTINEL, PUNCT_SENTINEL } from "../src/lib/word-align"

const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)

config({ path: join(__dirname, "..", ".env.local") })

const argv = process.argv.slice(2)
const val = (f: string) => {
  const i = argv.indexOf(f)
  return i > -1 ? argv[i + 1] : undefined
}
const ONLY_COURSE = val("--course")
const JSON_OUT = val("--json")

/** 与 `isKnownPos` 同口径：真实词性（不是空 / 哨兵值）。 */
function isKnownPos(pos: string): boolean {
  return pos !== "" && pos !== WORD_SENTINEL && pos !== PUNCT_SENTINEL
}

/**
 * 「专有名词类」词性：这些标签出现时，人名表可以照常生效
 * （`Lily` 常常被标成 PROPN，正是人名表要救的那种）。
 */
const PROPER_POS = new Set([
  "PROPN",
  "PROPN_PERSON",
  "PROPN_ORG",
  "PROPN_LOC",
  "专有名词",
  "人名",
  "person_name",
  "name",
])

type Reason = "number" | "pos-name" | "known-name" | "capital-heuristic"

interface Hit {
  word: string
  reason: Reason
  /** 该词在这一句里的词性（可能为空） */
  pos: string
  /** reason=known-name 且本句词性是普通词：可疑 */
  suspicious: boolean
}

interface SentenceRow {
  id: string
  english: string
  words: unknown
}

/**
 * 判定一律走**生产代码**（`buildSlotHints` + `isAutoFilledToken`），
 * 这里只负责给命中的槽位贴「凭什么是人名」的标签 —— 不另写一套判定，
 * 否则脚本和页面的结论会慢慢分叉。
 */
function analyze(english: string, words: Array<{ english?: string; pos?: string }> | null): Hit[] {
  const tokens = splitPracticeWords(english)
  if (tokens.length === 0) return []
  const hints = buildSlotHints(english, words)

  const posByWord = new Map<string, string>()
  for (const item of words ?? []) {
    const pos = (item?.pos ?? "").trim()
    const en = (item?.english ?? "").trim()
    if (!en) continue
    for (const part of en.split(/\s+/)) {
      const key = cleanWordForNameLookup(part)
      if (key) posByWord.set(key, pos)
    }
  }

  const hits: Hit[] = []
  tokens.forEach((token, index) => {
    const word = token.word
    if (isAutoFilledToken(word)) {
      hits.push({ word, reason: "number", pos: "", suspicious: false })
      return
    }
    if (!hints[index]?.isName) return
    const key = cleanWordForNameLookup(word)
    const pos = posByWord.get(key) ?? ""
    const reason: Reason = (PERSON_NAME_POS as readonly string[]).includes(pos)
      ? "pos-name"
      : isKnownPersonName(key)
        ? "known-name"
        : "capital-heuristic"
    hits.push({ word, reason, pos, suspicious: false })
  })
  return hits
}

async function main() {
  const dbUrl = (() => {
    const text = fs.readFileSync(join(__dirname, "..", ".env.local"), "utf8")
    const m = text.match(/^DATABASE_URL=(.*)$/m)
    if (!m) throw new Error(".env.local 里没有 DATABASE_URL")
    return m[1].trim().replace(/^["']|["']$/g, "")
  })()

  const conn = await mysql.createConnection(dbUrl)
  try {
    const where = [
      "s.deleted_at IS NULL",
      "l.deleted_at IS NULL",
      "c.deleted_at IS NULL",
      "c.is_published = 1",
      "s.words IS NOT NULL",
      "JSON_LENGTH(s.words) > 0",
    ]
    const params: unknown[] = []
    if (ONLY_COURSE) {
      where.push("c.id = ?")
      params.push(ONLY_COURSE)
    }
    const [rows] = await conn.query(
      `SELECT s.id, s.english, s.words, c.title AS course_title, l.title AS lesson_title
       FROM sentences s
       JOIN lessons l ON l.id = s.lesson_id
       JOIN courses c ON c.id = l.course_id
       WHERE ${where.join(" AND ")}`,
      params,
    )
    const list = rows as Array<
      SentenceRow & { course_title: string; lesson_title: string }
    >

    // 每个词的「人名占比」（语料级）：命中人名表的词里，占比低的才值得人工看一眼
  /*
    可疑度只看一件事：**这个词在语料里有没有真实的「普通词」用法**。
    具体是「非名词类词性（形容词/动词/副词/介词/限定词…）」出现过 ≥5 次 ——
    名字被标成「名词」很常见（George 在人物表里就是名词），不算证据；
    但一个词要是当过 7000 次形容词，它就绝不可能是人名。
  */
  const [statRows] = await conn.query(`
    SELECT LOWER(jt.english) w,
      SUM(jt.pos IN ('ADJ','形容词','adj.','adj','ADV','副词','adv.','VERB','动词','v.','verb',
                     'PREP','介词','prep.','DET','限定词','det.','PRON','代词','pron.',
                     'CONJ','连词','conj.','AUX','助动词','aux.','NUM','数词','num.')) nonnoun_n,
      COUNT(*) total_n
    FROM sentences s, JSON_TABLE(s.words, '$[*]' COLUMNS (english VARCHAR(60) PATH '$.english', pos VARCHAR(40) PATH '$.pos')) jt
    WHERE s.deleted_at IS NULL GROUP BY w`)
  const nonNounByWord = new Map<string, number>()
  for (const r of statRows as Array<{ w: string; nonnoun_n: number; total_n: number }>) {
    nonNounByWord.set(r.w, Number(r.nonnoun_n))
  }

  const byReason: Record<Reason, number> = {
      number: 0,
      "pos-name": 0,
      "known-name": 0,
      "capital-heuristic": 0,
    }
    const byWord = new Map<
      string,
      { count: number; reasons: Set<Reason>; pos: Set<string>; suspicious: number; examples: string[] }
    >()
    let sentencesWithFill = 0
    let totalHits = 0
    const detail: Array<{
      sentenceId: string
      english: string
      course: string
      lesson: string
      word: string
      reason: Reason
      pos: string
      suspicious: boolean
    }> = []

    for (const s of list) {
      const words = typeof s.words === "string" ? JSON.parse(s.words) : (s.words as never)
      const hits = analyze(s.english ?? "", words as Array<{ english?: string; pos?: string }>)
      if (hits.length === 0) continue
      sentencesWithFill++
      totalHits += hits.length
      for (const h of hits) {
        byReason[h.reason]++
        const rec = byWord.get(h.word) ?? {
          count: 0,
          reasons: new Set<Reason>(),
          pos: new Set<string>(),
          suspicious: 0,
          examples: [],
        }
        rec.count++
        rec.reasons.add(h.reason)
        if (h.pos) rec.pos.add(h.pos)
        // 可疑：命中人名表，但语料里它当真当过普通词（非名词类词性 ≥5 次）
        const suspect =
          h.reason === "known-name" && (nonNounByWord.get(h.word) ?? 0) >= 5
        if (suspect) rec.suspicious++
        if (rec.examples.length < 3) rec.examples.push(s.english ?? "")
        byWord.set(h.word, rec)
        if (suspect) {
          detail.push({
            sentenceId: s.id,
            english: s.english ?? "",
            course: s.course_title,
            lesson: s.lesson_title,
            word: h.word,
            reason: h.reason,
            pos: h.pos,
            suspicious: true,
          })
        }
      }
    }

    console.log(`\n🔎 预填槽位体检`)
    console.log(`   扫描句子: ${list.length}`)
    console.log(`   含预填的句子: ${sentencesWithFill}`)
    console.log(`   预填槽位总数: ${totalHits}`)
    console.log(`   不同词形: ${byWord.size}\n`)
    console.log(`   按来源：`)
    console.log(`     · 含数字（isAutoFilledToken）: ${byReason.number}`)
    console.log(`     · 本句词性=人名/PROPN_PERSON: ${byReason["pos-name"]}`)
    console.log(`     · 命中跨句人名表:            ${byReason["known-name"]}`)
    console.log(`     · 大写兜底（无词性）:        ${byReason["capital-heuristic"]}`)

    const suspiciousWords = [...byWord.entries()]
      .filter(([, v]) => v.suspicious > 0)
      .sort((a, b) => b[1].suspicious - a[1].suspicious)

    console.log(
      `\n   ⚠️ 可疑（命中人名表，但语料里它确实当过普通词：非名词类词性 ≥5 次）: ${suspiciousWords.length} 个词形、${detail.length} 处\n`,
    )
    for (const [word, v] of suspiciousWords.slice(0, 60)) {
      console.log(
        `     ${word.padEnd(14)} ${String(v.suspicious).padStart(4)} 处  词性: ${[...v.pos].join("/")}  例: ${v.examples[0]?.slice(0, 46)}`,
      )
    }
    if (suspiciousWords.length > 60) {
      console.log(`     … 还有 ${suspiciousWords.length - 60} 个，见 --json 明细`)
    }

    if (JSON_OUT) {
      const sorted = [...byWord.entries()]
        .sort((a, b) => b[1].count - a[1].count)
        .map(([word, v]) => ({
          word,
          count: v.count,
          reasons: [...v.reasons],
          pos: [...v.pos],
          suspicious: v.suspicious,
          examples: v.examples,
        }))
      fs.writeFileSync(
        JSON_OUT,
        JSON.stringify(
          {
            scanned: list.length,
            sentencesWithFill,
            totalHits,
            byReason,
            words: sorted,
            suspiciousDetails: detail,
          },
          null,
          2,
        ),
      )
      console.log(`\n   📝 全量明细已写出：${JSON_OUT}\n`)
    }
  } finally {
    await conn.end()
  }
}

main().catch((err) => {
  console.error("Fatal error:", err)
  process.exit(1)
})
