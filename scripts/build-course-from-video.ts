#!/usr/bin/env tsx
/**
 * 从一个视频文件生成一节「动画跟练」课的数据（canonical JSON），再交给
 * `scripts/import-animation-course.ts` 灌库。
 *
 * 用法：
 *   npx tsx scripts/build-course-from-video.ts <video.mp4> \
 *     --title "S101 Muddy Puddles" \
 *     --slug peppa-s101-muddy-puddles \
 *     --course "Peppa Pig" \
 *     --out /tmp/peppa/canonical.json
 *
 * 为什么要这条流水线：句乐部那套数据是我们从它的接口扒的，只能做「复刻验证」。
 * 用户后续给的是**正版视频文件**，没有现成的句子与时间轴，所以必须有一步
 * 「视频 → 句子 + 时间轴」的自动生成。这条链路对每一集都可重跑。
 *
 * 流水线：
 *   1. 转码成浏览器一定能播的形态（H.264 + AAC + faststart）
 *   2. 视频传 OSS，拿 CDN 地址（**不进 git**，也不放 public/：一集 20MB，
 *      108 集就是 2GB，塞进仓库会让 clone 和部署都失控）
 *   3. 抽音轨传 OSS → DashScope 转写（paraformer-v2），拿逐句英文
 *   4. 静音检测拿真实说话区间，把转写结果切成「一口气一段」
 *   5. 文本模型只做「改错字 + 补标点 + 翻译 + 词表」，**不让它分句**
 *   6. 用标点做机械的合句/拆句，时间按字符数分摊
 *
 * 三条踩过的坑，别再走一遍：
 *   · 转写的**词级时间是假的**：paraformer 对英文把每段时长按词数均分，
 *     每个词恰好 429ms。拿它切句会得到「每句等长」的假时间轴。只拿它判断
 *     一个词落在哪个说话区间。
 *   · 静音边界是**声学**边界不是语法边界：「Can we go out to play?」中间有
 *     一次换气，会被切成「Can we…」+「go out?」。所以要用标点做二次合句。
 *   · 让语言模型「重新分句」会顺手改词、增删词，句子与时间轴就再也对不上
 *     （实测 51 句里 25 句对不回原词，时间轴出现横跨 20 秒的假句子）。分句
 *     必须机械做，模型只碰错字。
 */

import { existsSync, mkdirSync, writeFileSync } from "node:fs"
import { basename, extname, join, dirname } from "node:path"
import { tmpdir } from "node:os"
import {
  type SpeechInterval,
  type AsrTranscript,
  loadEnv,
  transcodeToH264,
  extractAudio,
  probeDurationMs,
  detectSpeechIntervals,
  ossPut,
  ossDelete,
  transcribe,
  transcribeLocal,
  chat,
} from "./lib/media-pipeline"

// ─── 参数 ─────────────────────────────────────────────────────────────────────

interface Args {
  video: string
  title: string
  slug: string
  course: string
  out: string
  scale: string
  skipUpload: boolean
}

function parseArgs(argv: string[]): Args {
  const positional: string[] = []
  const flags = new Map<string, string>()
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a.startsWith("--")) {
      const key = a.slice(2)
      if (key === "skip-upload") flags.set(key, "1")
      else flags.set(key, argv[++i] ?? "")
    } else positional.push(a)
  }
  const video = positional[0]
  if (!video || !existsSync(video)) {
    console.error(
      '用法: tsx scripts/build-course-from-video.ts <video.mp4> --title "..." --slug <英文短名> --course "系列名" --out <out.json>',
    )
    process.exit(1)
  }
  const title = flags.get("title") ?? basename(video, extname(video))
  const slug =
    flags.get("slug") ??
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
  return {
    video,
    title,
    slug,
    course: flags.get("course") ?? "Peppa Pig",
    out: flags.get("out") ?? join("/tmp", `${slug}-canonical.json`),
    scale: flags.get("scale") ?? "1280:720",
    skipUpload: flags.has("skip-upload"),
  }
}

// ─── 转写词 → 声学分段 ────────────────────────────────────────────────────────

