// 学习练习 session 拉取：两种模式共用一条 GET。
//   mode=unit&lessonId=…  → 该单元里「还没学过」的新词 ≤15（首次作答时才入库）
//   mode=review           → 到期词 ≤20，按 next_review_at 升序（最久没排期的先来）
// 释义/音标三层兜底：word_dictionary_cache → sentences.words JSON → 空（前端显示 —）。
import { NextRequest, NextResponse } from "next/server"
import { getSession } from "@/lib/auth/session"
import { db } from "@/lib/db"
import {
  lessons,
  sentences,
  studyPlanWords,
  studyPlans,
  wordDictionaryCache,
} from "@/lib/db/schema"
import { and, asc, eq, gt, inArray, isNotNull, isNull, lte, sql } from "drizzle-orm"
import {
  metaFromCourseSentences,
  normalizeWordToken,
  phoneticPair,
  resolveFreeOrder,
  type FreeOrder,
  type SentenceWordsRow,
  type WordMeta,
} from "@/lib/study-plan"
import { wrapPhonetic } from "@/lib/dict-display"

const UNIT_BATCH = 15
const REVIEW_BATCH = 20
// 批次 C：错词强化每次 ≤20（与到期复习同量级，防一次背不动）；
// 自由练习 count 默认 20、上限 100（规格「全部」=100）。
const WRONG_BATCH = 20
const FREE_DEFAULT_COUNT = 20
const FREE_MAX_COUNT = 100

/** sentences.words JSON 现算：有序去重 token + 每词第一条元数据（音标/中文）。 */
function collectUnitWords(
  rows: SentenceWordsRow[],
  lessonId: string
): { tokens: string[]; meta: Map<string, WordMeta> } {
  const tokens: string[] = []
  const seen = new Set<string>()
  const meta = new Map<string, WordMeta>()
  for (const row of rows) {
    if (row.lessonId !== lessonId) continue
    for (const w of row.words ?? []) {
      const token = normalizeWordToken(w.english ?? "")
      if (!token) continue
      if (!seen.has(token)) {
        seen.add(token)
        tokens.push(token)
      }
      if (!meta.has(token)) {
        const pair = phoneticPair(w.phonetic ?? null)
        const chinese = (w.chinese ?? "").trim() || null
        meta.set(token, { us: pair.us, uk: pair.uk, translation: chinese })
      } else {
        // 第一条没带中文/音标时，后句补上（词在多句里反复出现很常见）
        const cur = meta.get(token)!
        const pair = phoneticPair(w.phonetic ?? null)
        if (!cur.us && pair.us) cur.us = pair.us
        if (!cur.uk && pair.uk) cur.uk = pair.uk
        if (!cur.translation) cur.translation = (w.chinese ?? "").trim() || null
      }
    }
  }
  return { tokens, meta }
}

/** wrong/free 共用出参：兜底链取释义后带上归属单元（answer 路由落库 lessonId NOT NULL），
 * 词条形态与 unit/review 响应同族，前端零特殊分支。 */
async function freeModeItems(
  courseId: string,
  rows: Array<{ word: string; lessonId: string }>,
  words: string[]
): Promise<
  Array<{ word: string; phonetic: { us: string; uk: string }; translation: string | null; lessonId: string }>
> {
  const items = await enrich(courseId, words, new Map())
  const lessonByWord = new Map(rows.map((r) => [r.word, r.lessonId]))
  return items.map((it) => ({ ...it, lessonId: lessonByWord.get(it.word) ?? "" }))
}

