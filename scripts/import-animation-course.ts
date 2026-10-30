#!/usr/bin/env tsx
/**
 * 导入一门「动画跟练」视频课。
 *
 * 用法：
 *   npx tsx scripts/import-animation-course.ts <course.json> [--dry]
 *
 * 输入格式见 scripts/convert-julebu-video.ts 的输出（course + lessons[]，
 * 每个 lesson 带 mediaUrl / durationMs / sentences[]，每句带 startMs / endMs）。
 *
 * 幂等策略（可以反复跑同一个文件修数据）：
 *   · 课程按「标题 + categoryKey='animation'」认领，已有则复用、更新描述与封面
 *   · 课集按「courseId + 标题」认领，已有则复用、更新 mediaUrl / durationMs
 *   · 句子的做法是**整课重灌**：先按 lessonId 硬删该课全部句子，再批量插入。
 *     为什么是硬删而不是软删：软删会把行留在表里，而 sentences 的
 *     search_text 是 STORED 生成列、FULLTEXT 索引也跟着留 —— 重灌三次就有
 *     三份同文句子参与全库搜索。视频课的句子在导入阶段还没有任何用户数据
 *     挂上去（收藏/练习记录都以 sentence.id 为外键），所以这里硬删是安全的。
 *     ⚠️ 一旦某门课上线并有人练过，就**不要**再对该课跑本脚本 —— 句子 id
 *     会变，练习记录里的 sentence id 会指向不存在的行。
 */

import { config } from "dotenv"
import { join, dirname } from "path"
import { fileURLToPath } from "url"
import { readFileSync } from "fs"
import { drizzle } from "drizzle-orm/mysql2"
import mysql from "mysql2/promise"
import { and, eq } from "drizzle-orm"

const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)

config({ path: join(__dirname, "..", ".env.local") })

import { courses, lessons, sentences, sentenceTimelines } from "../src/lib/db/schema"

interface Word {
  english: string
  chinese: string | null
  pos: string
  phonetic: { uk: string; us: string } | null
}

interface ImportSentence {
  english: string
  chinese: string
  words?: Word[]
  startMs: number
  endMs: number
  sortOrder?: number
  dependencyAnalysis?: unknown
  sentenceStructure?: unknown
}

interface ImportLesson {
  title: string
  summary?: string
  mediaUrl: string
  posterUrl?: string
  durationMs: number
  sentences: ImportSentence[]
}

interface ImportCourse {
  course: {
    title: string
    description?: string
    coverUrl?: string
    categoryKey?: string
    subCategoryKey?: string
  }
  lessons: ImportLesson[]
}

/** 句子的词数按「空格分词」算，和练习页的逐词输入框数量必须一致。 */
function countWords(english: string): number {
  return english.split(/\s+/).filter(Boolean).length
}

/**
 * 从 media_url 里抠出「季 + 集」当排序号。
 *
 * 本仓库的媒体对象名统一是 `animation/<系列>/s<季>e<集>-<短名>.mp4` 或
 * `animation/<系列>/s<季>e<集>.mp4`（见 build-course-from-video.ts 的 --slug）。
 * 同一门课就是同一季，所以用 `季 * 100 + 集` 排序既单调又跨季可比 —— 将来
 * 真把两季塞进一门课也不会串。
 *
 * 抠不出来（比如《美猴王》那种 `journey-west-s1e01.mp4` 之外的命名）就退回
 * 数组下标，宁可顺序不准也不能让导入失败。
 */
function sortOrderFromMediaUrl(mediaUrl: string | undefined, fallback: number): number {
  const m = /s(\d{1,2})e(\d{1,3})/i.exec(mediaUrl ?? "")
  if (!m) return fallback
  const season = Number(m[1])
  const episode = Number(m[2])
  if (!Number.isFinite(season) || !Number.isFinite(episode)) return fallback
  return season * 100 + episode
}

