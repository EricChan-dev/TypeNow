/**
 * 公开（未登录可访问）SEO 内容页的只读数据层。
 *
 * ── 为什么单独一个模块 ──────────────────────────────────────────────────────
 *
 * 场景页（/scenes/*）是全站唯一「未登录也要渲染出真实内容」的页面：
 * 练习接口（/api/courses/sentences）把句子正文当付费内容，要求登录；
 * 而场景页的 SEO 价值恰恰来自「搜索引擎能抓到 20 句真实的中英对照」。
 * 所以这里只读、只 SELECT 展示所需的最小字段集，供公开页面 SSR/ISR 使用。
 *
 * 三条硬约束：
 *
 * 1. **绝不写库。** 本模块不 import 任何写路径，`UPDATE/INSERT/DELETE` 在
 *    grep 层面就该为 0 —— 公开页的渲染请求不应有任何写库能力。
 *
 * 2. **DB 不可用 → 返回 null，页面降级，绝不抛 500。**
 *    `isDbConfigured()` 为 false（本地无 DATABASE_URL、构建期）时整个查询
 *    跳过；运行期查询失败也只打日志返回 null。SEO 页面拿到「内容薄一点的
 *    200」比拿到 500 伤害小得多 —— 500 会让爬虫把页面从索引里剔除。
 *    这也是 build 不依赖 DB 的前提（generateStaticParams 返回空数组，
 *    全部页面走 ISR 首访渲染）。
 *
 * 3. **句子必须过 `usableSentenceSql` 质量闸。** 语料是外部整批导入的
 *    （46 万行），脏数据真实存在（chinese 不含中文 1669 条、与英文雷同
 *    1452 条、答案不可输入 160 条，口径见 lib/sentence-quality.ts）。
 *    公开页一旦漏出 `a / a` 这种死句子，等于把站内质量问题的证据
 *    主动递给搜索引擎和 AI 引擎。
 *
 * ── 场景 → 课程分类映射 ────────────────────────────────────────────────────
 *
 * SCENES（src/types/index.ts）是「学习场景」分类，库里没有对应的句子字段
 * （sentences.category 取值与场景 key 无关，是历史遗留）；但课程表有完整的
 * 两级分类（categoryKey/subCategoryKey）。场景页内容用「场景 → 课程分类 →
 * 该分类下课程的句子」这条链路取数，映射如下。
 *
 * 分类规模为 2026-10-26 线上 `/api/courses/counts` 实测（913 门已发布课程）：
 * practical 229（daily_oral 28 / travel_english 10 / business_career 17 /
 * movies_stories 59 / listening_speaking 36），exam_prep 124。映射改动时
 * 重跑一次该接口确认目标分类还有内容。
 */

import { and, asc, eq, gte, inArray, sql } from "drizzle-orm"
import { db, isDbConfigured } from "@/lib/db"
import { courses, lessons, sentences } from "@/lib/db/schema"
import { aliveCourse, aliveLesson, aliveSentence } from "@/lib/soft-delete"
import { usableSentenceSql } from "@/lib/sentence-quality"

/** 每个场景页公开展示的句子数（计划默认 20 句，改这里一个常量即可）。 */
export const SENTENCES_PER_SCENE = 20

/** 展示用的最短句长。wordsCount=1 的句子多为单词卡（apple/苹果），
 * 放进「场景句子」列表观感差；从 2 起取，单词卡是另一个品类的内容。 */
const MIN_WORDS_FOR_DISPLAY = 2

/** 多取几倍做去重缓冲：不同课程常导入同一句（"Thank you."），按内容去重后
 * 可能不足一屏，超取样一次取够，避免二段查询。 */
const OVERSAMPLE = 3

/** 场景 → 课程分类映射（key 必须覆盖 SCENES 的全部 key，单测锁住）。 */
const SCENE_COURSE_FILTERS: Record<
  string,
  { categoryKey: string; subCategoryKeys?: string[] }
