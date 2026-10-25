/**
 * 客户端尝试凭证（attemptId）的落库封装 —— 唯一键当幂等锁。
 *
 * 为什么收敛在一处：/api/practice/record 靠 (user_id, attempt_id) 唯一键挡
 * 「响应丢失后的重放」。插得进去是第一次；插不进去时必须区分两种原因 ——
 *   · ER_DUP_ENTRY  → 同一 attemptId 已记过（合法重放），静默成功；
 *   · 其它任何错误  → 真故障（连接抖动、列宽超限、库不可用），原样抛出，
 *                     绝不吞成「已记过」（lib/auth/invite.ts 曾因混为一谈少发会员）。
 * 冲突判定复用 lib/db/duplicate-key.ts（会看 drizzle 的 cause 包装层）。
 */
import { isDuplicateKeyError } from "@/lib/db/duplicate-key"
import { practiceRecords } from "@/lib/db/schema"

export interface PracticeRecordValues {
  userId: string
  sentenceId: string
  userInput: string | null
  score: number
  mistakes: number
  isReview: number
  attemptId: string | null
}

/**
 * 最小结构接口：真实 drizzle db 与单测里的桩都满足它。
 *
 * ⚠️ `insert` 的入参必须是**表对象**，不能是表名字符串。
 * 这里曾经传的是 `"practice_records"`（字符串），而 drizzle 的 `insert()`
 * 需要一个 table 才能解析列元数据 —— 传字符串时它不会立刻报错，而是在
 * 序列化 values 时抛 `Cannot read properties of undefined (reading 'userId')`，
 * 于是整个 `/api/practice/record` 从那次重构起固定 500：
 * 练习记录、首页统计、金币、错题本全部静默失效，而且只有客户端看到
 * 「记录失败」，服务端日志之外没有任何信号。
 */
export interface PracticeRecordExecutor {
  insert(table: unknown): {
    values(values: PracticeRecordValues): Promise<unknown>
  }
}

export type PracticeRecordOutcome = "inserted" | "duplicate"

export async function recordPracticeOnce(
  executor: PracticeRecordExecutor,
  values: PracticeRecordValues,
): Promise<PracticeRecordOutcome> {
  try {
    await executor.insert(practiceRecords).values(values)
    return "inserted"
  } catch (e) {
    if (isDuplicateKeyError(e)) return "duplicate"
    throw e
  }
}
