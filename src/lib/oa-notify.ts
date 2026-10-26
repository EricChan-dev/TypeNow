/**
 * 公众号模板消息：**交易/服务类事件**的统一出口。
 *
 * 和 lib/notify.ts（生命周期主动触达）分开：
 *   · 这里只发「用户自己刚触发/刚发生」的事（支付成功、提现到账、佣金结算、反馈受理）；
 *   · 模板 ID 与字段名按公众号后台实际模板写死，允许 env 覆盖；
 *   · 所有函数**吞异常只记日志** —— 通知失败不能影响支付/出款/佣金这些钱路径。
 *
 * 字段名不是猜的：2026-10-24 用公众号 `get_all_private_template` 拉过真实模板，
 * 每个字段的类型（amount/time/thing/character_string）都决定了值的格式与长度上限。
 * 改模板前先核对，否则会以 40037 / 参数错误静默失败。
 */
import { eq } from "drizzle-orm"
import { db } from "@/lib/db"
import { users } from "@/lib/db/schema"
import { sendOATemplateMessage } from "@/lib/wechat"

const OA_TEMPLATE = {
  /** 提现审核通知（单号 / 提现金额）—— 转账进入 WAIT_USER_CONFIRM 时用 */
  withdrawConfirm:
    process.env.WECHAT_OA_TEMPLATE_WITHDRAW_CONFIRM ||
    "YZ0KYLLZFIUU1AEGGZNw3cO5go-4qJjKuFbtRoADeZw",
  /** 提现成功通知（amount1 / time7 / character_string5 / thing8） */
  withdrawPaid:
    process.env.WECHAT_OA_TEMPLATE_WITHDRAW_PAID ||
    "j6sGztv7HT5lTTA_1aHwe2O9tVXwKNviSbROvS_FfEg",
  /** 提现失败提醒（time2 / amount4 / character_string5 / time6） */
  withdrawFailed:
    process.env.WECHAT_OA_TEMPLATE_WITHDRAW_FAILED ||
    "kELxETi_2zhR5PGinL9VxI0Wd5LL4YG_KkC_XbUFSeY",
  /** 支付成功通知（订单号 / 商品 / 支付时间 / 实付 / 付款人） */
  paymentSuccess:
    process.env.WECHAT_OA_TEMPLATE_PAYMENT_SUCCESS ||
    "QLl26QIW6gja1M2EVpLKZ5tuebSE1DkERT4JUAkpbiY",
  /** 结算成功通知（结算时间 / 金额 / 类型 / 产品） */
  settlementSuccess:
    process.env.WECHAT_OA_TEMPLATE_SETTLEMENT_SUCCESS ||
    "ji9W7q_SlclC2Fd0StHfUNhPkMX-sec6_0J5q44kG04",
  /** 用户问题反馈已受理（商品 / 反馈时间 / 受理结果） */
  feedbackAccepted:
    process.env.WECHAT_OA_TEMPLATE_FEEDBACK_ACCEPTED ||
    "x8Koj1_R7DePrqYdmilWuFZvRrA1sKDmQHN5YE8X-UM",
  /** 客户问题反馈处理结果（反馈时间 / 产品 / 处理结果） */
  feedbackResolved:
    process.env.WECHAT_OA_TEMPLATE_FEEDBACK_RESOLVED ||
    "JxDRdu9AIdzqYGQSQIw4ZUdb7V8gMyw3Rqm57qXL6Iw",
} as const

export const OA_TEMPLATE_IDS = OA_TEMPLATE

/** 上海时区的 `YYYY-MM-DD HH:mm:ss`；模板 time 字段只认这种可读格式。 */
export function templateTime(d: Date = new Date()): string {
  const t = new Date(d.getTime() + 8 * 60 * 60 * 1000)
  return t.toISOString().slice(0, 19).replace("T", " ")
}

/** 分 → `12.34元`；amount 类型字段要带单位。 */
export function templateAmount(fen: number): string {
  return `${(fen / 100).toFixed(2)}元`
}

/** thing 类型上限 20 字；按字符切，不按字节。 */
function thing(s: string): string {
  return Array.from(s).slice(0, 20).join("")
}

/** character_string 上限 32 字符。 */
function cs(s: string): string {
  return s.slice(0, 32)
}

function siteUrl(): string {
  const raw = process.env.SITE_URL ?? process.env.NEXT_PUBLIC_SITE_URL ?? "https://typenow.cn"
  return raw.replace(/\/$/, "")
}

/**
 * 取能收公众号模板消息的 openid。
 * 登录可能来自另一个 appid，跨 appid 发必然 40003/43004 —— 所以必须比对
 * users.wechat_openid_appid 与 WECHAT_OA_APP_ID。
 */
export async function getOAOpenid(userId: string): Promise<string | null> {
  if (!db) return null
  const oaAppId = process.env.WECHAT_OA_APP_ID
  if (!oaAppId) return null
  const [u] = await db
    .select({ openid: users.wechatOpenid, appId: users.wechatOpenidAppId })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1)
  if (!u?.openid || u.appId !== oaAppId) return null
  return u.openid
}

