/**
 * 把「有新消息」的通知变成一次实际的拉取 + 回复。
 *
 * 三步：从上次的 cursor 拉 → 逐条回答 → 存回新的 cursor。
 * 只有 origin=0（微信客户发的）且是文本的消息才回：系统事件没有正文、
 * 同事手动回过的（origin=2）不应该再由机器人插一句。
 */

import { KF_ORIGIN_CUSTOMER, sendKfText, syncKfMessages, transferToHuman, type KfMessage } from "@/lib/wechat-kf"
import { buildKfReply } from "@/lib/kf-reply"
import { loadKfState, saveKfState } from "@/lib/kf-state"

/** 单次回调最多拉 5 页（500 条）。正常只有 1 条，这是防御消息积压。 */
const MAX_PAGES = 5

let running = false

function isAnswerable(m: KfMessage): boolean {
  return (
    m.origin === KF_ORIGIN_CUSTOMER &&
    m.msgtype === "text" &&
    typeof m.text?.content === "string" &&
    m.text.content.trim().length > 0
  )
}

export interface KfRunResult {
  replied: number
  skipped: number
  failed: number
  /** 因为上一次还没跑完而直接跳过（微信会重推，不需要并行处理） */
  busy: boolean
}

/**
 * 拉取并回复所有待处理消息。
 *
 * 用模块级 `running` 而不是锁：pm2 单实例、回调同一时刻最多来一两个，
 * 真并发了也只是跳过这一次 —— 微信会在几秒后重推，那时上一个已经跑完。
 */
export async function processKfEvents(): Promise<KfRunResult> {
  if (running) return { replied: 0, skipped: 0, failed: 0, busy: true }
  running = true
  try {
    const state = await loadKfState()
    let cursor = state.cursor
    const repliedIds = new Set(state.replied)
    let replied = 0
    let skipped = 0
    let failed = 0

    for (let page = 0; page < MAX_PAGES; page++) {
      const batch = await syncKfMessages(cursor)
      for (const msg of batch.messages) {
        if (!isAnswerable(msg) || repliedIds.has(msg.msgid)) {
          skipped++
          continue
        }
        try {
          const answer = await buildKfReply({
            message: msg.text!.content,
            externalUserId: msg.external_userid,
          })

          let content = answer.text
          if (answer.escalate) {
            const transferred = await transferToHuman({
              openKfId: msg.open_kfid,
              externalUserId: msg.external_userid,
            })
            if (transferred) content = "已经帮你转接人工了，同事马上接手。"
          }

          await sendKfText({ openKfId: msg.open_kfid, toUser: msg.external_userid, content })
          repliedIds.add(msg.msgid)
          replied++
        } catch (e) {
          // 单条失败不拖垮整批：不加入 replied，下次重推时会再试一次
          console.error("[wechat-kf] 回复失败:", e)
          failed++
        }
      }

      cursor = batch.nextCursor
      if (!batch.hasMore) break
    }

    await saveKfState({ cursor, replied: [...repliedIds] })
    return { replied, skipped, failed, busy: false }
  } finally {
    running = false
  }
}
