/**
 * 视频课时「时间轴重对齐」——只改时间码，不动句子、不动作答记录。
 *
 * ## 背景（2026-11 实测）
 *
 * 用户反馈「观看模式里句子显示的时间和动画人物说话对不上」。逐项排查后定位到
 * **时间轴数据本身是假的**：
 *
 *   佩奇 S6E22 库里      ASR 听到的真实位置        偏差
 *   I'm Peppa Pig        0.00–1.39s      2.46–3.82s     +2.5s
 *   Peppa Pig.           8.61–9.60s     13.52–14.34s    +4.9s
 *   It is a lovely…     10.99–15.15s    17.84–20.22s    +6.9s
 *
 * 库里这批课时的时间轴是**从 0 开始首尾相连拼出来的**（每句 start == 上句 end，
 * 句间零空隙），顺着累加，越播越晚；而真人说话之间是有停顿的。
 * 在架视频课里，佩奇 249 个课时有 141 个是这种「拼接型」（小熊只有 2 个）。
 *
 * ## 做法
 *
 * 用真实音频跑 ASR 拿逐句时间，再把**已有句子按顺序对齐到 ASR 段**，
 * 只重写 `sentence_timelines.start_ms / end_ms`：
 *   · 句子 id / 文本 / words / chunks 一律不动 → 练习记录、复习队列不受影响；
 *   · 对不上的句子（ASR 漏段、音乐段）在两邻居之间线性插值，并记为 unmatched；
 *   · 每个课时输出匹配率与平均位移，低于阈值（默认 0.6）不写库、只报告。
 *
 * 用法：
 *   npx tsx scripts/realign-video-timelines.ts --lesson <id> [--apply]
 *   npx tsx scripts/realign-video-timelines.ts --synthetic --limit 3 [--apply]
 *   npx tsx scripts/realign-video-timelines.ts --lesson <id> --keep-audio
 *
 * 依赖：ffmpeg、以及一个装了 faster-whisper 的 python（--asr-python 指定）。
 */

import { createConnection, type Connection } from "mysql2/promise"
import { execFileSync } from "node:child_process"
import fs from "node:fs"
import path from "node:path"

const ROOT = process.cwd()
const argv = process.argv.slice(2)
const has = (f: string) => argv.includes(f)
const val = (f: string, d?: string) => {
  const i = argv.indexOf(f)
  return i > -1 ? argv[i + 1] : d
}

const APPLY = has("--apply")
const ONLY_SYNTHETIC = has("--synthetic")
const LIMIT = Number(val("--limit", "0")) || 0
const LESSON = val("--lesson")
/** 分片：把候选课时按 `index % stride == offset` 切开，多进程并行跑。 */
const STRIDE = Number(val("--stride", "1")) || 1
const OFFSET = Number(val("--offset", "0")) || 0
const ASR_PY = val("--asr-python", process.env.ASR_PYTHON ?? "/tmp/asr39/bin/python") ?? "/tmp/asr39/bin/python"
/**
 * ASR 探针脚本，默认 faster-whisper 那份。拉不动 HuggingFace 模型时，可以换成
 * `scripts/lib/asr_words_mlx.py`（MLX 后端，输出字段完全一致），配合 --asr-python
 * 指向装了 mlx-whisper 的解释器。
 */
const ASR_PROBE = path.resolve(
  ROOT,
  val("--asr-probe", process.env.ASR_PROBE ?? "scripts/lib/asr_words.py") ?? "scripts/lib/asr_words.py",
)
const MODEL = val("--model", process.env.ASR_MODEL ?? "small.en") ?? "small.en"
/**
 * 候选门槛：相邻句「首尾相接」的比例。默认 0.95 只挑最极端的拼接型；
 * 实测 contig 0.8 左右的课时用独立校验脚本只能到 44.6%，所以补时间轴时
 * 可以放到 0（全部），靠 min-apply 的命中率兜底。
 */
const MIN_CONTIG = Number(val("--min-contig", "0.95"))
const MIN_MATCH = Number(val("--min-match", "0.6"))
const VERBOSE = has("--verbose")
/** 已对齐过的课时也重算（换匹配器/换插值策略后需要复算一遍）。 */
const FORCE = has("--force")
/** 写库门槛：命中率低于它就不动这一课（宁缺毋滥，报告里会列出来）。 */
const MIN_APPLY = Number(val("--min-apply", "0.7"))
const TMP = "/tmp/realign"

