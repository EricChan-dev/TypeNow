import { NextResponse } from 'next/server'
import { eq, sql } from 'drizzle-orm'
import { db } from '@/lib/db'
import { users } from '@/lib/db/schema'
import { getSession } from '@/lib/auth/session'
import { buildAnalyticsResponse, parseAnalyticsQuery, shiftAnalyticsDay, type AnalyticsTradeDay, type AnalyticsInviteDay } from '@/lib/partner-analytics'

const headers = { 'Cache-Control': 'private, no-store' }
function error(message: string, status: number) { return NextResponse.json({error:message},{status,headers}) }

export async function GET(request: Request) {
  try {
    const session = await getSession()
    if (!session) return error('请先登录',401)
    if (!db) return error('服务未配置',500)
    const [partner] = await db.select({isPartner:users.isPartner}).from(users).where(eq(users.id,session.userId)).limit(1)
    if (!partner?.isPartner) return error('请先开通合伙人版',403)
    let query
    try { query = parseAnalyticsQuery(new URL(request.url).searchParams) }
    catch { return error('分析筛选或日期范围无效',400) }
    // DATETIME columns store Shanghai wall time: literal boundaries, no timezone shift.
    const start = `${query.range.from} 00:00:00`
    const end = `${shiftAnalyticsDay(query.range.to,1)} 00:00:00`
    // Only bounded daily aggregates leave MySQL (maximum 366 days × 3 types).
    // Classify partner plans first so a partner renewal never becomes a member renewal.
    const [tradeRows] = await db.execute(sql`
      SELECT DATE_FORMAT(c.created_at, '%Y-%m-%d') AS day,
        CASE WHEN o.plan = 'partner' THEN 'partner_purchase'
          WHEN c.commission_type = 'renewal' THEN 'member_renewal'
          ELSE 'member_first' END AS type,
        SUM(CASE WHEN c.status <> 'clawed_back' THEN c.commission_amount ELSE 0 END) AS incomeFen,
        COUNT(DISTINCT CASE WHEN c.status <> 'clawed_back' THEN c.order_id END) AS orderCount,
        SUM(CASE WHEN c.status = 'clawed_back' THEN c.commission_amount ELSE 0 END) AS clawedBackFen
      FROM partner_commissions c
      INNER JOIN payment_orders o ON o.id = c.order_id
      WHERE c.partner_id = ${session.userId} AND c.created_at >= ${start} AND c.created_at < ${end}
      GROUP BY day, type
    `)
    // EXISTS avoids duplicate paid users; intentionally all-time current first-commission
    // eligibility, but only for the bounded invite cohort of this partner.
    const [inviteRows] = await db.execute(sql`
      SELECT DATE_FORMAT(COALESCE(u.referred_at, u.created_at), '%Y-%m-%d') AS day,
        COUNT(*) AS inviteCount,
        SUM(CASE WHEN EXISTS (
          SELECT 1 FROM partner_commissions pc
          WHERE pc.partner_id = ${session.userId} AND pc.referred_user_id = u.id
            AND pc.commission_type = 'first' AND pc.status <> 'clawed_back'
        ) THEN 1 ELSE 0 END) AS paidInviteCount
      FROM users u
      WHERE u.referred_by = ${session.userId}
        AND COALESCE(u.referred_at, u.created_at) >= ${start}
        AND COALESCE(u.referred_at, u.created_at) < ${end}
      GROUP BY day
    `)
    const response = buildAnalyticsResponse(query,tradeRows as unknown as AnalyticsTradeDay[],inviteRows as unknown as AnalyticsInviteDay[])
    return NextResponse.json(response,{headers})
  } catch {
    return error('暂时无法获取数据分析，请稍后重试',500)
  }
}
