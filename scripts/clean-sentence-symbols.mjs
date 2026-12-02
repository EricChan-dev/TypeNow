#!/usr/bin/env node
/**
 * 清洗句子文本里的控制字符与符号垃圾（默认 dry-run，--apply 才写库）。
 *
 * 背景（2026-12-01）：2026 版同步课批量导入带进来一批 PDF 抽取残留：
 *   · BEL 0x07 / BS 0x08 —— 2,688 句，全部集中在 2026 课（旧课为 0）。
 *     这两个字符**不在** dictationTokens 的标点剥离集里（src/lib/dictation-tokens.ts
 *     只剥 [.,!?;:"()—–]），会粘进词 token：「\u0007Maybe」的期望答案是
 *     「\u0007maybe」，用户永远打不对 —— 这是判题死锁，不是显示瑕疵。
 *   · U+FFFD 0xEFBFBD —— 7 句，编码已损的段（原字节在导入时就丢了，救不回来）。
 *   · €/@/® 等纯符号前缀 —— 53 句，「€) You can go to the beach」的「€)」
 *     会变成独立 token 要求用户敲「€」，键盘上打不出来。
 *
 * 为什么不能无脑 UPDATE english：
 *   · sentence_structure 的 start/end 是按 dictationTokens(english) 的下标；
 *   · chunks[].text 必须逐字符是原句子串（fragment-practice 的 DP 匹配靠它）。
 * 所以本脚本每行都做**自校验**：清洗后 token 数不变且 component.text / chunk.text
 * 仍然与清洗后文本一致 → 保留练习数据；不一致 → 把 structure/chunks 置 NULL，
 * 待 analyze-structure / analyze-chunks 的「IS NULL」续跑口径重算。
 *
 * 刻意**不动**的两类（只报告）：
 *   · 行首题号（「1 Let me a butterfly.」）12,356 句 —— 数字 token 会被
 *     isAutoFilledToken 自动填成只读，功能无损，纯观感问题；
 *   · 整行拉丁乱码 / 音标残行（「RAVE TAGE R FEAT…」「/ˈsnaumabitl/ n.」）——
 *     需要逐句判断是删是改，留给 LLM/人工。
 */

import { createConnection } from "mysql2/promise"
import fs from "node:fs"

const APPLY = process.argv.includes("--apply")
const url = fs.readFileSync(".env.local", "utf8").match(/^DATABASE_URL=(.*)$/m)[1].trim()
const conn = await createConnection({ uri: url, multipleStatements: false })