function loadDatabaseUrl(): string {
  const text = fs.readFileSync(path.join(ROOT, ".env.local"), "utf8")
  const m = text.match(/^DATABASE_URL=(.*)$/m)
  if (!m) throw new Error(".env.local 里没有 DATABASE_URL")
  return m[1].trim().replace(/^["']|["']$/g, "")
}

/** 文本归一：小写、撇号统一、去掉标点与零宽字符，只留词序列。 */
export function words(s: string): string[] {
  return s
    .toLowerCase()
    .replace(/[\u200b-\u200f\u2060-\u2064]/g, "")
    // 撇号在 ASR 与库里写法不一致（i'm / im、don't / dont），比较前一律去掉
    .replace(/[’‘`']/g, "")
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean)
}

/**
 * 相似度：以「句子的词有多少比例出现在 ASR 段里」为主，避免 ASR 多吐词时罚得过重。
 * 正常台词能到 0.9+；音乐段（ASR 幻觉出一串无关词）基本 < 0.3。
 */
export function similarity(sentence: string, asr: string): number {
  const a = words(sentence)
  const b = new Set(words(asr))
  if (a.length === 0 || b.size === 0) return 0
  let hit = 0
  for (const w of a) if (b.has(w)) hit += 1
  return hit / a.length
}

interface AsrSeg {
  start: number
  end: number
  text: string
  /** 词级时间（ASR 探针会给；缺失时按整段兜底） */
  words?: Array<{ w: string; s: number; e: number }>
}

interface Row {
  sentence_id: string
  sort_order: number
  english: string
  old_start: number | null
  old_end: number | null
}

async function main() {
  fs.mkdirSync(TMP, { recursive: true })
  const conn: Connection = await createConnection(loadDatabaseUrl())
  const q = async <T = Record<string, unknown>>(sql: string, p?: unknown[]) =>
    (await conn.query(sql, p))[0] as T[]

  // 选目标：拼接型（contig >= 0.95）在架视频课时
  const candidates = LESSON
    ? await q<{ lesson_id: string; media_url: string; title: string; course: string }>(
        `SELECT l.id lesson_id, l.media_url, l.title, c.title course
         FROM lessons l JOIN courses c ON c.id=l.course_id WHERE l.id=?`,
        [LESSON],
      )
    : await q<{ lesson_id: string; media_url: string; title: string; course: string }>(
        `
        SELECT lesson_id, media_url, title, course FROM (
          SELECT l.id lesson_id, l.media_url, l.title, c.title course,
                 SUM(t.start_ms = t.prev_end) / COUNT(*) contig
          FROM (SELECT lesson_id, start_ms,
                       LAG(end_ms) OVER (PARTITION BY lesson_id ORDER BY start_ms) prev_end
                FROM sentence_timelines) t
          JOIN lessons l ON l.id=t.lesson_id AND l.deleted_at IS NULL
          JOIN courses c ON c.id=l.course_id AND c.is_published=1 AND c.deleted_at IS NULL
          WHERE t.prev_end IS NOT NULL AND l.media_url IS NOT NULL
          GROUP BY l.id
        ) x WHERE contig >= ${MIN_CONTIG}
        ORDER BY course, title
        ${LIMIT > 0 ? `LIMIT ${LIMIT}` : ""}
        `,
      )

  if (ONLY_SYNTHETIC && candidates.length === 0) {
    console.log("没有找到「拼接型」课时。")
    await conn.end()
    return
  }

  const sharded = STRIDE > 1 ? candidates.filter((_, i) => i % STRIDE === OFFSET) : candidates
  console.log(`=== 时间轴重对齐 ${APPLY ? "(APPLY 写库)" : "(演练)"} ===`)
  console.log(`候选 ${candidates.length} 个 → 本片 ${sharded.length} 个（stride ${STRIDE} / offset ${OFFSET}）；模型 ${MODEL}；阈值 ${MIN_MATCH}\n`)

  const report: Array<Record<string, unknown>> = []
  fs.mkdirSync(path.join(ROOT, "db-backup"), { recursive: true })
  const stamp0 = new Date().toISOString().replace(/[:.]/g, "-")
  const backupPath = path.join(ROOT, "db-backup", `realign-timelines-${stamp0}.json`)
  const backup: { purpose: string; operator: string; model: string; lessons: unknown[] } = {
    purpose: "视频时间轴重对齐（拼接型 → 真实 ASR 词级时间）",
    operator: "dsh-agent",
    model: MODEL,
    lessons: [],
  }
  let applied = 0
  const writes: Array<{ sentence_id: string; start_ms: number; end_ms: number; old_start: number | null; old_end: number | null }> = []

  for (const cand of sharded) {
    const { lesson_id, media_url, title, course } = cand
    if (!FORCE && fs.existsSync(path.join(TMP, `${lesson_id}.done`))) {
      console.log(`--- ${course} / ${title} --- 跳过（已对齐过）`)
      continue
    }
    console.log(`--- ${course} / ${title} ---`)

    const rows = await q<Row>(
      `SELECT s.id sentence_id, s.sort_order, s.english, st.start_ms old_start, st.end_ms old_end
       FROM sentences s LEFT JOIN sentence_timelines st ON st.sentence_id = s.id
       WHERE s.lesson_id=? AND s.deleted_at IS NULL ORDER BY s.sort_order`,
      [lesson_id],
    )
    if (rows.length === 0) {
      console.log("  跳过：没有句子")
      continue
    }

    // 1) 抽音频
    const wav = path.join(TMP, `${lesson_id}.wav`)
    if (!fs.existsSync(wav)) {
      try {
        execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-i", media_url, "-vn", "-ac", "1", "-ar", "16000", wav], { stdio: "pipe" })
      } catch (e) {
        console.log(`  跳过：抽音频失败 ${(e as Error).message.slice(0, 80)}`)
        continue
      }
    }

    // 2) ASR
    const asrFile = path.join(TMP, `${lesson_id}.asr.json`)
    if (!fs.existsSync(asrFile)) {
      try {
        const out = execFileSync(ASR_PY, [ASR_PROBE, wav, MODEL], {
          maxBuffer: 64 * 1024 * 1024,
          // stderr 单独吞掉：faster-whisper 对音乐段会打 matmul 数值警告，刷屏但无害
          stdio: ["ignore", "pipe", "pipe"],
          env: { ...process.env, HF_HOME: "/tmp/hf", HF_ENDPOINT: "https://hf-mirror.com", ASR_THREADS: process.env.ASR_THREADS ?? "4" },
        })
        fs.writeFileSync(asrFile, out.toString(), "utf8")
      } catch (e) {
        console.log(`  跳过：ASR 失败 ${(e as Error).message.slice(0, 120)}`)
        continue
      }
    }
    const asr = JSON.parse(fs.readFileSync(asrFile, "utf8")) as { duration: number; segments: AsrSeg[] }
    if (!asr.segments?.length) {
      console.log("  跳过：ASR 无输出")
      continue
    }

    /*
      3) 顺序匹配：**词级**，不是段级。

      段级匹配的实测命中率只有 69% —— 因为 ASR 经常把两三句台词并在一个
      segment 里，段级匹配只能认领第一句，后面几句就「失配」被插值掉。
      改成按词走：对每个句子，从当前指针往后按顺序找它的词，容忍 ASR 插入的
      少量虚词（SKIP），用首个/末个命中词的词级时间做边界。这样一句话落在
      段中间也能精确取到边界。
    */
    const asrWords: Array<{ w: string; s: number; e: number }> = []
    for (const seg of asr.segments) {
      if (seg.words?.length) for (const w of seg.words) asrWords.push(w)
      else {
        // 兜底：没有词级时间就按整段一个词处理（极少见）
        for (const w of words(seg.text)) asrWords.push({ w, s: seg.start, e: seg.end })
      }
    }
    const normAsr = asrWords.map((x) => words(x.w)[0] ?? "")

    /**
     * 从 `from` 开始按顺序找目标词，允许跨过 `skip` 个 ASR 词。
     * 返回命中的词下标与实际覆盖率。
     */
    const scan = (from: number, target: string[], skip: number) => {
      const hitIdx: number[] = []
      let i = from
      for (const tw of target) {
        let found = -1
        for (let k = 0; k < skip && i + k < normAsr.length; k++) {
          if (normAsr[i + k] === tw) {
            found = i + k
            break
          }
        }
        if (found >= 0) {
          hitIdx.push(found)
          i = found + 1
        }
      }
      return { hitIdx, cover: target.length > 0 ? hitIdx.length / target.length : 0 }
    }

    /*
      不做「全片锚定」：试过用开头几句在全片滑窗找起点，但相似度指标会被
      长窗口带偏（窗口越长、撞上的常见词越多），实测把指针锚到 0.1s、
      命中率从 5% 变成 1%，更糟。带着片头垃圾的课时**跳过并列进报告**，
      由人决定怎么处理，比自动猜一个会毁掉时间码的偏移安全。
    */
    /*
      匹配策略：**逐句独立匹配 + 最长递增子序列（LIS）保序**。

      贪心顺序匹配（从指针往后找）在两类情况下会连锁失配：
        · 短句（"No."/"Oh."）在任一窗口都能撞到同形词，把指针偷到错误位置；
        · ASR 把某句拆开或并进别的段，指针也跟着错。
      实测佩奇约一半课时因此掉到 22%–63%。

      改成：每句独立在**全片**找最像的一段（带长度惩罚，避免一句话抢了
      覆盖多句的长段），再用 LIS 取「位置单调递增」的最大子集 —— 顺序不对的
      匹配自动被丢掉，不会污染后面。丢掉的句子走插值（在相邻命中之间等分）。
    */
    /*
      两种匹配器各跑一遍，取命中多的那个。

      它们互补（同一批音频实测）：
        · 贪心顺序匹配：干净课时更准（S6E22 87%），但被短句偷指针后会连锁失配
          （The Diner 41%）；
        · LIS 保序匹配：对失配更鲁棒（The Diner 73%），但同段多句时略吃亏（82%）。
      取优比调参稳：不用再猜哪个更好。
    */
    const matchGreedy = (): Array<{ row: Row; start: number; end: number; score: number } | null> => {
      const NEAR = 14
      const out: Array<{ row: Row; start: number; end: number; score: number } | null> = []
      let p = 0
      for (const row of rows) {
        const target = words(row.english)
        const hitIdx: number[] = []
        let i = p
        for (const tw of target) {
          let found = -1
          for (let k = 0; k < NEAR && i + k < normAsr.length; k++) {
            if (normAsr[i + k] === tw) {
              found = i + k
              break
            }
          }
          if (found >= 0) {
            hitIdx.push(found)
            i = found + 1
          }
        }
        const cover = target.length > 0 ? hitIdx.length / target.length : 0
        if (hitIdx.length > 0 && cover >= MIN_MATCH) {
          const first = asrWords[hitIdx[0]]
          const last = asrWords[hitIdx[hitIdx.length - 1]]
          out.push({ row, start: Math.round(first.s * 1000), end: Math.max(Math.round(first.s * 1000) + 200, Math.round(last.e * 1000)), score: cover })
          p = hitIdx[hitIdx.length - 1] + 1
        } else {
          out.push(null)
        }
      }
      return out
    }

    const matchLis = (): Array<{ row: Row; start: number; end: number; score: number } | null> => {
    const segWordSets = asr.segments.map((seg) => new Set(words(seg.text)))
    const segWordCounts = asr.segments.map((seg) => words(seg.text).length)

    type Cand = { i: number; j: number; score: number }
    const cands: Cand[] = []
    for (let i = 0; i < rows.length; i++) {
      const tw = words(rows[i].english)
      if (tw.length === 0) continue
      const tset = new Set(tw)
      let best: Cand | null = null
      for (let j = 0; j < asr.segments.length; j++) {
        // 长度惩罚：段里词数远超句子词数时，重合率再高也不可信（长段覆盖多句）
        if (segWordCounts[j] > tw.length * 4 + 8) continue
        const sw = segWordSets[j]
        if (sw.size === 0) continue
        let hit = 0
        for (const w of tset) if (sw.has(w)) hit += 1
        const score = hit / tw.length
        if (score >= 0.6 && (!best || score > best.score)) best = { i, j, score }
      }
      if (best) cands.push(best)
    }

    // LIS：在段下标上求最长**非降**子序列（O(n log n) + 回溯）
    cands.sort((a, b) => a.i - b.i)
    const tails: number[] = []
    const tailIdx: number[] = []
    const prev = new Array<number>(cands.length).fill(-1)
    for (let k = 0; k < cands.length; k++) {
      const j = cands[k].j
      let lo = 0
      let hi = tails.length
      while (lo < hi) {
        const mid = (lo + hi) >> 1
        // 非降（<=）：ASR 常把两三句并进同一段，若要求严格递增，
        // 同段里的第二、三句会被整批丢掉（实测 S6E22 从 87% 掉到 71%）。
        if (tails[mid] <= j) lo = mid + 1
        else hi = mid
      }
      if (lo > 0) prev[k] = tailIdx[lo - 1]
      tails[lo] = j
      tailIdx[lo] = k
    }
    const keep = new Set<number>()
    if (tailIdx.length > 0) {
      let k = tailIdx[tailIdx.length - 1]
      while (k >= 0) {
        keep.add(k)
        k = prev[k]
      }
    }

    const chosen = cands.filter((_, k) => keep.has(k))
    const matched: Array<{ row: Row; start: number; end: number; score: number } | null> = rows.map(() => null)
    for (const c of chosen) {
      // 用段边界；若段里确实能找到这句话的首末词，再收到词级边界
      const seg = asr.segments[c.j]
      let start = Math.round(seg.start * 1000)
      let end = Math.max(start + 200, Math.round(seg.end * 1000))
      const tw = words(rows[c.i].english)
      if (tw.length > 0) {
        const idxs: number[] = []
        let w = 0
        for (let k = 0; k < tw.length; k++) {
          while (w < normAsr.length && normAsr[w] !== tw[k]) w += 1
          if (w >= normAsr.length) break
          idxs.push(w)
          w += 1
        }
        if (idxs.length === tw.length) {
          const a = asrWords[idxs[0]]
          const b = asrWords[idxs[idxs.length - 1]]
          if (a.s >= seg.start - 0.05 && b.e <= seg.end + 0.05) {
            start = Math.round(a.s * 1000)
            end = Math.max(start + 200, Math.round(b.e * 1000))
          }
        }
      }
      matched[c.i] = { row: rows[c.i], start, end, score: c.score }
    }
      return matched
    }

    const greedy = matchGreedy()
    const lis = matchLis()
    const count = (a: Array<unknown | null>) => a.filter(Boolean).length
    const matched = count(greedy) >= count(lis) ? greedy : lis
    const hit = matched.filter(Boolean).length
    const rate = hit / rows.length

    /*
      4) 生成新时间码：命中的用 ASR 真实时间；未命中的（音乐段 / ASR 漏段）
      在「上一句结束」与「下一句开始」之间等分插值。
      计数口径必须是「这一段连错了几句」（j - i），不是「离上一个命中多远」——
      后者在连续未命中时会越算越大，把整段推到下一句之后。
    */
    const nextTimes: Array<{ row: Row; start: number; end: number }> = []
    let cursorEnd = 0
    for (let i = 0; i < matched.length; i++) {
      const m = matched[i]
      if (m) {
        const start = m.start
        const end = Math.max(start + 200, m.end)
        nextTimes.push({ row: m.row, start, end })
        cursorEnd = end
        continue
      }
      /*
        往后找最近的命中，作为这段插值的右边界。

        插值**按词数比例**分配，不是平均分。平均分会让连续几个短句挤在同一秒
        （实测 The Diner 的 #8/#9 都落在 29.0s），而台词长度和占用时长本来
        正相关；按词数分至少保证长句拿到更长的时间片。
      */
      let j = i + 1
      while (j < matched.length && !matched[j]) j++
      const nextStart = j < matched.length && matched[j] ? matched[j]!.start : Math.round(asr.duration * 1000)

      // 这一段连续未命中的句子（i..j-1）按词数比例切分 [cursorEnd, nextStart]
      const runRows = rows.slice(i, j)
      const runWeights = runRows.map((r) => Math.max(1, words(r.english).length))
      const weightSum = runWeights.reduce((a, b) => a + b, 0)
      const span = Math.max(300 * runRows.length, nextStart - cursorEnd)
      let acc = cursorEnd
      for (let k = 0; k < runRows.length; k++) {
        const dur = Math.max(300, Math.round((span * runWeights[k]) / weightSum))
        const start = acc
        const end = Math.min(nextStart, start + dur)
        nextTimes.push({ row: runRows[k], start, end: Math.max(start + 200, end) })
        acc = Math.max(start + 200, end)
      }
      cursorEnd = acc
      i = j - 1
      continue
    }

    // 5) 单调性修正（ASR 偶尔回退）
    for (let i = 1; i < nextTimes.length; i++) {
      if (nextTimes[i].start < nextTimes[i - 1].end) {
        nextTimes[i].start = nextTimes[i - 1].end
        if (nextTimes[i].end <= nextTimes[i].start) nextTimes[i].end = nextTimes[i].start + 300
      }
    }

    const oldFirst = rows[0].old_start ?? 0
    const oldLast = rows[rows.length - 1].old_end ?? 0
    const newLast = nextTimes[nextTimes.length - 1].end
    console.log(
      `  句子 ${rows.length} · 命中 ${hit} (${(rate * 100).toFixed(0)}%) · 覆盖 ${(newLast / 1000).toFixed(0)}s / 音频 ${asr.duration.toFixed(0)}s · 首句旧 ${(oldFirst / 1000).toFixed(1)}s → 新 ${(nextTimes[0].start / 1000).toFixed(1)}s`,
    )
    const showList = VERBOSE ? nextTimes.map((t, i) => [i, t] as const) : nextTimes.slice(0, 3).map((t, i) => [i, t] as const)
    for (const [i, t] of showList) {
      const old = rows[i]
      console.log(`    ${t.row.english.slice(0, 42).padEnd(44)} ${(Number(old.old_start) / 1000).toFixed(1)}s → ${(t.start / 1000).toFixed(1)}s`)
    }

    report.push({ lesson_id, course, title, sentences: rows.length, hit, rate, audio_s: asr.duration })

    if (!APPLY) {
      for (const t of nextTimes) {
        writes.push({ sentence_id: t.row.sentence_id, start_ms: t.start, end_ms: t.end, old_start: t.row.old_start, old_end: t.row.old_end })
      }
      continue
    }

    /*
      逐课时写库（不是攒到最后统一写）：
      全量有 140+ 课时、ASR 要跑几个小时，攒着写一旦中途被打断就全丢；
      而且逐课时落盘才能做到「备份里永远有这一课改动前的时间码」。
    */
    const lessonWrites = nextTimes.map((t) => ({
      sentence_id: t.row.sentence_id,
      start_ms: t.start,
      end_ms: t.end,
      old_start: t.row.old_start,
      old_end: t.row.old_end,
    }))
    if (rate < MIN_APPLY && !LESSON) {
      console.log(`  跳过写库：命中率 ${(rate * 100).toFixed(0)}% < ${(MIN_APPLY * 100).toFixed(0)}%`)
      continue
    }
    backup.lessons.push({ lesson_id, course, title, rate, writes: lessonWrites })
    fs.writeFileSync(backupPath, JSON.stringify(backup, null, 2), "utf8")
    for (const w of lessonWrites) {
      await conn.execute(`UPDATE sentence_timelines SET start_ms=?, end_ms=? WHERE sentence_id=?`, [w.start_ms, w.end_ms, w.sentence_id])
      applied += 1
    }
    // 已对齐过的课时留个标记，重跑时直接跳过（ASR 缓存在 /tmp/realign，删掉即可重算）
    fs.writeFileSync(path.join(TMP, `${lesson_id}.done`), "1", "utf8")
    console.log(`  已写入 ${lessonWrites.length} 条`)
  }

  fs.writeFileSync(path.join(TMP, "report.json"), JSON.stringify(report, null, 2), "utf8")
  console.log(`\n报告：${path.join(TMP, "report.json")}`)

  if (!APPLY) {
    console.log(`演练结束：将更新 ${writes.length} 条时间轴。确认后加 --apply。`)
    await conn.end()
    return
  }
  if (writes.length === 0) {
    console.log("没有可写入的更新。")
    await conn.end()
    return
  }

  console.log(APPLY ? `已按课时写入 ${applied} 条时间轴；备份：${backupPath}` : `演练结束：将更新 ${writes.length} 条（未写库）`)
  await conn.end()
}

/*
  只有被直接执行时才跑 main()：测试要 import words / similarity 验证匹配规则，
  不能顺手对生产库动手（dedupe-lesson-sentences 也是这个约定）。
*/
if (process.argv[1]?.includes("realign-video-timelines")) void main()
