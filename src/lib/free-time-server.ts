/**
 * 免费时长的服务端记账与额度判定（数值口径见 lib/free-time）。
 *
 * 记账原则：**只信服务端自己的钟**。客户端心跳只表达「还在练」，不传秒数；
 * 入账秒数 = now - last_beat_at，且要求 gap ∈ (0, FREE_TIME_MAX_BEAT_GAP_SECONDS]：
 *   - 客户端节拍 15 秒，正常练习被完整记账；
 *   - 挂后台/关页后回来，断档的时间不补记（用户没练）；
 *   - 异常客户端高频补报，单次最多入账 60 秒。
 *
 * 首拍：该日还没有行 → 插入 used=0 的行、**不入账**（此刻没有可量化的间隔）。
 * 并发首拍靠 uk_free_time_user_date 兜底：撞唯一键说明别人已经插好，重读即可。
 */

import { and, eq } from "drizzle-orm"
import { db } from "@/lib/db"
import { freeTimeUsage } from "@/lib/db/schema"
import { toShanghaiDateStr } from "@/lib/practice-stats"
import {
  FREE_TIME_MAX_BEAT_GAP_SECONDS,
  freeTimeInfo,
  normalizeUsedSeconds,
  type FreeTimeInfo,
} from "@/lib/free-time"

/** 读用户「今天」的免费时长状态；会员传 isPro=true 直接短路，不查库。 */
export async function loadFreeTimeState(userId: string, isPro: boolean): Promise<FreeTimeInfo | null> {
  if (isPro || !db) return null
  const date = toShanghaiDateStr()
  try {
    const [row] = await db
      .select({ usedSeconds: freeTimeUsage.usedSeconds })
      .from(freeTimeUsage)
      .where(and(eq(freeTimeUsage.userId, userId), eq(freeTimeUsage.date, date)))
      .limit(1)
    return freeTimeInfo(row?.usedSeconds ?? 0)
  } catch {
    // 兜底：额度表缺失/暂不可达（迁移未跑、瞬时故障）时**放行**而不是 500 ——
    // 这是免费额度的门禁，不是内容接口的依赖；门禁失灵的代价是「多送练习」，
    // 把整条内容 API 拖垮的代价是所有用户练不了。
    return freeTimeInfo(0)
  }
}

/**
 * 心跳入账：按 now - last_beat_at 量化本次间隔，返回记账后的当日状态。
 * 事务 + 行锁串行化「读间隔 → 入账 → 换时间戳」，并发心跳不会双计或丢计。
 */
export async function beatFreeTime(userId: string): Promise<FreeTimeInfo> {
  const database = db
  if (!database) return freeTimeInfo(0)

  const date = toShanghaiDateStr()
  const now = new Date()

  await database.transaction(async (tx) => {
    const [row] = await tx
      .select({ id: freeTimeUsage.id, usedSeconds: freeTimeUsage.usedSeconds, lastBeatAt: freeTimeUsage.lastBeatAt })
      .from(freeTimeUsage)
      .where(and(eq(freeTimeUsage.userId, userId), eq(freeTimeUsage.date, date)))
      .limit(1)
      .for("update")

    if (!row) {
      // 当日首拍：只立行、不入账（首拍没有「上一拍」可量化）。
      await tx.insert(freeTimeUsage).values({ userId, date, usedSeconds: 0, lastBeatAt: now })
      return
    }

    const gapSeconds = Math.trunc((now.getTime() - new Date(row.lastBeatAt).getTime()) / 1000)
    const accrue = gapSeconds > 0 && gapSeconds <= FREE_TIME_MAX_BEAT_GAP_SECONDS ? gapSeconds : 0
    await tx
      .update(freeTimeUsage)
      .set({ usedSeconds: normalizeUsedSeconds(row.usedSeconds) + accrue, lastBeatAt: now })
      .where(eq(freeTimeUsage.id, row.id))
  })

  return loadFreeTimeState(userId, false) as Promise<FreeTimeInfo>
}
