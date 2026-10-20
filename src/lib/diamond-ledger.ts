import { db } from "@/lib/db"
import { diamondLogs, users } from "@/lib/db/schema"
import { eq, and, gte, sql } from "drizzle-orm"
import { affectedRows } from "@/lib/db/affected-rows"

/**
 * 钻石的原子扣费 / 退款 / 查余额。
 *
 * ── 为什么要有这个模块 ──────────────────────────────────────────────────────
 *
 * 「原子扣费 → 调外部服务 → 失败退款」这套手法原本只活在 chat 路由里
 * （AI 私教超额扣钻）。2026-10 跟读评分与 AI 讲解接入同一套钻石兜底后，
 * 三个路由各抄一份事务代码必然漂移 —— 比如「并发请求超额消费」这个坑：
 * 错误做法是先读余额、外部服务返回后才扣减，中间隔着网络调用，可被并发绕过。
 * 正确做法（余额判断与扣减放进同一条 UPDATE，`WHERE diamonds >= COST`）
 * 必须只有一份实现，所以收敛到这里。
 *
 * 记账约定（与 chat 原实现一致，迁移 00042 起三个路径共用）：
 *   · 扣费：amount = -N，type = 消费路径（chat / evaluate / analyze）
 *   · 退款：amount = +N，type 不变 —— 退款与扣费用同一个 type，
 *     「净消耗 = SUM(amount)」这个对账口径才成立。
 *
 * 事务边界：流水写成功、余额更新失败会留下「扣了记录但余额没少」的静默不一致，
 * 所以两条写必须在一个事务里（与 lib/member-grant.ts 同一取舍）。
 */

/** 会扣钻石的消费路径。必须是 db/schema.ts 里 diamond_logs.type 枚举的子集。 */
export type DiamondSpendType = "chat" | "evaluate" | "analyze"

/**
 * 原子扣钻石：余额判断与扣减在同一条 UPDATE 里完成，杜绝并发超额消费。
 *
 * @returns false 表示余额不足（或未配置数据库），调用方应拒绝本次请求。
 */
export async function spendDiamonds(
  userId: string,
  amount: number,
  type: DiamondSpendType,
): Promise<boolean> {
  if (!db) return false
  return db.transaction(async (tx) => {
    const result = await tx
      .update(users)
      .set({ diamonds: sql`${users.diamonds} - ${amount}` })
      .where(and(eq(users.id, userId), gte(users.diamonds, amount)))

    if (affectedRows(result) === 0) return false

    await tx.insert(diamondLogs).values({ userId, amount: -amount, type })
    return true
  })
}

/**
 * 退还钻石（外部调用失败时调用）。type 与扣费时保持一致。
 *
 * 退款失败**只留日志不抛**：调用方此刻正在给用户返回失败响应的路径上，
 * 再抛一个异常只会盖掉真正的原因（chat 路由原来的取舍）。
 * 人工核对关键词：`[diamond-ledger] 退还钻石失败`。
 */
export async function refundDiamonds(
  userId: string,
  amount: number,
  type: DiamondSpendType,
): Promise<void> {
  if (!db) return
  try {
    await db.transaction(async (tx) => {
      await tx
        .update(users)
        .set({ diamonds: sql`${users.diamonds} + ${amount}` })
        .where(eq(users.id, userId))
      await tx.insert(diamondLogs).values({ userId, amount, type })
    })
  } catch (err) {
    console.error("[diamond-ledger] 退还钻石失败，需人工核对:", err)
  }
}

/** 当前钻石余额。未配置数据库时返回 0（此时也没有任何路径能扣到钻石）。 */
export async function getDiamondBalance(userId: string): Promise<number> {
  if (!db) return 0
  const [row] = await db
    .select({ diamonds: users.diamonds })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1)
  return row?.diamonds ?? 0
}

/** db.transaction 回调里拿到的 drizzle 事务类型（从 db 定义反推，避免手写泛型）。 */
type DbTx = Parameters<Parameters<NonNullable<typeof db>["transaction"]>[0]>[0]

/**
 * 注销冲销（迁移 00043）：type = 'writeoff' 的负数冲销行。
 *
 * 注销/壳账号清空走 anonymizedProfile()，把 users.diamonds **直接归零**且不产生
 * 任何消费流水 —— 「流水合计 = 余额」的对账恒等式从此永久断裂（生产库出现过
 * 一例：已注销账号余额 0、流水合计 +712，永远无法对平）。本函数在清零**之前**
 * 调用：把当时的流水合计 SUM(amount) 用一条负数冲销行补平，恒等式重新成立。
 *
 * 必须在调用方的事务里执行（tx 参数）：冲销行与账户清零要么同生要么同死，
 * 半途失败而冲销行落库等于制造新的漂移。SUM 为 0 时是 no-op，可重复调用。
 */
export async function writeoffDiamondLedger(tx: DbTx, userId: string): Promise<void> {
  const [agg] = await tx
    .select({ s: sql<number>`COALESCE(SUM(${diamondLogs.amount}), 0)` })
    .from(diamondLogs)
    .where(eq(diamondLogs.userId, userId))
  const sum = Number(agg?.s ?? 0)
  if (sum !== 0) {
    await tx.insert(diamondLogs).values({ userId, amount: -sum, type: "writeoff" })
  }
}
