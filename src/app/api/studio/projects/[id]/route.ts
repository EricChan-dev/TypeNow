import { NextResponse } from "next/server"
import { eq, and } from "drizzle-orm"
import { db } from "@/lib/db"
import { incubatorProjects } from "@/lib/db/schema"
import { hasStudioAccess } from "@/lib/studio-auth"
import { projectBudget } from "@/lib/studio-jobs"
import type { StudioSentenceDraft } from "@/lib/db/schema"
import { checkStudioDraft, dedupeSentences, isStudioDraftReady, type StudioSentence } from "@/lib/studio"
import {
  defaultLessonDrafts,
  normalizeLessonDrafts,
  syncLessonDrafts,
  type StudioLessonDraft,
} from "@/lib/studio-lessons"
import { sanitizeCoverUrl } from "@/lib/cover-upload"

/**
 * 孵化间：单个项目的读取与保存。
 *
 * 只有 `draft` / `rejected` 两个状态可以改：
 *   · `review`（审核中）锁住 —— 否则审核员看到的内容会和提交时不一致；
 *   · `approved` 已发布，要改就新建一个项目（避免已上架内容被静默篡改）。
 * `rejected` 保存一次即回到 `draft`，让用户改完能直接再提交。
 */
export const runtime = "nodejs"
export const dynamic = "force-dynamic"

async function loadOwned(id: string, userId: string) {
  if (!db) return null
  const [row] = await db
    .select()
    .from(incubatorProjects)
    .where(and(eq(incubatorProjects.id, id), eq(incubatorProjects.ownerId, userId)))
    .limit(1)
  return row ?? null
}

export async function GET(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  const access = await hasStudioAccess()
  if (!access) return NextResponse.json({ error: "无权限" }, { status: 403 })
  const { id } = await ctx.params
  const row = await loadOwned(id, access.userId)
  if (!row) return NextResponse.json({ error: "项目不存在" }, { status: 404 })

  // 用量与预算随详情一起下发：审校台要先看到"这课还能花多少"再决定点不点 AI
  const { usage, budget, state } = await projectBudget(row.id)

  /**
   * 课时分组：存了就用存的（顺手合法化一次），没存就按默认 20 句切。
   *
   * 为什么要在这里补默认值而不是让前端补：默认切法是**产品口径**
   * （2026-11 用户指定 20 句/课时），服务端先给一份，前端就不用重复写一遍
   * `?? defaultLessonDrafts(...)`，也避免"详情页 4 课时、审核页 1 课时"。
   */
  const sentenceList = (row.sentencesJson ?? []) as StudioSentenceDraft[]
  const lessons: StudioLessonDraft[] =
    row.lessonsJson && row.lessonsJson.length > 0
      ? normalizeLessonDrafts(row.lessonsJson, sentenceList.length)
      : defaultLessonDrafts(sentenceList.length)

  const typedSentences = sentenceList as StudioSentence[]
  return NextResponse.json({
    usage,
    budget,
    budgetState: state,
    project: {
      id: row.id,
      title: row.title,
      status: row.status,
      sourceType: row.sourceType,
      sourceName: row.sourceName,
      sentenceCount: row.sentenceCount,
      sentences: sentenceList,
      coverUrl: row.coverUrl,
      lessons,
      reviewNote: row.reviewNote,
      courseId: row.courseId,
      cacheHit: row.cacheHit,
      llmCalls: row.llmCalls,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    },
    ready: isStudioDraftReady(typedSentences),
    checks: checkStudioDraft(typedSentences),
  })
}

