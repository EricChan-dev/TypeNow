// 学习计划共享逻辑：词 token 规整、音标双形态归一、SM-2 lite 调度、
// 自由练习排序与单元状态（批次 C）、句子词元数据兜底（由 session 路由迁入）。
// 调度口径与 db/migrations/00034_study_plans.sql 文件头一致；时间用 JS Date 计算，
// 与 src/app/api/review/complete/route.ts:62 的既有约定相同。
import { and, asc, eq, inArray, isNotNull } from "drizzle-orm"
import { db } from "@/lib/db"
import { lessons, sentences, wordDictionaryCache } from "@/lib/db/schema"
import { wrapPhonetic } from "@/lib/dict-display"

/** sentences.words[].phonetic 的历史两形态（schema.ts words 列注释：{uk,us} 对象 | 字符串 | null） */
export type LegacyPhonetic = string | { uk?: string; us?: string } | null | undefined

/**
 * 词 token 口径：字母开头，允许词内 ' 与 -，允许词组空格（课程里实测有
 * "central reservation" 这类词组，见查单词页同款数据）。上限 64 与
 * wordbook_items.word 的校验一致（表列宽 128 是给未来导流留的余量）。
 * 返回 null 表示不是可学习的词（数字、乱码、空）。
 */
export function normalizeWordToken(raw: string): string | null {
  const t = raw.trim().toLowerCase().replace(/\s+/g, " ")
  if (!t || t.length > 64) return null
  const token = /^[a-z]+(?:['-][a-z]+)*(?: [a-z]+(?:['-][a-z]+)*)*$/
  return token.test(t) ? t : null
}

/** 把 {uk,us} 对象 / 字符串 / null 三种形态归一成一对已包斜杠的音标（可能为空串）。 */
export function phoneticPair(raw: LegacyPhonetic): { us: string; uk: string } {
  if (raw && typeof raw === "object") {
    return { uk: wrapPhonetic(raw.uk ?? ""), us: wrapPhonetic(raw.us ?? "") }
  }
  return { us: wrapPhonetic(raw ?? ""), uk: "" }
}

export interface StudyPlanProgressRow {
  word: string
  lessonId: string | null
  status: "learning" | "mastered"
  correctCount: number
  wrongCount: number
}

export interface UnitProgress {
  touched: number
  mastered: number
  correct: number
  wrong: number
}

/**
 * 计划词按 word 全局唯一，但同一词可能出现在多个单元；概览按每个单元的
 * 词表投影统计，不能用 progress 行的 lessonId 归属，否则重复词会让后出现的
 * 单元永远显示未学，而前一单元也少算一个。
 */
export function countUnitProgress(
  unitWords: Map<string, string[]>,
  rows: StudyPlanProgressRow[]
): Map<string, UnitProgress> {
  const byWord = new Map(rows.map((row) => [row.word, row]))
  const result = new Map<string, UnitProgress>()
  for (const [lessonId, words] of unitWords) {
    const progress: UnitProgress = { touched: 0, mastered: 0, correct: 0, wrong: 0 }
    const seen = new Set<string>()
    for (const word of words) {
      if (seen.has(word)) continue
      seen.add(word)
      const row = byWord.get(word)
      if (!row) continue
      progress.touched += 1
      if (row.status === "mastered") progress.mastered += 1
      progress.correct += Number(row.correctCount) || 0
      progress.wrong += Number(row.wrongCount) || 0
    }
    result.set(lessonId, progress)
  }
  return result
}

export interface SrsState {
  intervalDays: number
  easeFactor: number
  consecutiveOk: number
  status: "learning" | "mastered"
}

/** interval ≥ 21 天视为已掌握（ mastered ）；答错即回 learning 并立刻到期。 */
export const MASTERED_INTERVAL_DAYS = 21
const MAX_INTERVAL_DAYS = 180

/**
 * SM-2 lite（与 review_queue 同族，见 00034 文件头）：
 *   答对：interval 0→1，否则 min(round(interval×ease), 180)；ease +0.05 封顶 3.00
 *   答错：interval 归 0（nextReviewDate(0) = 现在，立刻到期）；ease −0.20 保底 1.30
 */
