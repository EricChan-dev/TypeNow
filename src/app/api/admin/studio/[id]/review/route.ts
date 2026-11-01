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
  action?: "approve" | "reject"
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
  if (action !== "approve" && action !== "reject") {
    return NextResponse.json({ error: "action 必须是 approve 或 reject" }, { status: 400 })
  }

  const [project] = await db
    .select()
    .from(incubatorProjects)
    .where(eq(incubatorProjects.id, id))
    .limit(1)
  if (!project) return NextResponse.json({ error: "项目不存在" }, { status: 404 })
  if (project.status === "approved") {
    return NextResponse.json({ error: "该项目已通过审核" }, { status: 409 })
  }
  const draft = (project.sentencesJson ?? []) as StudioSentenceDraft[]
  if (action === "approve" && draft.length === 0) {
    return NextResponse.json({ error: "草稿里没有句子，不能通过" }, { status: 422 })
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
  const lessonId = randomUUID()

  await db.insert(courses).values({
    id: courseId,
    title: project.title,
    description: project.sourceName
      ? `用户投稿课程（素材：${project.sourceName}）`
      : "用户投稿课程",
    source: "user",
    sourceName: "会员投稿",
    contentType: "text",
    categoryKey: "practical",
    subCategoryKey: "user_studio",
    isPublished: 1,
    createdBy: project.ownerId,
  })

  await db.insert(lessons).values({
    id: lessonId,
    courseId,
    title: project.title,
    titleZh: null,
    sortOrder: 0,
  })

  const rows = draft.map((s, i) => ({
    id: randomUUID(),
    english: s.english,
    chinese: s.chinese,
    difficulty: s.difficulty ?? 1,
    lessonId,
    sortOrder: i,
    wordsCount: s.english.trim().split(/\s+/).filter(Boolean).length,
    words: s.words ?? [],
  }))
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
    detail: { courseId, lessonId, sentenceCount: rows.length, note },
  }, request)

  return NextResponse.json({ ok: true, status: "approved", courseId, lessonId })
}
