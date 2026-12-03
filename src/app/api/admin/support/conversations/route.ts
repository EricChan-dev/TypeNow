import { NextResponse } from "next/server"
import { sql } from "drizzle-orm"
import { db, fromDbDateTime } from "@/lib/db"
import { requireAdmin } from "@/lib/admin-auth"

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

/**
 * 将 `db.execute` 原生 SQL 返回的时间还原为标准 ISO 字符串，避免不带时区的墙上时间串
 * 在不同服务器 TZ 下直接 `new Date(str).toISOString()` 产生 ±8 小时偏移。
 */
function serializeDbTime(value: Date | string | null | undefined): string | null {
  if (!value) return null
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString()
  }
  const s = String(value).trim()
  if (!s) return null
  if (/[zZ]|[+-]\d{2}:?\d{2}$/.test(s)) {
    const parsed = new Date(s)
    return Number.isNaN(parsed.getTime()) ? s : parsed.toISOString()
  }
  const parsed = fromDbDateTime(s)
  return Number.isNaN(parsed.getTime()) ? s : parsed.toISOString()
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
    WHERE m.external_userid IS NOT NULL AND TRIM(m.external_userid) <> ''
    GROUP BY m.open_kfid, m.external_userid
    ORDER BY lastAt DESC
    LIMIT 200
  `)) as unknown as [ConversationRow[]]

  const data = rows.map((r) => ({
    openKfid: r.openKfid,
    externalUserid: r.externalUserid,
    lastAt: serializeDbTime(r.lastAt),
    lastContent: r.lastContent ?? "",
    lastSender: r.lastSender ?? "user",
    lastMsgType: r.lastMsgType ?? "text",
    total: Number(r.total ?? 0),
    userTotal: Number(r.userTotal ?? 0),
    unread: Number(r.unread ?? 0),
  }))

  return NextResponse.json({ data, unreadTotal: data.reduce((n, r) => n + r.unread, 0) })
}