export function applySrsAnswer(
  prev: SrsState,
  correct: boolean
): SrsState & { nextReviewAt: Date } {
  if (correct) {
    const intervalDays =
      prev.intervalDays <= 0
        ? 1
        : Math.min(Math.round(prev.intervalDays * prev.easeFactor), MAX_INTERVAL_DAYS)
    const easeFactor = Math.min(prev.easeFactor + 0.05, 3.0)
    const status =
      intervalDays >= MASTERED_INTERVAL_DAYS ? ("mastered" as const) : prev.status
    return {
      intervalDays,
      easeFactor,
      consecutiveOk: prev.consecutiveOk + 1,
      status,
      nextReviewAt: nextReviewDate(intervalDays),
    }
  }
  return {
    intervalDays: 0,
    easeFactor: Math.max(prev.easeFactor - 0.2, 1.3),
    consecutiveOk: 0,
    status: "learning" as const,
    nextReviewAt: nextReviewDate(0),
  }
}

export function nextReviewDate(intervalDays: number): Date {
  return new Date(Date.now() + intervalDays * 24 * 60 * 60 * 1000)
}

// ─── 句子词元数据兜底（由 session 路由迁入，供批次 C 后续 session/words 路由共用） ─
//
// 缓存（word_dictionary_cache）没有的词回课程句子里现找：全课程扫一遍
// sentences.words JSON，找到即从 pending 摘除、全找到提前返回。慢在「兜底」
// 而不是主链路，不做分页/索引优化。

export interface WordMeta {
  us: string
  uk: string
  translation: string | null
}

/** sentences.words JSON 的 drizzle 投影形态。metaFromCourseSentences 自己的查询只
 * select words（lessonId 运行时是 undefined）；session 路由的 unit 分支查询才会
 * 用 innerJoin 带出 lessonId——共用此类型，故 lessonId 可空。 */
export interface SentenceWordsRow {
  lessonId: string | null
  words: Array<{ english: string; chinese?: string | null; phonetic?: LegacyPhonetic }> | null
}

export async function metaFromCourseSentences(
  courseId: string,
  tokens: string[]
): Promise<Map<string, WordMeta>> {
  const out = new Map<string, WordMeta>()
  if (tokens.length === 0) return out
  const pending = new Set(tokens)
  const rows = (await db!
    .select({ words: sentences.words })
    .from(sentences)
    .innerJoin(lessons, eq(lessons.id, sentences.lessonId))
    .where(and(eq(lessons.courseId, courseId), isNotNull(sentences.words)))
    .orderBy(asc(sentences.sortOrder))) as unknown as SentenceWordsRow[]
  for (const row of rows) {
    for (const w of row.words ?? []) {
      const token = normalizeWordToken(w.english ?? "")
      if (!token || !pending.has(token)) continue
      const pair = phoneticPair(w.phonetic ?? null)
      out.set(token, { us: pair.us, uk: pair.uk, translation: (w.chinese ?? "").trim() || null })
      pending.delete(token)
      if (pending.size === 0) return out
    }
  }
  return out
}

/** 三层兜底取释义：缓存 →（unit 模式现算的）句内 JSON → 课程句子扫描。
 * 由 session 路由迁入（批次 C）：生词本路由共用同一条兜底链，不在两处各留副本。
 * preMeta 允许传空 Map——调用方没有现算元数据时，缓存/句子扫描自己补全。 */
