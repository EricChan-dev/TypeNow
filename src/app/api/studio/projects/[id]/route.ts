import { NextResponse } from "next/server"
import { eq, and } from "drizzle-orm"
import { db } from "@/lib/db"
import { incubatorProjects } from "@/lib/db/schema"
import { hasStudioAccess } from "@/lib/studio-auth"
import { projectBudget } from "@/lib/studio-jobs"
import type { StudioSentenceDraft } from "@/lib/db/schema"
import { dedupeSentences, isStudioDraftReady, type StudioSentence } from "@/lib/studio"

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
      sentences: row.sentencesJson ?? [],
      reviewNote: row.reviewNote,
      courseId: row.courseId,
      cacheHit: row.cacheHit,
      llmCalls: row.llmCalls,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    },
    ready: isStudioDraftReady((row.sentencesJson ?? []) as StudioSentence[]),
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
  }

  const patch: Record<string, unknown> = {}
  if (typeof body.title === "string" && body.title.trim()) {
    patch.title = body.title.trim().slice(0, 120)
  }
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
  }

  if (Object.keys(patch).length === 0) {
    return NextResponse.json({ error: "没有可保存的内容" }, { status: 400 })
  }
  // 被驳回后一改动就回到草稿态：用户改完能直接再提交
  if (row.status === "rejected") patch.status = "draft"

  await db.update(incubatorProjects).set(patch).where(eq(incubatorProjects.id, id))

  return NextResponse.json({ ok: true })
}
