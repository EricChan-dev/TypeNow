import { db } from "@/lib/db"
import { userNotices, users } from "@/lib/db/schema"
import { and, desc, eq, gte, isNull, sql } from "drizzle-orm"
import { randomUUID } from "crypto"
import { sendNotificationSms } from "@/lib/aliyun-sms"
import { FREQUENCY, decideSend } from "@/lib/lifecycle-scenarios"

/**
 * 站内通知（收件箱）+ 钱相关事件的短信兜底。
 *
 * 为什么需要它：推广链路上所有"用户真正在意的事"（好友注册了、佣金到账、
 * 提现到账/失败、退款回扣）此前**没有任何出口** —— 用户只能自己回推广中心刷新。
 * 而微信模板消息的限制（认证服务号、逐类申请、只能服务通知、必须关注公众号）
 * 让这条路不划算，所以先做零依赖的站内通知。
 *
 * 三条硬约束（改这个文件之前先读）：
 *
 *   ① **绝不抛异常给别人**。调用点全是资金路径（佣金写入、提现结果、退款回扣），
 *      通知落库失败不能让钱的事跟着失败。所以 pushNotice 内部吞掉所有错误，
 *      只打日志。
 *   ② **短信只给钱相关的两条**（`sms: "money"`）：佣金入账、提现到账。
 *      其余全部只进站内收件箱。短信有成本，且通知类模板只允许 8:00–20:00 发送。
 *   ③ **短信要做冷却与周上限**：直接复用主动触达那套 `decideSend`
 *      （24h 冷却 / 每周 2 条），口径一致，不另造一套。
 */

export type NoticeKind =
  | "invite_registered"
  | "commission_earned"
  | "withdraw_paid"
  | "withdraw_failed"
  | "withdraw_review"
  | "withdraw_awaiting_confirm"
  | "withdraw_authorized"
  | "redeem_success"
  | "debt_created"
  | "debt_offset"
  | "refund_completed"
  | "feedback_resolved"

export interface PushNoticeInput {
  userId: string
  kind: NoticeKind
  title: string
  body: string
  /** 站内跳转地址，如 /home/partner */
  link?: string
  /**
   * 钱相关的短信内容（只有这两条会额外发短信）。
   * 传了才发；金额与类型是**结构化参数**，不去正文里猜。
   */
  smsMoney?: { type: string; amountFen: number }
}

/** 分 → 「¥12.34」，避免调用点各写一遍 */
export function yuan(fen: number): string {
  return `¥${(fen / 100).toFixed(2)}`
}

/** 钱相关短信的模板变量（阿里云「通知短信」模板：${type} / ${amount}） */
function moneySmsParams(type: string, amountFen: number): Record<string, string> {
  return { type, amount: (amountFen / 100).toFixed(2) }
}

/**
 * 短信是否该发（纯函数，便于单测）。
 *
 * 复用 `decideSend`：24h 冷却 + 每周 2 条（`FREQUENCY` 与主动触达同源）。
 * 到期类插队逻辑在这里用不上 —— 钱相关通知不是到期提醒，一律走非到期规则。
 */
export function shouldSendMoneySms(params: {
  lastSentAt: Date | null
  sentInWindow: number
  now: Date
}): { allowed: true } | { allowed: false; reason: "weekly_cap" | "cooldown" } {
  return decideSend({
    isExpiryKind: false,
    nonExpirySentInWindow: params.sentInWindow,
    lastSentAt: params.lastSentAt,
    now: params.now,
  })
}

/** 该用户最近一条「已发出」的钱相关短信时间 + 窗口内条数。 */
async function smsHistory(userId: string): Promise<{
  lastSentAt: Date | null
  sentInWindow: number
}> {
  if (!db) return { lastSentAt: null, sentInWindow: 0 }
  const since = new Date(Date.now() - FREQUENCY.windowDays * 24 * 60 * 60 * 1000)
  const [last] = await db
    .select({ createdAt: userNotices.createdAt })
    .from(userNotices)
    .where(and(eq(userNotices.userId, userId), eq(userNotices.smsStatus, "sent")))
    .orderBy(desc(userNotices.createdAt))
    .limit(1)
  const [{ n }] = await db
    .select({ n: sql<number>`count(*)` })
    .from(userNotices)
    .where(
      and(
        eq(userNotices.userId, userId),
        eq(userNotices.smsStatus, "sent"),
        gte(userNotices.createdAt, since),
      ),
    )
  return { lastSentAt: last?.createdAt ? new Date(last.createdAt) : null, sentInWindow: Number(n ?? 0) }
}

