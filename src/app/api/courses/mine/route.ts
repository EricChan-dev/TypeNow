import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import {
  coinLogs,
  courses,
  lessons,
  practiceSessions,
  sentences,
  userAcquiredCourses,
} from "@/lib/db/schema"
import { getSession } from "@/lib/auth/session"
import { aliveCourse, aliveLesson, aliveSentence } from "@/lib/soft-delete"
import { and, eq, gte, inArray, sql } from "drizzle-orm"
import { buildStoreFacets } from "@/lib/store-facets"
import { COURSE_CATEGORIES } from "@/types/course"
import { shanghaiDayStart, toShanghaiDateStr } from "@/lib/practice-stats"

/**
 * 「我的课程」专用接口。
 *
 * ── 为什么必须新开一个接口，而不是继续用 /api/courses/list ────────────────────
 *
 * 原先前端调 `/api/courses/list?pageSize=500`，然后**在前端筛**自己学过/获取过的课。
 * 但 list 路由把 pageSize 夹在上限 100（见该文件第 31 行），而生产库有 774 门在架课程
 * 且默认按 created_at 倒序 —— 结果是最新 100 门之外的课程对「我的课程」完全不可见。
 *
 * 实测（2026-09-29）：674/774 门（87%）不可见；user_course_progress 里有 24 行指向
 * 被挡住的课程，涉及 15/26 个用户，其中 13 个真实微信用户。
 *
 * ── 为什么不干脆把 list 的 pageSize 上限提高 ─────────────────────────────────
 *
 * `courses.cover_url` 是 mediumtext，而后台的「上传封面」把图片转成 base64 dataURL
 * 直接写进这一列。一旦有人用后台传几张封面，全量拉取立刻变成 MB 级载荷。
 * 把过滤搬到服务端既是修 bug，也是去掉这个隐患。（2026-10 隐患已从源头拆除：
 * 上传改为内容寻址文件存储，cover_url 只存几十字节路径；本接口也做了列裁剪。）
 *
 * ── 筛选 / 排序 / 学习情况（2026-10-21，用户要求与课程广场对齐）───────────────
 *
 * - categoryKey / subCategoryKey：与广场同名同语义的两级分类筛选。
 * - sortMode：「我的课程」自己的排序档，不复用广场的 SortMode（latest/most_used/name
 *   对个人课没有意义）—— smart(默认,未学完最前→最近练习) / joined(加入时间) /
 *   last_practiced(最近练习) / progress(练习进度)。
 * - facets：当前用户自己的课程在各分类的分布（随搜索词变，口径与广场一致：
 *   标签上的数字 = 当前搜索词下点进去看到的数量）。用 buildStoreFacets 装配，
 *   保证「全部 = 各分类之和 + 未分类」恒等式与广场同一条实现。
 * - summary：顶部「学习情况」统计条。刻意**不随**搜索/筛选变化 —— 它回答的是
 *   「我学得怎么样」，不是「当前筛选下有多少」；广场没有这块，参照竞品
 *   「我的课程」顶部的统计卡（加入课程/总课节数/已完成课节/学习中课程/
 *   今日练习课程/今日时长）。
 *   今日时长取 coinLogs(type='sentence').durationSeconds —— 练习时长只在领奖请求里
 *   上报（DictationPractice.tsx），首页热力图用的同一来源，口径一致。
 *   今日练习课程取 practiceSessions.updated_at 在今天的 distinct 课程 —— 恢复槽位
 *   是 (user, lesson, mode) 一行，练过必更新，足够判「今天练过哪些课」。
 * - search 改为 JS 过滤（title.includes，大小写不敏感）：courseSearchCondition 只是
 *   title 的 LIKE（MySQL CI 排序规则下等价于 includes），而 summary/facets 需要
 *   「未搜索」的全量行，一次查询全量行再在 JS 里筛，省一条重复查询。
 */