/** 与 src/lib/dictation-tokens.ts 同口径（清洗校验必须用同一套分词）。 */
function normalizeQuotes(text) {
  return text
    .replace(/[\u2018\u2019\u201B\u2032]/g, "'")
    .replace(/[\u201C\u201D\u201E\u2033]/g, '"')
    .replace(/[\u2010\u2011\uFE63\uFF0D]/g, "-")
    .replace(/\u2026/g, "...")
}
function dictationTokens(sentence) {
  return normalizeQuotes(sentence)
    .toLowerCase()
    .replace(/[.,!?;:"()—–]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 0)
}

const GARBAGE_CHARS = /[\u0007\u0008\uFFFD]/

/** 清洗一条英文文本，返回 { cleaned, hit }（hit = 是否真的变了）。 */
function cleanEnglish(raw) {
  let s = raw
  s = s.replace(/[\u0007\u0008]/g, " ") // BEL/BS → 空格（原来是粘词垃圾）
  s = s.replace(/\uFFFD+/g, "") // U+FFFD 段直接删（字节已损，救不回来）
  // 行首纯符号垃圾前缀（€) @® * <€ > 等），剥到第一个字母为止：
  // 「€Tf inks What…」只会剥掉 €，剩下的「Tf inks」是带字母的 OCR 垃圾，留给报告桶
  s = s.replace(/^[\s€®@¢¥£[\](){}<>|;:.,'"*#！？—–·•]+(?=[A-Za-z])/, "")
  s = s.replace(/ {2,}/g, " ").trim()
  return { cleaned: s, hit: s !== raw }
}

function main() {
  return conn
    .query(
      `SELECT s.id, s.english, s.sentence_structure, s.chunks, c.title course, c.edition_tag edition
       FROM sentences s
       JOIN lessons l ON l.id = s.lesson_id
       JOIN courses c ON c.id = l.course_id
       WHERE s.deleted_at IS NULL AND l.deleted_at IS NULL AND c.deleted_at IS NULL
         AND c.category_key IN ('school_sync','vocabulary') AND c.edition_tag = '2026'
         AND (s.english LIKE BINARY CONCAT('%',0x07,'%')
              OR s.english LIKE BINARY CONCAT('%',0x08,'%')
              OR s.english LIKE BINARY CONCAT('%',0xEFBFBD,'%')
              OR s.english LIKE '%€%' COLLATE utf8mb4_bin
              OR s.english REGEXP '^[\\\\x00-\\\\x1F]')`,
    )
    .then(([rows]) => rows)
}

const rows = await main()
console.log(`候选行（2026 同步课，含 BEL/BS/FFFD/€）：${rows.length}`)

const updates = []
const stats = { bel: 0, bs: 0, fffd: 0, euro: 0, structureKept: 0, structureNulled: 0, chunksKept: 0, chunksNulled: 0, emptyAfterClean: 0 }
const samples = []
const latinGarbage = [] // 整行大写乱码（只报告）
const phoneticJunk = [] // 音标残行（只报告）

for (const row of rows) {
  const orig = String(row.english ?? "")
  const { cleaned, hit } = cleanEnglish(orig)
  if (orig.includes("\u0007")) stats.bel++
  if (orig.includes("\u0008")) stats.bs++
  if (orig.includes("\uFFFD")) stats.fffd++
  if (orig.includes("€")) stats.euro++

  if (!cleaned) {
    stats.emptyAfterClean++
    continue // 整行是垃圾，清洗后为空 —— 不改，进报告
  }
  if (!hit) continue // 清洗没产生变化（比如只有报告类问题）

  // ── 自校验：清洗后的文本还兼容已写入的练习数据吗 ──
  const tOrig = dictationTokens(orig)
  const tClean = dictationTokens(cleaned)

  let structure = row.sentence_structure
  if (structure != null) {
    const comps = typeof structure === "string" ? JSON.parse(structure) : structure
    const compatible =
      Array.isArray(comps) &&
      comps.length > 0 &&
      tOrig.length === tClean.length &&
      comps.every((c) => !GARBAGE_CHARS.test(String(c.text ?? "")))
    if (compatible) stats.structureKept++
    else {
      structure = null
      stats.structureNulled++
    }
  }

  let chunks = row.chunks
  if (chunks != null) {
    const frags = typeof chunks === "string" ? JSON.parse(chunks) : chunks
    const compatible =
      Array.isArray(frags) &&
      frags.length > 0 &&
      frags.every(
        (f) => !GARBAGE_CHARS.test(String(f?.text ?? "")) && cleaned.includes(String(f?.text ?? "")),
      )
    if (compatible) stats.chunksKept++
    else {
      chunks = null
      stats.chunksNulled++
    }
  }

  updates.push({ id: row.id, english: cleaned, structure, chunks, course: row.course })
  if (samples.length < 12) samples.push({ before: orig, after: cleaned, course: row.course, structureNulled: structure === null && row.sentence_structure != null, chunksNulled: chunks === null && row.chunks != null })
}

// ── 只报告不改动：整行拉丁乱码 / 音标残行 ──
const [capsRows] = await conn.query(
  `SELECT s.id, s.english, c.title course
   FROM sentences s
   JOIN lessons l ON l.id = s.lesson_id
   JOIN courses c ON c.id = l.course_id
   WHERE s.deleted_at IS NULL AND l.deleted_at IS NULL AND c.deleted_at IS NULL
     AND c.category_key IN ('school_sync','vocabulary') AND c.edition_tag = '2026'
     AND s.english REGEXP '^[A-Z0-9 ,.+-]{15,}$'`,
)
for (const r of capsRows) {
  const letters = String(r.english).replace(/[^A-Z]/g, "")
  const vowels = (letters.match(/[AEIOU]/g) ?? []).length
  if (letters.length >= 15 && vowels / letters.length < 0.22) latinGarbage.push(r)
}
const [phonRows] = await conn.query(
  `SELECT s.id, s.english, c.title course
   FROM sentences s
   JOIN lessons l ON l.id = s.lesson_id
   JOIN courses c ON c.id = l.course_id
   WHERE s.deleted_at IS NULL AND l.deleted_at IS NULL AND c.deleted_at IS NULL
     AND c.category_key IN ('school_sync','vocabulary') AND c.edition_tag = '2026'
     AND s.english LIKE BINARY CONCAT('%',0x2F,'%') AND s.english REGEXP '/[a-zɑæəʃθʊɪeː]+/'`,
)
phoneticJunk.push(...phonRows.slice(0, 10))

console.log(`\n命中分类: BEL=${stats.bel} BS=${stats.bs} FFFD=${stats.fffd} €前缀=${stats.euro}`)
console.log(`将更新 ${updates.length} 句；清洗后为空（整行垃圾，不自动动）${stats.emptyAfterClean}`)
console.log(`练习数据自校验: structure 保留 ${stats.structureKept} / 置空待重跑 ${stats.structureNulled}；chunks 保留 ${stats.chunksKept} / 置空待重跑 ${stats.chunksNulled}`)
console.log(`\n样例（前 ${samples.length}）:`)
for (const s of samples) {
  console.log(`  课「${s.course}」`)
  console.log(`    前: ${JSON.stringify(s.before.slice(0, 90))}`)
  console.log(`    后: ${JSON.stringify(s.after.slice(0, 90))}`)
  if (s.structureNulled || s.chunksNulled) console.log(`    ↳ 置空: ${[s.structureNulled && "structure", s.chunksNulled && "chunks"].filter(Boolean).join(", ")}（待 LLM 重跑）`)
}
console.log(`\n整行拉丁乱码（只报告，${latinGarbage.length} 句）:`)
latinGarbage.slice(0, 6).forEach((r) => console.log(`  「${r.course}」 ${JSON.stringify(String(r.english).slice(0, 80))}`))
console.log(`音标残行样例（只报告）:`)
phoneticJunk.slice(0, 4).forEach((r) => console.log(`  「${r.course}」 ${JSON.stringify(String(r.english).slice(0, 80))}`))

if (!APPLY) {
  console.log(`\n[DRY] 未写库。确认后加 --apply 执行。`)
} else {
  const backupPath = `db-backup/clean-sentence-symbols-${new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14)}.json`
  fs.writeFileSync(backupPath, JSON.stringify(rows, null, 1))
  console.log(`\n[APPLY] 备份 → ${backupPath}`)
  let done = 0
  for (const u of updates) {
    await conn.query(`UPDATE sentences SET english = ?, sentence_structure = ?, chunks = ? WHERE id = ?`, [
      u.english,
      u.structure ? JSON.stringify(u.structure) : null,
      u.chunks ? JSON.stringify(u.chunks) : null,
      u.id,
    ])
    done++
    if (done % 500 === 0) console.log(`  …${done}/${updates.length}`)
  }
  console.log(`[APPLY] 完成：更新 ${done} 句`)
}

await conn.end()
