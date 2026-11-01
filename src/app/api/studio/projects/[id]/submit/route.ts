import { NextResponse } from "next/server"
import { eq, and } from "drizzle-orm"
import { db } from "@/lib/db"
import { incubatorProjects } from "@/lib/db/schema"
import { hasStudioAccess } from "@/lib/studio-auth"
import { checkStudioDraft, isStudioDraftReady, type StudioSentence } from "@/lib/studio"

/**
 * 孵化间：提交审核。
 *
 * 提交是「用户侧」的最后一步：过质量关卡 → 状态置 `review`，之后等后台审核。
 * 关卡不通过时**把逐条原因一起返回**（前端直接渲染成清单），而不是只说一句
 * "不合格" —— 用户不知道改哪一句的话，这个功能就等于关闭。
 */
export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function POST(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  const access = await hasStudioAccess()
  if (!access) return NextResponse.json({ error: "无权限" }, { status: 403 })
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const { id } = await ctx.params
  const [row] = await db
    .select()
    .from(incubatorProjects)
    .where(and(eq(incubatorProjects.id, id), eq(incubatorProjects.ownerId, access.userId)))
    .limit(1)
  if (!row) return NextResponse.json({ error: "项目不存在" }, { status: 404 })
  if (row.status === "review") return NextResponse.json({ error: "已在审核中" }, { status: 409 })
  if (row.status === "approved") return NextResponse.json({ error: "已通过审核" }, { status: 409 })

  const sentences = (row.sentencesJson ?? []) as StudioSentence[]
  const checks = checkStudioDraft(sentences)
  if (!isStudioDraftReady(sentences)) {
    return NextResponse.json(
      { error: "还有未通过的质量检查", checks },
      { status: 422 },
    )
  }

  await db
    .update(incubatorProjects)
    .set({ status: "review", reviewNote: null })
    .where(eq(incubatorProjects.id, id))

  return NextResponse.json({ ok: true, checks })
}
