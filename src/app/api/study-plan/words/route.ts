// 生词本：该用户学习计划里全部已入库词的清单（词+音标+释义+累计计数+SRS 状态）。
//   filter=all|learning|mastered|wrong（默认 all；wrong=错过至少一次的词）
// ≤200 行、weak 序：生词本是「查与记」的清单页不是导出，打开先看到最该巩固的词；
// 更大范围靠筛选缩小，不靠翻页（学习计划单人词量级有限，规格口径）。
import { NextRequest, NextResponse } from "next/server"
import { getSession } from "@/lib/auth/session"
import { db } from "@/lib/db"
import { studyPlanWords, studyPlans } from "@/lib/db/schema"
import { and, eq, gt } from "drizzle-orm"
import { enrich, resolveFreeOrder, type FreeOrderRow } from "@/lib/study-plan"

const WORDS_LIMIT = 200

const FILTERS = ["all", "learning", "mastered", "wrong"] as const

export async function GET(request: NextRequest) {
  const session = await getSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  // filter 空串/纯空白视为缺省（与 answer 路由 mode 缺省口径一致）；未知值 400。
  const filterParam = (request.nextUrl.searchParams.get("filter") ?? "").trim() || "all"
  if (!(FILTERS as readonly string[]).includes(filterParam)) {
    return NextResponse.json({ error: "invalid_filter" }, { status: 400 })
  }
  const filter = filterParam as (typeof FILTERS)[number]

  const [plan] = await db
    .select({ id: studyPlans.id, courseId: studyPlans.courseId })
    .from(studyPlans)
    .where(eq(studyPlans.userId, session.userId))
    .limit(1)
  if (!plan) return NextResponse.json({ error: "no_plan" }, { status: 404 })

  const conditions = [eq(studyPlanWords.planId, plan.id)]
  if (filter === "learning") conditions.push(eq(studyPlanWords.status, "learning"))
  if (filter === "mastered") conditions.push(eq(studyPlanWords.status, "mastered"))
  if (filter === "wrong") conditions.push(gt(studyPlanWords.wrongCount, 0))

  const rows = await db
    .select({
      word: studyPlanWords.word,
      lessonId: studyPlanWords.lessonId,
      reviewCount: studyPlanWords.reviewCount,
      correctCount: studyPlanWords.correctCount,
      wrongCount: studyPlanWords.wrongCount,
      consecutiveOk: studyPlanWords.consecutiveOk,
      status: studyPlanWords.status,
      nextReviewAt: studyPlanWords.nextReviewAt,
      lastAnsweredAt: studyPlanWords.lastAnsweredAt,
    })
    .from(studyPlanWords)
    .where(and(...conditions))

  // weak 序复用 resolveFreeOrder（薄弱优先，与自由练习/错词强化同一条排序口径）。
  const orderRows: FreeOrderRow[] = rows.map((r) => ({
    word: r.word,
    lessonId: r.lessonId,
    wrongCount: r.wrongCount,
    correctCount: r.correctCount,
    consecutiveOk: r.consecutiveOk,
    lastAnsweredAt: r.lastAnsweredAt,
  }))
  const words = resolveFreeOrder(orderRows, "weak").slice(0, WORDS_LIMIT)

  // 释义走 session 同一条三层兜底链（缓存→句内 JSON→课程句子扫描）；生词本没有
  // unit 模式的现算元数据，preMeta 传空 Map 让兜底链自己补全。
  const enriched = await enrich(plan.courseId, words, new Map())
  const meta = new Map(enriched.map((e) => [e.word, e]))
  // (plan_id, word) 唯一，按 word 建 Map 合并计数与释义是安全的。
  const byWord = new Map(rows.map((r) => [r.word, r]))

  return NextResponse.json({
    items: words.map((word) => {
      const r = byWord.get(word)!
      const e = meta.get(word)!
      return {
        word,
        phonetic: e.phonetic,
        translation: e.translation,
        reviewCount: r.reviewCount,
        correctCount: r.correctCount,
        wrongCount: r.wrongCount,
        status: r.status,
        nextReviewAt: r.nextReviewAt,
        lastAnsweredAt: r.lastAnsweredAt,
      }
    }),
  })
}