export async function PATCH(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const access = await hasStudioAccess()
  if (!access) return NextResponse.json({ error: "无权限" }, { status: 403 })
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const { id } = await ctx.params
  const row = await loadOwned(id, access.userId)
  if (!row) return NextResponse.json({ error: "项目不存在" }, { status: 404 })
  if (row.status !== "draft" && row.status !== "rejected") {
    return NextResponse.json({ error: "该项目当前不可编辑" }, { status: 409 })
  }

  const body = (await request.json()) as {
    title?: string
    sentences?: StudioSentenceDraft[]
    /** 封面上传接口返回的 /uploads/covers/... 路径；null = 清除封面。 */
    coverUrl?: string | null
    /** 课时边界 [{ title, start }]；不传则保持原分组（句子数变了会自动同步）。 */
    lessons?: StudioLessonDraft[]
  }

  const patch: Record<string, unknown> = {}
  if (typeof body.title === "string" && body.title.trim()) {
    patch.title = body.title.trim().slice(0, 120)
  }
  /** 句子清洗后的真实条数：课时边界要按它合法化，不能按旧值算。 */
  let nextCount = row.sentenceCount
  if (Array.isArray(body.sentences)) {
    // 保存时做一次基本清洗：去空行、去重；质量关卡留给「提交审核」把关，
    // 免得用户改到一半就被拦住。
    const cleaned = dedupeSentences(
      body.sentences
        .map((s) => ({
          english: String(s.english ?? "").trim(),
          chinese: String(s.chinese ?? "").trim(),
          difficulty: Number(s.difficulty) || 1,
          words: Array.isArray(s.words)
            ? s.words.map((w) => ({
                english: String(w.english ?? "").trim(),
                chinese: String(w.chinese ?? "").trim(),
                phonetic: String(w.phonetic ?? "").trim(),
                pos: String(w.pos ?? "").trim(),
              }))
            : [],
        }))
        .filter((s) => s.english && s.chinese),
    )
    patch.sentencesJson = cleaned
    patch.sentenceCount = cleaned.length
    nextCount = cleaned.length
  }

  /*
    封面：`undefined`（没传字段）= 不动；`null` = 清除；字符串必须是我们自己的
    内容寻址路径。非法值**静默忽略**而不是 400 —— 用户改了一小时草稿，
    不该因为一个来路不明的封面字段整页保存失败。
  */
  if (body.coverUrl !== undefined) {
    const cover = sanitizeCoverUrl(body.coverUrl)
    if (cover !== undefined) patch.coverUrl = cover
  }

  /*
    课时分组：传了就整体替换（前端持有完整数组，拖拽后直接回传）；
    没传但句子数变了，则按老分组同步 —— 默认切法跟着新句数重算，
    手动切法只做合法化（删掉的句子不会留下空课时）。
  */
  if (body.lessons !== undefined) {
    patch.lessonsJson = normalizeLessonDrafts(body.lessons, nextCount)
  } else if (nextCount !== row.sentenceCount) {
    patch.lessonsJson =
      row.lessonsJson && row.lessonsJson.length > 0
        ? syncLessonDrafts(
            normalizeLessonDrafts(row.lessonsJson, row.sentenceCount),
            row.sentenceCount,
            nextCount,
          )
        : defaultLessonDrafts(nextCount)
  }

  if (Object.keys(patch).length === 0) {
    return NextResponse.json({ error: "没有可保存的内容" }, { status: 400 })
  }
  // 被驳回后一改动就回到草稿态：用户改完能直接再提交
  if (row.status === "rejected") patch.status = "draft"

  await db.update(incubatorProjects).set(patch).where(eq(incubatorProjects.id, id))

  const finalSentences = (
    (patch.sentencesJson as StudioSentenceDraft[] | undefined) ??
    (row.sentencesJson ?? [])
  ) as StudioSentence[]
  const finalLessons =
    (patch.lessonsJson as StudioLessonDraft[] | undefined) ??
    (row.lessonsJson && row.lessonsJson.length > 0
      ? normalizeLessonDrafts(row.lessonsJson, finalSentences.length)
      : defaultLessonDrafts(finalSentences.length))

  return NextResponse.json({
    ok: true,
    sentences: finalSentences,
    lessons: finalLessons,
    status: (patch.status as string | undefined) ?? row.status,
    ready: isStudioDraftReady(finalSentences),
    checks: checkStudioDraft(finalSentences),
  })
}

/**
 * 删除草稿/驳回/解析失败的项目。
 * 审核中（review）与已上架（approved）禁止删除，避免破坏审核流程或已发布的课程归属。
 */
export async function DELETE(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  const access = await hasStudioAccess()
  if (!access) return NextResponse.json({ error: "无权限" }, { status: 403 })
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const { id } = await ctx.params
  const row = await loadOwned(id, access.userId)
  if (!row) return NextResponse.json({ error: "项目不存在" }, { status: 404 })
  if (row.status === "review" || row.status === "approved") {
    return NextResponse.json({ error: "审核中或已上架的项目不可删除" }, { status: 409 })
  }

  await db
    .delete(incubatorProjects)
    .where(and(eq(incubatorProjects.id, id), eq(incubatorProjects.ownerId, access.userId)))

  return NextResponse.json({ ok: true })
}
