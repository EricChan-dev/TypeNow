import { NextResponse } from "next/server"
import { desc, eq } from "drizzle-orm"
import { db } from "@/lib/db"
import { incubatorProjects, users } from "@/lib/db/schema"
import { requireAdmin } from "@/lib/admin-auth"

/**
 * 后台「课程审核管理」：孵化间项目的审核队列。
 *
 * 默认按「待审核优先、然后按时间倒序」返回 —— 审核员打开就想看有没有新东西，
 * 而不是按 id 排序的一堆历史。
 */
export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function GET(request: Request) {
  const auth = await requireAdmin()
  if (auth instanceof NextResponse) return auth
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const status = new URL(request.url).searchParams.get("status")

  const base = db
    .select({
      id: incubatorProjects.id,
      title: incubatorProjects.title,
      status: incubatorProjects.status,
      sentenceCount: incubatorProjects.sentenceCount,
      sourceName: incubatorProjects.sourceName,
      reviewNote: incubatorProjects.reviewNote,
      courseId: incubatorProjects.courseId,
      // 版权声明与下架痕迹：审核员要能一眼看到作者认的什么账（设计稿 §9）
      rightsBasis: incubatorProjects.rightsBasis,
      takenDownAt: incubatorProjects.takenDownAt,
      takedownReason: incubatorProjects.takedownReason,
      llmCalls: incubatorProjects.llmCalls,
      cacheHit: incubatorProjects.cacheHit,
      createdAt: incubatorProjects.createdAt,
      reviewedAt: incubatorProjects.reviewedAt,
      ownerName: users.name,
      ownerPhone: users.phone,
    })
    .from(incubatorProjects)
    .leftJoin(users, eq(users.id, incubatorProjects.ownerId))

  const rows = status
    ? await base.where(eq(incubatorProjects.status, status as "review")).limit(200)
    : await base.orderBy(desc(incubatorProjects.createdAt)).limit(200)

  // 待审核的排在前面（SQL 里做会更漂亮，但这里最多 200 行，排序放内存足够且更好读）
  rows.sort((a, b) => {
    const rank = (s: string) => (s === "review" ? 0 : s === "draft" ? 2 : 1)
    if (rank(a.status) !== rank(b.status)) return rank(a.status) - rank(b.status)
    return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  })

  return NextResponse.json({ projects: rows })
}
