import { NextResponse } from "next/server"
import { getSession } from "@/lib/auth/session"
import { db } from "@/lib/db"
import {
  practiceRecords,
  reviewQueue,
  checkIns,
  sentences,
  lessons,
  courses,
  coinLogs,
  users,
  wordbookItems,
  pronunciationScores,
  aiTalkLogs,
} from "@/lib/db/schema"
import { eq, and, gte, lte, desc, sql, count } from "drizzle-orm"
import { aliveSentence } from "@/lib/soft-delete"
import { usableSentenceSql } from "@/lib/sentence-quality"
import {
  buildDailySeries,
  computeStreak,
  shiftShanghaiDate,
  toShanghaiDateStr,
} from "@/lib/practice-stats"
import { CHECK_IN_GOAL_DEFAULT, clampCheckInGoal } from "@/lib/coins"

export async function GET() {
  const session = await getSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const userId = session.userId
  const now = new Date()
  const today = toShanghaiDateStr(now)
  // 热力图按 coin_logs.date（VARCHAR 'YYYY-MM-DD'）过滤，所以用日期串比较，
  // 不再用 created_at 的时间戳 —— ISO 日期串的字典序与时间序一致。
  const yearAgoDate = shiftShanghaiDate(today, -365)

  // 全站统一 Asia/Shanghai 口径：DATETIME 以 +08:00 墙上时间存储（见 lib/db），
  // 所以 DATE(created_at) 直接就是上海日历日，签到 / streak / 热力图 / 练习量同源。
  const weekStart = `${shiftShanghaiDate(today, -6)} 00:00:00`
  // 今日零点（上海墙上时间）。DATETIME 列以 +08:00 墙上时间存储（见 lib/db），
  // 所以直接与日期串前缀比较即可，不需要 CONVERT_TZ。
  const todayStart = `${today} 00:00:00`
  const tomorrowStart = `${shiftShanghaiDate(today, 1)} 00:00:00`

  const thisMonthStart = `${today.slice(0, 7)}-01`

  const [
    totalResult,
    totalDaysResult,
    todayResult,
    pendingResult,
    reviewDueResult,
    reviewedTodayResult,
    heatmapResult,
    checkInResult,
    lastStudiedResult,
    checkInsThisMonthResult,
    userGoalResult,
    recentPracticesResult,
    weeklyResult,
    totalDurationResult,
    totalMistakesResult,
    reviewBreakdownResult,
    wordbookCountResult,
    pronunciationTodayResult,
    aiTalkTodayResult,
  ] = await Promise.all([
    // Total sentences practiced (all time)
    db
      .select({ cnt: count() })
      .from(practiceRecords)
      .where(eq(practiceRecords.userId, userId)),

    // Total distinct days practiced
    db
      .select({ cnt: sql<number>`COUNT(DISTINCT DATE(${practiceRecords.createdAt}))` })
      .from(practiceRecords)
      .where(eq(practiceRecords.userId, userId)),

    // Today's sentence count (Asia/Shanghai)
    //
    // 必须 `COUNT(DISTINCT sentence_id)`，不能用 `COUNT(*)`：这个数字在首页
    // 是**打卡进度**，而打卡门槛（api/home/check-in）判的就是「今日练过的不同
    // 句子数」。同一句练三遍时 COUNT(*) 算 3、门槛只认 1，首页写着「3/50」、
    // 点打卡却说「还差 49 句」，自相矛盾。
    db
      .select({ cnt: sql<number>`COUNT(DISTINCT ${practiceRecords.sentenceId})` })
      .from(practiceRecords)
      .where(
        and(
          eq(practiceRecords.userId, userId),
          sql`DATE(${practiceRecords.createdAt}) = ${today}`
        )
      ),

    // Pending reviews
    db
      .select({ cnt: count() })
      .from(reviewQueue)
      .where(
        and(
          eq(reviewQueue.userId, userId),
          eq(reviewQueue.status, "pending")
        )
      ),

    // 与无筛选复习入口保持同一到期及句子可用口径。
    db
      .select({ cnt: count() })
      .from(reviewQueue)
      .innerJoin(sentences, eq(reviewQueue.sentenceId, sentences.id))
      .where(and(
        eq(reviewQueue.userId, userId),
        eq(reviewQueue.status, "pending"),
        lte(reviewQueue.nextReviewAt, now),
        usableSentenceSql(sentences.chinese, sentences.english),
        aliveSentence,
      )),

    // 仅记录过的复习行为算完成，按上海墙上时间的半开区间统计。
    db
      .select({ cnt: count() })
      .from(practiceRecords)
      .where(and(
        eq(practiceRecords.userId, userId),
        eq(practiceRecords.isReview, 1),
        sql`${practiceRecords.createdAt} >= ${todayStart}`,
        sql`${practiceRecords.createdAt} < ${tomorrowStart}`,
      )),

    // Heatmap: 每日获得的金币与练习时长，最近 365 天。
    //
    // 2026-09-29 数据源由 diamond_logs 改为 coin_logs：练习奖励已改发金币，
    // 而热力图表达的是**学习活跃度**，跟着奖励货币走才不会变成空白。
    // 响应字段名（heatmap / heatmapDuration）保持不变，所以前端无需改动。
    //
    // 练习时长也只记在这一张表上（practice_records 没有 duration_seconds 列，
    // 时长是在领奖请求里上报的），两个指标必须同源才不会一个有一个没有。
    db
      .select({
        date: coinLogs.date,
        coins: sql<number>`COALESCE(SUM(${coinLogs.amount}), 0)`,
        duration: sql<number>`COALESCE(SUM(${coinLogs.durationSeconds}), 0)`,
      })
      .from(coinLogs)
      .where(
        and(
          eq(coinLogs.userId, userId),
          gte(coinLogs.date, yearAgoDate)
        )
      )
      .groupBy(coinLogs.date),

    // Check-in dates for last 400 days (for streak calc)
    db
      .select({ date: checkIns.date })
      .from(checkIns)
      .where(eq(checkIns.userId, userId))
      .orderBy(desc(checkIns.date))
      .limit(400),

    // Last studied course/lesson
    db
      .select({
        courseId: courses.id,
        lessonId: lessons.id,
        courseTitle: courses.title,
        lessonTitle: lessons.title,
        studiedAt: practiceRecords.createdAt,
      })
      .from(practiceRecords)
      .innerJoin(sentences, eq(practiceRecords.sentenceId, sentences.id))
      .innerJoin(lessons, eq(sentences.lessonId, lessons.id))
      .innerJoin(courses, eq(lessons.courseId, courses.id))
      .where(eq(practiceRecords.userId, userId))
      .orderBy(desc(practiceRecords.createdAt))
      .limit(1),

    // Check-ins this month (for monthly calendar)
    db
      .select({ date: checkIns.date })
      .from(checkIns)
      .where(
        and(
          eq(checkIns.userId, userId),
          gte(checkIns.date, thisMonthStart)
        )
      ),

    // User's check-in goal（打卡目标＝当日练习句数，语义见 lib/coins.ts）
    //
    // 这里**不再**单独查「今日钻石数」：打卡门槛已改为练习句数，而今日句数就是
    // 上面的 todayResult，没必要再查一遍；也不该再暴露一个会误导人的钻石口径
    // （前端据此显示"还差 N 颗💎"会与实际门槛完全对不上）。
    db
      .select({ checkInGoal: users.checkInGoal })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1),

    // Recent practices (last 8)
    db
      .select({
        courseId: courses.id,
        lessonId: lessons.id,
        courseTitle: courses.title,
        lessonTitle: lessons.title,
        sentenceText: sentences.english,
        studiedAt: practiceRecords.createdAt,
      })
      .from(practiceRecords)
      .innerJoin(sentences, eq(practiceRecords.sentenceId, sentences.id))
      .innerJoin(lessons, eq(sentences.lessonId, lessons.id))
      .innerJoin(courses, eq(lessons.courseId, courses.id))
      .where(eq(practiceRecords.userId, userId))
      .orderBy(desc(practiceRecords.createdAt))
      .limit(8),

    // Weekly practice counts (last 7 days, Asia/Shanghai) — 练习量维度，不用钻石
    db
      .select({
        date: sql<string>`DATE(${practiceRecords.createdAt})`,
        count: count(),
      })
      .from(practiceRecords)
      .where(
        and(
          eq(practiceRecords.userId, userId),
          sql`${practiceRecords.createdAt} >= ${weekStart}`
        )
      )
      .groupBy(sql`DATE(${practiceRecords.createdAt})`),

    // 累计练习时长（秒，全历史）—— 首页「千小时进度」用。
    // 与热力图同源（coin_logs.duration_seconds），但**不带 365 天窗口**：
    // 千小时是长期目标，只统计最近一年会让进度条无故回退。
    db
      .select({ total: sql<number>`COALESCE(SUM(${coinLogs.durationSeconds}), 0)` })
      .from(coinLogs)
      .where(eq(coinLogs.userId, userId)),

    // 累计错题（全历史）—— 首页「错题统计」用。
    // practice_records.mistakes 由练习页上报（见 api/practice/record），是唯一
    // 存有错题数的列，没有分类字段 —— 所以下面「分类」用待复习状态的三个区间代替。
    db
      .select({ total: sql<number>`COALESCE(SUM(${practiceRecords.mistakes}), 0)` })
      .from(practiceRecords)
      .where(eq(practiceRecords.userId, userId)),

 // 错题按掌握程度分档（借 review_queue 的 FSRS 字段 —— 库里没有错题分类
    // 字段，硬造拼写/语法/词汇三分类会得到三个恒为 0 的死格）。
    // 分档口径与 lib/review-utils.ts 的 masteryLabel 保持一致：
    //   status='done' → 已掌握；consecutive_ok>=3 → 接近掌握；其余 → 复习中。
    db
      .select({
        mastered: sql<number>`SUM(CASE WHEN ${reviewQueue.status} = 'done' THEN 1 ELSE 0 END)`,
        almost: sql<number>`SUM(CASE WHEN ${reviewQueue.status} <> 'done' AND ${reviewQueue.consecutiveOk} >= 3 THEN 1 ELSE 0 END)`,
        reviewing: sql<number>`SUM(CASE WHEN ${reviewQueue.status} <> 'done' AND ${reviewQueue.consecutiveOk} < 3 THEN 1 ELSE 0 END)`,
      })
      .from(reviewQueue)
      .where(eq(reviewQueue.userId, userId)),

 // 单词本词量 —— 首页「词汇学习」卡片用。
    db
      .select({ cnt: count() })
      .from(wordbookItems)
      .where(eq(wordbookItems.userId, userId)),

    // 今日跟读评分次数 —— 与 AI 口语对话分开统计，后者是另一个维度。
    //
 // 为什么按「次数」而不是「分钟」计量：我们的额度单位本来就是 AI 调用
    // 次数（FREE_PRONUNCIATION_PER_DAY=10 / PRO=100，见 lib/membership-benefits.ts），
 // 从来没有「分钟」这个概念。换算成分钟会得到一个无法与后端对账的数字。
    //
    // 按 sentence_id 计数而不是 COUNT(*)：这张表对 (user_id, sentence_id) 有唯一键，
    // 同一条重录是覆盖更新，所以 COUNT(*) 与 COUNT(DISTINCT) 结果相同 —— 用后者是把
    // 「一次评测 = 一条记录」这个不变量写进查询里，即使将来唯一键变了也不会重复计数。
    db
      .select({ cnt: sql<number>`COUNT(DISTINCT ${pronunciationScores.sentenceId})` })
      .from(pronunciationScores)
      .where(
        and(
          eq(pronunciationScores.userId, userId),
          sql`${pronunciationScores.createdAt} >= ${todayStart}`
        )
      ),

    // 今日 AI 口语对话局数 —— 首页每日任务/会员指标用。
    // 一局一行（ai_talk_logs），不是每条消息一行，口径见 lib/ai-talk/quota。
    db
      .select({ cnt: sql<number>`COUNT(*)` })
      .from(aiTalkLogs)
      .where(
        and(
          eq(aiTalkLogs.userId, userId),
          sql`DATE(${aiTalkLogs.createdAt}) = ${today}`
        )
      ),
  ])

  const checkInDates = checkInResult.map((r) => r.date)
  const checkedInToday = checkInDates.includes(today)
  const streakDays = computeStreak(checkInDates, today)

  const heatmap: Record<string, number> = {}
  const heatmapDuration: Record<string, number> = {}
  for (const row of heatmapResult) {
    heatmap[row.date] = Number(row.coins)
    heatmapDuration[row.date] = Number(row.duration)
  }

  // 本周练习序列：连续 7 天，最后一项恒为「今天」（上海时区），前端不必自己算时区
  const weekly = buildDailySeries(
    weeklyResult.map((r) => ({ date: r.date, count: Number(r.count) })),
  )

  const lastStudied = lastStudiedResult[0]
    ? {
        courseId: lastStudiedResult[0].courseId,
        lessonId: lastStudiedResult[0].lessonId,
        courseTitle: lastStudiedResult[0].courseTitle,
        lessonTitle: lastStudiedResult[0].lessonTitle,
        studiedAt: lastStudiedResult[0].studiedAt?.toISOString() ?? "",
      }
    : null

  const checkInDatesThisMonth = checkInsThisMonthResult.map((r) => r.date)
  // 打卡进度＝今日练习句数 / 打卡目标（目标语义见 lib/coins.ts：练习句数，非货币）
  const todaySentences = Number(todayResult[0]?.cnt ?? 0)
  // 也走 clampCheckInGoal：库里的历史值可能低于新下限（20 句），
  // 不夹的话首页会显示 10 句、而打卡接口按 20 句判定，两边文案互相打脸。
  const checkInGoal = clampCheckInGoal(userGoalResult[0]?.checkInGoal ?? CHECK_IN_GOAL_DEFAULT)

  // 千小时进度的两个口径：累计秒数（原始）与累计小时（前端直接显示）。
  // 一千小时是目标常量，前端按 totalDurationHours / 1000 画进度条。
  const totalDurationSeconds = Number(totalDurationResult[0]?.total ?? 0)
  const totalDurationHours = totalDurationSeconds / 3600

  const totalMistakes = Number(totalMistakesResult[0]?.total ?? 0)
  const reviewBreakdown = {
    mastered: Number(reviewBreakdownResult[0]?.mastered ?? 0),
    almost: Number(reviewBreakdownResult[0]?.almost ?? 0),
    reviewing: Number(reviewBreakdownResult[0]?.reviewing ?? 0),
  }
  const wordbookCount = Number(wordbookCountResult[0]?.cnt ?? 0)
  const pronunciationToday = Number(pronunciationTodayResult[0]?.cnt ?? 0)
  const aiTalkToday = Number(aiTalkTodayResult[0]?.cnt ?? 0)

  // Deduplicate by (courseId, lessonId), keeping the latest
  const seenKey = new Set<string>()
  const recentPractices = recentPracticesResult
    .filter((r) => {
      const key = `${r.courseId}-${r.lessonId}`
      if (seenKey.has(key)) return false
      seenKey.add(key)
      return true
    })
    .map((r) => ({
      courseId: r.courseId,
      lessonId: r.lessonId,
      courseTitle: r.courseTitle,
      lessonTitle: r.lessonTitle,
      sentenceText: r.sentenceText,
      studiedAt: r.studiedAt?.toISOString() ?? "",
    }))

  return NextResponse.json({
    totalSentences: Number(totalResult[0]?.cnt ?? 0),
    totalDays: Number(totalDaysResult[0]?.cnt ?? 0),
    streakDays,
    todayCount: Number(todayResult[0]?.cnt ?? 0),
    pendingReviews: Number(pendingResult[0]?.cnt ?? 0),
    reviewDueCount: Number(reviewDueResult[0]?.cnt ?? 0),
    reviewedToday: Number(reviewedTodayResult[0]?.cnt ?? 0),
    checkedInToday,
    heatmap,
    heatmapDuration,
    weekly,
    lastStudied,
    recentPractices,
    checkInDatesThisMonth,
    todaySentences,
    checkInGoal,
 // 首页改版新增的真实聚合字段：
    totalDurationSeconds,
    totalDurationHours,
    totalMistakes,
    reviewBreakdown,
    wordbookCount,
    pronunciationToday,
    aiTalkToday,
  })
}
