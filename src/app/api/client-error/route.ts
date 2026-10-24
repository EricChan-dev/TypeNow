import { NextResponse } from "next/server"
import { getSession } from "@/lib/auth/session"
import { db } from "@/lib/db"
import { clientErrorReports } from "@/lib/db/schema"
import { checkRateLimit, getClientIP } from "@/lib/rate-limit"

export const runtime = "nodejs"

/**
 * 单条上报的理论上限：message 1000 + stack 4000 + 其余字段全截断，约 6KB。
 * 留到 16KB 是给未截断的 name/url 与 JSON 包装留余量。
 */
const MAX_BODY_BYTES = 16 * 1024

/** 截断到安全长度；非字符串或空串返回 null。 */
function clip(v: unknown, max: number): string | null {
  if (typeof v !== "string") return null
  const s = v.trim()
  return s ? s.slice(0, max) : null
}

/**
 * 前端运行时错误上报的接收端（见 src/lib/client-error-reporter.ts）。
 *
 * 不做鉴权（报错可能发生在登录前），但字段全部截断；
 * 整条链路静默成功 —— 上报接收端绝不能反过来给页面制造错误。
 *
 * 2026-10-24 补两道闸：
 *   1. 体积。以前直接 `req.json()`，而这是**匿名可打**的接口 —— 一个超大 body
 *      会被整个读进内存。这台机器 3.6GB 内存（见 docs/ops-server-notes.md），
 *      `admin/upload/image` 的注释里已经写明「500MB 足以把机器打挂」。
 *      所以先看 Content-Length，缺失时再按读取后的字节数兜一次。
 *   2. 限流。没有它，匿名循环 POST `{"message":"x"}` 就能无限灌库。
 *      30 次/分钟/ IP 远高于真实上报（前端本身已有去重），不影响正常用户。
 */
export async function POST(req: Request) {
  const declared = Number(req.headers.get("content-length") ?? "")
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
    return new NextResponse(null, { status: 413 })
  }

  const limit = checkRateLimit("client-error", getClientIP(req), 30, 60_000)
  if (!limit.allowed) {
    return new NextResponse(null, {
      status: 429,
      headers: { "Retry-After": String(limit.retryAfter ?? 60) },
    })
  }

  try {
    // 不用 req.json()：它无法在读之前限长。先取文本再自己判字节数。
    const raw = await req.text()
    if (Buffer.byteLength(raw) > MAX_BODY_BYTES) {
      return new NextResponse(null, { status: 413 })
    }
    const body = (JSON.parse(raw) as Record<string, unknown> | null) ?? null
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
    // 入库失败/非法 JSON 也静默成功。
  }
  return new NextResponse(null, { status: 204 })
}
