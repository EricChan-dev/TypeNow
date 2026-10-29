#!/usr/bin/env tsx
/**
 * 把句乐部 `courses.findPracticeCandidates` 的原始响应对齐成我们的导入格式。
 *
 * 用法：
 *   npx tsx scripts/convert-julebu-video.ts <candidates.json> <out.json> [mediaUrl]
 *
 * 为什么要这一步，而不是让导入脚本直接吃句乐部响应：
 *   1. 句乐部的正文里**混了不可见的零宽水印字符**（U+200C/D、U+2061~2064）。
 *      实测它被插在原有的空格位置上，例如
 *      `"beginning " + 一串水印 + "of"`。所以正确做法是**整段删除**水印
 *      再收拢空格 —— 若改成「替换成一个空格」，会得到 `beginning  of`
 *      这种双空格，按空格切词就会多出一个空 token。本脚本两种都试过，
 *      删除是唯一能让 token 数与 wordDetails 对齐的。
 *   2. 句乐部的时间轴单位是**秒的浮点**（2.292 / 6.058），我们要毫秒整数。
 *   3. 它的 `english` / `content` 两份正文都可能被水印污染，而
 *      `wordDetails[]` 是干净的词条。正文一律以「去水印后的 content」为准，
 *      词表以 wordDetails 为准，两者交叉兜底。
 *
 * 本脚本**不联网**：输入是已经抓下来的响应 JSON。抓取那一步需要浏览器内
 * 生成的 x-signature，放在仓库里没有意义（也涉及对方站点的使用条款）。
 */

import { readFileSync, writeFileSync } from "fs"

interface JulebuWordDetail {
  word: string
  pos: string
  definition?: string
  phonetic?: { uk?: string; us?: string }
}

interface JulebuStatement {
  id: string
  /** 指向 sentences[] 里的那一句。**不是** statement 自己的 id —— 用错会静默丢词表。 */
  sentenceId: string
  order: number
  chinese: string
  english: string
  soundmark?: string
  startTime: number
  endTime: number
}

interface JulebuSentence {
  id: string
  content: string
  english: string
  chinese: string
  sortOrder: number
  wordDetails?: JulebuWordDetail[]
  dependencyAnalysis?: unknown
  sentenceStructure?: unknown
}

interface JulebuCandidates {
  course: {
    id: string
    title: string
    description?: string
    mediaUrl?: string
    video?: string
    coursePackId: string
  }
  statements: JulebuStatement[]
  sentences: JulebuSentence[]
}

/**
 * 零宽 / 隐形字符。U+061C 等阿拉伯控制符也一并收进来，它们在文本里同样不可见。
 * 不要用 `\s` 代替：`\s` 不匹配这些码位，水印会整段漏过。
 */
const INVISIBLE = /[\u200B-\u200F\u2060-\u2064\u061C\uFEFF]+/g

function clean(text: string): string {
  return (
    text
      .replace(INVISIBLE, "")
      .replace(/[ \t]{2,}/g, " ")
      // 句乐部给的正文里标点前后各带一个空格（"sun , the moon"）。这是它
      // 按 token 拼句留下的痕迹，不是排版意图 —— 直接上屏会显得很脏。
      // 只收拢逗号/句号/问叹号/冒号；撇号（don ' t → don't）同样收拢。
      .replace(/\s+([,.;:!?])/g, "$1")
      .replace(/([,;:!?])(?=[A-Za-z])/g, "$1 ")
      .replace(/\s+'/g, "'")
      .trim()
  )
}

function toMs(seconds: number): number {
  return Math.round(seconds * 1000)
}

/**
 * 递归清洗任意 JSON 结构里的**所有字符串**。
 *
 * 为什么需要：`dependencyAnalysis` 里除了我们真正要用的 edges/nodes 之外，
 * 还夹着上游自己拼的展示串（`node.phrase`、`dependencyAnalysis.sentence`），
 * 这些串**同样带着零宽水印**，而且位置和正文不一样 —— 它们是在空格处插入，
 * 所以「未清洗」在界面上表现为句法和正文对不上（切词多出空洞），但肉眼看不出
 * 有多余字符。只清 english/chinese 会漏掉这一整块。
 *
 * 只对字符串做处理，数组/对象结构原样保留 —— 树形依赖的 id/head_id 引用不能动。
 */
function deepClean<T>(value: T): T {
  if (typeof value === "string") return clean(value) as unknown as T
  if (Array.isArray(value)) return value.map((v) => deepClean(v)) as unknown as T
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = deepClean(v)
    }
    return out as unknown as T
  }
  return value
}

