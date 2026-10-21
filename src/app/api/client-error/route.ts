import { NextResponse } from "next/server"
import { getSession } from "@/lib/auth/session"
import { db } from "@/lib/db"
import { clientErrorReports } from "@/lib/db/schema"

export const runtime = "nodejs"

/** 截断到安全长度；非字符串或空串返回 null。 */
function clip(v: unknown, max: number): string | null {
  if (typeof v !== "string") return null
  const s = v.trim()
  return s ? s.slice(0, max) : null
}

/**
 * 前端运行时错误上报的接收端（见 src/lib/client-error-reporter.ts）。
 *
 * 不做鉴权（报错可能发生在登录前），但字段全部截断、请求体过小则丢弃；
 * 整条链路静默成功 —— 上报接收端绝不能反过来给页面制造错误。
 */
export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null
    const message = clip(body?.message, 1000)
    if (message && db) {
      let userId: string | null = null
      try {
        userId = (await getSession())?.userId ?? null
      } catch {
        // 会话读取失败不影响上报。
      }
      await db.insert(clientErrorReports).values({
        userId,
        url: clip(body?.url, 500),
        userAgent: clip(req.headers.get("user-agent"), 300),
        name: clip(body?.name, 120),
        message,
        stack: clip(body?.stack, 4000),
        digest: clip(body?.digest, 120),
        source: clip(body?.source, 40),
      })
    }
  } catch {
    // 入库失败也静默成功。
  }
  return new NextResponse(null, { status: 204 })
}
