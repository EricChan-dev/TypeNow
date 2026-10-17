import { NextResponse } from "next/server"
import { getSession } from "@/lib/auth/session"
import { markNoticesRead } from "@/lib/notices"

/**
 * 标记已读。
 *
 * body 里带 `id` 只标一条（点开某条通知）；不带则全部标记（"全部已读"）。
 * 已读操作幂等（WHERE read_at IS NULL），重复调用无副作用。
 */
export async function POST(request: Request) {
  const session = await getSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  let body: { id?: string } = {}
  try {
    body = await request.json()
  } catch {
    // 允许空 body（= 全部已读），解析失败不当错误
  }
  const id = typeof body.id === "string" && body.id.trim() ? body.id.trim() : undefined

  await markNoticesRead(session.userId, id)
  return NextResponse.json({ success: true })
}
