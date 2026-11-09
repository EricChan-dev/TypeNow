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
import { invalidateCachedCount, STATS_KEYS } from "@/lib/stats-cache"
import {
  defaultLessonDrafts,
  lessonIndexOf,
  lessonRanges,
  normalizeLessonDrafts,
} from "@/lib/studio-lessons"

/**
 * 后台审核：通过 / 驳回。
 *
 * 通过时**在这里**把草稿落成正式内容（course → lesson → sentences），
 * 这是草稿进入正式表的唯一入口 —— 草稿阶段主表里一行都不该有它，
 * 所以驳回只需要改状态，什么都不用回滚。
 *
 * 三门课一句话：课程按 `source='user'` 落库（课程卡上会显示作者），
 * `is_published` 由审核结果决定（通过=1、驳回=0），课时 1 个、句子顺序即草稿顺序。
 */
export const runtime = "nodejs"
export const dynamic = "force-dynamic"

interface ReviewBody {
  /**
   * `approve` 通过并上架 / `reject` 驳回 / `takedown` 下架已上架的课。
   *
   * 下架是 2026-11 补的（设计稿 §9.3「下架通道」）：投稿课一旦上线就进了课程库，
   * 事后发现版权问题必须能一键撤下，而不是去改数据库。下架**不删项目行**，
   * 只把课程下架 + 项目转 `archived`，留审计痕迹。
   */
  action?: "approve" | "reject" | "takedown"
  note?: string
}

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
  const draft = (project.sentencesJson ?? []) as StudioSentenceDraft[]
  if (action === "approve" && draft.length === 0) {
    return NextResponse.json({ error: "草稿里没有句子，不能通过" }, { status: 422 })
  }

  /*
    ── 下架：把已上架的课撤下来 ────────────────────────────────────────────
    两道前提：项目必须已通过审核、且确实记着 courseId（没有它就没有课可下架）。

    动作与 doc §9.3 一致：课程 `is_published=0` + `deleted_at` 软删。
    两个都要：只置 0 会被后台「课程管理」的发布开关一键重新上架；
    只软删则视频/首页若漏判 deleted_at 还会露出来。项目侧保留整行，
    记下谁、什么时候、为什么下架。
  */
  if (action === "takedown") {
    if (project.status !== "approved" || !project.courseId) {
      return NextResponse.json({ error: "只有已上架的投稿课可以下架" }, { status: 409 })
    }
    const reason = note || "版权或内容问题，经复核下架"

    await db
      .update(courses)
      .set({ isPublished: 0, deletedAt: new Date() })
      .where(eq(courses.id, project.courseId))

    await db
      .update(incubatorProjects)
      .set({
        status: "archived",
        takenDownAt: new Date(),
        takedownReason: reason,
        reviewerId: auth.userId,
      })
      .where(eq(incubatorProjects.id, id))

    /*
      课程数、句子数的缓存都要失效。
      下架是软删（`deleted_at`），而仪表盘计数是 `is_published=1 AND deleted_at IS NULL`
      的口径 —— 不失效就会在 TTL 内继续显示一门已经撤下的课。
    */
    await invalidateCachedCount(STATS_KEYS.totalCourses)
    await invalidateCachedCount(STATS_KEYS.totalSentences)

    await logAdminAction(auth, {
      action: "takedown",
      targetType: "studio_project",
      targetId: id,
      targetLabel: project.title,
      detail: { courseId: project.courseId, reason, rightsBasis: project.rightsBasis },
    }, request)

    return NextResponse.json({ ok: true, status: "archived" })
  }

  if (action === "reject") {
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

  // ── 通过：草稿落成正式内容 ──────────────────────────────────────────
  const courseId = randomUUID()

  /**
   * 课时分组（2026-11）。
   *
   * 老项目没有 `lessons_json`（这次改动之前建的），这时按产品默认的
   * 「每 20 句一课时」切，而不是像以前那样把整门课塞进 1 个课时 ——
   * 默认切法就是用户在需求里指定的口径（`STUDIO_DEFAULT_LESSON_SIZE`）。
   */
  const lessonDrafts =
    project.lessonsJson && project.lessonsJson.length > 0
      ? normalizeLessonDrafts(project.lessonsJson, draft.length)
      : defaultLessonDrafts(draft.length)
  const ranges = lessonRanges(lessonDrafts, draft.length)

  await db.insert(courses).values({
    id: courseId,
    title: project.title,
    description: project.sourceName
      ? `用户投稿课程（素材：${project.sourceName}）`
      : "用户投稿课程",
    // 没传封面就保持 NULL：首页课卡由 resolveCourseCover 退回渐变色卡（即"默认封面"），
    // 不需要在这里生成一张占位图
    coverUrl: project.coverUrl ?? null,
    source: "user",
    sourceName: "会员投稿",
    contentType: "text",
    categoryKey: "practical",
    subCategoryKey: "user_studio",
    isPublished: 1,
    createdBy: project.ownerId,
  })

  // 一个课时一行；sortOrder 即课时顺序。标题为空时 normalize 已补「第 N 课时」
  const lessonRows = ranges.map((r) => ({
    id: randomUUID(),
    courseId,
    title: r.title,
    titleZh: null,
    sortOrder: r.index,
  }))
  await db.insert(lessons).values(lessonRows)

  const rows = draft.map((s, i) => {
    // 句子跟着自己所在的课时走；`sortOrder` 在**课时内**从 0 重新数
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
  await db.insert(sentences).values(rows)

  await db
    .update(incubatorProjects)
    .set({
      status: "approved",
      reviewNote: note || null,
      reviewerId: auth.userId,
      reviewedAt: new Date(),
      courseId,
    })
    .where(eq(incubatorProjects.id, id))

  // 新句子会改变总数：立刻失效缓存，否则仪表盘要等 TTL 才更新
  await invalidateCachedCount(STATS_KEYS.totalSentences)

  await logAdminAction(auth, {
    action: "approve",
    targetType: "studio_project",
    targetId: id,
    targetLabel: project.title,
    detail: { courseId, lessonCount: lessonRows.length, sentenceCount: rows.length, note },
  }, request)

  return NextResponse.json({
    ok: true,
    status: "approved",
    courseId,
    lessonCount: lessonRows.length,
  })
}
