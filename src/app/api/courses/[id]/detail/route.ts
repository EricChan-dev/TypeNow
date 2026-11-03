import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import {
  courses,
  lessons,
  practiceSessions,
  sentences,
  userAcquiredCourses,
  users,
} from "@/lib/db/schema"
import { and, asc, eq, inArray, sql } from "drizzle-orm"
import { getSession } from "@/lib/auth/session"
import { checkAndExpirePro } from "@/lib/subscription"
import { aliveCourse, aliveLesson, aliveSentence } from "@/lib/soft-delete"

/**
 * 课程详情页（/home/courses/[courseId]）的数据接口。
 *
 * ── 为什么不是复用 /api/courses/[id] + /[id]/lessons ─────────────────────────
 *
 * 详情页一屏要拼 5 份数据：课程行、课节列表（含每课句子数）、当前用户的
 * 每课练习状态、课程级学习统计、会员/获取态。逐个调现有接口是 4 次往返
 * 且拿不到「按课节分组的会话状态」。这里一次拼好，口径全部写在服务端。
 *
 * ── 锁定模型：课节级不做付费墙 ─────────────────────────────────────────────
 *
 * 本站的真实模型是**每节课都能进，免费档限制在时间维度（每天 30 分钟，lib/free-time）**
 * （/api/courses/sentences 对所有人下发全量句子，用完时长才 403）。
 * 课节级锁等于虚假宣传——按钮承诺解锁的东西并不存在。
 * 因此本接口不下发任何 locked 字段；课程级的会员引导由前端根据
 * viewer.isPro 渲染，文案说真话（「开通会员，不限练习时长」）。
 *
 * ── 统计口径（学习统计 4 卡）────────────────────────────────────────────────
 *
 * · completedRounds = Σ practice_sessions.completed_rounds，**练到完成页算 1 次**
 *   （半途退出不计），跨模式求和 —— 听写 3 轮 + 拼图 1 轮 = 4 次。这是
 *   「已练 N 次」的唯一口径，课程 4 卡里的「练习次数」用它。
 *   老数据没有历史，回填时 state='completed' 的行按 1 次记（见
 *   00058_practice_completed_rounds.sql）。
 * · practiceCount   = 该课程下 practice_sessions 的行数。每行是一个
 *   (lesson × mode) 槽位（uk_practice_session 唯一键，重练同一槽位是就地
 *   upsert 不新增行），所以这是「练过多少个课节×模式」，**不是次数** ——
 *   保留它只为兼容旧客户端，界面不再拿它当「练习次数」展示。
 * · completedSentences = 已完成课节（有 completed 会话）的句子数之和，按
 *   distinct lesson 去重。旧口径读 user_course_progress.sentence_count（客户端
 *   整课完成时上报 + GREATEST），实际只存「单次完成课节里最大的句子数」，
 *   多课节课程会低估且重复完成不累计，已废弃为统计来源。
 * · mistakeCount    = Σ sessions.mistake_count（每个课节×模式槽位最近一次
 *   上报的错误数；听写/拼图/逐词客户端按本轮累计上报，口语/学习恒为 0）。
 * · elapsedSeconds  = Σ sessions.elapsed_seconds，同上口径。
 */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await getSession()
    if (!session) return NextResponse.json({ error: "请先登录" }, { status: 401 })
    if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

    const { id } = await params
    const [course] = await db
      .select()
      .from(courses)
      .where(and(eq(courses.id, id), eq(courses.isPublished, 1), aliveCourse))
      .limit(1)
    if (!course) return NextResponse.json({ error: "Not found" }, { status: 404 })

    const [lessonRows, revoked, viewerRow, acquiredRow] = await Promise.all([
      db
        .select({
          id: lessons.id,
          title: lessons.title,
          summary: lessons.summary,
          sortOrder: lessons.sortOrder,
        })
        .from(lessons)
        .where(and(eq(lessons.courseId, id), aliveLesson))
        .orderBy(asc(lessons.sortOrder)),

      // 会员态：与 /api/courses/sentences 同一套（先过期结算再读）
      checkAndExpirePro(session.userId),
      db
        .select({ isPro: users.isPro, trialClaimedAt: users.trialClaimedAt })
        .from(users)
        .where(eq(users.id, session.userId))
        .limit(1),
      db
        .select({ id: userAcquiredCourses.id })
        .from(userAcquiredCourses)
        .where(
          and(
            eq(userAcquiredCourses.userId, session.userId),
            eq(userAcquiredCourses.courseId, id),
          ),
        )
        .limit(1),
    ])

    // drizzle 的 select().limit(1) 返回数组——取 [0] 而不是把数组当对象
    const viewer = viewerRow[0]
    const isPro = revoked ? false : !!viewer?.isPro
    const trialAvailable = !isPro && viewer?.trialClaimedAt == null

    const lessonIds = lessonRows.map((l) => l.id)

    // 句子数与练习会话都只在「有课节」时才值得查
    const [sentenceCounts, sessionRows] = lessonIds.length
      ? await Promise.all([
          // 与 /api/courses/mine 同口径：只过滤软删除，不做「可用句」质量过滤
          //（卡片和详情页显示同一个数，进练习页才按质量筛）
          db
            .select({ lessonId: sentences.lessonId, n: sql<number>`count(*)` })
            .from(sentences)
            .where(and(inArray(sentences.lessonId, lessonIds), aliveSentence))
            .groupBy(sentences.lessonId),
          db
            .select({
              lessonId: practiceSessions.lessonId,
              state: practiceSessions.state,
              currentIndex: practiceSessions.currentIndex,
              mistakeCount: practiceSessions.mistakeCount,
              elapsedSeconds: practiceSessions.elapsedSeconds,
              updatedAt: practiceSessions.updatedAt,
              completedRounds: practiceSessions.completedRounds,
            })
            .from(practiceSessions)
            .where(
              and(
                eq(practiceSessions.userId, session.userId),
                eq(practiceSessions.courseId, id),
              ),
            ),
        ])
      : [[], []]

    const countByLesson = new Map<string, number>()
    for (const r of sentenceCounts) {
      if (r.lessonId) countByLesson.set(r.lessonId, Number(r.n))
    }

 // 课节状态派生（三态：completed / current / none）：
    // · completed —— 任一模式练完（state='completed'）
    // · current   —— 有 active 槽位且推进过（currentIndex>0），「继续练习」
    // · none      —— 没碰过或刚开过头
    // lastPracticedAt 取该课所有槽位里最新的 updatedAt（「最近练习」标签）。
    type LessonAgg = {
      completed: boolean
      current: boolean
      lastPracticedAt: number
      /** 该课所有模式累计「练完几轮」——「已练 N 次」就是它。 */
      completedRounds: number
    }
    const aggByLesson = new Map<string, LessonAgg>()
    let practiceCount = 0
    let completedRounds = 0
    let mistakeCount = 0
    let elapsedSeconds = 0
    for (const s of sessionRows) {
      practiceCount += 1
      // 完成轮次：每行是「课节×模式」，这里跨模式求和（听写 3 轮 + 拼图 1 轮 = 4）
      completedRounds += Number(s.completedRounds ?? 0)
      mistakeCount += Number(s.mistakeCount ?? 0)
      elapsedSeconds += Number(s.elapsedSeconds ?? 0)
      const t = new Date(s.updatedAt).getTime()
      const agg = aggByLesson.get(s.lessonId) ?? {
        completed: false,
        current: false,
        lastPracticedAt: 0,
        completedRounds: 0,
      }
      if (s.state === "completed") agg.completed = true
      else if (s.state === "active" && Number(s.currentIndex ?? 0) > 0) agg.current = true
      if (Number.isFinite(t) && t > agg.lastPracticedAt) agg.lastPracticedAt = t
      agg.completedRounds += Number(s.completedRounds ?? 0)
      aggByLesson.set(s.lessonId, agg)
    }

    const lessonsOut = lessonRows.map((l) => {
      const agg = aggByLesson.get(l.id)
      const state = agg?.completed ? "completed" : agg?.current ? "current" : "none"
      return {
        id: l.id,
        title: l.title,
        summary: l.summary,
        sortOrder: l.sortOrder,
        sentenceCount: countByLesson.get(l.id) ?? 0,
        state: state as "completed" | "current" | "none",
        lastPracticedAt: agg?.lastPracticedAt
          ? new Date(agg.lastPracticedAt).toISOString()
          : null,
        // 「已练 N 次」：跨模式求和的完成轮次（0 = 还没练完过一轮）
        completedRounds: agg?.completedRounds ?? 0,
      }
    })

    // 完成课节数 = 有 completed 会话的 distinct lesson（与 /api/courses/mine
    // 的 count(distinct lesson_id) 口径一致；同一课多模式各占一行，不能数行）
    const completedLessons = lessonsOut.filter((l) => l.state === "completed").length
    const totalLessons = lessonsOut.length

    // 完成句数 = 已完成课节的句子数之和（按 distinct lesson 去重，同一课多
    // 模式只算一次）。旧口径读 userCourseProgress.sentenceCount，而该字段由
    // 客户端「整课完成时上报本课句数」+ GREATEST 维护，实际存的是「单次完成
    // 课节里最大的句子数」，多课节课程会严重低估、重复完成不会累计。从
    // completed 会话推导与 completedLessons 同源，历史数据也能自动对齐。
    const completedSentences = lessonsOut
      .filter((l) => l.state === "completed")
      .reduce((sum, l) => sum + l.sentenceCount, 0)

    return NextResponse.json({
      course: {
        id: course.id,
        title: course.title,
        description: course.description,
        coverUrl: course.coverUrl,
        learnerCount: course.learnerCount,
        categoryKey: course.categoryKey,
        subCategoryKey: course.subCategoryKey,
        textbookVersion: course.textbookVersion,
        /*
          来源（official / user）。前端据此在会员投稿课上给出「举报侵权」入口
          （设计稿 §9.3）：投稿课的版权由作者声明，平台未核 —— 必须有下架通道的入口。
          官方课不显示，免得给正常课程挂一条"侵权"暗示。
        */
        source: course.source,
        sourceName: course.sourceName,
      },
      stats: {
        practiceCount,
        // 累计完成轮次（练到完成页算 1 次，跨模式求和）——「练习次数」卡改用它，
        // 旧口径 practiceCount（课节×模式的行数）不再当「次数」展示。
        completedRounds,
        completedSentences,
        mistakeCount,
        elapsedSeconds,
      },
      progress: {
        completedLessons,
        totalLessons,
        percent: totalLessons ? Math.round((completedLessons / totalLessons) * 100) : 0,
      },
      viewer: {
        isPro,
        trialAvailable,
        // 注意不能写 !!acquiredRow——空数组也是 truthy，会把没获取过判成获取过
        acquired: acquiredRow.length > 0,
      },
      lessons: lessonsOut,
    })
  } catch (e) {
    console.error("[courses/[id]/detail GET]", e)
    return NextResponse.json({ error: "server_error" }, { status: 500 })
  }
}
