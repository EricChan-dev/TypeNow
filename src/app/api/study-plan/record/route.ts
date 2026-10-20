// 学习记录：近 100 条作答流水 + 全量累计汇总（概览「累计 N 次 · 正确率 X%」）。
// 流水表 00046：append-only，一次作答一行；本路由只读不写。
import { NextResponse } from "next/server"
import { getSession } from "@/lib/auth/session"
import { db } from "@/lib/db"
import { studyPlanAnswers, studyPlans } from "@/lib/db/schema"
import { desc, eq, sql } from "drizzle-orm"

const RECORD_LIMIT = 100

export async function GET() {
  const session = await getSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const [plan] = await db
    .select({ id: studyPlans.id })
    .from(studyPlans)
    .where(eq(studyPlans.userId, session.userId))
    .limit(1)
  if (!plan) return NextResponse.json({ error: "no_plan" }, { status: 404 })

  const answers = await db
    .select({
      word: studyPlanAnswers.word,
      isCorrect: studyPlanAnswers.isCorrect,
      mode: studyPlanAnswers.mode,
      createdAt: studyPlanAnswers.createdAt,
    })
    .from(studyPlanAnswers)
    .where(eq(studyPlanAnswers.planId, plan.id))
    // created_at 是秒级 DATETIME，同一次提交的多词作答会并列；补 id DESC 做稳定序
    //（不保证严格插入序，但同一请求内结果确定，前端展示粒度 HH:mm 不受影响）。
    .orderBy(desc(studyPlanAnswers.createdAt), desc(studyPlanAnswers.id))
    .limit(RECORD_LIMIT)

  // 汇总是全量口径（「累计 N 次」），与上面近 100 条窗口无关；一条聚合查询。
  const [agg] = await db
    .select({
      total: sql<number>`count(*)`,
      correct: sql<number>`coalesce(sum(${studyPlanAnswers.isCorrect}), 0)`,
    })
    .from(studyPlanAnswers)
    .where(eq(studyPlanAnswers.planId, plan.id))

  const total = Number(agg?.total ?? 0)
  const correct = Number(agg?.correct ?? 0)
  return NextResponse.json({
    answers,
    summary: {
      total,
      correct,
      // 没练过时正确率无意义，给 null 让前端显示「--」而不是误导性的 0%。
      accuracy: total > 0 ? correct / total : null,
    },
  })
}
