import { db } from "@/lib/db"
import { paymentOrders, sessions, subscriptions, users } from "@/lib/db/schema"
import { and, eq, isNotNull, lte, sql } from "drizzle-orm"

/**
 * 「过期」这件事的统一清理。
 *
 * 三个状态位都只会在**有人访问**时才被修正，于是"再也不回来的用户"会永久停在
 * 一个已经不成立的状态上：
 *
 *   · `payment_orders.status = 'pending'` —— 有 `expired` 枚举但**从来没有代码写过它**，
 *     超时订单永远挂着"待支付"（后台按过期筛选永远是 0 条）。
 *   · `subscriptions.status = 'active'` —— 只在 checkAndExpirePro 被调用时回收。
 *   · `users.is_pro = 1` —— 同上。2026-09-27 实测线上有 18 行早已过期的 `is_pro=1`
 *     （全是注册送的 3 天体验），把后台会员数从真实的 3 抬到 21；更糟的是任何
 *     **没调 checkAndExpirePro 就直读 `is_pro`** 的接口都会继续给过期用户发权益。
 *
 * 这里提供纯 SQL 的批量处理，供 `/api/internal/order-sweep`（每小时）调用；
 * 用户侧的下单/轮询路径只调 `expireStaleOrders(userId)`，避免每次都全表扫。
 */

/** 清理超时未支付订单（pending → expired）。传 userId 时只清该用户的。 */
export async function expireStaleOrders(userId?: string): Promise<number> {
  if (!db) return 0
  const now = new Date()
  const condition = userId
    ? and(
        eq(paymentOrders.userId, userId),
        eq(paymentOrders.status, "pending"),
        lte(paymentOrders.expiresAt, now),
      )
    : and(eq(paymentOrders.status, "pending"), lte(paymentOrders.expiresAt, now))

  const result = await db.update(paymentOrders).set({ status: "expired" }).where(condition)
  const affected = readAffectedRows(result)
  if (affected > 0) {
    console.log(
      `[expiry] 已把 ${affected} 笔超时未支付订单标记为 expired${userId ? ` (user=${userId})` : ""}`,
    )
  }
  return affected
}

/**
 * 把到期未回收的订阅标成 expired（全局）。
 *
 * 只改 `status`：**不动** `users`。会员标记由 clearStaleProFlags 单独负责，
 * 因为两者的判定条件不同（用户的会员可能来自另一笔仍然有效的订阅），
 * 混在一条 SQL 里必然误伤。
 */
export async function expireStaleSubscriptions(now: Date = new Date()): Promise<number> {
  if (!db) return 0
  const result = await db
    .update(subscriptions)
    .set({ status: "expired" })
    .where(and(eq(subscriptions.status, "active"), lte(subscriptions.expiresAt, now)))
  const affected = readAffectedRows(result)
  if (affected > 0) console.log(`[expiry] 已把 ${affected} 条到期订阅标记为 expired`)
  return affected
}

/**
 * 回收已过期的会员标记（全局）。
 *
 * ⚠️ 必须与 checkAndExpirePro 逐字段同义，尤其是 **`last_expiry_at = pro_expires`**：
 * 清空 pro_expires 会把"该用户何时到期"永久抹掉，而「会员到期挽回」正是按它挑人
 * （见 00032 与 lib/lifecycle-scenarios）。少写这一列，那批最值得挽回的用户
 * 就再也查不出来 —— 而且是静默的。
 *
 * 只处理 `pro_expires IS NOT NULL` 的行：`pro_expires IS NULL` 在这套口径里表示
 * "不设到期"（历史遗留的永久会员），不是"已过期"。
 */
export async function clearStaleProFlags(now: Date = new Date()): Promise<number> {
  if (!db) return 0
  const result = await db
    .update(users)
    // ⚠️ 赋值顺序不能动：MySQL 的单表 UPDATE **从左到右求值，后面的赋值看得到
    // 前面已写进去的新值**。所以必须先把 pro_expires 抄进 last_expiry_at，
    // 再把 pro_expires 置空；反过来写，抄到的就是 NULL，主动触达的「到期挽回」
    // 从此再也挑不出人，而且不报任何错。
    .set({
      lastExpiryAt: sql`${users.proExpires}`,
      isPro: 0,
      proExpires: null,
    })
    .where(and(eq(users.isPro, 1), isNotNull(users.proExpires), lte(users.proExpires, now)))
  const affected = readAffectedRows(result)
  if (affected > 0) console.log(`[expiry] 已回收 ${affected} 个用户的过期会员标记`)
  return affected
}

/**
 * 删除过期会话行（全局）。
 *
 * 为什么需要：`createSession` 只 INSERT，全仓没有任何地方按 `expires_at` 清理
 * （`delete(sessions)` 只出现在「绑手机号后踢旧会话」「注销账号」「退出登录」三处，
 * 都是按 user 或按单条删）。扫码登录每次轮询又会建会话 —— 于是这张表只增不减。
 *
 * 副作用不只是占空间：旧会话永不作废，意味着「重新登录」无法踢掉丢失设备上的
 * 会话，账号被盗后没有自救手段。
 */
export async function purgeExpiredSessions(now: Date = new Date()): Promise<number> {
  if (!db) return 0
  const result = await db.delete(sessions).where(lte(sessions.expiresAt, now))
  const affected = readAffectedRows(result)
  if (affected > 0) console.log(`[expiry] 已删除 ${affected} 条过期会话`)
  return affected
}

/** 四项一起跑（定时任务入口）。返回各自的行数，便于日志里对账。 */
export async function runExpirySweep(): Promise<{
  orders: number
  subscriptions: number
  proFlags: number
  sessions: number
}> {
  const now = new Date()
  const orders = await expireStaleOrders()
  const staleSubs = await expireStaleSubscriptions(now)
  // 顺序有讲究：先把订阅标过期，再按用户标记回收 —— 万一某个用户的会员其实
  // 来自另一笔仍有效的订阅，clearStaleProFlags 的条件（pro_expires <= now）
  // 本来就为假，不会被误清。
  const proFlags = await clearStaleProFlags(now)
  const expiredSessions = await purgeExpiredSessions(now)
  return { orders, subscriptions: staleSubs, proFlags, sessions: expiredSessions }
}

/**
 * 取受影响行数。
 *
 * Drizzle 的 mysql2 driver 把 ResultSetHeader 放在返回值的首元素里，
 * 而类型声明不是这个形状 —— 项目里已有 lib/db/affected-rows 处理同一件事，
 * 但它收的是不同签名，这里就地取一次，避免为了一个数字再绕一层。
 */
function readAffectedRows(result: unknown): number {
  const rows = result as [{ affectedRows?: number }] | undefined
  return rows?.[0]?.affectedRows ?? 0
}
