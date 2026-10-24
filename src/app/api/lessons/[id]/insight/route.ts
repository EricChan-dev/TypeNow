import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { courses, lessons, sentences } from "@/lib/db/schema"
import { and, eq, sql } from "drizzle-orm"
import { withAiQuota } from "@/lib/ai-quota"
import { aliveCourse, aliveLesson } from "@/lib/soft-delete"
import { selectPhrases, selectVocab, type VocabRow } from "@/lib/lesson-insight"
import { buildFillPrompt, validateFillResult, type FillSentenceInput } from "@/lib/lesson-fill"
import { llmCall } from "@/lib/llm"

/**
 * 单课节的「学习要点」：核心词汇 + 核心短语（+ 缺数据时的句子级懒生成）。
 *
 * ── 为什么是懒加载的独立接口 ─────────────────────────────────────────────────
 *
 * 词汇/短语是从 sentences 的 JSON 列（words / chunks / dependency_analysis）
 * 用 JSON_TABLE 现场聚合的，实测单课节 ~43ms、整门 26 课的课 ~195ms，
 * 而生产库有 596 课节的课程——全量随详情页下发既慢又绝大多数用不上
 * （用户通常只展开一两个课节）。所以详情接口只给课节骨架，
 * 展开哪个课节才请求哪个。
 *
 * ── 数据形态 ────────────────────────────────────────────────────────────────
 *
 * 课节级的四块内容（词汇/短语/语法点/复杂度）里，库里没有课节级 AI 分析
 * 产物列。按用户决议（m20696）：词汇、短语从已有 JSON 派生，
 * 语法点、句子复杂度返回 null 占位（前端渲染「暂未生成」），不造假数据。
 *
 * 派生优先级：
 * · 词汇 —— sentences.words（覆盖 72.5%），词频 + 文档数排序，
 *   过滤虚词/短词在 lib/lesson-insight 的 selectVocab（有单测）。
 * · 短语 —— 优先 sentences.chunks（覆盖仅 5% 但是意群切分，质量高）；
 *   没有 chunks 数据时退回 dependency_analysis.nodes[].phrase
 *   （覆盖 57%，质量参差，靠 selectPhrases 的清洗规则挡脏串）。
 *
 * ── 句子级懒生成（决议 m01553/m01554）─────────────────────────────────────
 *
 * 教材同步新课的句子只有原文，words/chunks 全 NULL：词汇/短语派生不出、
 * 学习计划按 isNotNull(sentences.words) 过滤会整门缺席。按「首次被使用时
 * 实时生成，后续用户命中缓存」的策略：本接口发现课节内还有句子缺 words
 * 时，取前 12 句调 LLM 生成 words+chunks 并**写回 sentences 列**（列即缓存），
 * 然后重新派生返回。生成失败不阻塞（返回当前派生结果，下次展开自然重试）；
 * 同课节并发展开用进程内 in-flight Map 去重。语法点/复杂度仍走 /api/lessons/[id]/ai。
 */
async function handleGet(
  _: Request,
  { params }: { params: Promise<{ id: string }> },
  session: { userId: string },
) {
  try {
    if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

    const { id } = await params
    // 与 /api/courses/sentences 同一道门：课节必须活着且属于已发布课程
    const [lesson] = await db
      .select({ id: lessons.id })
      .from(lessons)
      .innerJoin(courses, eq(lessons.courseId, courses.id))
      .where(and(eq(lessons.id, id), eq(courses.isPublished, 1), aliveCourse, aliveLesson))
      .limit(1)
    if (!lesson) return NextResponse.json({ error: "课时不存在或未发布" }, { status: 404 })

    let { vocab, phrases } = await deriveInsight(db, id)

    // ── 懒生成：课节内还有句子缺 words 就先补一批再重新派生 ────────────────
    try {
      if ((await countMissingWords(db, id)) > 0) {
        const filled = await fillOnce(db, id, session.userId)
        if (filled) {
          const again = await deriveInsight(db, id)
          vocab = again.vocab
          phrases = again.phrases
        }
      }
    } catch (e) {
      // 懒生成是增强路径，任何失败都不影响本次返回已派生的内容
      console.error("[lessons/[id]/insight fill]", e instanceof Error ? e.message.slice(0, 200) : e)
    }

    return NextResponse.json({
      vocab,
      phrases,
      // 占位（m20696 决议）：语法点与句子复杂度是课节级 AI 分析，走 /ai 接口；
      // 这里返回 null 让前端渲染「暂未生成」而不是编一个。
      grammar: null,
      complexity: null,
    })
  } catch (e) {
    console.error("[lessons/[id]/insight GET]", e)
    return NextResponse.json({ error: "server_error" }, { status: 500 })
  }
}

