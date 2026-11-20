import type { Metadata } from "next"
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm"
import { db } from "@/lib/db"
import { courses, lessons, sentences } from "@/lib/db/schema"
import { aliveCourse, aliveLesson, aliveSentence } from "@/lib/soft-delete"
import { officialCourseOnly } from "@/lib/course-query"
import { FALLBACK_CATEGORY, videoCategoryLabel, videoCategoryOf } from "@/lib/video-categories"
import { VideoCatalog, type VideoCourseCard } from "@/components/home/animation/VideoCatalog"
import { BRAND } from "@/lib/brand"
// 复用课程广场的货架样式（生成物，勿手改），行为见 store/page.tsx 的同名注释。
import "../store/store-market.css"
import "../store/store-stacking.css"
// 列表页样式：四个带 hover/伪元素的类（vc-card / vc-feature / vc-play / vc-chip-dark），
// 其余视觉是 JSX 里的 Tailwind 原子类 —— 与原站 VideoCoursesView 同一套分工。
import "./video-catalog.css"

/**
 * 【视频跟练】课程货架。
 *
 * 为什么单独一个入口，而不是塞进现有的「分级阅读」列表：
 *   视频课与文本课的**判断依据不是分类，而是 courses.content_type**。
 *   分级阅读（graded_reading）底下既有纯文本课，将来也会混进动画课；
 *   用分类过滤会把两批内容搅在一起，而用户在两种课里的动作完全不同
 *   （看视频敲句子 vs 纯敲句子），列表页的卡片形态也该不同。
 *
 * 为什么直接查库而不是走 /api/courses/list：
 *   这是 RSC，没有客户端水合的额外往返；视频课现在只有两位数，
 *   一次全查出来交给客户端本地筛分类/搜索，切换筛选零延迟。
 *   等视频课上千再加分页接口。
 */
export const dynamic = "force-dynamic"

export const metadata: Metadata = {
  title: `视频跟练 - ${BRAND.nameZh}`,
}

/**
 * 台词数（卡片上的「N 句」）。
 *
 * 【为什么不再 join courses 过滤 content_type】
 * 那样写看着自然，代价却是灾难性的：`courses.content_type` 上没有索引
 * （2026-11 生产库实测 `show index from courses` 只有 PRIMARY），MySQL 只能
 * 从 courses 全表扫起，再逐门课翻课时、逐课时翻台词 —— 1151 门课里只有 12 门
 * 是视频课，等于为 12 行结果做了约 50 万次索引探测，**实测 19.1 秒**。
 * 而它排在 `return` 之前，整页 HTML 都被这一个 await 挡住（用户反馈「加载好慢」，
 * m09209）。
 *
 * 现在反过来：课程 id 上面已经查出来了（10 几条），直接 `course_id in (...)`
 * 让优化器从 lessons 的 idx_lessons_course_id 起手，实测 1.1 秒。
 *
 * 【为什么再加一层进程内缓存，而且必须是「过期了也先给旧的」】
 * 这个数字纯粹是展示用的 —— 新导入的剧集晚几分钟显示正确的句数没有任何影响，
 * 但让访客等它一秒都不能接受。所以缓存分两档：
 *
 *   · 新鲜期（TTL 5 分钟）：直接用。
 *   · 过期了：**仍然立刻返回旧值**，同时在后台跑一次刷新（stale-while-revalidate）。
 *     只有「冷启动时缓存为空」和「新上架的课不在缓存里」才真的 await。
 *
 * 为什么不能只写「过期就重算」：2026-11-19 在 2C/1.87GB 的生产机上实测，
 * 这条 SQL 冷缓存 10.9 秒、热 2.3 秒（`s.deleted_at is null` 逼着 2 万次回表，
 * 见 db/migrations/00078）。60 秒 TTL 一旦过期，**下一个访客就要替所有人付这十秒**，
 * 端到端 total 实测出现过 40.8s / 20.0s / 8.3s，正是用户说的「一会儿快一会儿慢」。
 * 加了覆盖索引（00078）之后这条查询降到几十毫秒，但「访客永远不等缓存」这条
 * 仍然要写死 —— 索引解决的是单次成本，这里解决的是「谁去付」。
 *
 * PM2 是单 fork 实例，模块级缓存就是唯一那份，不存在多进程不一致。
 */
const SENTENCE_COUNT_TTL_MS = 5 * 60_000
const sentenceCountCache: { at: number; counts: Map<string, number> } = {
  at: 0,
  counts: new Map<string, number>(),
}
let sentenceCountRefreshing = false

async function querySentenceCounts(courseIds: string[]): Promise<Map<string, number>> {
  const counts = new Map<string, number>()
  if (!db || courseIds.length === 0) {
    for (const id of courseIds) counts.set(id, 0)
    return counts
  }

  const rows = await db
    .select({
      courseId: lessons.courseId,
      total: sql<number>`count(*)`,
    })
    .from(sentences)
    .innerJoin(lessons, eq(lessons.id, sentences.lessonId))
    // aliveSentence 不能漏 —— 软删的重复导入会让「54 句」写在只有 43 句能播的课上。
    .where(and(inArray(lessons.courseId, courseIds), aliveLesson, aliveSentence))
    .groupBy(lessons.courseId)

  for (const courseId of courseIds) counts.set(courseId, 0)
  for (const row of rows) {
    if (row.courseId) counts.set(row.courseId, Number(row.total))
  }
  return counts
}