export async function GET(request: NextRequest) {
  const session = await getSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const [plan] = await db
    .select({ id: studyPlans.id, courseId: studyPlans.courseId })
    .from(studyPlans)
    .where(eq(studyPlans.userId, session.userId))
    .limit(1)
  if (!plan) return NextResponse.json({ error: "no_plan" }, { status: 404 })

  const modeParam = request.nextUrl.searchParams.get("mode") ?? "unit"

  // ── wrong 模式（批次 C：错词强化）─────────────────────────────────────────
  if (modeParam === "wrong") {
    const rows = await db
      .select({
        word: studyPlanWords.word,
        lessonId: studyPlanWords.lessonId,
        wrongCount: studyPlanWords.wrongCount,
        correctCount: studyPlanWords.correctCount,
        consecutiveOk: studyPlanWords.consecutiveOk,
        lastAnsweredAt: studyPlanWords.lastAnsweredAt,
      })
      .from(studyPlanWords)
      .where(
        and(
          eq(studyPlanWords.planId, plan.id),
          // 只强化「还在学」的词：已 mastered 的不再回炉，别拖住毕业词。
          eq(studyPlanWords.status, "learning"),
          gt(studyPlanWords.wrongCount, 0)
        )
      )
    // weak 序：错得多 → 对得少 → 连对少 → 最久没练（纯函数见 lib/study-plan.ts）。
    const words = resolveFreeOrder(rows, "weak").slice(0, WRONG_BATCH)
    // 无错词 → 200 空列表（前端 toast「暂无错词」），不是 404。
    return NextResponse.json({
      mode: "wrong",
      items: await freeModeItems(plan.courseId, rows, words),
    })
  }

  // ── free 模式（批次 C：自由练习）─────────────────────────────────────────
  if (modeParam === "free") {
    const orderRaw = request.nextUrl.searchParams.get("order") ?? "weak"
    // order 未知值 → 400（缺省 weak=薄弱优先）。
    const order: FreeOrder | null =
      orderRaw === "weak" || orderRaw === "textbook" || orderRaw === "random" ? orderRaw : null
    if (!order) return NextResponse.json({ error: "invalid_order" }, { status: 400 })

    const countParam = request.nextUrl.searchParams.get("count")
    let count = FREE_DEFAULT_COUNT
    if (countParam !== null && countParam.trim() !== "") {
      const parsed = Number(countParam)
      // 非数字 → 400；数字越界按规格 clamp 1..100（UI 的「全部」直接发 100）。
      if (!Number.isFinite(parsed)) {
        return NextResponse.json({ error: "invalid_count" }, { status: 400 })
      }
      count = Math.min(FREE_MAX_COUNT, Math.max(1, Math.floor(parsed)))
    }

    // 池=该计划已入库的全部词（自由练习也推进 SRS，见规格批次 C 口径）。
    const poolRows = await db
      .select({
        word: studyPlanWords.word,
        lessonId: studyPlanWords.lessonId,
        wrongCount: studyPlanWords.wrongCount,
        correctCount: studyPlanWords.correctCount,
        consecutiveOk: studyPlanWords.consecutiveOk,
        lastAnsweredAt: studyPlanWords.lastAnsweredAt,
      })
      .from(studyPlanWords)
      .where(eq(studyPlanWords.planId, plan.id))

    let pool = poolRows
    const unitIdsParam = (request.nextUrl.searchParams.get("unitIds") ?? "").trim()
    // 课时集合只查一次：unitIds 过滤与 textbook 排序共用；weak/random 且未选范围
    // 时两个消费点都不存在，不为此多打一查。越权课时静默过滤（不回 404——
    // 404 会把「哪个课时 id 存在」泄漏给客户端探测）。
    const courseLessons =
      unitIdsParam || order === "textbook"
        ? await db
            .select({ id: lessons.id })
            .from(lessons)
            .where(and(eq(lessons.courseId, plan.courseId), isNull(lessons.deletedAt)))
            // sortOrder 无唯一约束可打平，二级键 asc(id) 钉死顺序（与 units 路由同款），
            // 否则 lessonOrder 下标随 MySQL 返回顺序漂移，textbook 序不稳定。
            .orderBy(asc(lessons.sortOrder), asc(lessons.id))
        : []
    if (unitIdsParam) {
      const requested = [...new Set(unitIdsParam.split(",").map((s) => s.trim()).filter(Boolean))]
      const courseSet = new Set(courseLessons.map((l) => l.id))
      const validIds = new Set(requested.filter((id) => courseSet.has(id)))
      // 全是越权课时 → 空池空列表，与「选了范围但没词」同态（静默过滤口径）。
      pool = validIds.size > 0 ? poolRows.filter((r) => validIds.has(r.lessonId)) : []
    }

    // textbook 序要课时→课本序号映射；weak/random 由 resolveFreeOrder 自兜底。
    const lessonOrder =
      order === "textbook" ? new Map(courseLessons.map((l, i) => [l.id, i])) : undefined
    const words = resolveFreeOrder(pool, order, lessonOrder).slice(0, count)
    return NextResponse.json({
      mode: "free",
      items: await freeModeItems(plan.courseId, pool, words),
    })
  }

  const mode = modeParam === "review" ? "review" : "unit"

  if (mode === "unit") {
    const lessonId = (request.nextUrl.searchParams.get("lessonId") ?? "").trim()
    if (!lessonId || lessonId.length > 36) {
      return NextResponse.json({ error: "invalid_lesson" }, { status: 400 })
    }
    const [lesson] = await db
      .select({ id: lessons.id, title: lessons.title })
      .from(lessons)
      .where(
        and(
          eq(lessons.id, lessonId),
          eq(lessons.courseId, plan.courseId),
          isNull(lessons.deletedAt)
        )
      )
      .limit(1)
    if (!lesson) return NextResponse.json({ error: "lesson_not_found" }, { status: 404 })

    const sentenceRows = (await db
      .select({ lessonId: sentences.lessonId, words: sentences.words })
      .from(sentences)
      .innerJoin(lessons, eq(lessons.id, sentences.lessonId))
      .where(and(eq(lessons.courseId, plan.courseId), isNotNull(sentences.words)))
      .orderBy(asc(sentences.sortOrder))) as unknown as SentenceWordsRow[]
    const { tokens, meta } = collectUnitWords(sentenceRows, lessonId)

    const learned = await db
      .select({ word: studyPlanWords.word })
      .from(studyPlanWords)
      .where(eq(studyPlanWords.planId, plan.id))
    const learnedSet = new Set(learned.map((r) => r.word))
    const newTokens = tokens.filter((t) => !learnedSet.has(t))

    const batch = newTokens.slice(0, UNIT_BATCH)
    const items = await enrich(plan.courseId, batch, meta)
    return NextResponse.json({
      mode,
      unit: { lessonId: lesson.id, title: lesson.title },
      items,
      totalNew: newTokens.length,
    })
  }

  // ── review 模式 ──────────────────────────────────────────────────────────
  const dueRows = await db
    .select({
      word: studyPlanWords.word,
      lessonId: studyPlanWords.lessonId,
      intervalDays: studyPlanWords.intervalDays,
      status: studyPlanWords.status,
    })
    .from(studyPlanWords)
    .where(
      and(
        eq(studyPlanWords.planId, plan.id),
        lte(studyPlanWords.nextReviewAt, new Date())
      )
    )
    .orderBy(asc(studyPlanWords.nextReviewAt))
    .limit(REVIEW_BATCH)

  const [dueCountRow] = await db
    .select({ due: sql<number>`COUNT(*)` })
    .from(studyPlanWords)
    .where(
      and(eq(studyPlanWords.planId, plan.id), lte(studyPlanWords.nextReviewAt, new Date()))
    )

  const items = await enrich(plan.courseId, dueRows.map((r) => r.word), new Map())
  // 把词的归属单元带给客户端 —— answer 路由按它落库（NOT NULL），复习不改归属。
  const lessonByWord = new Map(dueRows.map((r) => [r.word, r.lessonId]))
  return NextResponse.json({
    mode,
    items: items.map((it) => ({ ...it, lessonId: lessonByWord.get(it.word) ?? "" })),
    dueTotal: Number(dueCountRow?.due ?? 0),
  })
}

