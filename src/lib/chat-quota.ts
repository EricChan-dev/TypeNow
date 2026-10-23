/**
 * AI 小咪的每日免费提问额度 —— **以数据库为准**。
 *
 * 为什么不再用 lib/rate-limit 的内存桶：那是模块级 Map，而 Next 的生产构建
 * 会把共享模块打进各自的 route chunk，`/api/chat` 与 `/api/auth/me` 拿到的
 * 很可能不是同一个实例；再加上进程重启（每次部署）就会清零。表现出来就是
 * 「聊满 20 次后刷新页面，剩余次数又变回 20」——服务端其实还记得，只是记在
 * 另一个桶里/已经没了。
 *
 * 事实来源改成 `ai_chat_logs`：每次真正消耗免费额度的成功对话都会落一行
 * （used_free_quota=1, status='ok'），按上海日历日 COUNT 就是当天已用次数。
 * 失败请求在日志里是 status='error'，不计入（本来也退还了额度）。
 *
 * 并发窗口：两次请求同时读到 19 时都可能放行，最坏多花一两次额度。对聊天
 * 这种低频入口可以接受；要绝对精确得加一张带唯一键的计数表 + 事务。
 */
import { and, eq, sql } from "drizzle-orm"
import { db } from "@/lib/db"
import { aiChatLogs } from "@/lib/db/schema"
import { toShanghaiDateStr } from "@/lib/practice-stats"

/** 当天已经用掉的免费提问次数（只统计成功的免费对话）。 */
export async function getUsedFreeChatsToday(userId: string): Promise<number> {
  if (!db) return 0
  const today = toShanghaiDateStr()
  const [row] = await db
    .select({ cnt: sql<number>`COUNT(*)` })
    .from(aiChatLogs)
    .where(
      and(
        eq(aiChatLogs.userId, userId),
        eq(aiChatLogs.usedFreeQuota, 1),
        eq(aiChatLogs.status, "ok"),
        // 与签到/热力图同一口径：MySQL 侧 DATE(created_at) 就是上海日历日
        sql`DATE(${aiChatLogs.createdAt}) = ${today}`,
      ),
    )
  return Number(row?.cnt ?? 0)
}

/** 当天额度快照（给前端展示用）。 */
export async function getChatQuota(
  userId: string,
  limit: number,
): Promise<{ limit: number; remaining: number }> {
  const used = await getUsedFreeChatsToday(userId)
  return { limit, remaining: Math.max(0, limit - used) }
}
