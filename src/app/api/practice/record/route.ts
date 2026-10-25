import { NextRequest, NextResponse } from "next/server"
import { getSession } from "@/lib/auth/session"
import { db } from "@/lib/db"
import { courses, lessons, sentences } from "@/lib/db/schema"
import { and, eq } from "drizzle-orm"
import { aliveCourse, aliveLesson, aliveSentence } from "@/lib/soft-delete"
import { scoreForMistakes } from "@/lib/practice-score"
import { normalizeAttemptId } from "@/lib/attempt-id"
import { recordPracticeOnce } from "@/lib/practice-record"
import { upsertReviewQueue } from "@/lib/review-queue"
import { MISTAKE_THRESHOLD_FOR_REVIEW } from "@/lib/review-rules"

/**
 * 记录一次句子练习。
 *
 * practice_records 是首页周统计与学习档案的唯一数据源：
 *   /api/home/stats、/api/archive/stats 都会聚合它。
 * 在此之前没有任何代码写入该表，导致上述两个页面恒为 0。
 *
 * body: { sentenceId, mistakes?, userInput?, isReview? }
 * score 由 mistakes 按 docs/pages/04-practice.md 的 10/6/2 规则推导，
 * 客户端不直接传分数，避免被伪造。
 */
export async function POST(request: NextRequest) {
  try {
    const session = await getSession()
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

    let body: {
      sentenceId?: string
      userInput?: string | null
      mistakes?: number
      isReview?: boolean
      attemptId?: unknown
    }
    try {
      body = await request.json()
    } catch {
      return NextResponse.json({ error: "请求格式错误" }, { status: 400 })
    }

    const { sentenceId, userInput, mistakes = 0, isReview = false } = body
    if (!sentenceId) {
      return NextResponse.json({ error: "sentenceId required" }, { status: 400 })
    }

    // 幂等凭证：客户端每次尝试生成一个 attemptId（复习检查点重试会重放同一值）。
    // 非法/缺失 → null，接口退回老客户端行为（不挡重放），绝不因垃圾凭证报 400。
    const attemptId = normalizeAttemptId(body.attemptId)

    // sentenceId 必须是真实存在、且用户真的可能练到的句子（已发布课程下、未软删除）。
    // 此前只判非空，于是任意字符串都能落成一条练习记录：既产出孤儿行
    // （生产库无外键，见 docs/TODO.md），又为 /api/diamonds/earn 的
    // sentence 奖励提供可凭空制造的前置记录。
    const [target] = await db
      .select({ id: sentences.id })
      .from(sentences)
      .innerJoin(lessons, eq(lessons.id, sentences.lessonId))
      .innerJoin(courses, eq(courses.id, lessons.courseId))
      .where(
        and(
          eq(sentences.id, sentenceId),
          aliveSentence,
          aliveLesson,
          aliveCourse,
          eq(courses.isPublished, 1),
        ),
      )
      .limit(1)
    if (!target) {
      return NextResponse.json({ error: "句子不存在或不可练习" }, { status: 404 })
    }

    const normalizedMistakes = Number.isFinite(Number(mistakes))
      ? Math.max(0, Math.trunc(Number(mistakes)))
      : 0
    const { score, grade } = scoreForMistakes(normalizedMistakes)

    // 唯一键 (user_id, attempt_id) 当幂等锁：重放（响应丢失后重试）到这里会
    // 撞 ER_DUP_ENTRY，按「已记过」静默成功，练习量不会翻倍；其它数据库错误
    // 照常 500。attemptId 为 null 时直接落 NULL，不受唯一键影响（MySQL 多 NULL 共存）。
    const outcome = await recordPracticeOnce(db, {
      userId: session.userId,
      sentenceId,
      userInput: userInput ?? null,
      score,
      mistakes: normalizedMistakes,
      isReview: isReview ? 1 : 0,
      attemptId,
    })

    /*
      错满阈值 → 自动进错题本。

      这条链此前是断的：客户端在错满 3 次时弹了「已加入错题本」并 POST 本接口，
      但本接口只写 practice_records；真正入队的 `/api/review/enqueue` 全仓
      已经没有任何调用点。查生产库确认过：mistakes>=3 的练习记录 38 条，
      对应 review_queue 一行都没有 —— 页面说加了，错题本里是空的。

      放在服务端做（而不是补一次客户端 fetch）：
        · 写入点唯一，不需要前端再发一个请求、也不依赖它记得发；
        · 所有模式（听写/学习/拼图/口语）走同一个 record，覆盖自然一致；
        · 入队是幂等的（见 lib/review-queue），重放/重复提交不会重复计数。

      isReview 时跳过：复习中的句子本来就在队列里，排程由 review/complete 负责，
      这里再插一次会把 SM-2 的间隔打回去。
    */
    if (!isReview && normalizedMistakes >= MISTAKE_THRESHOLD_FOR_REVIEW) {
      try {
        await upsertReviewQueue(db, { userId: session.userId, sentenceId })
      } catch (e) {
        // 入队失败不能让整条练习记录失败：记录已经落库，用户下次再错还会触发。
        console.error("[practice/record] 错题入队失败:", e)
      }
    }

    return NextResponse.json({ success: true, score, grade, replay: outcome === "duplicate" })
  } catch (e) {
    console.error("[practice/record]", e)
    return NextResponse.json({ error: "记录失败" }, { status: 500 })
  }
}
