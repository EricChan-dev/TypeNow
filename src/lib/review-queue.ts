import { and, eq } from "drizzle-orm"
import { reviewQueue } from "@/lib/db/schema"
import { db } from "@/lib/db"

type ReviewDb = NonNullable<typeof db>

export interface UpsertReviewQueueInput {
  userId: string
  sentenceId: string
  /**
   * 已掌握（`done`）的句子是否立刻拉回今日。
   *
   * 复习本的「再练一次」按钮传 true；自动入队（错了 3 次）不传 ——
   * 那种情况下把 `done` 拉回来也是对的（用户刚证明自己忘了），
   * 但语义上由调用方决定更清楚。
   */
  forceReset?: boolean
}

export interface UpsertReviewQueueResult {
  /** 这次是否新插入了一行 */
  inserted: boolean
  /** 已在队列里、且被重置回待复习 */
  reset: boolean
}

/**
 * 把一句放进错题队列（幂等）。
 *
 * 这是**唯一**的入队实现 —— `/api/review/enqueue`（手动/复习本按钮）与
 * `/api/practice/record`（错满阈值自动入队）都走它。此前入队逻辑只存在于
 * enqueue 路由里，而客户端早就不再调那个接口，于是「页面弹了『已加入错题本』、
 * 错题本里却没有」——查生产库确认过：mistakes>=3 的 38 条练习记录，
 * 对应 review_queue 一行都没有。
 *
 * 语义：
 *   · 不存在 → 插入一行 pending，今天就能复习；
 *   · 存在且 `done`（已掌握）或 forceReset → 重置成 pending、间隔回到 1 天；
 *   · 存在且 pending/learning → 原样不动（不要让重复入队打乱 SM-2 的排程）。
 */
export async function upsertReviewQueue(
  database: ReviewDb,
  input: UpsertReviewQueueInput,
): Promise<UpsertReviewQueueResult> {
  const { userId, sentenceId, forceReset } = input
  const nextReviewAt = new Date() // 立刻可复习

  const [existing] = await database
    .select({ id: reviewQueue.id, status: reviewQueue.status })
    .from(reviewQueue)
    .where(and(eq(reviewQueue.userId, userId), eq(reviewQueue.sentenceId, sentenceId)))
    .limit(1)

  if (existing) {
    if (existing.status === "done" || forceReset === true) {
      await database
        .update(reviewQueue)
        .set({ status: "pending", nextReviewAt, intervalDays: 1, consecutiveOk: 0 })
        .where(eq(reviewQueue.id, existing.id))
      return { inserted: false, reset: true }
    }
    return { inserted: false, reset: false }
  }

  await database.insert(reviewQueue).values({
    userId,
    sentenceId,
    status: "pending",
    nextReviewAt,
    intervalDays: 1,
    easeFactor: "2.50",
  })
  return { inserted: true, reset: false }
}