interface Token {
  text: string
  startMs: number
  endMs: number
}

/**
 * 把转写的词摊到时间上，**只用于判断每个词属于哪个说话区间**。
 *
 * 按字符数分摊（不是按词数均分）：`extraordinarily` 占的时间比 `a` 长得多，
 * 按词数均分会让长词挤在一起、短词散得太开。
 *
 * 刻意只把词铺在说话区间里、不铺在静音上：均分整段会让词落进中间的静音或
 * 背景音乐里，后面按词定位就会得到「一句跨 20 秒」这种假时间轴。
 */
function tokensOf(transcript: AsrTranscript, intervals: SpeechInterval[]): Token[] {
  const tokens: Token[] = []
  for (const s of transcript.sentences) {
    const raw = (s.words?.length ? s.words.map((w) => w.text) : s.text.split(/\s+/)).filter(Boolean)
    const words = raw.flatMap((w) => w.trim().split(/\s+/)).filter(Boolean)
    if (!words.length) continue

    const regions = intervals
      .map((i) => ({ start: Math.max(i.start, s.begin_time), end: Math.min(i.end, s.end_time) }))
      .filter((r) => r.end > r.start)
    if (!regions.length) {
      regions.push({ start: s.begin_time, end: Math.max(s.end_time, s.begin_time + 200) })
    }

    const speechMs = regions.reduce((a, r) => a + (r.end - r.start), 0)
    const totalChars = words.reduce((a, w) => a + w.length + 1, 0) || 1
    let region = 0
    let cursor = regions[0].start
    for (const w of words) {
      const dur = ((w.length + 1) / totalChars) * speechMs
      while (region < regions.length - 1 && cursor + dur > regions[region].end) {
        region++
        cursor = regions[region].start
      }
      const end = Math.min(cursor + dur, regions[region].end)
      tokens.push({ text: w, startMs: Math.round(cursor), endMs: Math.round(end) })
      cursor = end
    }
  }
  return tokens
}

interface Line {
  text: string
  startMs: number
  endMs: number
}

/**
 * 按静音边界把词分桶 —— 一个桶就是「一口气说出来的一段」。
 *
 * 判据用**词的中点**落在哪个区间：转写的词边界本身有误差，用起点会让偏短的
 * 词掉进上一段静音里，出现「上一句多吃一个词」。
 */
function bucketIntoLines(tokens: Token[], intervals: SpeechInterval[]): Line[] {
  const lines: Line[] = []
  let bucket: Token[] = []
  let idx = 0

  const flush = () => {
    if (!bucket.length) return
    lines.push({
      text: bucket.map((t) => t.text).join(" "),
      startMs: bucket[0].startMs,
      endMs: bucket[bucket.length - 1].endMs,
    })
    bucket = []
  }

  for (const t of tokens) {
    const mid = (t.startMs + t.endMs) / 2
    while (idx < intervals.length - 1 && mid > intervals[idx].end) {
      flush()
      idx++
    }
    bucket.push(t)
  }
  flush()
  return lines
}

// ─── 文本清洗 ─────────────────────────────────────────────────────────────────

interface WordDetail {
  english: string
  chinese: string | null
  pos: string
  /** 音标：模型拿不准时留 null，前端按空处理（不是「一定是 null」） */
  phonetic: string | null
}

function parseJsonArray(text: string): Array<unknown> {
  const trimmed = text
    .trim()
    .replace(/^```(?:json)?/i, "")
    .replace(/```$/, "")
    .trim()
  const start = trimmed.indexOf("[")
  const end = trimmed.lastIndexOf("]")
  if (start < 0 || end < 0) throw new Error(`模型没返回 JSON 数组: ${text.slice(0, 300)}`)
  return JSON.parse(trimmed.slice(start, end + 1)) as Array<unknown>
}

/**
 * 只做「改错字 + 补标点」，**严格 1:1**：行数、行序、词都不能变。
 *
 * 转写的英文必然带三件毛病：专有名词写坏（Peppa → Pepper、Daddy → Bobby）、
 * 大小写标点全丢、术语听错（Muddy Puddles → Muddy paddles）。
 * 之所以不让它顺手分句：一旦它开始合并/拆分，每一行就不再对应一个声学区间，
 * 时间轴立刻失真。
 */
