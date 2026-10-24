/**
 * 「已练 N 次」的计数规则 —— 纯函数，无 IO，可直接单测。
 *
 * 口径（产品拍板）：**练到完成页算 1 次**，半途退出不计；按 (user, lesson, mode)
 * 分别计数，展示时跨模式求和（听写 3 轮 + 拼图 1 轮 = 已练 4 次）。
 *
 * 为什么幂等判定不能只看 `completedAt`：练习会话的唯一键是
 * (user_id, lesson_id, mode)，重练是就地 upsert —— `completed_at` 在下一轮变成
 * active 时会被清空，看起来可以当「本轮是否已经计过数」的闸门。但**只有一句
 * 的课节**重练时，客户端唯一一次上报就是 completed：上一轮的 completed_at 还
 * 非空，闸门会把整轮吞掉，「已练 N 次」原地不动（实测停在 1）。
 *
 * 所以闸门换成**本轮凭证** `roundId`（客户端每次进练习页生成一个 uuid）：
 *   · 凭证与上次计入的不同 → 新一轮 → +1；
 *   · 凭证相同 → 同一轮的重复上报（网络重放、学习模式连发两次 completed）→ 不加；
 *   · 老客户端不带凭证 → 回退到 completed_at 闸门，行为与加凭证之前一致。
 */

export type PracticeRoundState = "active" | "completed" | "abandoned"

export interface PracticeRoundPrev {
  /** 旧行的 completed_at（最近一次练完的时间；active 时为 null）。 */
  completedAt: Date | string | null
  /** 旧行已累计的完成轮次。 */
  completedRounds: number | null
  /** 旧行最近一次计入轮次的凭证。 */
  lastRoundId: string | null
}

export interface PracticeRoundWrite {
  /** 本次上报之后应写入的累计轮次。 */
  completedRounds: number
  /** 本次上报之后应写入的凭证（active/abandoned 上报保持旧值）。 */
  lastRoundId: string | null
  /** 本次上报是否真的计入了一轮（用于写 first_completed_at 与埋点）。 */
  counted: boolean
}

/**
 * 算出这次上报之后的累计轮次与凭证。
 *
 * @param previous 旧行（没有行时传 null）
 * @param state    本次上报的状态
 * @param roundId  本轮凭证（已归一化；老客户端传空串）
 */
export function nextPracticeRound(
  previous: PracticeRoundPrev | null,
  state: PracticeRoundState,
  roundId: string,
): PracticeRoundWrite {
  const baseRounds = Math.max(0, Number(previous?.completedRounds ?? 0) || 0)
  const prevRoundId = previous?.lastRoundId ?? null
  const hasCompletedBefore = previous?.completedAt != null

  // 只有完成才可能计数；凭证优先，缺凭证时回退到「旧行还没完成过」。
  const counted =
    state === "completed" && (roundId ? roundId !== prevRoundId : !hasCompletedBefore)

  return {
    completedRounds: baseRounds + (counted ? 1 : 0),
    // 凭证只在完成时更新：active 上报若把它清掉，同一轮的第二次 completed
    // 就会被当成新一轮，重复计数。
    lastRoundId: state === "completed" ? roundId || prevRoundId : prevRoundId,
    counted,
  }
}
