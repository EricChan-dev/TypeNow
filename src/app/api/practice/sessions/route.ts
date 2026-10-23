import { NextRequest, NextResponse } from "next/server"
import { getSession } from "@/lib/auth/session"
import { db } from "@/lib/db"
import { practiceSessions } from "@/lib/db/schema"
import { and, eq } from "drizzle-orm"
import { normalizePracticeMode } from "@/lib/practice-mode"

/**
 * 练习会话的恢复槽位（每课时每模式一行）。
 *
 * GET  /api/practice/sessions?lessonId=...&mode=...  → { session: <row> | null }
 * POST /api/practice/sessions                        → { session: <row> }
 *
 * 客户端在进入 / 离开练习页时上报进度，下次进入先 GET 决定恢复到第几句。
 * 恢复决策本身在 lib/practice-session 里（纯函数，有单测）；
 * 这里只负责读写与兜底，不重复实现钳制逻辑。
 */

const PRACTICE_STATES = ["active", "completed", "abandoned"] as const
type PracticeSessionState = (typeof PRACTICE_STATES)[number]

/**
 * 进度类字段一律向 0 收敛，而不是返回 400。
 *
 * 用户此刻正在打字，客户端版本错位（旧包少传/传了字符串）不应该让他丢掉位置；
 * 越界与脏值退化成「从头/已练 0 句」，至少位置是可用的。
 */
function toNonNegativeInt(value: unknown, fallback = 0): number {
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  const truncated = Math.trunc(n)
  return truncated >= 0 ? truncated : fallback
}

function normalizeState(value: unknown): PracticeSessionState {
  return PRACTICE_STATES.includes(value as PracticeSessionState)
    ? (value as PracticeSessionState)
    : "active"
}

export async function GET(request: NextRequest) {
  try {
    const session = await getSession()
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

    const lessonId = (request.nextUrl.searchParams.get("lessonId") ?? "").trim()
    if (!lessonId) return NextResponse.json({ error: "invalid_lesson_id" }, { status: 400 })

    // GET 只读，绝不顺手建行：否则任何一次进入练习页（哪怕立刻退出）都会产生
    // currentIndex=0 的空会话，之后 decideResume 拿到它只能返回「从头开始」，
    // 用户的真实进度会被这条空记录覆盖掉。
    //
    // mode 不传时按默认模式（听写）查：老客户端不发 mode，它只认识听写这一种模式，
    // 用默认值查才拿得到自己那份进度，否则会永远读不到行、表现为「进度没保存」。
    const mode = normalizePracticeMode(request.nextUrl.searchParams.get("mode"))

    let [row] = await db
      .select()
      .from(practiceSessions)
      .where(
        and(
          eq(practiceSessions.userId, session.userId),
          eq(practiceSessions.lessonId, lessonId),
          eq(practiceSessions.mode, mode)
        )
      )
      .limit(1)

    // legacy fingering 回落（只读，绝不 UPDATE/迁移）：独立指法模式下线后，老用户
    // 的「上次练到哪」还存在 fingering 行里。learning 无行时回落读它，否则表现为
    // 「进度丢了从第一句重来」。不迁移是刻意的 —— 迁移要把 fingering 行 UPDATE 成
    // learning（撞唯一键）或删行，GET 是只读语义，不该有写副作用；且旧客户端仍在
    // POST fingering，写迁移会和它们的写入互相踩。
    if (!row && mode === "learning") {
      ;[row] = await db
        .select()
        .from(practiceSessions)
        .where(
          and(
            eq(practiceSessions.userId, session.userId),
            eq(practiceSessions.lessonId, lessonId),
            eq(practiceSessions.mode, "fingering")
          )
        )
        .limit(1)
    }

    return NextResponse.json({ session: row ?? null })
  } catch (e) {
    console.error("[practice/sessions GET]", e)
    return NextResponse.json({ error: "server_error" }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = await getSession()
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

    const body = (await request.json().catch(() => ({}))) as {
      lessonId?: unknown
      courseId?: unknown
      currentIndex?: unknown
      sentenceCount?: unknown
      mistakeCount?: unknown
      elapsedSeconds?: unknown
      state?: unknown
      mode?: unknown
    }

    const lessonId = String(body.lessonId ?? "").trim()
    if (!lessonId) return NextResponse.json({ error: "invalid_lesson_id" }, { status: 400 })

    const courseId = String(body.courseId ?? "").trim()
    if (!courseId) return NextResponse.json({ error: "invalid_course_id" }, { status: 400 })

    const currentIndex = toNonNegativeInt(body.currentIndex, 0)
    const sentenceCount = toNonNegativeInt(body.sentenceCount, 0)
    const mistakeCount = toNonNegativeInt(body.mistakeCount, 0)
    const elapsedSeconds = toNonNegativeInt(body.elapsedSeconds, 0)
    const state = normalizeState(body.state)
    // 脏 mode 退化成听写而不是 400：用户在打字，客户端版本错位不该让他丢进度。
    // 但「fingering」不是脏值 —— 它是旧客户端的合法模式。POST 这里**不**走
    // normalizePracticeMode 的 fingering→learning 映射，而是原样写 fingering 行：
    // 新客户端已经不再发 fingering，POST 里发 fingering 的只可能是旧包，
    // 把它归一成 learning 会撞 (user, lesson, mode) 唯一键 UPDATE 掉老行，
    // 老客户端下次 GET fingering 就读不到自己的进度了。
    // GET 的回落读取（learning 无行时读 fingering）保证新客户端也看得到这份进度。
    const rawMode = body.mode
    const mode =
      typeof rawMode === "string" && rawMode === "fingering"
        ? "fingering"
        : normalizePracticeMode(rawMode)

    const now = new Date()
    // completed 以外的状态把 completedAt 清空：unique key 决定了重练同一课是
    // 「就地重置」同一行，若保留上次的完成时间，这一行会同时是 active 又带着
    // completed_at，结算/统计读到就自相矛盾。
    const completedAt = state === "completed" ? now : null

    // 复用 (user_id, lesson_id, mode) 唯一键做 upsert：重练同一模式的同一课
    // 不新增行，只重置进度；不同模式各占一行，互不覆盖。
    await db
      .insert(practiceSessions)
      .values({
        userId: session.userId,
        courseId,
        lessonId,
        mode,
        currentIndex,
        state,
        sentenceCount,
        mistakeCount,
        elapsedSeconds,
        updatedAt: now,
        completedAt,
      })
      .onDuplicateKeyUpdate({
        set: {
          courseId,
          currentIndex,
          state,
          sentenceCount,
          mistakeCount,
          elapsedSeconds,
          // updatedAt 每次都推进，它是「上次练习时间」的唯一依据（列表排序也用它）。
          updatedAt: now,
          completedAt,
          // 刻意不覆盖 startedAt：它是本次会话的起点，重复上报进度不应该把它往后挪。
          // 同样刻意不覆盖 mode：它在 WHERE/唯一键里已确定，写回只是自证。
        },
      })

    const [row] = await db
      .select()
      .from(practiceSessions)
      .where(
        and(
          eq(practiceSessions.userId, session.userId),
          eq(practiceSessions.lessonId, lessonId),
          eq(practiceSessions.mode, mode)
        )
      )
      .limit(1)

    return NextResponse.json({ session: row ?? null })
  } catch (e) {
    console.error("[practice/sessions POST]", e)
    return NextResponse.json({ error: "server_error" }, { status: 500 })
  }
}
