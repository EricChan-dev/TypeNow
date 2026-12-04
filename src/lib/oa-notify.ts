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
import { siteUrl } from "@/lib/site"
import { db } from "@/lib/db"
import { users } from "@/lib/db/schema"
import { sendOACustomerMessage, sendOATemplateMessage } from "@/lib/wechat"
import { NEW_OA_TEMPLATE_IDS, resolveOASubjectForOrigin } from "@/lib/oa-template-subject"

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

/** phrase 类型上限 5 个汉字；超长整条会被微信拒发。 */
function phrase(s: string): string {
  return Array.from(s).slice(0, 5).join("")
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

/** 一条模板消息的完整载荷：模板 ID + 该模板真实存在的字段。 */
interface OAPayload {
  templateId: string
  data: Record<string, string>
}

/**
 * 发一条模板消息；任何失败只打日志，不抛给调用方。
 *
 * 两套主体各发各的载荷 —— **不是**换个模板 ID 就完事：同一事件在旧主体和新主体
 * 的字段键名完全不同（见 lib/oa-template-subject 的 `NEW_OA_TEMPLATE_FIELDS`）。
 * 因此调用方必须同时给 `legacy` 和 `next`；`next` 为 null 表示新主体没有这个
 * 事件的模板（如结算、反馈、提现待确认），新主体下直接跳过而不是错发。
 */
async function send(
  userId: string,
  tag: string,
  pathOrUrl: string,
  legacy: OAPayload | null,
  next: OAPayload | null,
  origin?: string | null,
): Promise<void> {
  const subject = resolveOASubjectForOrigin(origin)
  const payload = subject === "legacy" ? legacy : subject === "new" ? next : null
  if (!payload) {
    console.warn(`[oa-notify] ${tag} ${subject} not_configured`)
    return
  }
  const baseUrl = (origin?.trim() || siteUrl()).replace(/\/+$/, "")
  const url = pathOrUrl.startsWith("http://") || pathOrUrl.startsWith("https://")
    ? pathOrUrl
    : `${baseUrl}${pathOrUrl.startsWith("/") ? pathOrUrl : `/${pathOrUrl}`}`
  try {
    const openid = await getOAOpenid(userId)
    if (!openid) return
    const r = await sendOATemplateMessage(openid, payload.templateId, payload.data, url)
    if (!r.ok) console.warn(`[oa-notify] ${tag} transport_failure`)
  } catch {
    console.warn(`[oa-notify] ${tag} exception`)
  }
}

/**
 * 提现到账（管理员线下标记到账 / 微信转账 completed 都会走）。
 *
 * `provider` 只影响新主体模板的「到账账户」那一格：新模板要求写明钱落到哪儿，
 * 旧模板没有这个字段。默认 wechat 与历史行为一致（推广提现一直走微信）。
 */
export async function notifyWithdrawPaid(
  userId: string,
  amountFen: number,
  billNo: string,
  at: Date = new Date(),
  provider: "wechat" | "alipay" = "wechat",
  origin?: string | null,
): Promise<void> {
  await send(
    userId,
    "提现成功通知",
    "/home/partner",
    {
      templateId: OA_TEMPLATE.withdrawPaid,
      data: {
        amount1: templateAmount(amountFen),
        time7: templateTime(at),
        character_string5: cs(billNo || "—"),
        thing8: thing("推广佣金提现"),
      },
    },
    {
      templateId: NEW_OA_TEMPLATE_IDS.withdrawPaid,
      data: {
        amount1: templateAmount(amountFen),
        thing2: thing(provider === "alipay" ? "支付宝账户" : "微信零钱"),
        time3: templateTime(at),
      },
    },
    origin,
  )
}

/** 提现被驳回 / 处置失败（余额已退回）。内部转账失败不发给用户。 */
export async function notifyWithdrawFailed(
  userId: string,
  amountFen: number,
  billNo: string,
  at: Date = new Date(),
  origin?: string | null,
): Promise<void> {
  await send(
    userId,
    "提现失败提醒",
    "/home/partner",
    {
      templateId: OA_TEMPLATE.withdrawFailed,
      data: {
        time2: templateTime(at),
        amount4: templateAmount(amountFen),
        character_string5: cs(billNo || "—"),
        time6: templateTime(at),
      },
    },
    {
      templateId: NEW_OA_TEMPLATE_IDS.withdrawFailed,
      data: {
        time2: templateTime(at),
        amount4: templateAmount(amountFen),
        character_string5: cs(billNo || "—"),
      },
    },
    origin,
  )
}

/** 提现申请提交成功（新主体专用模板；旧主体无对应模板，静默跳过）。 */
export async function notifyWithdrawSubmitted(
  userId: string,
  amountFen: number,
  accountLabel: string,
  at: Date = new Date(),
  origin?: string | null,
): Promise<void> {
  await send(
    userId,
    "提现申请提交成功",
    "/home/partner",
    null,
    {
      templateId: NEW_OA_TEMPLATE_IDS.withdrawSubmitted,
      data: {
        amount1: templateAmount(amountFen),
        time2: templateTime(at),
        character_string3: cs(accountLabel || "wechat"),
      },
    },
    origin,
  )
}

/** 订单退款完成（新主体专用模板；旧主体无对应模板，静默跳过）。 */
export async function notifyRefundCompleted(
  userId: string,
  input: { reason: string; amountFen: number; orderNo: string; at?: Date },
  origin?: string | null,
): Promise<void> {
  await send(
    userId,
    "退款通知",
    "/home/membership",
    null,
    {
      templateId: NEW_OA_TEMPLATE_IDS.refund,
      data: {
        thing2: thing(input.reason || "订单退款"),
        time4: templateTime(input.at ?? new Date()),
        amount7: templateAmount(input.amountFen),
        character_string8: cs(input.orderNo || "—"),
      },
    },
    origin,
  )
}

/** 会员支付成功。仅在订单 pending→paid 的那一次调用，避免回调重试重复发。 */
export async function notifyPaymentSuccess(
  userId: string,
  input: {
    orderNo: string
    product: string
    amountFen: number
    paidAt?: Date
    /**
     * 实际支付渠道。**不要**因为「会员大多用微信」就默认成微信 —— 支付宝回调和
     * 对账补单也会走到这里，写错渠道比不写更糟。未知时模板显示「在线支付」。
     */
    method?: "wechat" | "alipay"
  },
  origin?: string | null,
): Promise<void> {
  const subject = resolveOASubjectForOrigin(origin)
  // 旧模板有「付款人」一格、新模板没有 —— 新主体下别为了一格没人用的字段查库。
  let payer = "微信用户"
  if (subject === "legacy") {
    try {
      if (db) {
        const [u] = await db.select({ name: users.name }).from(users).where(eq(users.id, userId)).limit(1)
        if (u?.name) payer = u.name
      }
    } catch {
      /* 名字取不到不影响支付通知 */
    }
  }
  const paidAt = input.paidAt ?? new Date()
  const methodLabel =
    input.method === "wechat" ? "微信支付" : input.method === "alipay" ? "支付宝" : "在线支付"
  await send(
    userId,
    "支付成功通知",
    "/home/membership",
    {
      templateId: OA_TEMPLATE.paymentSuccess,
      data: {
        character_string2: cs(input.orderNo),
        thing3: thing(input.product),
        time6: templateTime(paidAt),
        amount9: templateAmount(input.amountFen),
        thing13: thing(payer),
      },
    },
    {
      templateId: NEW_OA_TEMPLATE_IDS.paymentSuccess,
      data: {
        character_string2: cs(input.orderNo),
        thing3: thing(input.product),
        amount4: templateAmount(input.amountFen),
        phrase5: phrase(methodLabel),
        time6: templateTime(paidAt),
      },
    },
    origin,
  )
}

/**
 * 推广佣金结算（首单/续费）。
 *
 * 新主体没有结算模板 —— 传 `null` 让新主体下明确跳过，而不是错发别的模板。
 * 站点内通知（`lib/notices`）照常，用户不会因此漏掉消息。
 */
export async function notifyCommissionSettled(
  userId: string,
  input: { amountFen: number; typeLabel: string; product: string; at?: Date },
  origin?: string | null,
): Promise<void> {
  await send(
    userId,
    "结算成功通知",
    "/home/partner",
    {
      templateId: OA_TEMPLATE.settlementSuccess,
      data: {
        time2: templateTime(input.at ?? new Date()),
        amount3: templateAmount(input.amountFen),
        thing6: thing(input.typeLabel),
        thing17: thing(input.product),
      },
    },
    null,
    origin,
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

/** 反馈已受理（提交成功即发）。新主体无对应模板，明确跳过。 */
export async function notifyFeedbackAccepted(
  userId: string,
  product: string,
  at: Date = new Date(),
): Promise<void> {
  await send(
    userId,
    "反馈已受理",
    `${siteUrl()}/home`,
    { templateId: OA_TEMPLATE.feedbackAccepted, data: buildFeedbackAcceptedData(product, at) },
    null,
  )
}

/** 反馈处理完成（管理员把状态改成 resolved 时发一次）。新主体无对应模板，明确跳过。 */
export async function notifyFeedbackResolved(
  userId: string,
  product: string,
  at: Date = new Date(),
  origin?: string | null,
): Promise<void> {
  await send(
    userId,
    "反馈处理结果",
    "/home",
    { templateId: OA_TEMPLATE.feedbackResolved, data: buildFeedbackResolvedData(product, at) },
    null,
    origin,
  )
}

/**
 * 管理员新反馈提醒：优先走公众号模板消息（不受 48h 客服互动窗口限制），
 * 若当前主体未配置管理员模板或发送失败，则降级走客服消息兜底。
 */
export async function notifyAdminFeedback(
  adminOpenid: string,
  input: { categoryLabel: string; userName: string; content: string; at?: Date },
  origin?: string | null,
): Promise<void> {
  const baseUrl = (origin?.trim() || siteUrl()).replace(/\/+$/, "")
  const adminUrl = `${baseUrl}/admin/feedback`
  const subject = resolveOASubjectForOrigin(origin)
  const at = input.at ?? new Date()
  const customTemplateId = process.env.WECHAT_OA_TEMPLATE_ADMIN_FEEDBACK?.trim()
  const templateId =
    customTemplateId || (subject === "legacy" ? OA_TEMPLATE.feedbackAccepted : "")

  if (templateId) {
    try {
      const summary = `${input.userName}:${input.content}`.replace(/\s+/g, " ")
      const r = await sendOATemplateMessage(
        adminOpenid,
        templateId,
        buildFeedbackAcceptedData(summary, at),
        adminUrl,
      )
      if (r.ok) return
      console.warn("[oa-notify] 管理员反馈模板发送失败，尝试降级客服消息:", r.error)
    } catch {
      console.warn("[oa-notify] 管理员反馈模板异常，尝试降级客服消息")
    }
  }

  try {
    const msgContent = `${input.categoryLabel}\n用户: ${input.userName}\n\n${input.content}`
    await sendOACustomerMessage(adminOpenid, msgContent)
  } catch (e) {
    console.error("[oa-notify] 管理员反馈客服降级失败:", e)
  }
}
