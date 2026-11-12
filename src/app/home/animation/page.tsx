import type { Metadata } from "next"
import { and, asc, desc, eq, sql } from "drizzle-orm"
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

  /*
    台词数（卡片上的「N 句」）：一次 group by 拿全，不按课循环查（N+1）。
    sentences 上只有 lessonId，所以要 join lessons 才能按课汇总；
    `aliveSentence` 不能漏 —— 软删的重复导入会让「54 句」写在只有 43 句能播的课上。
  */
  const sentenceCounts = new Map<string, number>()
  if (rows.length > 0) {
    const counts = await db
      .select({
        courseId: lessons.courseId,
        total: sql<number>`count(*)`,
      })
      .from(sentences)
      .innerJoin(lessons, eq(lessons.id, sentences.lessonId))
      .innerJoin(courses, eq(courses.id, lessons.courseId))
      .where(and(eq(courses.contentType, "video"), aliveLesson, aliveSentence))
      .groupBy(lessons.courseId)
    for (const c of counts) {
      if (c.courseId) sentenceCounts.set(c.courseId, Number(c.total))
    }
  }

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