function main() {
  const [, , inPath, outPath, mediaUrlArg] = process.argv
  if (!inPath || !outPath) {
    console.error("用法: tsx scripts/convert-julebu-video.ts <candidates.json> <out.json> [mediaUrl]")
    process.exit(1)
  }

  const raw = JSON.parse(readFileSync(inPath, "utf8")) as JulebuCandidates
  const course = raw.course

  const byId = new Map(raw.sentences.map((s) => [s.id, s]))
  const statements = [...raw.statements].sort((a, b) => a.order - b.order)

  let ms = 0
  if (raw.statements.length) {
    ms = toMs(Math.max(...raw.statements.map((s) => s.endTime)))
  }

  const sentences = statements.map((st, i) => {
    const detail = byId.get(st.sentenceId)
    const english = clean(detail?.content ?? st.english)
    const words = (detail?.wordDetails ?? []).map((w) => ({
      english: clean(w.word),
      chinese: w.definition ? clean(w.definition) : null,
      pos: w.pos,
      phonetic: w.phonetic?.uk || w.phonetic?.us
        ? { uk: w.phonetic.uk ?? "", us: w.phonetic.us ?? "" }
        : null,
    }))

    return {
      english,
      chinese: clean(st.chinese),
      words,
      // 秒 → 毫秒。句乐部的 startTime 是「该句开头第一个音节」，endTime 是
      // 最后一个音节结束，两者之差就是这段该播多久。
      startMs: toMs(st.startTime),
      endMs: toMs(st.endTime),
      sortOrder: i + 1,
      dependencyAnalysis: detail?.dependencyAnalysis ? deepClean(detail.dependencyAnalysis) : null,
      sentenceStructure: detail?.sentenceStructure ?? null,
    }
  })

  // 自检：时间轴必须严格递增且不重叠，否则「播完即停」会卡死或跳过句子。
  for (let i = 1; i < sentences.length; i++) {
    const prev = sentences[i - 1]
    const cur = sentences[i]
    if (cur.startMs < prev.endMs) {
      console.warn(
        `⚠️ 第 ${i + 1} 句起点 ${cur.startMs}ms 早于上一句终点 ${prev.endMs}ms，已夹到上一句终点`,
      )
      cur.startMs = prev.endMs
    }
    if (cur.endMs <= cur.startMs) cur.endMs = cur.startMs + 300
  }

  const empty = sentences.filter((s) => !s.english).length
  if (empty) console.warn(`⚠️ 有 ${empty} 句正文为空（水印清洗后没有内容）`)

  const out = {
    course: {
      title: clean(course.title),
      description: clean(course.description ?? ""),
      /** 与既有文本课隔离，动画跟练列表只查这一个 key。 */
      categoryKey: "animation",
      subCategoryKey: "little_fox",
    },
    lessons: [
      {
        title: clean(course.title),
        summary: clean(course.description ?? ""),
        mediaUrl: mediaUrlArg ?? clean(course.mediaUrl ?? course.video ?? ""),
        durationMs: ms,
        sentences,
      },
    ],
  }

  writeFileSync(outPath, JSON.stringify(out, null, 1))
  console.log(
    `✅ ${sentences.length} 句 / 时长 ${(ms / 1000).toFixed(1)}s → ${outPath}` +
      `\n   平均 ${(ms / Math.max(1, sentences.length) / 1000).toFixed(2)}s 一句`,
  )
}

main()
