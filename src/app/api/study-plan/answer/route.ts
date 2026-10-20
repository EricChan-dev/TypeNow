// 学习计划作答：一次一词，幂等 upsert。
//   首答 → INSERT（interval 1 天起步；答错 interval 0 = 立刻到期）
//   复答 → UPDATE（SM-2 lite，见 src/lib/study-plan.ts）
// 复习模式跨单元作答**不改归属**：lessonId 缺省时沿用已入库行自己的 lessonId。
import { NextRequest, NextResponse } from "next/server"
import { getSession } from "@/lib/auth/session"
import { db } from "@/lib/db"
import { studyPlanAnswers, studyPlanWords, studyPlans } from "@/lib/db/schema"
import { and, eq } from "drizzle-orm"
import { applySrsAnswer, normalizeWordToken, type SrsState } from "@/lib/study-plan"
import { isDuplicateKeyError } from "@/lib/db/duplicate-key"

const ZERO_STATE: SrsState = {
  intervalDays: 0,
  easeFactor: 2.5,
  consecutiveOk: 0,
  status: "learning",
}

// 批次 C：作答语境四选一。unit/review 是一期既有两模式，wrong/free 是错词强化/自由练习。
type AnswerMode = "unit" | "review" | "wrong" | "free"

const ANSWER_MODES: readonly AnswerMode[] = ["unit", "review", "wrong", "free"]

/**
 * 作答流水软失败：study_plan_answers 是「记录」不是「状态」（进度在一行最新态的
 * study_plan_words 里），所以写失败只记日志、绝不回滚已成功的 SRS 更新——
 * 那会让用户白答一次。id 应用侧生成（crypto.randomUUID）让排查时能把日志
 * 对上具体一条流水；createdAt 走表默认 CURRENT_TIMESTAMP。
 */
async function logStudyPlanAnswer(
  planId: string,
  userId: string,
  word: string,
  mode: AnswerMode,
  correct: boolean
) {
  try {
    await db!.insert(studyPlanAnswers).values({
      id: crypto.randomUUID(),
      planId,
      userId,
      word,
      mode,
      isCorrect: correct ? 1 : 0,
    })
  } catch (err) {
    console.error("[study-plan/answer] 作答流水写入失败（作答已成功，跳过流水）", err)
  }
}