async function loadSentenceCounts(courseIds: string[]): Promise<Map<string, number>> {
  if (!db || courseIds.length === 0) return new Map<string, number>()

  const cached = new Map(sentenceCountCache.counts)
  const missing = courseIds.filter((id) => !cached.has(id))
  const stale = Date.now() - sentenceCountCache.at >= SENTENCE_COUNT_TTL_MS

  // 缓存里全都有：过没过期都先给旧的，过期就在后台刷一次（同一个刷新不并发跑两遍）。
  if (missing.length === 0) {
    if (stale && !sentenceCountRefreshing) {
      sentenceCountRefreshing = true
      void querySentenceCounts(courseIds)
        .then((counts) => {
          sentenceCountCache.counts = counts
          sentenceCountCache.at = Date.now()
        })
        .catch(() => {
          // 后台刷新失败就继续用旧值，等下一个请求再试；不能把异常抛进渲染。
        })
        .finally(() => {
          sentenceCountRefreshing = false
        })
    }
    return cached
  }

  // 有课不在缓存里（冷启动 / 新上架）：只查缺的，老课继续用缓存的值。
  const fetched = await querySentenceCounts(missing)
  for (const [id, count] of fetched) cached.set(id, count)
  sentenceCountCache.counts = cached
  sentenceCountCache.at = Date.now()
  return cached
}

export default async function AnimationIndexPage() {
  if (!db) {
    return (
      <div className="mx-auto max-w-5xl px-6 py-16 text-sm text-muted-foreground">
        数据库未配置。
      </div>
    )
  }

  const rows = await db
    .select({
      id: courses.id,
      title: courses.title,
      description: courses.description,
      coverUrl: courses.coverUrl,
      subCategoryKey: courses.subCategoryKey,
      // 练习人数：货架卡片上展示。视频课的真实人数还是 0/个位数（2026-11 才上线），
      // 线上这份是按剧集热度刷的种子数据，见 scripts/seed-video-learner-counts.ts。
      learnerCount: courses.learnerCount,
      // 「新课」角标：30 天内入库。在服务端算好，客户端不再做日期比较
      // （时区不同会让同一门课在 SSR 与浏览器里给出不同结果）。
      createdAt: courses.createdAt,
      lessonCount: sql<number>`count(${lessons.id})`.as("lesson_count"),
      // 总时长用 sum：没有时长的课时（未导入视频）会贡献 0，不影响其它集
      totalDurationMs: sql<number>`coalesce(sum(${lessons.durationMs}), 0)`.as("total_duration"),
    })
    .from(courses)
    .leftJoin(lessons, and(eq(lessons.courseId, courses.id), aliveLesson))
    /*
      会员投稿课不上公开货架（2026-11，孵化间上线时补）。
      货架是"被外部发现"的入口之一，而投稿课的版权我们没核过 ——
      设计稿 §9.2 明确要求它不参与这里的自然排序。
    */
    .where(
      and(
        eq(courses.contentType, "video"),
        eq(courses.isPublished, 1),
        aliveCourse,
        officialCourseOnly(),
      ),
    )
    .groupBy(courses.id)
    /*
      按「人次」从多到少排（2026-11 用户要求）。
      `learner_count` 现在是按剧集热度刷的种子数据，用它排序等于用「这部剧有多火」
      给货架排序 —— 比按标题字典序更符合用户的挑选逻辑（先看大家都看过的）。
      同名次（种子数据里大量并列）再按标题兜底，保证每次渲染顺序稳定，
      否则同一份数据两次刷新可能换位，返回列表位置会跳。
    */
    .orderBy(desc(courses.learnerCount), asc(courses.title))

  const sentenceCounts = rows.length > 0
    ? await loadSentenceCounts(rows.map((r) => r.id))
    : new Map<string, number>()

  const now = Date.now()
  const NEW_WINDOW_MS = 30 * 24 * 60 * 60 * 1000

  const items: VideoCourseCard[] = rows.map((r) => {
    const categoryKey = videoCategoryOf(r.subCategoryKey)
    const createdAt = r.createdAt instanceof Date ? r.createdAt.getTime() : 0
    return {
      id: r.id,
      title: r.title,
      description: r.description,
      coverUrl: r.coverUrl,
      categoryKey,
      categoryLabel: videoCategoryLabel(categoryKey),
      lessonCount: Number(r.lessonCount) || 0,
      totalDurationMs: Number(r.totalDurationMs) || 0,
      sentenceCount: sentenceCounts.get(r.id) ?? 0,
      learnerCount: Number(r.learnerCount) || 0,
      isNew: createdAt > 0 && now - createdAt <= NEW_WINDOW_MS,
    }
  })

  // 分类胶囊：只列真有课程的分类（点进去空白的标签看起来像坏了）。
  const counts: Record<string, number> = {}
  for (const item of items) {
    counts[item.categoryKey] = (counts[item.categoryKey] ?? 0) + 1
  }
  // FALLBACK 分类没有别名表，videoCategoryOf 返回的就是它，这里不用特判。
  void FALLBACK_CATEGORY
  const categories = Object.entries(counts).map(([key, count]) => ({
    key,
    label: videoCategoryLabel(key),
    count,
  }))

  return <VideoCatalog courses={items} categories={categories} />
}
