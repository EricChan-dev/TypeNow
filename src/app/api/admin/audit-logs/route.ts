import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { adminAuditLogs } from "@/lib/db/schema"
import { requireAdmin } from "@/lib/admin-auth"
import { parsePagination } from "@/lib/pagination"
import { parseRangeQuery, resolveRange } from "@/lib/admin-range"
import { AUDIT_ACTIONS, AUDIT_TARGET_TYPES } from "@/lib/admin-audit-labels"
import { escapeLike } from "@/lib/course-query"
import { and, desc, eq, gte, isNotNull, like, lte, or, sql, type SQL } from "drizzle-orm"

/**
 * 后台「操作审计」列表。
 *
 * 1. **只读**：审计日志不提供删除/编辑接口。
 * 2. `action` / `targetType` 取白名单里的值，非法值直接忽略。
 * 3. `q` 使用 `escapeLike` 转义通配符，同时匹配操作人快照、对象快照、对象 ID 与来源 IP。
 * 4. 操作人下拉按 `(admin_id, admin_label)` 分组去重并按最近操作时间降序，
 *    避免单个高频管理员连刷 200 条把其他管理员挤出下拉列表。
 */
export async function GET(request: Request) {
  const auth = await requireAdmin()
  if (auth instanceof NextResponse) return auth
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })
  const database = db

  const { searchParams } = new URL(request.url)
  const { pageSize, offset } = parsePagination(searchParams)
  const q = (searchParams.get("q") ?? "").trim().slice(0, 100)

  const rawAction = (searchParams.get("action") ?? "").trim()
  const action = (AUDIT_ACTIONS as readonly string[]).includes(rawAction) ? rawAction : null

  const rawTarget = (searchParams.get("targetType") ?? "").trim()
  const targetType = (AUDIT_TARGET_TYPES as readonly string[]).includes(rawTarget)
    ? rawTarget
    : null

  const adminId = (searchParams.get("adminId") ?? "").trim().slice(0, 36) || null

  const rangeQuery = parseRangeQuery(searchParams)
  const range = rangeQuery ? resolveRange(rangeQuery) : null
  const from = range?.start ?? null
  const to = range?.end ?? null

  const conds: SQL[] = []
  if (action) conds.push(eq(adminAuditLogs.action, action))
  if (targetType) conds.push(eq(adminAuditLogs.targetType, targetType))
  if (adminId) conds.push(eq(adminAuditLogs.adminId, adminId))
  if (from) conds.push(gte(adminAuditLogs.createdAt, from))
  if (to) conds.push(lte(adminAuditLogs.createdAt, to))
  if (q) {
    const pattern = `%${escapeLike(q)}%`
    const matched = or(
      like(adminAuditLogs.adminLabel, pattern),
      like(adminAuditLogs.targetLabel, pattern),
      like(adminAuditLogs.targetId, pattern),
      like(adminAuditLogs.ip, pattern),
    )
    if (matched) conds.push(matched)
  }
  const where = conds.length === 0 ? undefined : conds.length === 1 ? conds[0] : and(...conds)

  const [rows, [countRow], recentActors] = await Promise.all([
    database
      .select()
      .from(adminAuditLogs)
      .where(where)
      .orderBy(desc(adminAuditLogs.createdAt), desc(adminAuditLogs.id))
      .limit(pageSize)
      .offset(offset),
    database.select({ total: sql<number>`count(*)` }).from(adminAuditLogs).where(where),
    database
      .select({
        adminId: adminAuditLogs.adminId,
        adminLabel: adminAuditLogs.adminLabel,
        lastAt: sql<Date>`MAX(${adminAuditLogs.createdAt})`,
      })
      .from(adminAuditLogs)
      .where(and(isNotNull(adminAuditLogs.adminId), isNotNull(adminAuditLogs.adminLabel)))
      .groupBy(adminAuditLogs.adminId, adminAuditLogs.adminLabel)
      .orderBy(desc(sql`MAX(${adminAuditLogs.createdAt})`))
      .limit(200),
  ])
  const total = Number(countRow?.total ?? 0)

  const actorMap = new Map<string, string>()
  for (const a of recentActors) {
    // 同一个 id 只留最近一次操作时的快照标签（人可能改过名）
    if (a.adminId && a.adminLabel && !actorMap.has(a.adminId)) {
      actorMap.set(a.adminId, a.adminLabel)
    }
  }

  return NextResponse.json({
    data: rows,
    total,
    applied: {
      action,
      targetType,
      adminId,
      q,
      range: range?.range ?? null,
      rangeLabel: range?.label ?? null,
    },
    actors: Array.from(actorMap, ([id, label]) => ({ id, label })),
  })
}