async function fixEnglish(
  env: ReturnType<typeof loadEnv>,
  course: string,
  lines: Line[],
): Promise<string[]> {
  const BATCH = 12
  const out: string[] = []
  for (let i = 0; i < lines.length; i += BATCH) {
    const batch = lines.slice(i, i + BATCH)
    const prompt = [
      `下面是动画《${course}》的一段英语语音识别结果，每行一句。逐行修正。`,
      "",
      "规则：",
      "1. 改正识别错的词，专有名词按该动画官方写法（Peppa Pig、George、Mummy Pig、Daddy Pig、Muddy Puddles 等）。",
      "2. 补上大小写与句末标点（. ? !）。",
      "3. 如果这一行是在句子中间被截断的（话没说完），**不要**在末尾加句点，保持原样或用逗号结尾。",
      "4. **绝不增删词、不合并或拆分句子、不改语序。** 输出行数必须等于输入行数，第 n 行只能对应第 n 行。",
      "",
      "只输出 JSON 字符串数组，不要解释、不要代码块：",
      '["...","..."]',
      "",
      "待修正：",
      ...batch.map((l, j) => `${j + 1}. ${l.text}`),
    ].join("\n")
    let arr: unknown[] = []
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        arr = parseJsonArray(await chat(env, prompt, "qwen-plus"))
        if (arr.length === batch.length) break
        console.log(`\n  ! 修正第 ${i / BATCH + 1} 批返回 ${arr.length}/${batch.length} 条，第 ${attempt} 次重试`)
      } catch (err) {
        arr = []
        console.log(
          `\n  ! 修正第 ${i / BATCH + 1} 批 JSON 不完整（${String((err as Error).message).slice(0, 50)}），第 ${attempt} 次重试`,
        )
      }
    }
    // 对不齐时**回退到原始转写**：没修的那一行保留 ASR 原文。
    // 之前这里是直接抛错，于是「转码上传转写全成功」的一集整集作废
    // （实测 ep06/ep08/ep10 都死在这一行）。
    if (arr.length !== batch.length) {
      console.log(`\n  ! 修正第 ${i / BATCH + 1} 批三次未对齐，对不上的行保留原文`)
    }
    for (let j = 0; j < batch.length; j++) {
      // 模型偶尔会把字符串包成 {en:"..."}，两种都收。
      const item = arr[j]
      out.push(
        typeof item === "string"
          ? item.trim()
          : item && typeof item === "object"
            ? String((item as Record<string, unknown>).en ?? batch[j].text).trim()
            : batch[j].text.trim(),
      )
    }
    process.stdout.write(`  修正 ${Math.min(i + BATCH, lines.length)}/${lines.length}\r`)
  }
  process.stdout.write("\n")
  return out
}