async function main() {
  const args = process.argv.slice(2)
  const file = args.find((a) => !a.startsWith("--"))
  const dry = args.includes("--dry")

  if (!file) {
    console.error("用法: tsx scripts/import-animation-course.ts <course.json> [--dry]")
    process.exit(1)
  }

  const payload = JSON.parse(readFileSync(file, "utf8")) as ImportCourse
  const categoryKey = payload.course.categoryKey ?? "animation"

  if (dry) {
    console.log(`[dry] 课程「${payload.course.title}」`)
    for (const lesson of payload.lessons) {
      const longest = Math.max(...lesson.sentences.map((s) => s.english.length))
      console.log(
        `  · ${lesson.title}  ${lesson.sentences.length} 句  ` +
          `${(lesson.durationMs / 1000).toFixed(1)}s  最长句 ${longest} 字符  → ${lesson.mediaUrl}`,
      )
    }
    return
  }

  const pool = mysql.createPool(process.env.DATABASE_URL!)
  const db = drizzle(pool, { schema: { courses, lessons, sentences }, mode: "default" })

  try {
    // ── 课程 ──────────────────────────────────────────────────────────────
    const [existingCourse] = await db
      .select({ id: courses.id, coverUrl: courses.coverUrl })
      .from(courses)
      .where(and(eq(courses.title, payload.course.title), eq(courses.categoryKey, categoryKey)))
      .limit(1)

    let courseId: string
    if (existingCourse) {
      courseId = existingCourse.id
      await db
        .update(courses)
        .set({
          description: payload.course.description ?? null,
          /**
           * 封面只在 JSON 里带了才覆盖。
           *
           * 队列是一条一条导入的：同一门课的第 2…52 集每次都会再跑一遍这段
           * update，而 build 出的 JSON 里根本没有 coverUrl（封面是另外用
           * scripts/upload-covers-oss.ts 写到 OSS 上的），于是 `?? null` 会把
           * 已经回填好的 CDN 地址一次次抹成 null —— 实测整季的封面会凭空消失。
           */
          coverUrl: payload.course.coverUrl ?? existingCourse.coverUrl ?? null,
          contentType: "video",
          subCategoryKey: payload.course.subCategoryKey ?? null,
          isPublished: 1,
        })
        .where(eq(courses.id, courseId))
      console.log(`↻ 复用课程 ${courseId}`)
    } else {
      courseId = crypto.randomUUID()
      await db.insert(courses).values({
        id: courseId,
        title: payload.course.title,
        description: payload.course.description ?? null,
        coverUrl: payload.course.coverUrl ?? null,
        contentType: "video",
        categoryKey,
        subCategoryKey: payload.course.subCategoryKey ?? null,
        isPublished: 1,
        source: "official",
        sourceName: "官方",
      })
      console.log(`+ 新建课程 ${courseId}`)
    }

    // ── 课集 ──────────────────────────────────────────────────────────────
    for (const [index, lesson] of payload.lessons.entries()) {
      /**
       * 排序号取自 media_url 里的集号（`…/peppa/s1e07-xxx.mp4`）。
       *
       * 原先写的是 `index + 1`，但这条流水线**一个 JSON 只有一集**
       * （build-course-from-video.ts 每集单独产出一个文件），于是整季 52 集
       * 全是 sortOrder = 1 —— 详情页 `orderBy(asc(sortOrder))` 拿到的是
       * 全等的键，目录顺序就退化成 MySQL 的返回顺序，重灌一次还会变。
       */
      const sortOrder = sortOrderFromMediaUrl(lesson.mediaUrl, index + 1)
      const [existingLesson] = await db
        .select({ id: lessons.id })
        .from(lessons)
        .where(and(eq(lessons.courseId, courseId), eq(lessons.title, lesson.title)))
        .limit(1)

      let lessonId: string
      if (existingLesson) {
        lessonId = existingLesson.id
        await db
          .update(lessons)
          .set({
            summary: lesson.summary ?? null,
            mediaUrl: lesson.mediaUrl,
            posterUrl: lesson.posterUrl ?? null,
            durationMs: lesson.durationMs,
            sortOrder,
          })
          .where(eq(lessons.id, lessonId))
      } else {
        lessonId = crypto.randomUUID()
        await db.insert(lessons).values({
          id: lessonId,
          courseId,
          title: lesson.title,
          summary: lesson.summary ?? null,
          mediaUrl: lesson.mediaUrl,
          posterUrl: lesson.posterUrl ?? null,
          durationMs: lesson.durationMs,
          sortOrder,
        })
      }

      // ── 句子（整课重灌）────────────────────────────────────────────────
      // 时间轴在旁表 sentence_timelines，删句子之前先删它 —— 两张表没有外键
      // （原因见 schema.ts 的注释），一致性靠这里保证。
      await db.delete(sentenceTimelines).where(eq(sentenceTimelines.lessonId, lessonId))
      await db.delete(sentences).where(eq(sentences.lessonId, lessonId))

      const rows = lesson.sentences.map((s, i) => {
        /**
         * 词表兜底：转换脚本正常情况下会带上 words（来自句乐部的 wordDetails）。
         * 万一没有（比如用户后续自己提供文本），就用空格分词生成一份**只有
         * 英文**的词表 —— 释义留空由后台补，但 `words` 不能为空：练习页的
         * 逐词输入框个数是照着 `words.length` 渲染的，空了就一句都敲不了。
         */
        const words: Word[] =
          s.words && s.words.length > 0
            ? s.words
            : s.english
                .split(/\s+/)
                .filter(Boolean)
                .map((w) => ({ english: w, chinese: null, pos: "", phonetic: null }))

        return {
          id: crypto.randomUUID(),
          lessonId,
          english: s.english,
          chinese: s.chinese,
          words,
          wordsCount: countWords(s.english),
          sortOrder: s.sortOrder ?? i + 1,
          dependencyAnalysis: (s.dependencyAnalysis ?? null) as never,
          sentenceStructure: (s.sentenceStructure ?? null) as never,
        }
      })

      // 分批插入：一句一行、一项目几千句时单条 INSERT 会超过 max_allowed_packet。
      const CHUNK = 200
      for (let i = 0; i < rows.length; i += CHUNK) {
        await db.insert(sentences).values(rows.slice(i, i + CHUNK))
      }

      // 时间轴单独一批写进旁表。`startMs/endMs` 缺失的句子直接跳过（不是写 0）：
      // 0 是合法时间点，写进去会让下游分不清「没有时间轴」和「从 0 开始」。
      const timelines = lesson.sentences
        .map((s, i) => ({ s, id: rows[i].id }))
        .filter(({ s }) => typeof s.startMs === "number" && typeof s.endMs === "number")
        .map(({ s, id }) => ({
          sentenceId: id,
          lessonId,
          startMs: Math.round(s.startMs),
          endMs: Math.round(s.endMs),
        }))
      for (let i = 0; i < timelines.length; i += CHUNK) {
        await db.insert(sentenceTimelines).values(timelines.slice(i, i + CHUNK))
      }

      console.log(`  · ${lesson.title}: ${rows.length} 句`)
    }

    console.log("✅ 完成")
  } finally {
    await pool.end()
  }
}

main().catch((err) => {
  // drizzle 的 DrizzleQueryError 把 MySQL 真正的报错藏在 cause 里，
  // 直接 console.error(err) 只会打出一大坨 SQL 和参数，看不到原因。
  console.error(String(err?.message ?? err))
  if (err?.cause) console.error("cause:", err.cause?.message ?? err.cause)
  process.exit(1)
})