/** 发一条模板消息；任何失败只打日志，不抛给调用方。 */
async function send(userId: string, templateId: string, data: Record<string, string>, url: string, tag: string) {
  try {
    const openid = await getOAOpenid(userId)
    if (!openid) return
    const r = await sendOATemplateMessage(openid, templateId, data, url)
    if (!r.ok) console.warn(`[oa-notify] ${tag} 发送失败:`, r.reason, r.error)
  } catch (e) {
    console.error(`[oa-notify] ${tag} 异常:`, e)
  }
}

/** 提现到账（管理员线下标记到账 / 微信转账 completed 都会走）。 */
export async function notifyWithdrawPaid(
  userId: string,
  amountFen: number,
  billNo: string,
  at: Date = new Date(),
): Promise<void> {
  await send(
    userId,
    OA_TEMPLATE.withdrawPaid,
    {
      amount1: templateAmount(amountFen),
      time7: templateTime(at),
      character_string5: cs(billNo || "—"),
      thing8: thing("推广佣金提现"),
    },
    `${siteUrl()}/home/partner`,
    "提现成功通知",
  )
}

/** 提现被驳回 / 处置失败（余额已退回）。内部转账失败不发给用户。 */
export async function notifyWithdrawFailed(
  userId: string,
  amountFen: number,
  billNo: string,
  at: Date = new Date(),
): Promise<void> {
  await send(
    userId,
    OA_TEMPLATE.withdrawFailed,
    {
      time2: templateTime(at),
      amount4: templateAmount(amountFen),
      character_string5: cs(billNo || "—"),
      time6: templateTime(at),
    },
    `${siteUrl()}/home/partner`,
    "提现失败提醒",
  )
}

/** 会员支付成功。仅在订单 pending→paid 的那一次调用，避免回调重试重复发。 */
export async function notifyPaymentSuccess(
  userId: string,
  input: { orderNo: string; product: string; amountFen: number; paidAt?: Date },
): Promise<void> {
  let payer = "微信用户"
  try {
    if (db) {
      const [u] = await db.select({ name: users.name }).from(users).where(eq(users.id, userId)).limit(1)
      if (u?.name) payer = u.name
    }
  } catch {
    /* 名字取不到不影响支付通知 */
  }
  await send(
    userId,
    OA_TEMPLATE.paymentSuccess,
    {
      character_string2: cs(input.orderNo),
      thing3: thing(input.product),
      time6: templateTime(input.paidAt ?? new Date()),
      amount9: templateAmount(input.amountFen),
      thing13: thing(payer),
    },
    `${siteUrl()}/home/membership`,
    "支付成功通知",
  )
}

/** 推广佣金结算（首单/续费）。 */
export async function notifyCommissionSettled(
  userId: string,
  input: { amountFen: number; typeLabel: string; product: string; at?: Date },
): Promise<void> {
  await send(
    userId,
    OA_TEMPLATE.settlementSuccess,
    {
      time2: templateTime(input.at ?? new Date()),
      amount3: templateAmount(input.amountFen),
      thing6: thing(input.typeLabel),
      thing17: thing(input.product),
    },
    `${siteUrl()}/home/partner`,
    "结算成功通知",
  )
}

/**
 * 反馈「已受理」的模板变量。
 *
 * ⚠️ **不要传 `const5` / `const1`**：这两个字段在公众号模板里是**常量类型**
 * （正文写死为「受理结果:{{const5.DATA}}」「处理结果:{{const1.DATA}}」，取值在
 * 申请模板时就定好了）。发送时再带 `const5: { value: "已受理" }`，微信会判
 * `data.const5.value invalid` 并整条拒发 —— 2026-10-26 线上 47003 事故就是它。
 * 常量交给模板自己渲染，这里只传需要逐条变化的变量字段。
 */
export function buildFeedbackAcceptedData(
  product: string,
  at: Date = new Date(),
): Record<string, string> {
  return {
    thing4: thing(product),
    time8: templateTime(at),
  }
}

/** 反馈「处理结果」的模板变量。同样不含 const 字段，原因见上。 */
export function buildFeedbackResolvedData(
  product: string,
  at: Date = new Date(),
): Record<string, string> {
  return {
    time6: templateTime(at),
    thing9: thing(product),
  }
}

/** 反馈已受理（提交成功即发）。 */
export async function notifyFeedbackAccepted(
  userId: string,
  product: string,
  at: Date = new Date(),
): Promise<void> {
  await send(
    userId,
    OA_TEMPLATE.feedbackAccepted,
    buildFeedbackAcceptedData(product, at),
    `${siteUrl()}/home`,
    "反馈已受理",
  )
}

/** 反馈处理完成（管理员把状态改成 resolved 时发一次）。 */
export async function notifyFeedbackResolved(
  userId: string,
  product: string,
  at: Date = new Date(),
): Promise<void> {
  await send(
    userId,
    OA_TEMPLATE.feedbackResolved,
    buildFeedbackResolvedData(product, at),
    `${siteUrl()}/home`,
    "反馈处理结果",
  )
}