// ─── 派生 ─────────────────────────────────────────────────────────────────────

/** 模块级 db 可空（未配置 DB 时为 null）；GET 里的判空收窄后传给下面各助手。 */
type InsightDb = NonNullable<typeof db>

async function deriveInsight(dbo: InsightDb, lessonId: string): Promise<{
  vocab: ReturnType<typeof selectVocab>
  phrases: ReturnType<typeof selectPhrases>
}> {
  // ── 词汇：JSON_TABLE 摊平 words，按 (词, 词性) 聚合 ─────────────────────
  // docs = 出现在几个句子里。selectVocab 先按 docs 再按 count 排——
  // 一词在单句里刷 8 次（歌词课）不如分布在 5 句里能代表这一课。
  // 软删除过滤用字面量 s.deleted_at IS NULL 而不是 aliveSentence 片段：
  // 片段渲染成限定名 `sentences`.`deleted_at`，而这里的表别名是 s，
  // MySQL 里表一旦取了别名原表名即失效（ER_BAD_FIELD_ERROR，实测踩过）。
  // drizzle 0.45 的 mysql2 db.execute 返回的是 mysql2 的原始二元组
  // [rows, fields]（MySql2PreparedQuery.execute 里 raw 分支 `return res`，
  // `result[0]` 即行数组）——解构一层拿 rows。
  const [vocabRaw] = (await dbo.execute(sql`
    SELECT w.english AS word, COALESCE(w.pos, '') AS pos,
           COUNT(*) AS n, COUNT(DISTINCT s.id) AS docs
    FROM sentences s,
      JSON_TABLE(s.words, '$[*]' COLUMNS (
        english VARCHAR(80) PATH '$.english',
        pos VARCHAR(30) PATH '$.pos'
      )) AS w
    WHERE s.lesson_id = ${lessonId} AND s.deleted_at IS NULL
      AND s.words IS NOT NULL
      AND w.english IS NOT NULL AND CHAR_LENGTH(w.english) > 2
    GROUP BY w.english, w.pos
    LIMIT 500
  `)) as unknown as [Array<{ word: string; pos: string; n: number; docs: number }>]

  const vocabRows: VocabRow[] = (vocabRaw ?? []).map((r) => ({
    word: r.word,
    pos: r.pos,
    count: Number(r.n),
    docs: Number(r.docs),
  }))
  const vocab = selectVocab(vocabRows, 20)

  // ── 短语：chunks 优先，dependency nodes 兜底 ────────────────────────────
  const [chunkRaw] = (await dbo.execute(sql`
    SELECT c.text AS phrase, s.english AS sentence, COUNT(*) AS n
    FROM sentences s,
      JSON_TABLE(s.chunks, '$[*]' COLUMNS (
        text VARCHAR(200) PATH '$.text'
      )) AS c
    WHERE s.lesson_id = ${lessonId} AND s.deleted_at IS NULL
      AND s.chunks IS NOT NULL AND c.text IS NOT NULL
    GROUP BY c.text, s.english
    LIMIT 500
  `)) as unknown as [Array<{ phrase: string; sentence: string | null; n: number }>]

  let phraseRows = (chunkRaw ?? []).map((r) => ({
    phrase: r.phrase,
    count: Number(r.n),
    sentence: r.sentence ?? undefined,
  }))

  if (phraseRows.length === 0) {
    const [nodeRaw] = (await dbo.execute(sql`
      SELECT n.phrase AS phrase, s.english AS sentence, COUNT(*) AS cnt
      FROM sentences s,
        JSON_TABLE(s.dependency_analysis, '$.nodes[*]' COLUMNS (
          phrase VARCHAR(200) PATH '$.phrase'
        )) AS n
      WHERE s.lesson_id = ${lessonId} AND s.deleted_at IS NULL
        AND s.dependency_analysis IS NOT NULL
        AND n.phrase IS NOT NULL AND CHAR_LENGTH(n.phrase) > 2
      GROUP BY n.phrase, s.english
      LIMIT 500
    `)) as unknown as [Array<{ phrase: string; sentence: string | null; cnt: number }>]
    phraseRows = (nodeRaw ?? []).map((r) => ({
      phrase: r.phrase,
      count: Number(r.cnt),
      sentence: r.sentence ?? undefined,
    }))
  }

  const phrases = selectPhrases(phraseRows, 8)
  return { vocab, phrases }
}

