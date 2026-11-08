import Dysmsapi20170525, {
  SendSmsRequest,
  QuerySendDetailsRequest,
} from "@alicloud/dysmsapi20170525"
import { $OpenApiUtil } from "@alicloud/openapi-core"
import {
  normalizeDeliveryRows,
  type SmsDeliveryQueryResult,
} from "./sms-delivery"

/**
 * 短信凭据：优先用新主体专用的 `ALIYUN_SMS_ACCESS_KEY_*`，没配才回落旧的
 * `ALIYUN_*`。之所以拆成两组，是因为同一对 `ALIYUN_*` 还被 OSS 上传脚本
 * （scripts/upload-covers-oss.ts 等）和服务器上的 SWAS 防火墙脚本共用 ——
 * 2026-11 主体迁移时若直接换掉全局 key，会连带打断封面/音素资源上传。
 */
export function getSmsCredentials(): { id: string; secret: string } | null {
  const id = (process.env.ALIYUN_SMS_ACCESS_KEY_ID || process.env.ALIYUN_ACCESS_KEY_ID || "").trim()
  const secret = (process.env.ALIYUN_SMS_ACCESS_KEY_SECRET || process.env.ALIYUN_ACCESS_KEY_SECRET || "").trim()
  return id && secret ? { id, secret } : null
}

/**
 * 通知类短信的凭据。通知模板（会员到期提醒等）目前还挂在旧主体上，审核通过前
 * 用 `ALIYUN_SMS_NOTIFY_ACCESS_KEY_*` 继续走旧账号；没单独配就与验证码共用。
 */
function getNotifyCredentials(): { id: string; secret: string } | null {
  const id = (process.env.ALIYUN_SMS_NOTIFY_ACCESS_KEY_ID || "").trim()
  const secret = (process.env.ALIYUN_SMS_NOTIFY_ACCESS_KEY_SECRET || "").trim()
  return id && secret ? { id, secret } : getSmsCredentials()
}

function makeClient(creds: { id: string; secret: string }): Dysmsapi20170525 {
  const config = new $OpenApiUtil.Config({
    accessKeyId: creds.id,
    accessKeySecret: creds.secret,
  })
  config.endpoint = "dysmsapi.aliyuncs.com"
  return new Dysmsapi20170525(config)
}

let smsClient: Dysmsapi20170525 | null = null
let notifyClient: Dysmsapi20170525 | null = null

function getClient(): Dysmsapi20170525 {
  if (smsClient) return smsClient
  const creds = getSmsCredentials()
  if (!creds) throw new Error("短信服务未配置（ALIYUN_SMS_ACCESS_KEY_* 或 ALIYUN_ACCESS_KEY_*）")
  smsClient = makeClient(creds)
  return smsClient
}

function getNotifyClient(): Dysmsapi20170525 {
  if (notifyClient) return notifyClient
  const creds = getNotifyCredentials()
  if (!creds) throw new Error("短信服务未配置（ALIYUN_SMS_ACCESS_KEY_* 或 ALIYUN_ACCESS_KEY_*）")
  notifyClient = makeClient(creds)
  return notifyClient
}

export async function sendVerificationCode(
  phone: string,
  code: string
): Promise<{ success: boolean; error?: string; bizId?: string }> {
  const smsClient = getClient()

  const request = new SendSmsRequest({
    phoneNumbers: `+86${phone}`,
    signName: process.env.ALIYUN_SMS_SIGN_NAME!,
    templateCode: process.env.ALIYUN_SMS_TEMPLATE_CODE!,
    templateParam: JSON.stringify({ code }),
  })

  const response = await smsClient.sendSms(request)

  if (response.body?.code !== "OK") {
    return {
      success: false,
      error: response.body?.message || "短信发送失败",
    }
  }

  // bizId 是「这条短信」在阿里云那边的唯一标识，回执查询要靠它把发送记录
  // 与投递结果对上。此前没透出，线上查一次投递状态只能临时写脚本去翻。
  return { success: true, bizId: response.body?.bizId ?? undefined }
}

// ─── 通知类短信（主动触达用）─────────────────────────────────────────────────

export type SmsSendOutcome =
  | { ok: true }
  | { ok: false; reason: "not_configured" | "failed"; error: string }

/**
 * 发送通知类短信（会员到期提醒等）。
 *
 * ── 与验证码短信的三处差别 ──────────────────────────────────────────────────
 *
 * ① **签名与模板不同**：验证码走 `ALIYUN_SMS_TEMPLATE_CODE`，通知类必须用**另一个
 *    已审核通过**的模板（`ALIYUN_SMS_NOTIFY_TEMPLATE_CODE`）。阿里云不允许混用，
 *    而且通知类模板需要单独申请、单独审核（§11.6 第 3 条，1–2 天）。
 *
 * ② **不写退订提示**（这条曾写反过，改过来说清楚）：
 *    ① 阿里云《通知短信模板规范》明确要求通知类模板**不得夹带**「拒收请回复R」这类
 *       退订内容，写了会被驳回 —— 退订字样是**营销类**模板的规矩；
 *    ② 更根本的是，我们**没有短信入站回复的处理能力**（阿里云不提供回复回调），
 *       承诺「回T退订」而用户回了 T 却石沉大海，比不写更糟。
 *    退订入口只有两个**已实现**的：设置页开关、公众号内发送「退订」。
 *    （模板参数是固定的，代码也塞不进额外文字，所以这件事只能在申请模板时决定。）
 *
 * ③ **时段限制**：通知类短信通常只允许 8:00–20:00 发送（由服务商限制）。
 *    这也是扫描任务定在 10:00 与 19:00 的原因之一（§11.5 ②）。
 *
 * 未配置模板时返回 `not_configured` 而不是 `failed`：模板还没批下来是**预期内**
 * 状态，不该每天被当成失败重试，否则日志噪声会淹没真正的故障。
 */