export async function POST(request: NextRequest) {
  const session = await getSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const body = await request.json().catch(() => ({})) as {
    word?: string
    correct?: boolean
    lessonId?: string
    mode?: string
  }
  const word = normalizeWordToken(body.word ?? "")
  if (!word) return NextResponse.json({ error: "invalid_word" }, { status: 400 })
  // 缺省 unit 兼容一期客户端（不带 mode、或 mode 为空串的旧请求都视为缺省）；
  // 未知值直接 400——流水按模式统计口径，宁可拒绝也不猜。放在词校验旁边，入口校验集中一处。
  const answerMode = ANSWER_MODES.find((m) => m === ((body.mode ?? "").trim() || "unit"))
  if (!answerMode) return NextResponse.json({ error: "invalid_mode" }, { status: 400 })
  const correct = body.correct === true
  const lessonId = (body.lessonId ?? "").trim() || null

  const [plan] = await db
    .select({ id: studyPlans.id })
    .from(studyPlans)
    .where(eq(studyPlans.userId, session.userId))
    .limit(1)
  if (!plan) return NextResponse.json({ error: "no_plan" }, { status: 404 })

  const [existing] = await db
    .select()
    .from(studyPlanWords)
    .where(and(eq(studyPlanWords.planId, plan.id), eq(studyPlanWords.word, word)))
    .limit(1)

  // 归属：显式带 lessonId 用传入的（首次作答必须带）；没带且已有行 → 沿用原归属。
  const ownerLessonId = lessonId ?? existing?.lessonId ?? null
  if (!ownerLessonId || ownerLessonId.length > 36) {
    return NextResponse.json({ error: "missing_lesson" }, { status: 400 })
  }

  if (!existing) {
    const result = applySrsAnswer(ZERO_STATE, correct)
    try {
      await db.insert(studyPlanWords).values({
        planId: plan.id,
        word,
        lessonId: ownerLessonId,
        reviewCount: 1,
        consecutiveOk: result.consecutiveOk,
        intervalDays: result.intervalDays,
        easeFactor: result.easeFactor.toFixed(2),
        nextReviewAt: result.nextReviewAt,
        correctCount: correct ? 1 : 0,
        wrongCount: correct ? 0 : 1,
        lastAnsweredAt: new Date(),
        status: result.status,
      })
    } catch (err) {
      // 并发首答撞 uk_study_plan_word：按复答路径重算一次（进度表是「一行最新态」，
      // 不是流水账；批次 C 起流水在 dup 路径同样补写，见下方 logStudyPlanAnswer）。
      // drizzle 包装层用 isDuplicateKeyError 看 cause。
      if (isDuplicateKeyError(err)) {
        const [dup] = await db
          .select()
          .from(studyPlanWords)
          .where(and(eq(studyPlanWords.planId, plan.id), eq(studyPlanWords.word, word)))
          .limit(1)
        if (!dup) return NextResponse.json({ error: "insert_conflict" }, { status: 500 })
        const again = applySrsAnswer(
          {
            intervalDays: dup.intervalDays,
            easeFactor: Number(dup.easeFactor),
            consecutiveOk: dup.consecutiveOk,
            status: dup.status,
          },
          correct
        )
        await db
          .update(studyPlanWords)
          .set({
            reviewCount: dup.reviewCount + 1,
            consecutiveOk: again.consecutiveOk,
            intervalDays: again.intervalDays,
            easeFactor: again.easeFactor.toFixed(2),
            nextReviewAt: again.nextReviewAt,
            correctCount: dup.correctCount + (correct ? 1 : 0),
            wrongCount: dup.wrongCount + (correct ? 0 : 1),
            lastAnsweredAt: new Date(),
            status: again.status,
          })
          .where(eq(studyPlanWords.id, dup.id))
        // dup 重算同样是一次成功作答：SRS 已落库，补写流水（软失败）。
        await logStudyPlanAnswer(plan.id, session.userId, word, answerMode, correct)
        return NextResponse.json({
          ok: true,
          intervalDays: again.intervalDays,
          status: again.status,
          nextReviewAt: again.nextReviewAt,
        })
      }
      throw err
    }
    // 首答 INSERT 成功：SRS 已落库，补写流水（软失败不阻断作答响应）。
    await logStudyPlanAnswer(plan.id, session.userId, word, answerMode, correct)
    return NextResponse.json({
      ok: true,
      intervalDays: result.intervalDays,
      status: result.status,
      nextReviewAt: result.nextReviewAt,
    })
  }

  const result = applySrsAnswer(
    {
      intervalDays: existing.intervalDays,
      easeFactor: Number(existing.easeFactor),
      consecutiveOk: existing.consecutiveOk,
      status: existing.status,
    },
    correct
  )
  await db
    .update(studyPlanWords)
    .set({
      reviewCount: existing.reviewCount + 1,
      consecutiveOk: result.consecutiveOk,
      intervalDays: result.intervalDays,
      easeFactor: result.easeFactor.toFixed(2),
      nextReviewAt: result.nextReviewAt,
      correctCount: existing.correctCount + (correct ? 1 : 0),
      wrongCount: existing.wrongCount + (correct ? 0 : 1),
      lastAnsweredAt: new Date(),
      status: result.status,
    })
    .where(eq(studyPlanWords.id, existing.id))

  // 复答 UPDATE 成功：SRS 已落库，补写流水（软失败不阻断作答响应）。
  await logStudyPlanAnswer(plan.id, session.userId, word, answerMode, correct)
  return NextResponse.json({
    ok: true,
    intervalDays: result.intervalDays,
    status: result.status,
    nextReviewAt: result.nextReviewAt,
  })
}
