/**
 * AI 口语对练的每日额度。
 *
 * 与 ai_chat_logs 的区别：聊天助手按「每条提问」计数，口语按「一局」计数。
 * 一局通常 5 轮，若按轮计，权益页的「每天 N 次」会被放大 5 倍，用户看到的
 * 次数与实际开口次数对不上。所以只在每局第一条用户消息时落一行。
 *
 * 并发窗口：两个首轮请求同时读到 19/20 时都可能放行，最坏多花一局；
 * 对低频入口可以接受，绝对精确需要事务 + 行锁。
 */
import { and, eq, sql } from "drizzle-orm"
import { db } from "@/lib/db"
import { aiTalkLogs } from "@/lib/db/schema"
import { toShanghaiDateStr } from "@/lib/practice-stats"

/** 当天已经开始的 AI 口语局数（按上海日历日）。 */
export async function getUsedAiTalkToday(userId: string): Promise<number> {
  if (!db) return 0
  const today = toShanghaiDateStr()
  const [row] = await db
    .select({ cnt: sql<number>`COUNT(*)` })
    .from(aiTalkLogs)
    .where(
      and(
        eq(aiTalkLogs.userId, userId),
        sql`DATE(${aiTalkLogs.createdAt}) = ${today}`,
      ),
    )
  return Number(row?.cnt ?? 0)
}

/**
 * 当前额度快照（给前端/接口展示用）。
 *
 * 入参是**已经解析好的上限**，不是 (isPro, free, pro) 三件套 ——
 * 2026-11 加了合伙人档（免费 3 / 会员 30 / 合伙人 50），
 * 两分支的布尔写法无处安放第三档；解析统一走 membership-benefits 的
 * `aiTalkDailyLimit`，这里只负责数数。
 */
export async function getAiTalkQuota(
  userId: string,
  limit: number,
): Promise<{ limit: number; used: number; remaining: number }> {
  const used = await getUsedAiTalkToday(userId)
  return { limit, used, remaining: Math.max(0, limit - used) }
}

/**
 * 记录一局已经开始。唯一键 (user_id, conversation_id) 保证客户端重试同一局
 * 不会重复计数；写失败不影响本局对话（额度宁可少算，不可阻断 LLM 调用）。
 */
export async function recordAiTalkConversation(input: {
  userId: string
  conversationId: string
  topicId: string
  personaId: string
  levelId: string
}): Promise<void> {
  if (!db) return
  try {
    await db
      .insert(aiTalkLogs)
      .values({
        userId: input.userId,
        conversationId: input.conversationId,
        topicId: input.topicId,
        personaId: input.personaId,
        levelId: input.levelId,
      })
      .onDuplicateKeyUpdate({ set: { conversationId: input.conversationId } })
  } catch (err) {
    console.error("[ai-talk] 记录对话额度失败（不影响本次对话）:", err)
  }
}

/** 该 conversationId 是否已经记过账（重试/刷新恢复时避免重复扣额度）。 */
export async function hasAiTalkConversation(
  userId: string,
  conversationId: string,
): Promise<boolean> {
  if (!db) return false
  const [row] = await db
    .select({ id: aiTalkLogs.id })
    .from(aiTalkLogs)
    .where(
      and(
        eq(aiTalkLogs.userId, userId),
        eq(aiTalkLogs.conversationId, conversationId),
      ),
    )
    .limit(1)
  return !!row
}
