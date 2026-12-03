import { NextResponse } from "next/server"
import { and, desc, eq } from "drizzle-orm"
import { db } from "@/lib/db"
import { wecomKfMessages } from "@/lib/db/schema"
import { requireAdmin } from "@/lib/admin-auth"
import { logAdminAction } from "@/lib/admin-audit"
import { getWecomKfConfig, recordOutgoing, sendKfText } from "@/lib/wecom-kf"

const MAX_CONTENT = 2000

function parsePair(request: Request): { openKfid: string; externalUserid: string } | null {
  const url = new URL(request.url)
  const openKfid = (url.searchParams.get("openKfid") ?? "").trim()
  const externalUserid = (url.searchParams.get("externalUserid") ?? "").trim()
  if (!openKfid || !externalUserid) return null
  return { openKfid, externalUserid }
}

export async function GET(request: Request) {
  const auth = await requireAdmin()
  if (auth instanceof NextResponse) return auth
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const pair = parsePair(request)
  if (!pair) return NextResponse.json({ error: "缺少 openKfid 或 externalUserid" }, { status: 400 })

  const limitParam = Number(new URL(request.url).searchParams.get("limit") ?? "60")
  const limit = Number.isFinite(limitParam) ? Math.min(Math.max(limitParam, 1), 200) : 60

  const rows = await db
    .select()
    .from(wecomKfMessages)
    .where(
      and(
        eq(wecomKfMessages.openKfid, pair.openKfid),
        eq(wecomKfMessages.externalUserid, pair.externalUserid),
      ),
    )
    .orderBy(desc(wecomKfMessages.createdAt))
    .limit(limit)

  const data = rows
    .slice()
    .reverse()
    .map((r) => ({
      id: r.id,
      msgid: r.msgid,
      sender: r.sender,
      msgtype: r.msgtype,
      content: r.content ?? "",
      operatorId: r.operatorId,
      sendTime: r.sendTime ? r.sendTime.toISOString() : null,
      createdAt: r.createdAt.toISOString(),
    }))

  return NextResponse.json({ data })
}

export async function POST(request: Request) {
  const auth = await requireAdmin()
  if (auth instanceof NextResponse) return auth

  const cfg = getWecomKfConfig()
  if (!cfg) {
    return NextResponse.json({ error: "企业微信客服未配置（缺 WECOM_* 环境变量）" }, { status: 503 })
  }

  const body = (await request.json().catch(() => null)) as
    | { openKfid?: string; externalUserid?: string; content?: string }
    | null
  if (!body) return NextResponse.json({ error: "请求体不是合法 JSON" }, { status: 400 })

  const openKfid = (body.openKfid ?? "").trim()
  const externalUserid = (body.externalUserid ?? "").trim()
  const content = (body.content ?? "").trim()
  if (!openKfid || !externalUserid) return NextResponse.json({ error: "缺少 openKfid 或 externalUserid" }, { status: 400 })
  if (!content) return NextResponse.json({ error: "回复内容不能为空" }, { status: 400 })
  if (content.length > MAX_CONTENT) {
    return NextResponse.json({ error: `回复内容超过 ${MAX_CONTENT} 字` }, { status: 400 })
  }

  const msgid = `agent-${auth.userId.slice(0, 8)}-${Date.now()}`
  try {
    const res = await sendKfText({ openKfid, externalUserid, content, msgid })
    const finalMsgid = res.msgid || msgid
    await recordOutgoing({
      msgid: finalMsgid,
      openKfid,
      externalUserid,
      sender: "agent",
      msgtype: "text",
      content,
      operatorId: auth.userId,
    })

    await logAdminAction(
      auth,
      {
        action: "reply",
        targetType: "support_message",
        targetId: externalUserid,
        targetLabel: `${openKfid}:${externalUserid}`,
        detail: {
          openKfid,
          msgid: finalMsgid,
          contentPreview: content.slice(0, 120),
        },
      },
      request,
    )

    return NextResponse.json({ ok: true, msgid: finalMsgid })
  } catch (err) {
    console.error("[admin/support] 人工回复发送失败", err)
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "发送失败" },
      { status: 502 },
    )
  }
}