/** 三层兜底取释义：缓存 →（unit 模式现算的）句内 JSON → 课程句子扫描。 */
async function enrich(
  courseId: string,
  tokens: string[],
  preMeta: Map<string, WordMeta>
): Promise<Array<{ word: string; phonetic: { us: string; uk: string }; translation: string | null }>> {
  const merged = new Map<string, WordMeta>()
  for (const t of tokens) {
    const base = preMeta.get(t)
    merged.set(t, base ?? { us: "", uk: "", translation: null })
  }
  const missing = tokens.filter((t) => !merged.get(t)!.translation)

  if (missing.length > 0) {
    const cacheRows = await db!
      .select({
        word: wordDictionaryCache.word,
        phonetic: wordDictionaryCache.phonetic,
        phoneticUk: wordDictionaryCache.phoneticUk,
        translations: wordDictionaryCache.translations,
      })
      .from(wordDictionaryCache)
      .where(inArray(wordDictionaryCache.word, missing))
    for (const row of cacheRows) {
      const cur = merged.get(row.word)!
      if (row.phonetic && !cur.us) cur.us = wrapPhonetic(row.phonetic)
      if (row.phoneticUk && !cur.uk) cur.uk = wrapPhonetic(row.phoneticUk)
      if (!cur.translation) cur.translation = row.translations[0] ?? null
    }
    const stillMissing = tokens.filter((t) => !merged.get(t)!.translation)
    if (stillMissing.length > 0) {
      const fromSentences = await metaFromCourseSentences(courseId, stillMissing)
      for (const [token, m] of fromSentences) {
        const cur = merged.get(token)!
        if (!cur.us && m.us) cur.us = m.us
        if (!cur.uk && m.uk) cur.uk = m.uk
        if (!cur.translation && m.translation) cur.translation = m.translation
      }
    }
  }

  return tokens.map((word) => {
    const m = merged.get(word)!
    return { word, phonetic: { us: m.us, uk: m.uk }, translation: m.translation }
  })
}
