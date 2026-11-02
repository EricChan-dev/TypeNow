/**
 * 按句乐部的断句重做一节视频课的句子（试点用）。
 *
 * ## 为什么要这么做
 *
 * 我们视频课的断句是 ASR + 标点机械切出来的，实测比人工断句差得多。
 * 佩奇 S1E01《Muddy Puddles》对照：
 *
 *   句乐部（44 条）                          我们（53 句）
 *   It is raining today                    It is raining today, so Peppa and George
 *   So, Peppa and George cannot play…      cannot play outside.        ← 两句并一句
 *   Daddy, it's stopped raining            Daddy, has it stopped raining?   ← 文本错
 *                                          Can we go out? / to play.       ← 一句切三句
 *   Peppa. If you jump in muddy puddles…   If you jump in muddy puddles…   ← 丢了呼语
 *
 * ## 做法
 *
 * 按**顺序对位**改现有句子（不是删了重建）：第 i 条句乐部句子写进第 i 个句子的
 * 文本/中文，时间码用 ASR 词级时间重新锚定；多出来的老句子软删；不够的补插。
 * 这样前 N 条的 sentence id 不变 —— 练习记录即使有也不会被孤立。
 *
 * 逐词数据置空（words=NULL）：旧的词表属于旧断句，留着会错位。
 * 之后由 `/api/lessons/[id]/insight` 的懒生成补（每次最多 12 句）。
 *
 * 用法：
 *   npx tsx scripts/adopt-julebu-lesson.ts --lesson <id> --json /tmp/julebu.json [--drop-title] [--apply]
 */

import { createConnection, type Connection } from "mysql2/promise"
import { execFileSync } from "node:child_process"
import fs from "node:fs"
import path from "node:path"
import { words } from "./realign-video-timelines"

const ROOT = process.cwd()
const argv = process.argv.slice(2)
const val = (f: string, d?: string) => {
  const i = argv.indexOf(f)
  return i > -1 ? argv[i + 1] : d
}
const APPLY = argv.includes("--apply")
const DROP_TITLE = argv.includes("--drop-title")
const LESSON = val("--lesson")
const JSON_PATH = val("--json")
const ASR_PY = process.env.ASR_PYTHON ?? "/tmp/asr39/bin/python"
const TMP = "/tmp/realign"