/** 句末标点判定。`...` 不算结束 —— 转写最常在这里给出「被换气截断」的句子。 */
function endsSentence(text: string): boolean {
  if (/\.\.\.$/.test(text.trim())) return false
  return /[.!?]["')\]]?$/.test(text.trim())
}

/**
 * 合句 + 拆句，全部按标点机械做，时间按字符数分摊。
 *
 * 合句：相邻的声学段如果前一段没有句末标点，说明换气切断了句子，接回去
 *      （「Can we…」+「go out?」→「Can we go out?」）。
 * 拆句：一段里如果有多句、或一句超过 11 个词，在标点处切开，时长按字符占比分。
 */
export function mergeAndSplit(lines: Line[], fixed: string[], maxWords = 11, maxMergeWords = 16, gapToleranceMs = 400): Line[] {
  const merged: Line[] = []
  let cur: Line | null = null

  for (let i = 0; i < lines.length; i++) {
    const text = fixed[i] || lines[i].text
    /*
      跨静音不合并（2026-11 修）。

      原来只要前一段没有句末标点就无条件把下一段接上，于是「前一句说完 → 停两秒
      → 后一句」也被并成一句，时间轴再从首到尾按字符数铺满 —— 静音被吸收进时长，
      相邻句变成 `start == 上句 end`，整集的时间码越往后越偏（实测 20 秒就偏 6.9 秒）。

      现在：两段之间的空隙超过 gapToleranceMs 就当成真实停顿，先收掉当前句，
      从下一段重新开始。合并只在「换气切断」这种短空隙里发生（那才是原意）。
    */
    if (cur && lines[i].startMs - cur.endMs > gapToleranceMs) {
      merged.push(cur)
      cur = null
    }
    if (!cur) cur = { text, startMs: lines[i].startMs, endMs: lines[i].endMs }
    else cur = { text: `${cur.text} ${text}`, startMs: cur.startMs, endMs: lines[i].endMs }

    const words = cur.text.split(/\s+/).filter(Boolean).length
    if ((endsSentence(cur.text) && words >= 2) || words >= maxMergeWords) {
      merged.push(cur)
      cur = null
    }
  }
  if (cur) merged.push(cur)

  const out: Line[] = []
  for (const line of merged) {
    const pieces = splitText(line.text, maxWords)
    const totalChars = pieces.reduce((a, p) => a + p.length, 0) || 1
    const span = line.endMs - line.startMs
    let cursor = line.startMs
    for (const piece of pieces) {
      const dur = (piece.length / totalChars) * span
      out.push({ text: piece, startMs: Math.round(cursor), endMs: Math.round(cursor + dur) })
      cursor += dur
    }
  }
  return out
}

/** 先按句末标点切，再把过长的句子按逗号切。 */
function splitText(text: string, maxWords: number): string[] {
  const sentences = text
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean)

  const out: string[] = []
  for (const sentence of sentences) {
    if (sentence.split(/\s+/).filter(Boolean).length <= maxWords) {
      out.push(sentence)
      continue
    }
    // 太长：在逗号处切，攒到约 60% 长度就断开。
    const parts = sentence.split(/(?<=,)\s+/).filter(Boolean)
    if (parts.length === 1) {
      out.push(sentence)
      continue
    }
    let acc = ""
    for (const part of parts) {
      acc = acc ? `${acc} ${part}` : part
      if (acc.split(/\s+/).filter(Boolean).length >= Math.ceil(maxWords * 0.6)) {
        out.push(acc)
        acc = ""
      }
    }
    if (acc) out.push(acc)
  }
  return out
}

/**
 * 收编碎片。
 *
 * 过了 mergeAndSplit 还会剩下几类不该独立成句的碎片，全部是「模型补标点」造成的：
 *   · 换气把句子切断，模型给前半句也补了句点 ——「… you must wear.」+「your boots.」
 *   · 短到没法练的应答句 ——「To play.」「Oh!」「Yes!」
 *   · 上一句以逗号结尾 ——「This is Mummy Pig,」+「and this is Daddy Pig.」
 * 判据是「下一句很短 / 上一句明显没说完」且两句在时间上紧挨着（<500ms）。
 * 不挨着就不合并：中间那段静音是真实的场景切换，合并会让一句话横跨它。
 */
function coalesceFragments(lines: Line[], maxWords = 16): Line[] {
  const out: Line[] = []
  for (const line of lines) {
    const prev = out[out.length - 1]
    if (!prev) {
      out.push(line)
      continue
    }
    const prevText = prev.text.trim()
    const nextText = line.text.trim()
    const words = (s: string) => s.split(/\s+/).filter(Boolean).length
    const total = words(prevText) + words(nextText)
    const gap = line.startMs - prev.endMs
    const prevOpen = /[,;:]$/.test(prevText) || /\.\.\.$/.test(prevText)
    const prevUnfinished = !endsSentence(prevText)
    const startsLower = /^[a-z]/.test(nextText)
    const shortLower = words(nextText) <= 3 && startsLower
    // 三种该接回去的情况：上一句以逗号结尾、上一句明显没说完（且下一句是小写续写）、
    // 下一句短到没法练。没说完的情况放宽到 2 秒——换气长度本来就不固定。
    const shouldMerge =
      (prevOpen && gap <= 2000) || (prevUnfinished && startsLower && gap <= 2000) || (shortLower && gap <= 500)
    if (total <= maxWords && shouldMerge) {
      prev.text = `${prevText.replace(/[,;:]$/, "")} ${nextText}`.replace(/\s+/g, " ").trim()
      prev.endMs = line.endMs
      continue
    }
    out.push(line)
  }
  return out
}