export async function GET(request: Request) {
  const session = await getSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  // ── 分页 / 搜索 / 筛选 / 排序参数 ─────────────────────────────────────────
  // current:页码,从 1 起;pageSize:每页条数(默认 12,夹在 1-50);
  // search:按课程标题模糊匹配;categoryKey/subCategoryKey:两级分类;sortMode:排序档。
  const { searchParams } = new URL(request.url)
  const current = Math.max(1, Number.parseInt(searchParams.get("current") ?? "1", 10) || 1)
  const pageSize = Math.min(50, Math.max(1, Number.parseInt(searchParams.get("pageSize") ?? "12", 10) || 12))
  const search = searchParams.get("search")?.trim() ?? ""
  const categoryKey = searchParams.get("categoryKey")?.trim() ?? ""
  const subCategoryKey = searchParams.get("subCategoryKey")?.trim() ?? ""
  // contentType：课型（video / text，见 COURSE_TYPE_FILTERS）。与分类正交的另一条轴，
  // 「我的课程」也要能单独筛出视频课 —— 广场那边同名同义。
  const contentType = searchParams.get("contentType")?.trim() ?? ""
  const sortMode = searchParams.get("sortMode")?.trim() ?? "smart"

  /**
   * 「已练习过」与「上次练习时间」的唯一事实源 = practice_sessions 的
   * max(updated_at)（恢复槽位 (user, lesson, mode) 一行，练过必更新）。
   * 不用 user_course_progress.last_studied_at：那一行只在结算 POST
   * （/api/user/progress）时才写 —— 实测 2026-10-21，用户 6e014b04 在
   * practice_sessions 有 3 行（含当天），user_course_progress 却是 0 行，
   * 以它为源会漏掉「练过但从未结算」的课程、徽标也全部消失。
   */
  const [acquired, practiced] = await Promise.all([
    db
      .select({ courseId: userAcquiredCourses.courseId })
      .from(userAcquiredCourses)
      .where(eq(userAcquiredCourses.userId, session.userId)),
    db
      .select({
        courseId: practiceSessions.courseId,
        lastAt: sql<string | Date>`max(${practiceSessions.updatedAt})`,
      })
      .from(practiceSessions)
      .where(eq(practiceSessions.userId, session.userId))
      .groupBy(practiceSessions.courseId),
  ])

  // 我的课程 = 已获取 ∪ 已练习过（与原前端逻辑一致，只是搬到了服务端）
  const lastStudied = new Map<string, number>()
  const lastStudiedIso = new Map<string, string>()
  for (const row of practiced) {
    const at = new Date(row.lastAt)
    lastStudied.set(row.courseId, at.getTime())
    lastStudiedIso.set(row.courseId, at.toISOString())
  }
  const ids = [...new Set([...acquired.map((r) => r.courseId), ...lastStudied.keys()])]

  // 学习情况统计的公共零值（ids 为空时整页都是零，不查库）
  const zeroSummary = {
    totalCourses: 0,
    totalLessons: 0,
    completedLessons: 0,
    activeCourses: 0,
    todayCourses: 0,
    todaySeconds: 0,
  }
  if (ids.length === 0) {
    return NextResponse.json({ data: [], total: 0, current, pageSize, facets: null, summary: zeroSummary })
  }

  // 今天（上海日历日）：summary 的「今日」口径
  const todayStr = toShanghaiDateStr()
  const todayStart = shanghaiDayStart(todayStr)

  const [rows, lessonCounts, sentenceCounts, completedCounts, todayRows, todaySecondsRows] =
    await Promise.all([
      db
        .select({
          // 与 /api/courses/list 同一套裁列（逐条理由见那边注释）：description /
          // usage_count / created_by / deleted_* 不进「我的课程」载荷；
          // 卡片要的课时/句子/完成数在下面单独聚合，不依赖被裁掉的列。
          id: courses.id,
          title: courses.title,
          coverUrl: courses.coverUrl,
          source: courses.source,
          sourceName: courses.sourceName,
          sourceAvatar: courses.sourceAvatar,
          categoryKey: courses.categoryKey,
          subCategoryKey: courses.subCategoryKey,
          textbookVersion: courses.textbookVersion,
          learnerCount: courses.learnerCount,
          isPublished: courses.isPublished,
          contentType: courses.contentType,
          createdAt: courses.createdAt,
        })
        .from(courses)
        // 刻意**不带** search 条件：全量行是 facets / summary 的口径基准，
        // 搜索在 JS 里按 title 过滤（courseSearchCondition 只是 title 的 LIKE）。
        .where(
          and(
            inArray(courses.id, ids),
            eq(courses.isPublished, 1),
            aliveCourse,
            // 这里**刻意不**加 textCourseOnly()：2026-11 用户要求「视频课和正常课程
            // 一样，也可以出现在我的课程里」。视频课只在这条私人列表里出现，
            // 课程广场 / 首页推荐 / 教材同步仍然排除它（那边是「挑课」货架）。
            // 客户端按 contentType 决定点击去哪：video → /home/animation/[id]。
          ),
        ),

      // aliveLesson 不能省：软删除模块顶部写明「所有读这三张表的地方都必须带上
      // 对应的 aliveXxx 谓词」，否则已下架的课时会被算进「N 课」里
      db
        .select({ courseId: lessons.courseId, n: sql<number>`count(*)` })
        .from(lessons)
        .where(and(inArray(lessons.courseId, ids), aliveLesson))
        .groupBy(lessons.courseId),

      // 句子数要经 lessons 关联（课程不直接持有句子），两边都要活体过滤
      db
        .select({ courseId: lessons.courseId, n: sql<number>`count(*)` })
        .from(sentences)
        .innerJoin(lessons, eq(sentences.lessonId, lessons.id))
        .where(and(inArray(lessons.courseId, ids), aliveLesson, aliveSentence))
        .groupBy(lessons.courseId),

      /**
       * 已完成的课时数。
       *
       * 刻意**不用** `user_course_progress.sentenceCount` 算进度百分比 ——
       * 那一列是 GREATEST(...) 维护的单调累计值（重练会持续增长），拿它当分子
       * 会出现 >100% 的进度条。`practice_sessions.state='completed'` 配合
       * UNIQUE(user_id, lesson_id, mode) 才是「这课练完了」的信号。
       *
       * 必须是 count(DISTINCT lesson_id)：加了 mode 之后同一课在每个模式各占一行，
       * 用户把一课在听写和口语都练完会得到两行 completed。直接 count(*) 会让
       * 分子翻倍、进度条超过 100%。「完成了几课」按课时去重才是用户理解的口径。
       *
       * 这里刻意**不做**软删除过滤：用户当初确实练过，内容下架不该改写他的进度历史。
       * （soft-delete 模块顶部把「练习记录等历史统计」明确列为故意不过滤的场景。）
       */
      db
        .select({
          courseId: practiceSessions.courseId,
          n: sql<number>`count(distinct ${practiceSessions.lessonId})`,
        })
        .from(practiceSessions)
        .where(
          and(
            eq(practiceSessions.userId, session.userId),
            eq(practiceSessions.state, "completed"),
            inArray(practiceSessions.courseId, ids),
          ),
        )
        .groupBy(practiceSessions.courseId),

      // 今日练过的课程数（summary 用，不随搜索/筛选变）
      db
        .select({ n: sql<number>`count(distinct ${practiceSessions.courseId})` })
        .from(practiceSessions)
        .where(and(eq(practiceSessions.userId, session.userId), gte(practiceSessions.updatedAt, todayStart))),

      // 今日练习秒数（summary 用）：与首页热力图同一来源 —— 金币流水里
      // type='sentence' 行的 durationSeconds（练习时长只在领奖请求里上报）
      db
        .select({ n: sql<number>`coalesce(sum(${coinLogs.durationSeconds}), 0)` })
        .from(coinLogs)
        .where(and(eq(coinLogs.userId, session.userId), eq(coinLogs.type, "sentence"), eq(coinLogs.date, todayStr))),
    ])

  const lessonMap = new Map(lessonCounts.map((r) => [r.courseId, Number(r.n)]))
  const sentenceMap = new Map(sentenceCounts.map((r) => [r.courseId, Number(r.n)]))
  const completedMap = new Map(completedCounts.map((r) => [r.courseId, Number(r.n)]))

  const withStats = rows.map((course) => ({
    ...course,
    stats: {
      lessonCount: lessonMap.get(course.id) ?? 0,
      sentenceCount: sentenceMap.get(course.id) ?? 0,
      completedLessons: completedMap.get(course.id) ?? 0,
    },
    /**
     * 上次练习时间，供卡片上的「X 前学过」徽标用。
     * 来源见上面 practiced 查询的注释：practice_sessions.max(updated_at)，
     * 练过必更新；user_course_progress 只在结算 POST 时写，靠它徽标会整批消失。
     * 已获取但从未练习过的课为 null。
     */
    lastStudiedAt: lastStudiedIso.get(course.id) ?? null,
  }))

  // ── 学习情况 summary：全量行算，不随搜索/筛选变 ────────────────────────────
  const summary = {
    totalCourses: rows.length,
    totalLessons: withStats.reduce((acc, c) => acc + c.stats.lessonCount, 0),
    completedLessons: withStats.reduce((acc, c) => acc + c.stats.completedLessons, 0),
    activeCourses: withStats.filter(
      (c) => c.stats.completedLessons > 0 && c.stats.completedLessons < c.stats.lessonCount,
    ).length,
    todayCourses: Number(todayRows[0]?.n ?? 0),
    todaySeconds: Number(todaySecondsRows[0]?.n ?? 0),
  }

  // ── 搜索（title 模糊，与 courseSearchCondition 的 LIKE 同义、大小写不敏感）──
  const needle = search.toLowerCase()
  const searchRows = needle ? withStats.filter((c) => c.title.toLowerCase().includes(needle)) : withStats

  // ── facets：当前搜索词下、用户自己的课程在各分类的分布 ────────────────────
  // 每门课一行 count=1，交给 buildStoreFacets 装配（聚合/未分类/恒等式都在那边）。
  const facets = buildStoreFacets(
    searchRows.map((c) => ({
      categoryKey: c.categoryKey,
      subCategoryKey: c.subCategoryKey,
      count: 1,
      contentType: c.contentType,
    })),
    COURSE_CATEGORIES,
  )

  // ── 分类筛选（与广场同名同语义）─────────────────────────────────────────
  let listRows = searchRows
  if (categoryKey) listRows = listRows.filter((c) => c.categoryKey === categoryKey)
  if (subCategoryKey) listRows = listRows.filter((c) => c.subCategoryKey === subCategoryKey)
  // 课型筛选：与分类正交，单独一条（和广场的 ?contentType= 一致）
  if (contentType) listRows = listRows.filter((c) => (c.contentType ?? "text") === contentType)

  // ── 排序 ─────────────────────────────────────────────────────────────────
  // 「学完」= 有课时且完成课时数 ≥ 总课时(0 课时的课永远算未学完,不沉底);
  // smart（默认）= 未学完最前 → 上次学习时间倒序 → 上架时间兜底,保证稳定。
  const finished = (c: { stats: { lessonCount: number; completedLessons: number } }) =>
    c.stats.lessonCount > 0 && c.stats.completedLessons >= c.stats.lessonCount
  const createdAtMs = (c: { createdAt: Date | string }) => new Date(c.createdAt).getTime()
  const studiedMs = (c: { id: string }) => lastStudied.get(c.id) ?? 0

  if (sortMode === "joined") {
    // 加入时间：新加入的在前。加入时间以 user_acquired_courses 为准的课与
    // 仅练习过的课都没有精确行，统一用课程上架时间兜底（现有卡片无更准字段）。
    listRows = [...listRows].sort((a, b) => createdAtMs(b) - createdAtMs(a))
  } else if (sortMode === "last_practiced") {
    // 最近练习：练过的按时间倒序，从未练过的沉底（按上架时间兜底）
    listRows = [...listRows].sort((a, b) => {
      const diff = studiedMs(b) - studiedMs(a)
      if (diff !== 0) return diff
      return createdAtMs(b) - createdAtMs(a)
    })
  } else if (sortMode === "progress") {
    // 练习进度：完成课时占比倒序；0 课时的课没有进度可言，排最后
    const ratio = (c: { stats: { lessonCount: number; completedLessons: number } }) =>
      c.stats.lessonCount > 0 ? c.stats.completedLessons / c.stats.lessonCount : -1
    listRows = [...listRows].sort((a, b) => {
      const diff = ratio(b) - ratio(a)
      if (diff !== 0) return diff
      return studiedMs(b) - studiedMs(a)
    })
  } else {
    // smart（默认）：未学习完的排最前，组内按上次学习时间倒序，上架时间兜底
    listRows = [...listRows].sort((a, b) => {
      const fa = finished(a) ? 1 : 0
      const fb = finished(b) ? 1 : 0
      if (fa !== fb) return fa - fb
      const byStudy = studiedMs(b) - studiedMs(a)
      if (byStudy !== 0) return byStudy
      return createdAtMs(b) - createdAtMs(a)
    })
  }

  const total = listRows.length
  const start = (current - 1) * pageSize
  return NextResponse.json({
    data: listRows.slice(start, start + pageSize),
    total,
    current,
    pageSize,
    facets,
    summary,
  })
}
