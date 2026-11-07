/**
 * 微信客服的「拉到哪里了」。
 *
 * 为什么必须持久化：微信客服的幂等边界是 `sync_msg` 的 cursor，不是回调里的
 * Token。回调只是「有新消息」的敲门声，同一批消息可能因为超时被微信重推、
 * 也可能我们重启后再次收到；cursor 一旦回到空，就会把 3 天内的历史消息
 * 再回一遍 —— 用户会收到一串重复答案，这是最容易被投诉的故障。
 *
 * 存储选 site_config（key/value + JSON）而不是新建表：
 *   · 只有一行状态，建表要为它写 schema + 手工迁移 + 快照，收益不成比例；
 *   · site_config 已经是「少量运营状态」的既定去处（见 lib/stats-cache）。
 *
 * 没有数据库时（本地 dev）退化成进程内缓存：能跑通链路，重启丢状态可以接受。
 */

import { eq } from "drizzle-orm"
import { db } from "@/lib/db"
import { siteConfig } from "@/lib/db/schema"

const KEY = "wechat_kf_state"
/** 只留最近 200 条 msgid 做去重 —— cursor 已经挡住历史重放，这里防的是并发重复。 */
const KEEP_REPLIED = 200

export interface KfState {
  cursor: string
  replied: string[]
}

const memory: KfState = { cursor: "", replied: [] }

function normalize(value: unknown): KfState {
  if (!value || typeof value !== "object") return { cursor: "", replied: [] }
  const v = value as { cursor?: unknown; replied?: unknown }
  return {
    cursor: typeof v.cursor === "string" ? v.cursor : "",
    replied: Array.isArray(v.replied) ? v.replied.filter((x): x is string => typeof x === "string") : [],
  }
}

export async function loadKfState(): Promise<KfState> {
  if (!db) return { cursor: memory.cursor, replied: [...memory.replied] }
  try {
    const [row] = await db
      .select({ value: siteConfig.value })
      .from(siteConfig)
      .where(eq(siteConfig.key, KEY))
      .limit(1)
    return normalize(row?.value)
  } catch (e) {
    console.error("[wechat-kf] 读取状态失败，退回内存:", e)
    return { cursor: memory.cursor, replied: [...memory.replied] }
  }
}

export async function saveKfState(state: KfState): Promise<void> {
  const next: KfState = {
    cursor: state.cursor,
    replied: state.replied.slice(-KEEP_REPLIED),
  }
  memory.cursor = next.cursor
  memory.replied = [...next.replied]

  if (!db) return
  try {
    await db
      .insert(siteConfig)
      .values({ key: KEY, value: next })
      .onDuplicateKeyUpdate({ set: { value: next, updatedAt: new Date() } })
  } catch (e) {
    // 写不进去不能影响回复本身：下次会重复拉取，靠 replied 去重兜住
    console.error("[wechat-kf] 保存状态失败:", e)
  }
}