/** 补中文翻译与词表（英文已定稿，这里只要 zh / words）。 */
async function enrich(
  env: ReturnType<typeof loadEnv>,
  sentences: string[],
): Promise<Array<{ zh: string; words: WordDetail[] }>> {
  const BATCH = 12
  // 三路并发：一批 12 句要三十多秒（每句还要出逐词的音标/词性/释义），
  // 串行跑 8 批就是五分钟。这些请求彼此无状态、也不依赖顺序，所以并发 3 路
  // 能把一集从七分钟压到两分半 —— 结果按批次下标回填，输出顺序不变。
  const CONCURRENCY = 3
  const batches: string[][] = []
  for (let i = 0; i < sentences.length; i += BATCH) {
    batches.push(sentences.slice(i, i + BATCH))
  }

  const buildPrompt = (batch: string[]) =>
    [
      "下面是一集英文动画的台词，每行一句。为每行输出中文翻译和词表。",
      "",
      "要求：",
      "1. `zh`：口语化中文，不要翻译腔。",
      "2. `words`：句中每个词一条，`english` 原词形，`chinese` 结合语境的中文释义，`pos` 词性缩写（n./v./adj./adv./pron./prep./conj./det./interj.）。",
      "3. `phonetic`：该词的英式音标，用斜杠包裹（如 /ˈpɛpə/）；虚词也给，实在拿不准就留空字符串 —— 不要编，留空比编错好。",
      "",
      "只输出 JSON 数组，行数必须与输入一致，不要解释、不要代码块：",
      '[{"zh":"...","words":[{"english":"...","chinese":"...","pos":"...","phonetic":"/.../"}]}]',
      "",
      "台词：",
      ...batch.map((l, j) => `${j + 1}. ${l}`),
    ].join("\n")

  const results: Array<Array<{ zh: string; words: WordDetail[] }>> = batches.map(() => [])
  let cursor = 0
  let done = 0

  const runBatch = async (batch: string[], bi: number) => {
    const prompt = buildPrompt(batch)
    let arr: unknown[] = []
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        arr = parseJsonArray(await chat(env, prompt, "qwen-plus"))
        if (arr.length === batch.length) break
        console.log(`\n  ! 翻译第 ${bi + 1} 批返回 ${arr.length}/${batch.length} 条，第 ${attempt} 次重试`)
      } catch (err) {
        // 模型偶尔会把 JSON 截断在半句上。不是数据问题，重发通常就完整。
        arr = []
        console.log(
          `\n  ! 翻译第 ${bi + 1} 批 JSON 不完整（${String((err as Error).message).slice(0, 50)}），第 ${attempt} 次重试`,
        )
      }
    }
    if (arr.length !== batch.length) {
      console.log(`\n  ! 翻译第 ${bi + 1} 批三次未对齐，按位置补齐空行`)
      arr = batch.map((_, j) => arr[j] ?? { zh: "", words: [] })
    }
    results[bi] = arr.map((item) => {
      const rec = item as Record<string, unknown>
      return {
        zh: String(rec.zh ?? "").trim(),
        words: Array.isArray(rec.words)
          ? (rec.words as Array<Record<string, unknown>>)
              .map((w) => ({
                english: String(w.english ?? "").trim(),
                chinese: w.chinese ? String(w.chinese).trim() : null,
                pos: String(w.pos ?? "").trim(),
                // 音标是「五字幕开关」里的一层，缺了整个开关就是空壳，
                // 所以让模型一并给；它拿不准时会留空，前端按空处理。
                phonetic: w.phonetic ? String(w.phonetic).trim() : null,
              }))
              .filter((w) => w.english)
          : [],
      }
    })
    done += batch.length
    process.stdout.write(`  翻译 ${done}/${sentences.length}\r`)
  }

  const worker = async () => {
    for (;;) {
      const bi = cursor++
      if (bi >= batches.length) return
      await runBatch(batches[bi], bi)
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, batches.length) }, () => worker()))
  process.stdout.write("\n")
  return results.flat()
}

