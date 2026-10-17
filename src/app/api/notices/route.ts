import { NextResponse } from "next/server"
import { getSession } from "@/lib/auth/session"
import { listNotices } from "@/lib/notices"

/**
 * 站内通知列表。
 *
 * 只返回**自己的**通知（userId 来自会话，不接受 body 指定用户 —— 否则就是越权读）。
 * 未读数一起返回：铃铛只需要一次请求就能同时渲染角标和面板。
 */
export async function GET() {
  const session = await getSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const { data, unread } = await listNotices(session.userId, 20)
  return NextResponse.json({ data, unread })
}
