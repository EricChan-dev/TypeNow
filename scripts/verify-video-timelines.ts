/**
 * 视频时间轴「对得上吗」的独立校验。
 *
 * 思路：不看重对齐的过程，只看**结果**——把每句时间码的中点拿去查 ASR 文本，
 * 如果那一刻正在说的那段话与这句话重合度 >= 0.6，就算对得上。
 * 因为校验用的是 ASR 原文而不是句子自身，所以能抓到「时间码指向了别的话」
 * 这类错误（重对齐脚本内部的命中率做不到这一点）。
 *
 * 只用 `/tmp/realign/<lesson>.asr.json` 里已缓存的 ASR，不重新识别。
 *
 * 用法：
 *   npx tsx scripts/verify-video-timelines.ts                # 所有有缓存的课时
 *   npx tsx scripts/verify-video-timelines.ts --lesson <id>
 *   npx tsx scripts/verify-video-timelines.ts --worst 10     # 只列最差 N 个
 */

import { createConnection } from "mysql2/promise"
import fs from "node:fs"
import path from "node:path"

const ROOT = process.cwd()
const argv = process.argv.slice(2)
const val = (f: string, d?: string) => {
  const i = argv.indexOf(f)
  return i > -1 ? argv[i + 1] : d
}
const LESSON = val("--lesson")
const WORST = Number(val("--worst", "5")) || 5
/** 默认只校验「已重对齐」的课时（有 .done 标记）；--all 才连未处理的一起看。 */
const ALL = argv.includes("--all")
const TMP = "/tmp/realign"

function loadDatabaseUrl(): string {
  const text = fs.readFileSync(path.join(ROOT, ".env.local"), "utf8")
  const m = text.match(/^DATABASE_URL=(.*)$/m)
  if (!m) throw new Error(".env.local 里没有 DATABASE_URL")
  return m[1].trim().replace(/^["']|["']$/g, "")
}

/** 与重对齐脚本同一套归一化：撇号去掉、标点清零、小写。 */
export function norm(s: string): string {
  return s
    .toLowerCase()
    .replace(/[’‘`']/g, "")
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
}

export function overlap(sentence: string, asrText: string): number {
  const tw = norm(sentence).split(" ").filter(Boolean)
  const sw = new Set(norm(asrText).split(" ").filter(Boolean))
  if (tw.length === 0 || sw.size === 0) return 0
  let hit = 0
  for (const w of tw) if (sw.has(w)) hit += 1
  return hit / tw.length
}

async function main() {
  const conn = await createConnection(loadDatabaseUrl())
  const q = async <T = Record<string, unknown>>(sql: string, p?: unknown[]) =>
    (await conn.query(sql, p))[0] as T[]

  const lessons = LESSON
    ? await q<{ lesson_id: string }>(`SELECT id lesson_id FROM lessons WHERE id=?`, [LESSON])
    : fs
        .readdirSync(TMP)
        .filter((f) => (ALL ? f.endsWith(".asr.json") : f.endsWith(".done")))
        .map((f) => ({ lesson_id: f.replace(".asr.json", "").replace(".done", "") }))

  let total = 0
  let ok = 0
  let noAsr = 0
  const per: Array<{ lesson: string; n: number; ok: number; rate: number }> = []

  for (const { lesson_id } of lessons) {
    const f = path.join(TMP, `${lesson_id}.asr.json`)
    if (!fs.existsSync(f)) {
      noAsr += 1
      continue
    }
    const asr = JSON.parse(fs.readFileSync(f, "utf8")) as { segments: Array<{ start: number; end: number; text: string }> }
    const rows = await q<{ english: string; start_ms: number; end_ms: number }>(
      `SELECT s.english, st.start_ms, st.end_ms FROM sentence_timelines st
       JOIN sentences s ON s.id=st.sentence_id
       WHERE st.lesson_id=? AND s.deleted_at IS NULL ORDER BY st.start_ms`,
      [lesson_id],
    )
    let hit = 0
    let counted = 0
    for (const r of rows) {
      const mid = (r.start_ms + r.end_ms) / 2000
      const seg = asr.segments.find((s) => mid >= s.start - 0.05 && mid <= s.end + 0.05)
      if (!seg) continue
      counted += 1
      if (overlap(r.english, seg.text) >= 0.6) hit += 1
    }
    total += counted
    ok += hit
    per.push({ lesson: lesson_id, n: counted, ok: hit, rate: counted ? hit / counted : 0 })
  }

  per.sort((a, b) => a.rate - b.rate)
  console.log(`校验课时 ${per.length} 个${ALL ? "（含未处理）" : "（仅已重对齐）"}；无 ASR 缓存 ${noAsr} 个`)
  console.log(`时间点落在「文本对得上」的语音段里：${ok}/${total} = ${(100 * ok / Math.max(1, total)).toFixed(1)}%`)
  console.log(`\n最差 ${WORST} 个：`)
  for (const p of per.slice(0, WORST)) {
    console.log(`  ${p.lesson.slice(0, 8)} ${(p.rate * 100).toFixed(0)}% (${p.ok}/${p.n})`)
  }
  await conn.end()
}

if (process.argv[1]?.includes("verify-video-timelines")) void main()