export async function sendNotificationSms(
  phone: string,
  templateCode: string,
  params: Record<string, string>
): Promise<SmsSendOutcome> {
  if (!templateCode) {
    return { ok: false, reason: "not_configured", error: "通知短信模板未配置" }
  }
  if (!phone) {
    // 没绑手机号的用户走不了短信渠道。这是预期内情况（微信注册可以不绑手机），
    // 调用方应当降级到模板消息，而不是记一次失败。
    return { ok: false, reason: "not_configured", error: "用户没有手机号" }
  }

  try {
    const smsClient = getNotifyClient()

    const request = new SendSmsRequest({
      phoneNumbers: `+86${phone}`,
      // 通知类短信有独立签名时用独立的，没配就回落到验证码那套签名
      signName: process.env.ALIYUN_SMS_NOTIFY_SIGN_NAME || process.env.ALIYUN_SMS_SIGN_NAME!,
      templateCode,
      templateParam: JSON.stringify(params),
    })

    const response = await smsClient.sendSms(request)

    if (response.body?.code !== "OK") {
      return {
        ok: false,
        reason: "failed",
        error: `${response.body?.code}: ${response.body?.message || "短信发送失败"}`,
      }
    }

    return { ok: true }
  } catch (err) {
    return {
      ok: false,
      reason: "failed",
      error: err instanceof Error ? err.message : String(err),
    }
  }
}


// ─── 模板自查（启用前验证用）─────────────────────────────────────────────

export type SmsTemplateInfo =
  | {
      ok: true
      templateCode: string
      name: string
      content: string
      type: string
      status: string
      /** 模板正文里声明的变量名，如 ["tier","date","count"] */
      variables: string[]
    }
  | { ok: false; error: string }

/**
 * 读回一个已申请短信模板的正文与变量名。
 *
 * 为什么需要它：**模板里的变量名必须与代码传的参数名完全一致**，
 * 差一个字母就会在"用户该收到提醒的那一刻"发送失败，而那时已经错过了挽回窗口。
 * 模板审核要等 1~2 天，所以启用前先自查一遍，比事后从失败率里发现划算得多。
 */
export async function getSmsTemplateInfo(templateCode: string): Promise<SmsTemplateInfo> {
  if (!templateCode) return { ok: false, error: "模板 CODE 为空" }
  try {
    const { GetSmsTemplateRequest } = await import("@alicloud/dysmsapi20170525")
    const res = await getClient().getSmsTemplate(new GetSmsTemplateRequest({ templateCode }))
    const body = res.body
    if (!body || body.code !== "OK") {
      return { ok: false, error: `${body?.code}: ${body?.message || "查询失败"}` }
    }
    const content = body.templateContent ?? ""
    // 阿里云模板正文里的变量写作 ${name}
    const variables = [...content.matchAll(/\$\{([A-Za-z0-9_]+)\}/g)].map((m) => m[1])
    return {
      ok: true,
      templateCode: body.templateCode ?? templateCode,
      name: body.templateName ?? "",
      content,
      type: body.templateType ?? "",
      status: String(body.templateStatus ?? ""),
      variables: [...new Set(variables)],
    }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
}

// ─── 投递回执查询（排查「短信发了但用户收不到」）──────────────────────────

// 类型与形状归一都在 lib/sms-delivery（纯函数、有单测），这里只负责发请求
export type { SmsDeliveryDetail, SmsDeliveryQueryResult } from "./sms-delivery"

/**
 * 查某号码某天的短信投递回执（阿里云 QuerySendDetails）。
 *
 * 为什么要有这个函数：2026-10-27 线上有个用户 8 分钟发了 4 条验证码全部收不到，
 * 判断「到底是我们没发、阿里云没发、还是运营商没送」时，只能临时写个脚本上服务器跑。
 * 回执是唯一能区分这三种情况的东西：接口成功 + 回执 sendStatus=1 且无 receiveDate
 * = 我们和阿里云都受理了，卡在运营商侧（拦截/停机/欠费）。
 *
 * 三个容易踩的坑（都在线上踩过）：
 *   ① `sendDate` 必须是 **yyyyMMdd**，传 yyyy-MM-dd 会返回 totalCount=0，
 *      看起来像「这天没发过短信」，实际只是查询条件格式错；
 *   ② `phoneNumber` 用 **11 位**，不要带 `+86`（带前缀查不到）；
 *   ③ 只有一条结果时，SDK 的 `smsSendDetailDTO` 是**单个对象**而不是数组，
 *      直接 iterate 会抛 `object is not iterable`（归一在 normalizeDeliveryRows）。
 */
export async function querySendDetails(
  phone: string,
  sendDate: string,
  pageSize = 20
): Promise<SmsDeliveryQueryResult> {
  if (!/^\d{8}$/.test(sendDate)) {
    return { ok: false, error: "日期格式应为 yyyyMMdd" }
  }
  try {
    const res = await getClient().querySendDetails(
      new QuerySendDetailsRequest({
        phoneNumber: phone,
        sendDate,
        pageSize: Math.min(Math.max(pageSize, 1), 50),
        currentPage: 1,
      })
    )
    const body = res.body
    if (!body || body.code !== "OK") {
      return { ok: false, error: `${body?.code}: ${body?.message || "查询失败"}` }
    }

    const items = normalizeDeliveryRows(body.smsSendDetailDTOs?.smsSendDetailDTO, phone)
    return { ok: true, total: Number(body.totalCount ?? items.length), items }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
}
