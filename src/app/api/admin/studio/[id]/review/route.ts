import { NextResponse } from "next/server"
import { randomUUID } from "node:crypto"
import { eq } from "drizzle-orm"
import { db } from "@/lib/db"
import {
  incubatorProjects,
  courses,
  lessons,
  sentences,
  type StudioSentenceDraft,
} from "@/lib/db/schema"
import { requireAdmin } from "@/lib/admin-auth"
import { logAdminAction } from "@/lib/admin-audit"
import { softDeleteCourse } from "@/lib/soft-delete"
import { invalidateCachedCount, STATS_KEYS } from "@/lib/stats-cache"
import {
  defaultLessonDrafts,
  lessonIndexOf,
  lessonRanges,
  normalizeLessonDrafts,
} from "@/lib/studio-lessons"

/**
 * 后台审核：通过 / 驳回 / 下架。
 */
export const runtime = "nodejs"
export const dynamic = "force-dynamic"

interface ReviewBody {
  action?: "approve" | "reject" | "takedown"
  note?: string
}

/** 仅允许待审核（review / pending_review）或已驳回（rejected）状态通过上架 */
const APPROVABLE_STATUSES = new Set<string>(["review", "pending_review", "rejected"])

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin()
  if (auth instanceof NextResponse) return auth
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const { id } = await ctx.params
  const body = (await request.json().catch(() => ({}))) as ReviewBody
  const action = body.action
  const note = (body.note ?? "").trim().slice(0, 500)
  if (action !== "approve" && action !== "reject" && action !== "takedown") {
    return NextResponse.json(
      { error: "action 必须是 approve、reject 或 takedown" },
      { status: 400 },
    )
  }

  const [project] = await db
    .select()
    .from(incubatorProjects)
    .where(eq(incubatorProjects.id, id))
    .limit(1)
  if (!project) return NextResponse.json({ error: "项目不存在" }, { status: 404 })
  if (project.status === "approved" && action !== "takedown") {
    return NextResponse.json({ error: "该项目已通过审核" }, { status: 409 })
  }

  /*
    ── 下架：把已上架的课撤下来 ────────────────────────────────────────────
    先走 softDeleteCourse 级联软删课程、课时、句子并写入 deletedBatch（支持从课程回收站恢复），
    同时将课程 isPublished 置 0，确保课程不会在恢复或漏判时自动重新对外公开。
  */
  if (action === "takedown") {
    if (project.status !== "approved" || !project.courseId) {
      return NextResponse.json({ error: "只有已上架的投稿课可以下架" }, { status: 409 })
    }
    const reason = note || "版权或内容问题，经复核下架"

    const impact = await softDeleteCourse(project.courseId)
    if (impact) {
      await db
        .update(courses)
        .set({ isPublished: 0 })
        .where(eq(courses.id, project.courseId))
    } else {
      // 课程此前已在回收站时，兜底保证 isPublished=0 与 deletedAt 非空，并失效三项统计缓存
      await db
        .update(courses)
        .set({ isPublished: 0, deletedAt: new Date() })
        .where(eq(courses.id, project.courseId))
      await Promise.all([
        invalidateCachedCount(STATS_KEYS.totalCourses),
        invalidateCachedCount(STATS_KEYS.totalLessons),
        invalidateCachedCount(STATS_KEYS.totalSentences),
      ])
    }

    await db
      .update(incubatorProjects)
      .set({
        status: "archived",
        takenDownAt: new Date(),
        takedownReason: reason,
        reviewerId: auth.userId,
      })
      .where(eq(incubatorProjects.id, id))

    await logAdminAction(auth, {
      action: "takedown",
      targetType: "studio_project",
      targetId: id,
      targetLabel: project.title,
      detail: {
        courseId: project.courseId,
        reason,
        rightsBasis: project.rightsBasis,
        impact,
      },
    }, request)

    return NextResponse.json({ ok: true, status: "archived", impact })
  }

  if (action === "reject") {
    if (project.status !== "review" && (project.status as string) !== "pending_review") {
      return NextResponse.json(
        { error: "只有待审核状态的项目可以驳回" },
        { status: 409 },
      )
    }

    await db
      .update(incubatorProjects)
      .set({
        status: "rejected",
        reviewNote: note || "内容不符合上架要求",
        reviewerId: auth.userId,
        reviewedAt: new Date(),
      })
      .where(eq(incubatorProjects.id, id))

    await logAdminAction(auth, {
      action: "reject",
      targetType: "studio_project",
      targetId: id,
      targetLabel: project.title,
      detail: { note, sentenceCount: project.sentenceCount },
    }, request)
    return NextResponse.json({ ok: true, status: "rejected" })
  }

  // ── 通过：状态机守卫 + 事务原子落库 ───────────────────────────────────────
  if (!APPROVABLE_STATUSES.has(project.status)) {
    return NextResponse.json(
      { error: "只有待审核或已驳回的项目可以通过上架，未提交的草稿或已下架/失败项目不可上架" },
      { status: 409 },
    )
  }

  const draft = (project.sentencesJson ?? []) as StudioSentenceDraft[]
  if (draft.length === 0) {
    return NextResponse.json({ error: "草稿里没有句子，不能通过" }, { status: 422 })
  }

  const courseId = randomUUID()
  const lessonDrafts =
    project.lessonsJson && project.lessonsJson.length > 0
      ? normalizeLessonDrafts(project.lessonsJson, draft.length)
      : defaultLessonDrafts(draft.length)
  const ranges = lessonRanges(lessonDrafts, draft.length)

  const lessonRows = ranges.map((r) => ({
    id: randomUUID(),
    courseId,
    title: r.title,
    titleZh: null,
    sortOrder: r.index,
  }))

  const sentenceRows = draft.map((s, i) => {
    const range = ranges[lessonIndexOf(ranges, i)]
    return {
      id: randomUUID(),
      english: s.english,
      chinese: s.chinese,
      difficulty: s.difficulty ?? 1,
      lessonId: lessonRows[range.index].id,
      sortOrder: i - range.start,
      wordsCount: s.english.trim().split(/\s+/).filter(Boolean).length,
      words: s.words ?? [],
    }
  })

  await db.transaction(async (tx) => {
    await tx.insert(courses).values({
      id: courseId,
      title: project.title,
      description: project.sourceName
        ? `用户投稿课程（素材：${project.sourceName}）`
        : "用户投稿课程",
      coverUrl: project.coverUrl ?? null,
      source: "user",
      sourceName: "会员投稿",
      contentType: "text",
      categoryKey: "practical",
      subCategoryKey: "user_studio",
      isPublished: 1,
      createdBy: project.ownerId,
    })

    if (lessonRows.length > 0) {
      await tx.insert(lessons).values(lessonRows)
    }

    if (sentenceRows.length > 0) {
      await tx.insert(sentences).values(sentenceRows)
    }

    await tx
      .update(incubatorProjects)
      .set({
        status: "approved",
        reviewNote: note || null,
        reviewerId: auth.userId,
        reviewedAt: new Date(),
        courseId,
      })
      .where(eq(incubatorProjects.id, id))
  })

  // 新建课程、课时、句子后同时失效三项内容统计缓存
  await Promise.all([
    invalidateCachedCount(STATS_KEYS.totalCourses),
    invalidateCachedCount(STATS_KEYS.totalLessons),
    invalidateCachedCount(STATS_KEYS.totalSentences),
  ])

  await logAdminAction(auth, {
    action: "approve",
    targetType: "studio_project",
    targetId: id,
    targetLabel: project.title,
    detail: {
      courseId,
      lessonCount: lessonRows.length,
      sentenceCount: sentenceRows.length,
      note,
    },
  }, request)

  return NextResponse.json({
    ok: true,
    status: "approved",
    courseId,
    lessonCount: lessonRows.length,
  })
}