/**
 * 写一条站内通知；可选补一条钱相关短信。
 *
 * 返回本次落库的 notice id（失败返回 null），调用方不需要也不应该处理异常。
 */
export async function pushNotice(input: PushNoticeInput): Promise<string | null> {
  if (!db) return null
  try {
    const noticeId = randomUUID()
    await db.insert(userNotices).values({
      id: noticeId,
      userId: input.userId,
      kind: input.kind,
      title: input.title,
      body: input.body,
      link: input.link ?? null,
    })

    if (input.smsMoney) {
      await sendMoneySmsForNotice(noticeId, input).catch((e) =>
        console.error("[notices] 短信发送异常（不影响站内通知）:", e),
      )
    }
    return noticeId
  } catch (e) {
    // ① 绝不外抛：调用点在做钱的事
    console.error("[notices] 站内通知写入失败:", input.kind, input.userId, e)
    return null
  }
}

/** 补发钱相关短信，并把结果写回该条通知。 */
async function sendMoneySmsForNotice(noticeId: string, input: PushNoticeInput): Promise<void> {
  const database = db
  if (!database) return
  const templateCode = process.env.ALIYUN_SMS_MONEY_TEMPLATE_CODE ?? ""
  const [u] = await database
    .select({ phone: users.phone })
    .from(users)
    .where(eq(users.id, input.userId))
    .limit(1)

  const mark = async (status: "sent" | "skipped" | "failed", error?: string) => {
    await database
      .update(userNotices)
      .set({ smsStatus: status, smsError: error?.slice(0, 300) ?? null })
      .where(eq(userNotices.id, noticeId))
  }

  // 模板没申请下来 / 用户没绑手机号 → 预期内，记 skipped（不是失败，别制造日志噪声）
  if (!templateCode) return mark("skipped", "ALIYUN_SMS_MONEY_TEMPLATE_CODE 未配置")
  if (!u?.phone) return mark("skipped", "用户没有手机号")

  const { lastSentAt, sentInWindow } = await smsHistory(input.userId)
  const decision = shouldSendMoneySms({ lastSentAt, sentInWindow, now: new Date() })
  if (!decision.allowed) {
    return mark("skipped", decision.reason === "cooldown" ? "24h 冷却中" : "已达每周上限")
  }

  const params = moneySmsParams(input.smsMoney!.type, input.smsMoney!.amountFen)
  const outcome = await sendNotificationSms(u.phone, templateCode, params)
  if (outcome.ok) return mark("sent")
  return mark(
    outcome.reason === "not_configured" ? "skipped" : "failed",
    outcome.error,
  )
}

/** 收件箱列表（默认 20 条）+ 未读数。 */
export async function listNotices(userId: string, limit = 20) {
  if (!db) return { data: [], unread: 0 }
  const rows = await db
    .select()
    .from(userNotices)
    .where(eq(userNotices.userId, userId))
    .orderBy(desc(userNotices.createdAt))
    .limit(limit)
  const [{ n }] = await db
    .select({ n: sql<number>`count(*)` })
    .from(userNotices)
    .where(and(eq(userNotices.userId, userId), isNull(userNotices.readAt)))
  return {
    data: rows.map((r) => ({
      id: r.id,
      kind: r.kind,
      title: r.title,
      body: r.body,
      link: r.link,
      read: r.readAt != null,
      createdAt: r.createdAt,
    })),
    unread: Number(n ?? 0),
  }
}

/** 标记已读：传 id 只标一条，不传则全部。 */
export async function markNoticesRead(userId: string, id?: string): Promise<void> {
  if (!db) return
  await db
    .update(userNotices)
    .set({ readAt: new Date() })
    .where(
      id
        ? and(eq(userNotices.userId, userId), eq(userNotices.id, id), isNull(userNotices.readAt))
        : and(eq(userNotices.userId, userId), isNull(userNotices.readAt)),
    )
}
