import { NextResponse } from "next/server"
import { sql } from "drizzle-orm"
import { db } from "@/lib/db"
import { requireAdmin } from "@/lib/admin-auth"

/**
 * 后台「客服工作台」会话列表。
 *
 * 一个会话 = (open_kfid, external_userid)。微信客服不提供会话 id，
 * 客服账号 + 外部联系人才是唯一标识；同一个人从不同客服账号进来是两条会话，
 * 这在企业微信那边也是分开算的，后台保持一致即可。
 *
 * 「未读」的定义：最后一条**客服侧**消息（人工回复或自动应答）之后，
 * 用户又发了几条。自动应答也算客服侧 —— 自动回了「会员多少钱」之后用户
 * 再问一句，那确实是新的待处理消息，运营需要看到。
 */

interface ConversationRow {
  openKfid: string
  externalUserid: string
  lastAt: Date | string | null
  lastContent: string | null
  lastSender: string | null
  lastMsgType: string | null
  total: number | string
  userTotal: number | string
  unread: number | string
}

export async function GET() {
  const auth = await requireAdmin()
  if (auth instanceof NextResponse) return auth
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const [rows] = (await db.execute(sql`
    SELECT
      m.open_kfid      AS openKfid,
      m.external_userid AS externalUserid,
      MAX(m.created_at) AS lastAt,
      COUNT(*)          AS total,
      SUM(m.sender = 'user') AS userTotal,
      SUM(
        m.sender = 'user' AND m.created_at > COALESCE(
          (SELECT MAX(r.created_at) FROM wecom_kf_messages r
            WHERE r.open_kfid = m.open_kfid
              AND r.external_userid = m.external_userid
              AND r.sender <> 'user'),
          '1970-01-01 00:00:00'
        )
      ) AS unread,
      (
        SELECT l.content FROM wecom_kf_messages l
         WHERE l.open_kfid = m.open_kfid AND l.external_userid = m.external_userid
         ORDER BY l.created_at DESC, l.id DESC LIMIT 1
      ) AS lastContent,
      (
        SELECT l.sender FROM wecom_kf_messages l
         WHERE l.open_kfid = m.open_kfid AND l.external_userid = m.external_userid
         ORDER BY l.created_at DESC, l.id DESC LIMIT 1
      ) AS lastSender,
      (
        SELECT l.msgtype FROM wecom_kf_messages l
         WHERE l.open_kfid = m.open_kfid AND l.external_userid = m.external_userid
         ORDER BY l.created_at DESC, l.id DESC LIMIT 1
      ) AS lastMsgType
    FROM wecom_kf_messages m
    GROUP BY m.open_kfid, m.external_userid
    ORDER BY lastAt DESC
    LIMIT 200
  `)) as unknown as [ConversationRow[]]

  const data = rows.map((r) => ({
    openKfid: r.openKfid,
    externalUserid: r.externalUserid,
    lastAt: r.lastAt ? new Date(r.lastAt).toISOString() : null,
    lastContent: r.lastContent ?? "",
    lastSender: r.lastSender ?? "user",
    lastMsgType: r.lastMsgType ?? "text",
    total: Number(r.total ?? 0),
    userTotal: Number(r.userTotal ?? 0),
    unread: Number(r.unread ?? 0),
  }))

  return NextResponse.json({ data, unreadTotal: data.reduce((n, r) => n + r.unread, 0) })
}