export async function enrich(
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

// ─── 自由练习排序（批次 C：weak / textbook / random 三序） ────────────────────

export type FreeOrder = "weak" | "textbook" | "random"

export interface FreeOrderRow {
  word: string
  /** 词的归属单元（study_plan_words.lesson_id：首次作答时的课时）。 */
  lessonId: string
  wrongCount: number
  correctCount: number
  consecutiveOk: number
  lastAnsweredAt: Date | null
}

/** weak 序的时间键：null（从没答过）视为最早，排在一切有时间的词前面。 */
const weakTimeKey = (d: Date | null): number => (d ? d.getTime() : Number.NEGATIVE_INFINITY)

/** 词字典序用码点比较而非 localeCompare：ICU 归则会忽略撇号/连字符（don't ≈ dont），
 * 跨环境结果会漂；normalizeWordToken 产出的都是 ASCII token，码点序即字典序。 */
const byWord = (a: { word: string }, b: { word: string }): number =>
  a.word < b.word ? -1 : a.word > b.word ? 1 : 0

/**
 * 自由练习词池排序（纯函数：不改入参数组，返回新数组）。
 *
 *   weak     薄弱优先：错得多 → 对得少 → 连对少 → 最久没练（null 最先）；
 *            word 作末位 tiebreak —— study_plan_words 的 (plan_id, word) 唯一，
 *            加它让结果与 DB 返回行序无关（真·同输入同输出）。
 *   textbook 课本顺序：lessonId 按 lessonOrder 升序，同单元内 word 字典序；
 *            缺 lessonOrder 或某 lessonId 不在表里 → 该词沉到全部已知单元之后
 *            （map 整个缺席时人人都是缺项，退化为纯 word 字典序）。
 *   random   Fisher-Yates 洗牌，rng 注入（默认 Math.random，契约 [0,1)——
 *            越界值会被钳制）；同一段 rng 序列给出同一个结果，测试用固定
 *            序列断言确定性。
 */
export function resolveFreeOrder(
  rows: FreeOrderRow[],
  order: FreeOrder,
  lessonOrder?: Map<string, number>,
  rng: () => number = Math.random
): string[] {
  if (order === "random") {
    const words = rows.map((row) => row.word)
    for (let i = words.length - 1; i > 0; i--) {
      // Math.min 钳制：注入的 rng 返回 1 时 floor(rng*(i+1)) 会越界到 i+1，
      // 洗牌会把 undefined 换进结果——Math.random 不会，但契约靠钳制兜底。
      const j = Math.min(i, Math.floor(rng() * (i + 1)))
      ;[words[i], words[j]] = [words[j], words[i]]
    }
    return words
  }

  // [...rows] 拷贝后排序：Array.prototype.sort 有就地副作用，直接排会改入参。
  const sorted = [...rows].sort((a, b) => {
    if (order === "weak") {
      // 末位 weakTimeKey 相减：两边都是 null 时得 NaN，NaN 为 falsy，
      // 链式 || 恰好落到 byWord——这是承重行为，勿把 || 链改成显式 if/else。
      return (
        b.wrongCount - a.wrongCount ||
        a.correctCount - b.correctCount ||
        a.consecutiveOk - b.consecutiveOk ||
        weakTimeKey(a.lastAnsweredAt) - weakTimeKey(b.lastAnsweredAt) ||
        byWord(a, b)
      )
    }
    const ai = lessonOrder?.get(a.lessonId)
    const bi = lessonOrder?.get(b.lessonId)
    // 缺项用 +Infinity（而不是 NaN 风险的 Infinity-Infinity 直减）：
    // 先比相等再作差，两个都缺时落到 word tiebreak。
    const aIdx = ai ?? Number.POSITIVE_INFINITY
    const bIdx = bi ?? Number.POSITIVE_INFINITY
    if (aIdx !== bIdx) return aIdx - bIdx
    return byWord(a, b)
  })
  return sorted.map((row) => row.word)
}

// ─── 单元状态（批次 C：概览单元卡的状态章） ───────────────────────────────────

export type UnitStatus = "finished" | "learning" | "pending"

/**
 * 单元状态只描述「新词学到哪了」，与到期复习无关：
 *   finished 全学完（total>0 且 touched>=total）；learning 学过一部分；pending 还没碰。
 * 「待复习」是筛选维度、不并入状态——学完的单元照样会有到期词（学完才进 SRS
 * 正常复习节奏），概览筛选用 `unitStatus(...) === X && due > 0` 组合判断。
 * due 因此只进入参（调用方一次算齐），不参与本判定。
 */
export function unitStatus(t: { touched: number; total: number; due: number }): UnitStatus {
  if (t.total > 0 && t.touched >= t.total) return "finished"
  if (t.touched > 0) return "learning"
  return "pending"
}