/**
 * 用台词写一句剧情简介，填进 `lessons.summary`（详情页课时列表的副标题）。
 *
 * 原先这里直接写课程名，于是整季 52 集的副标题都是「小猪佩奇（Peppa Pig）第一季」——
 * 等于没有简介，还白占两行。台词本来就在手上（英文定稿 + 中文已翻），顺手让模型
 * 概括一句几乎不增加成本。
 *
 * 失败不影响导入：拿不到就回退课程名，宁可副标题难看也不能让整集作废。
 */
async function summarizeEpisode(
  env: ReturnType<typeof loadEnv>,
  course: string,
  title: string,
  pairs: Array<{ en: string; zh: string }>,
): Promise<string> {
  const lines = pairs
    .slice(0, 30)
    .map((p, i) => `${i + 1}. ${p.en}\n   ${p.zh}`)
    .join("\n")
  const prompt = [
    `下面是一集英文动画的台词（中英对照）。课程：${course}；本集标题：${title}。`,
    "",
    "请用 1–2 句中文概括这一集的剧情，写成一门课的课时简介。要求：",
    "1. 以「本集」开头，40–80 个汉字，一句话说完，不要分点。",
    "2. 只写剧情，不评价、不写学习目标、不提「台词」「视频」「动画」这些介质词。",
    "3. 不要剧透结局的最后反转，写到「孩子们一起…」这种程度即可。",
    "4. 直接输出这句话本身，不要引号、不要标题、不要解释。",
    "",
    "台词：",
    lines,
  ].join("\n")
  const text = (await chat(env, prompt, "qwen-plus"))
    .trim()
    .replace(/^["“「']|["”」']$/g, "")
    .replace(/\s+/g, "")
  return text.slice(0, 120)
}

// ─── 主流程 ───────────────────────────────────────────────────────────────────

async function main() {
  const args = parseArgs(process.argv.slice(2))
  const env = loadEnv()
  const work = join(tmpdir(), "typenow-video")
  mkdirSync(work, { recursive: true })

  console.log(`▶ ${args.title}`)

  // 1. 转码
  // slug 带系列前缀（peppa/s1e01、bear/s1e01），中间那层目录必须自己建，
  // 否则 ffmpeg 报 "Error opening output ... No such file or directory"(254)。
  const mp4 = join(work, `${args.slug}.mp4`)
  mkdirSync(dirname(mp4), { recursive: true })
  console.log("  转码 H.264 …")
  transcodeToH264(args.video, mp4, args.scale)
  const durationMs = probeDurationMs(mp4)
  console.log(`  转码完成 ${(durationMs / 1000).toFixed(1)}s`)

  // 2. 视频上 OSS
  let mediaUrl = `https://cdn.typenow.cn/animation/${args.slug}.mp4`
  if (!args.skipUpload) {
    mediaUrl = await ossPut(env, `animation/${args.slug}.mp4`, mp4, "video/mp4")
    console.log(`  视频已上 CDN: ${mediaUrl}`)
  }

  // 3. 抽音轨 + 转写
  const mp3 = join(work, `${args.slug}.mp3`)
  extractAudio(mp4, mp3)
  // ASR_BACKEND=dashscope 可以切回百炼；默认本机 Whisper，不依赖账号余额，
  // 也就省掉「音轨传 OSS → 转完再删」这一步。
  const useLocalAsr = (process.env.ASR_BACKEND ?? "whisper") === "whisper"
  let transcript: AsrTranscript
  if (useLocalAsr) {
    console.log("  转写中（本机 Whisper）…")
    transcript = transcribeLocal(mp3)
  } else {
    const audioKey = `animation/_asr/${args.slug}.mp3`
    const audioUrl = args.skipUpload
      ? `https://cdn.typenow.cn/${audioKey}`
      : await ossPut(env, audioKey, mp3, "audio/mpeg")
    console.log("  转写中 …")
    try {
      transcript = await transcribe(env, audioUrl)
    } finally {
      // 音轨只是中间产物，转写完就删；视频本身留在 CDN。
      if (!args.skipUpload) await ossDelete(env, audioKey)
    }
  }
  console.log(`  转写得到 ${transcript.sentences.length} 段`)

  // 4. 静音边界 → 声学分段
  const intervals = detectSpeechIntervals(mp3)
  const tokens = tokensOf(transcript, intervals)
  const buckets = bucketIntoLines(tokens, intervals)
  console.log(`  静音边界 ${intervals.length} 个 → 声学段 ${buckets.length} 个`)

  // 5. 修正错字（1:1）
  const fixed = await fixEnglish(env, args.course, buckets)

  // 6. 机械合句/拆句 —— 不做模糊对齐，句子的时间直接由所辖声学段相加得出
  const lines = coalesceFragments(mergeAndSplit(buckets, fixed))
  const longest = Math.max(...lines.map((l) => l.text.length))
  console.log(
    `  合句/拆句后 ${lines.length} 句，平均 ${(durationMs / 1000 / lines.length).toFixed(2)}s 一句，最长 ${longest} 字符`,
  )

  // 7. 翻译与词表
  const details = await enrich(
    env,
    lines.map((l) => l.text),
  )

  // 8. 组装 canonical（字段与 import-animation-course.ts 的输入约定一致，
  //    这样 import-animation-course.ts 不需要区分数据来源）
  const sentences = lines.map((line, i) => ({
    english: line.text,
    chinese: details[i].zh,
    words: details[i].words.length
      ? details[i].words
      : line.text.split(/\s+/).map((w) => ({ english: w, chinese: null, pos: "", phonetic: null })),
    startMs: line.startMs,
    endMs: line.endMs,
    sortOrder: i + 1,
    dependencyAnalysis: null,
    sentenceStructure: null,
  }))

  // 时间轴自检：必须严格递增、不重叠，否则「播完即停」会卡住或跳句。
  for (let i = 1; i < sentences.length; i++) {
    const prev = sentences[i - 1]
    const cur = sentences[i]
    if (cur.startMs < prev.endMs) cur.startMs = prev.endMs
    if (cur.endMs <= cur.startMs) cur.endMs = cur.startMs + 300
  }

  // 9. 课时简介
  let summary = args.course
  try {
    const generated = await summarizeEpisode(
      env,
      args.course,
      args.title,
      lines.map((l, i) => ({ en: l.text, zh: details[i].zh })),
    )
    if (generated.length >= 20) summary = generated
    else console.log(`   ⚠ 简介过短，回退课程名：${generated}`)
  } catch (e) {
    console.log(`   ⚠ 简介生成失败，回退课程名：${e instanceof Error ? e.message : e}`)
  }

  const out = {
    course: {
      title: args.course,
      description: `${args.course} 动画跟练`,
      categoryKey: "animation",
      subCategoryKey: args.course.toLowerCase().replace(/[^a-z0-9]+/g, "_"),
    },
    lessons: [
      {
        title: args.title,
        summary,
        mediaUrl,
        durationMs,
        sentences,
      },
    ],
  }

  writeFileSync(args.out, JSON.stringify(out, null, 1))
  console.log(`✅ ${sentences.length} 句 / ${(durationMs / 1000).toFixed(1)}s → ${args.out}`)
  console.log(`   简介：${summary}`)
  console.log(`   下一步：DATABASE_URL=... npx tsx scripts/import-animation-course.ts ${args.out}`)
}

/*
  只有被直接执行时才跑 main()。
  否则 `import { mergeAndSplit }` 会顺手跑完整条流水线（还会 process.exit(1)），
  测试里表现为「process.exit unexpectedly called」。
*/
if (process.argv[1]?.includes("build-course-from-video")) {
  main().catch((e) => {
    console.error("❌", e instanceof Error ? e.message : e)
    process.exit(1)
  })
}
