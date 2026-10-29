import { NextResponse } from "next/server"
import { getSession } from "@/lib/auth/session"
import { db } from "@/lib/db"
import { courses } from "@/lib/db/schema"
import { aliveCourse } from "@/lib/soft-delete"
import { and, desc, eq, sql } from "drizzle-orm"
import { textCourseOnly } from "@/lib/course-query"
import {
  pickStarterCourse,
  STARTER_CATEGORY,
  STARTER_SUBCATEGORY,
  type StarterCourse,
} from "@/lib/starter-course"

/**
 * 「开始第一课」的推荐课程。**只给零练习的新用户用**（见 lib/starter-course 的
 * 背景说明与 HomeClient 的 StarterCard）。
 *
 * 单独开一个端点而不是塞进 /api/home/stats：
 *   · stats 是首页每次可见性变化都会重取的接口，而这份数据只在
 *     「累计练习 0 句」时才用得上 —— 塞进去等于给所有老用户白付一次 join 成本；
 *   · 三级回退要发三条查询，与 stats 那批 Promise.all 混在一起会让它更难读。
 *
 * 三级回退的顺序写在 lib/starter-course 里（有单测），这里只负责发查询：
 *   ① 零基础 / 入门课程   ② 零基础下任何分类   ③ 任意已发布课程
 *
 * 每条查询都用 LATERAL 式的相关子查询取「第一个课时」，而不是把课时整表拉回来
 * 再在 JS 里挑 —— 一门课可能有上百个课时，取全部只为用第一个没有意义。
 * 排序键与 /api/courses/[id]/lessons 一致（asc(sort_order)），否则推荐出来的
 * 「第一课」会和用户点进课程页看到的第一个课时不是同一节。
 */

/** 每级取多少门候选。20 足够挑出学习人数最多的那门，又不至于让接口变慢。 */
const CANDIDATES_PER_TIER = 20

async function fetchTier(extra: ReturnType<typeof eq>[]): Promise<StarterCourse[]> {
  if (!db) return []
  const database = db

  const rows = await database
    .select({
      courseId: courses.id,
      courseTitle: courses.title,
      learnerCount: courses.learnerCount,
      createdAt: courses.createdAt,
      // 第一个未软删的课时：相关子查询，取不到就是 NULL（这类课会被 pickStarterCourse 剔除）
      lessonId: sql<string | null>`(
        select l.id from lessons l
        where l.course_id = ${courses.id} and l.deleted_at is null
        order by l.sort_order asc limit 1
      )`,
      lessonTitle: sql<string | null>`(
        select l.title from lessons l
        where l.course_id = ${courses.id} and l.deleted_at is null
        order by l.sort_order asc limit 1
      )`,
    })
    .from(courses)
    .where(and(eq(courses.isPublished, 1), aliveCourse, textCourseOnly(), ...extra))
    // 与 /api/courses/list 的 most_used 同口径（desc(createdAt) 破平局），
    // 否则「学习人数最多」在多门课都为 0 时等于随机。
    .orderBy(desc(courses.learnerCount), desc(courses.createdAt))
    .limit(CANDIDATES_PER_TIER)

  return rows.map((r) => ({
    courseId: r.courseId,
    courseTitle: r.courseTitle,
    lessonId: r.lessonId ?? null,
    lessonTitle: r.lessonTitle ?? null,
    learnerCount: r.learnerCount ?? 0,
    createdAt: r.createdAt,
  }))
}

export async function GET() {
  const session = await getSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!db) return NextResponse.json({ course: null })

  // 三级回退。**顺序不能变**，且必须串行：后一级只在前一级整级不可用时才有意义。
  // 并行发三条会把「随便找一门课」的成本也付掉，且掩盖了降级的真实顺序。
  const starterTier = await fetchTier([
    eq(courses.categoryKey, STARTER_CATEGORY),
    eq(courses.subCategoryKey, STARTER_SUBCATEGORY),
  ])
  let picked = pickStarterCourse([starterTier])

  if (!picked) {
    const beginnerTier = await fetchTier([eq(courses.categoryKey, STARTER_CATEGORY)])
    picked = pickStarterCourse([beginnerTier])
  }

  if (!picked) {
    const anyTier = await fetchTier([])
    picked = pickStarterCourse([anyTier])
  }

  return NextResponse.json({ course: picked })
}