// ─── 句子级懒生成 ─────────────────────────────────────────────────────────────

/** 课节内还缺 words 的句子数。 */
async function countMissingWords(dbo: InsightDb, lessonId: string): Promise<number> {
  const [rows] = (await dbo.execute(sql`
    SELECT COUNT(*) AS c FROM sentences
    WHERE lesson_id = ${lessonId} AND deleted_at IS NULL AND words IS NULL
  `)) as unknown as [Array<{ c: number | string }>]
  return Number(rows?.[0]?.c ?? 0)
}

/**
 * 取课节内前 12 句缺 words 的句子（LIMIT 用字面量 12，mysql2 对 LIMIT
 * 绑定参数有 quirk，写死最稳；12 = lib/lesson-fill 的 FILL_BATCH_SIZE），
 * 调 LLM 生成 words+chunks 并写回 sentences 列。
 * words 校验失败的句子不写（保持 NULL），下次展开自然重试。
 */
async function fillLessonWords(dbo: InsightDb, lessonId: string, userId: string): Promise<boolean> {
  const [rows] = (await dbo.execute(sql`
    SELECT id, english, chinese FROM sentences
    WHERE lesson_id = ${lessonId} AND deleted_at IS NULL AND words IS NULL
    ORDER BY sort_order
    LIMIT 12
  `)) as unknown as [Array<{ id: string; english: string; chinese: string | null }>]
  const batch: FillSentenceInput[] = (rows ?? []).map((r) => ({
    id: r.id,
    english: r.english,
    chinese: r.chinese ?? null,
  }))
  if (batch.length === 0) return false

  const prompt = buildFillPrompt(batch)
  let raw: string
  try {
    raw = await llmCall({
      systemPrompt: prompt.systemPrompt,
      userMessage: prompt.userMessage,
      // 与 lesson-insight / knowledge-analyze 同档：标注类任务要稳定
      temperature: 0.3,
      feature: "lesson-words-fill",
      userId,
    })
  } catch (e) {
    console.error(
      "[lessons/[id]/insight fill] llmCall failed:",
      e instanceof Error ? e.message.slice(0, 200) : e,
    )
    return false
  }

  const results = validateFillResult(raw, batch)
  let ok = 0
  for (const s of batch) {
    const r = results.get(s.id)
    if (!r) continue
    // analyze-chunks.ts:181 同款写法：drizzle 对 JSON 列自动序列化数组
    await dbo.update(sentences).set({ words: r.words, chunks: r.chunks }).where(eq(sentences.id, s.id))
    ok += 1
  }
  return ok > 0
}

/**
 * 同课节并发展开的去重：第一个请求发起生成，其余等同一个 Promise。
 * 跨进程的并发最多各调一次 LLM，写回内容同构、互相覆盖无害。
 */
const fillInFlight = new Map<string, Promise<boolean>>()

function fillOnce(dbo: InsightDb, lessonId: string, userId: string): Promise<boolean> {
  const p = fillInFlight.get(lessonId)
  if (p) return p
  const task = fillLessonWords(dbo, lessonId, userId).finally(() => {
    fillInFlight.delete(lessonId)
  })
  fillInFlight.set(lessonId, task)
  return task
}

/**
 * 登录 + 配额由 withAiQuota 统一把关（见 lib/ai-quota）。
 * 本接口命中缓存时零成本，未命中就调模型；不设额度时，登录用户遍历 id
 * 即可把整库内容逐条生成一遍。
 */
export const GET = withAiQuota<{ id: string }>("lesson-insight", handleGet)