> = {
  daily: { categoryKey: "practical", subCategoryKeys: ["daily_oral"] },
  travel: { categoryKey: "practical", subCategoryKeys: ["travel_english"] },
  workplace: { categoryKey: "practical", subCategoryKeys: ["business_career"] },
  social: { categoryKey: "practical", subCategoryKeys: ["listening_speaking"] },
  movies: { categoryKey: "practical", subCategoryKeys: ["movies_stories"] },
  // 考试场景覆盖整个 exam_prep 大类（中考/高考/四六级/考研/雅思托福…），
  // 不限定子分类 —— 场景页的卖点是「考试相关句子」，子分类粒度留给课程侧。
  exam: { categoryKey: "exam_prep" },
}

/** 查某场景的课程分类映射；未知场景返回 null（页面层据此 notFound）。 */
export function sceneCourseFilter(
  sceneKey: string,
): { categoryKey: string; subCategoryKeys?: string[] } | null {
  return SCENE_COURSE_FILTERS[sceneKey] ?? null
}

/** 展示用的「逐词释义」最小字段（phonetic 等字段形态混乱，公开页不消费）。 */
export interface SceneWord {
  english: string
  chinese: string | null
}

/** 展示用的意群切分（chunks）。 */
export interface SceneChunk {
  text: string
  chinese: string
}

export interface SceneSentence {
  chinese: string
  english: string
  words: SceneWord[]
  chunks: SceneChunk[]
}

export interface SceneContent {
  /** 该场景映射分类下的已发布课程数（页面用于「站内 N 门相关课程」）。 */
  courseCount: number
  sentences: SceneSentence[]
}

/**
 * 取一个场景的公开内容；DB 未配置 / 未知场景 / 查询失败时返回 null。
 *
 * 句子选取策略：按词数升序（短句先上，符合「场景入门句」的预期），
 * 超取样 3 倍后按「中文+英文」去重，截前 SENTENCES_PER_SCENE 条。
 */
export async function getSceneContent(sceneKey: string): Promise<SceneContent | null> {
  const filter = sceneCourseFilter(sceneKey)
  if (!filter || !isDbConfigured() || !db) return null
  const database = db

  try {
    const courseCondition = filter.subCategoryKeys
      ? and(
          eq(courses.categoryKey, filter.categoryKey),
          inArray(courses.subCategoryKey, filter.subCategoryKeys),
        )
      : eq(courses.categoryKey, filter.categoryKey)

    const [countRow] = await database
      .select({ n: sql<number>`COUNT(*)` })
      .from(courses)
      .where(and(eq(courses.isPublished, 1), aliveCourse, courseCondition))

    const rows = await database
      .select({
        chinese: sentences.chinese,
        english: sentences.english,
        words: sentences.words,
        chunks: sentences.chunks,
      })
      .from(sentences)
      .innerJoin(lessons, eq(sentences.lessonId, lessons.id))
      .innerJoin(courses, eq(lessons.courseId, courses.id))
      .where(
        and(
          eq(courses.isPublished, 1),
          aliveCourse,
          aliveLesson,
          aliveSentence,
          courseCondition,
          usableSentenceSql(sentences.chinese, sentences.english),
          gte(sentences.wordsCount, MIN_WORDS_FOR_DISPLAY),
        ),
      )
      // 稳定排序：wordsCount 相同（短句重灾区）时按 id 兜底，
      // 保证 ISR 两次渲染的列表顺序一致，避免「每次刷新句子都不一样」。
      .orderBy(asc(sentences.wordsCount), asc(sentences.id))
      .limit(SENTENCES_PER_SCENE * OVERSAMPLE)

    const seen = new Set<string>()
    const picked: SceneSentence[] = []
    for (const row of rows) {
      const key = `${row.chinese.trim()}\u0000${row.english.trim()}`
      if (seen.has(key)) continue
      seen.add(key)
      picked.push({
        chinese: row.chinese.trim(),
        english: row.english.trim(),
        words: (row.words ?? []).map((w) => ({ english: w.english, chinese: w.chinese ?? null })),
        chunks: (row.chunks ?? []).map((c) => ({ text: c.text, chinese: c.chinese })),
      })
      if (picked.length >= SENTENCES_PER_SCENE) break
    }

    return { courseCount: Number(countRow?.n ?? 0), sentences: picked }
  } catch (e) {
    console.error(`[public-content] getSceneContent(${sceneKey}) 查询失败，页面将降级渲染`, e)
    return null
  }
}