function loadDatabaseUrl(): string {
  const text = fs.readFileSync(path.join(ROOT, ".env.local"), "utf8")
  const m = text.match(/^DATABASE_URL=(.*)$/m)
  if (!m) throw new Error(".env.local 里没有 DATABASE_URL")
  return m[1].trim().replace(/^["']|["']$/g, "")
}

interface Their { time?: string; en: string; zh: string }
interface AsrSeg { start: number; end: number; text: string; words?: Array<{ w: string; s: number; e: number }> }

async function main() {
  if (!LESSON || !JSON_PATH) throw new Error("需要 --lesson 与 --json")
  // 两种输入都支持：抓取器写的 {title, rows} 与手工整理的一维数组
  const rawJson = JSON.parse(fs.readFileSync(JSON_PATH, "utf8")) as Their[] | { rows: Their[] }
  const list = Array.isArray(rawJson) ? rawJson : (rawJson.rows ?? [])
  const theirs = (list as Their[])
    // time 要留着：它是后面时间锚定的依据（原来这里把它丢了，锚定永远不会命中）
    .map((x) => ({ time: x.time, en: x.en.replace(/\s+([,.?!;:])/g, "$1").trim(), zh: x.zh.trim() }))
    .filter((x) => x.en)
  if (DROP_TITLE) theirs.shift()

  const conn: Connection = await createConnection(loadDatabaseUrl())
  const q = async <T = Record<string, unknown>>(sql: string, p?: unknown[]) =>
    (await conn.query(sql, p))[0] as T[]

  const [lesson] = await q<{ id: string; title: string; media_url: string }>(
    `SELECT id, title, media_url FROM lessons WHERE id=?`, [LESSON],
  )
  const ours = await q<{ id: string; sort_order: number; english: string }>(
    `SELECT id, sort_order, english FROM sentences WHERE lesson_id=? AND deleted_at IS NULL ORDER BY sort_order`, [LESSON],
  )
  console.log(`课时 ${lesson.title}：我们 ${ours.length} 句 → 句乐部 ${theirs.length} 条`)

  // ASR（有缓存就用缓存；没有就现跑一次，只为了拿词级时间）
  const asrFile = path.join(TMP, `${LESSON}.asr.json`)
  if (!fs.existsSync(asrFile)) {
    fs.mkdirSync(TMP, { recursive: true })
    const wav = path.join(TMP, `${LESSON}.wav`)
    console.log("抽音频…")
    execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-i", lesson.media_url, "-vn", "-ac", "1", "-ar", "16000", wav], { stdio: ["ignore", "pipe", "pipe"] })
    console.log("ASR…")
    const out = execFileSync(ASR_PY, [path.join(ROOT, "scripts/lib/asr_words.py"), wav, "small.en"], {
      maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, HF_HOME: "/tmp/hf", HF_ENDPOINT: "https://hf-mirror.com", ASR_THREADS: "4" },
    })
    fs.writeFileSync(asrFile, out.toString(), "utf8")
  }
  const asr = JSON.parse(fs.readFileSync(asrFile, "utf8")) as { duration: number; segments: AsrSeg[] }
  const asrWords: Array<{ w: string; s: number; e: number }> = []
  for (const seg of asr.segments) {
    if (seg.words?.length) asrWords.push(...seg.words)
    else for (const w of words(seg.text)) asrWords.push({ w, s: seg.start, e: seg.end })
  }
  const normAsr = asrWords.map((x) => words(x.w)[0] ?? "")

  /*
    时间锚定：**优先用句乐部自带的 time**，文本匹配只用来把边界收细。

    为什么不能只靠文本顺序匹配：ASR 会把个别词听错（实测这集里
    `cannot play outside` 被识别成 `catch up`），一旦某句匹配到错位置，
    游标就跑了，后面全错（第一次跑命中率只有 4/43）。

    句乐部的每条都带 `m:ss`，是人工校过的时间点。做法：
      1. 把它当锚，在 ASR 词序列里取 [t-4s, t+6s] 的可选起点；
      2. 在这些起点上做词匹配，取覆盖率最高的；
      3. 覆盖不足就退回「从 t 开始、按字符数估时长」。
  */
  const parseClock = (t?: string): number | null => {
    if (!t) return null
    const m = t.match(/^(\d+):(\d+)$/)
    if (!m) return null
    return (Number(m[1]) * 60 + Number(m[2])) * 1000
  }

  const scanAt = (from: number, target: string[], window: number) => {
    const hitIdx: number[] = []
    let i = from
    for (const tw of target) {
      let found = -1
      for (let k = 0; k < window && i + k < normAsr.length; k++) {
        if (normAsr[i + k] === tw) { found = i + k; break }
      }
      if (found >= 0) { hitIdx.push(found); i = found + 1 }
    }
    return { hitIdx, cover: target.length ? hitIdx.length / target.length : 0 }
  }

  const plan = theirs.map((t: Their & { time?: string }) => {
    const target = words(t.en)
    const t0 = parseClock(t.time)
    let best = { hitIdx: [] as number[], cover: 0 }
    if (t0 != null) {
      const lo = t0 / 1000 - 4
      const hi = t0 / 1000 + 6
      for (let i = 0; i < asrWords.length; i++) {
        if (asrWords[i].s < lo) continue
        if (asrWords[i].s > hi) break
        const r = scanAt(i, target, 12)
        if (r.cover > best.cover) best = r
        if (best.cover >= 0.99) break
      }
    }
    let start = 0
    let end = 0
    if (best.hitIdx.length > 0 && best.cover >= 0.5) {
      start = Math.round(asrWords[best.hitIdx[0]].s * 1000)
      end = Math.max(start + 300, Math.round(asrWords[best.hitIdx[best.hitIdx.length - 1]].e * 1000))
    } else if (t0 != null) {
      start = t0
      end = t0 + Math.max(1200, target.length * 420)
    }
    return { ...t, start, end, cover: best.cover }
  })

  const hit = plan.filter((x) => x.end > 0).length
  console.log(`时间锚定命中 ${hit}/${plan.length}`)
  for (const x of plan.slice(0, 5)) {
    console.log(`  ${(x.start / 1000).toFixed(1)}s [${(x.cover * 100).toFixed(0)}%] ${x.en}`)
  }

  if (!APPLY) {
    console.log("\n演练结束（未写库）。加 --apply 执行。")
    await conn.end()
    return
  }

  fs.mkdirSync(path.join(ROOT, "db-backup"), { recursive: true })
  const stamp = new Date().toISOString().replace(/[:.]/g, "-")
  const backup = path.join(ROOT, "db-backup", `adopt-julebu-${stamp}.json`)
  fs.writeFileSync(backup, JSON.stringify({ lesson, before: ours, after: plan }, null, 2), "utf8")
  console.log(`备份 ${backup}`)

  const pair = Math.min(ours.length, plan.length)
  for (let i = 0; i < pair; i++) {
    const x = plan[i]
    await conn.execute(
      // search_text 是**生成列**（DB 自己拼 chinese + english），写入会被拒绝
      `UPDATE sentences SET english=?, chinese=?, words=NULL, chunks=NULL, words_count=?
       WHERE id=?`,
      [x.en, x.zh, words(x.en).length, ours[i].id],
    )
    if (x.end > 0) {
      await conn.execute(
        `INSERT INTO sentence_timelines (sentence_id, lesson_id, start_ms, end_ms)
         VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE start_ms=VALUES(start_ms), end_ms=VALUES(end_ms)`,
        [ours[i].id, LESSON, x.start, x.end],
      )
    }
  }
  // 多出来的：软删
  const extra = ours.slice(pair)
  if (extra.length) {
    await conn.query(`UPDATE sentences SET deleted_at=NOW() WHERE id IN (?)`, [extra.map((r) => r.id)])
    await conn.query(`DELETE FROM sentence_timelines WHERE sentence_id IN (?)`, [extra.map((r) => r.id)])
  }
  // 不够的：补插
  const add = plan.slice(pair)
  let order = ours.length ? Math.max(...ours.map((r) => r.sort_order)) + 1 : 0
  for (const x of add) {
    const [res] = await conn.execute(
      `INSERT INTO sentences (chinese, english, words_count, lesson_id, sort_order)
       VALUES (?,?,?,?,?)`,
      [x.zh, x.en, words(x.en).length, LESSON, order++],
    )
    /*
      补插的句子也要写时间轴。
      漏这一步的后果：句乐部比我们多出来的那几句（实测每季都有几集多 4~6 句）
      会没有 start/end，观看模式播到那里就没有字幕、进度也跟着错。
    */
    const newId = (res as { insertId?: number }).insertId
    void newId
    const [rows] = await conn.query(`SELECT id FROM sentences WHERE lesson_id=? AND sort_order=? LIMIT 1`, [LESSON, order - 1])
    const sid = (rows as Array<{ id: string }>)[0]?.id
    if (sid && x.end > 0) {
      await conn.execute(
        `INSERT INTO sentence_timelines (sentence_id, lesson_id, start_ms, end_ms)
         VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE start_ms=VALUES(start_ms), end_ms=VALUES(end_ms)`,
        [sid, LESSON, x.start, x.end],
      )
    }
  }
  console.log(`已更新 ${pair} 句，软删 ${extra.length} 句，补插 ${add.length} 句`)
  await conn.end()
}

void main()
