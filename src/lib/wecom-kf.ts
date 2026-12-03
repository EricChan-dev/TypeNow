import { db } from "@/lib/db"
import { wecomKfMessages, wecomKfState } from "@/lib/db/schema"
import { and, eq, inArray } from "drizzle-orm"

/**
 * 企业微信「微信客服」接口封装。
 *
 * 数据流（理解这个才看得懂回调路由为什么那么写）：
 *
 *   微信客户端 → 企业微信 → 我们的回调（只有 Token + OpenKfId + 事件类型）
 *                              ↓ 拿 cursor 调 sync_msg
 *                          真正的消息内容（可能一次返回多批，会重复）
 *                              ↓ 落库（msgid 幂等）
 *                          自动应答 / 后台工作台
 *
 * 回调本身**不含消息内容**，这是微信客服与公众号事件最大的区别：公众号事件
 * 直接把 FromUserName/Content 塞进报文，微信客服只给一个通知，消息要自己拉。
 * 所以回调必须快返回 + 异步拉取，拉取失败也不能让企业微信重试风暴打垮我们。
 *
 * 环境变量（都在企业微信后台「微信客服」→「API 接收消息」里）：
 *   WECOM_CORP_ID              企业 ID（ww 开头）
 *   WECOM_KF_SECRET            微信客服 Secret（必须是「微信客服」的 secret，
 *                              不是通讯录/应用 secret —— 用错会拿不到 kf 权限）
 *   WECOM_KF_TOKEN             回调 Token
 *   WECOM_KF_ENCODING_AES_KEY  回调 EncodingAESKey（43 位）
 *   WECOM_KF_OPEN_KFID         默认客服账号 id（wk 开头），多账号时可留空由回调带
 */

const API_BASE = "https://qyapi.weixin.qq.com/cgi-bin"

/** access_token 官方有效期 7200s；提前 5 分钟过期，避免边界上用到失效 token。 */
const TOKEN_TTL_MS = (7200 - 300) * 1000

export interface WecomKfConfig {
  corpId: string
  secret: string
  token: string
  encodingAESKey: string
  openKfid: string
}

/**
 * 读取配置。任何一项缺失就返回 null（路由据此回 503 而不是抛错）——
 * 未配置不等于服务故障，这个区分在运维时很重要：503 disabled 不会触发告警，
 * 而抛 500 会。
 */
export function getWecomKfConfig(): WecomKfConfig | null {
  const corpId = process.env.WECOM_CORP_ID?.trim()
  const secret = process.env.WECOM_KF_SECRET?.trim()
  const token = process.env.WECOM_KF_TOKEN?.trim()
  const encodingAESKey = process.env.WECOM_KF_ENCODING_AES_KEY?.trim()
  if (!corpId || !secret || !token || !encodingAESKey) return null
  return {
    corpId,
    secret,
    token,
    encodingAESKey,
    openKfid: process.env.WECOM_KF_OPEN_KFID?.trim() ?? "",
  }
}

export function isWecomKfConfigured(): boolean {
  return getWecomKfConfig() !== null
}

/** 内存 token 缓存。pm2 单实例部署，够用；多实例时应换成 DB/Redis 共享。 */
let tokenCache: { token: string; expiresAt: number } | null = null

export class WecomKfError extends Error {
  constructor(
    message: string,
    readonly errcode: number,
  ) {
    super(message)
    this.name = "WecomKfError"
  }
}

/**
 * 取非空的 db 句柄。
 *
 * `db` 在未配置 DATABASE_URL 时为 null（见 src/lib/db/index.ts）。微信客服
 * 离开数据库什么都做不了 —— 拉取没有游标、落库没有表 —— 所以这里统一切成
 * 业务错误，由路由兜成 503「未配置」，而不是让 TypeError 冒到日志里。
 */
function dbi() {
  if (!db) throw new WecomKfError("数据库未配置，微信客服不可用", 503)
  return db
}

async function wecomPost<T>(url: string, body: Record<string, unknown>): Promise<T> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
  if (!res.ok) {
    throw new WecomKfError(`企业微信接口 HTTP ${res.status}（${url}）`, res.status)
  }
  const data = (await res.json()) as T & { errcode?: number; errmsg?: string }
  // 企业微信的惯例：HTTP 200 也可能是错误，必须看 errcode
  if (typeof data.errcode === "number" && data.errcode !== 0) {
    throw new WecomKfError(`企业微信接口错误 ${data.errcode}: ${data.errmsg ?? ""}（${url}）`, data.errcode)
  }
  return data
}

/**
 * 带 access_token 的 POST。
 *
 * 关键坑：微信客服（kf/*）的所有接口都要把 access_token 放在 **query** 上，
 * 放 body 里一律报 40001 invalid credential。这个区别很容易踩，
 * 所以统一从这里拼。
 */
async function wecomPostWithToken<T>(path: string, body: Record<string, unknown>): Promise<T> {
  const token = await getWecomAccessToken()
  return wecomPost<T>(`${API_BASE}/${path}?access_token=${encodeURIComponent(token)}`, body)
}

/**
 * 取 access_token。
 *
 * 用 `gettoken`（qyapi 的稳定版）而不是 `getcallbackip` 之类：微信客服接口
 * 一律接受这个 token，且新旧版接口共用有效期。
 */
export async function getWecomAccessToken(forceRefresh = false): Promise<string> {
  const cfg = getWecomKfConfig()
  if (!cfg) throw new WecomKfError("企业微信客服未配置", 0)

  if (!forceRefresh && tokenCache && tokenCache.expiresAt > Date.now()) {
    return tokenCache.token
  }

  const res = await fetch(
    `${API_BASE}/gettoken?corpid=${encodeURIComponent(cfg.corpId)}&corpsecret=${encodeURIComponent(cfg.secret)}`,
  )
  const data = (await res.json()) as { errcode?: number; errmsg?: string; access_token?: string; expires_in?: number }
  if (!res.ok || data.errcode !== 0 || !data.access_token) {
    throw new WecomKfError(`获取企业微信 access_token 失败 ${data.errcode}: ${data.errmsg ?? ""}`, data.errcode ?? res.status)
  }
  tokenCache = {
    token: data.access_token,
    expiresAt: Date.now() + Math.min((data.expires_in ?? 7200) * 1000, TOKEN_TTL_MS),
  }
  return tokenCache.token
}

// ─── 消息拉取 ────────────────────────────────────────────────────────────────

/** sync_msg 单条消息（只声明我们会用到的字段，其余留在 payload 里） */
export interface WecomKfIncomingMessage {
  msgid: string
  open_kfid?: string
  external_userid?: string
  servicer_userid?: string
  send_time?: number
  origin?: number
  msgtype?: string
  text?: { content?: string }
  image?: { media_id?: string }
  voice?: { media_id?: string }
  video?: { media_id?: string }
  file?: { media_id?: string }
  link?: { title?: string; desc?: string; url?: string }
  miniprogram?: { title?: string; appid?: string; pagepath?: string }
  msgmenu?: { id?: string; content?: string }
  event?: { event_type?: string; open_kfid?: string; external_userid?: string; scene?: string; scene_param?: string; welcome_code?: string }
}

interface SyncMsgResponse {
  errcode?: number
  errmsg?: string
  next_cursor?: string
  has_more?: number
  msg_list?: WecomKfIncomingMessage[]
}

/** 把消息里能读出来的文字抽成一段可检索的 content（非文本给占位描述）。 */
export function extractMessageText(msg: WecomKfIncomingMessage): string {
  switch (msg.msgtype) {
    case "text":
      return msg.text?.content ?? ""
    case "image":
      return "[图片]"
    case "voice":
      return "[语音]"
    case "video":
      return "[视频]"
    case "file":
      return "[文件]"
    case "link":
      return `[链接] ${msg.link?.title ?? ""}`.trim()
    case "miniprogram":
      return `[小程序] ${msg.miniprogram?.title ?? ""}`.trim()
    case "msgmenu":
      return msg.msgmenu?.content ?? "[菜单选择]"
    case "event":
      return `[事件] ${msg.event?.event_type ?? ""}`.trim()
    default:
      return `[${msg.msgtype ?? "未知"}]`
  }
}

export interface PullResult {
  /** 本次真正新落库的消息（已被去重过滤），自动应答只处理这些 */
  fresh: WecomKfIncomingMessage[]
  /** 本次落库条数 */
  saved: number
  /** 是否还有更多（下次回调会继续拉） */
  hasMore: boolean
}

export interface NormalizedKfMessageRow {
  msgid: string
  openKfid: string
  externalUserid: string
  sender: "user" | "auto_reply" | "agent"
  msgtype: string
  content: string
  operatorId: string | null
  payload: Record<string, unknown>
  sendTime: Date | null
}

/** 纯系统会话事件：无实际对话文本，落库会制造无意义的未读与空会话 */
const IGNORED_KF_EVENT_TYPES = new Set([
  "enter_session",
  "session_status_change",
  "servicer_status_change",
])

/**
 * 归一化单条 `sync_msg` 消息：
 * 1. 当 `msgtype === "event"` 时从 `m.event?.external_userid` 兜底取外部客户 ID；
 *    若仍无有效客户 ID，或属于纯进入会话等无文本系统事件，返回 `null` 跳过落库，防止产生 `externalUserid = ""` 幽灵会话；
 * 2. 按企微 `origin` 区分发送方：`origin === 5`（接待人员在企业微信客户端发送）记为客服侧 `sender: "agent"`
 *    （与 `wecom_kf_messages.sender` 表枚举对齐，并用 `wecom:<servicer_userid>` 标注来源），
 *    `origin === 3`（微信客户发送）记为 `sender: "user"`。
 */
export function normalizeIncomingKfMessage(
  m: WecomKfIncomingMessage,
  defaultOpenKfid: string,
): NormalizedKfMessageRow | null {
  const externalUserid = (m.external_userid || m.event?.external_userid || "").trim()
  if (!externalUserid) return null

  if (m.msgtype === "event") {
    const evtType = (m.event?.event_type ?? "").trim()
    if (!evtType || IGNORED_KF_EVENT_TYPES.has(evtType)) {
      return null
    }
  }

  const isStaffFromWecom = m.origin === 5
  const sender: "user" | "agent" = isStaffFromWecom ? "agent" : "user"
  const operatorId =
    isStaffFromWecom && m.servicer_userid ? `wecom:${m.servicer_userid}` : null

  return {
    msgid: m.msgid,
    openKfid: m.open_kfid || m.event?.open_kfid || defaultOpenKfid,
    externalUserid,
    sender,
    msgtype: m.msgtype ?? "unknown",
    content: extractMessageText(m),
    operatorId,
    payload: m as unknown as Record<string, unknown>,
    sendTime: m.send_time ? new Date(m.send_time * 1000) : null,
  }
}

/**
 * 拉取某客服账号的新消息并落库。
 *
 * 幂等：先按 msgid 批量查已存在的，再只插新的。企业微信明确说同一批可能被
 * 重复返回，纯靠 INSERT IGNORE 也能防重，但那样子拿不到「哪些是新的」，
 * 自动应答会重复发。所以先查后插。
 */
export async function pullKfMessages(openKfid: string, limit = 1000): Promise<PullResult> {
  const [state] = await dbi().select().from(wecomKfState).where(eq(wecomKfState.openKfid, openKfid)).limit(1)

  const data = await wecomPostWithToken<SyncMsgResponse>("kf/sync_msg", {
    cursor: state?.cursor ?? "",
    open_kfid: openKfid,
    limit,
  })

  const messages = data.msg_list ?? []
  if (messages.length === 0) {
    await saveCursor(openKfid, data.next_cursor)
    return { fresh: [], saved: 0, hasMore: false }
  }

  const msgids = messages.map((m) => m.msgid).filter(Boolean)
  const existing = msgids.length
    ? await dbi()
        .select({ msgid: wecomKfMessages.msgid })
        .from(wecomKfMessages)
        .where(inArray(wecomKfMessages.msgid, msgids))
    : []
  const existingSet = new Set(existing.map((r) => r.msgid))
  const unseen = messages.filter((m) => m.msgid && !existingSet.has(m.msgid))

  const rowsToInsert: NormalizedKfMessageRow[] = []
  const freshCustomerMessages: WecomKfIncomingMessage[] = []
  for (const m of unseen) {
    const normalized = normalizeIncomingKfMessage(m, openKfid)
    if (!normalized) continue
    rowsToInsert.push(normalized)
    if (normalized.sender === "user") {
      freshCustomerMessages.push(m)
    }
  }

  if (rowsToInsert.length > 0) {
    await dbi().insert(wecomKfMessages).values(rowsToInsert)
  }

  await saveCursor(openKfid, data.next_cursor)
  return {
    fresh: freshCustomerMessages,
    saved: rowsToInsert.length,
    hasMore: data.has_more === 1,
  }
}

export const pullAndStoreKfMessages = pullKfMessages

async function saveCursor(openKfid: string, cursor: string | undefined): Promise<void> {
  if (!cursor) return
  await dbi()
    .insert(wecomKfState)
    .values({ openKfid, cursor, lastSyncAt: new Date() })
    .onDuplicateKeyUpdate({ set: { cursor, lastSyncAt: new Date() } })
}

// ─── 发送 ────────────────────────────────────────────────────────────────────

export interface SendResult {
  msgid: string
}

/** 发文本（人工回复 / 自动应答兜底都用它） */
export async function sendKfText(params: {
  openKfid: string
  externalUserid: string
  content: string
  /** 幂等 id：同一 id 企业微信只投递一次；自动应答传 `auto-<收到的msgid>` */
  msgid?: string
}): Promise<SendResult> {
  return sendKfMessage(params.openKfid, {
    touser: params.externalUserid,
    msgtype: "text",
    text: { content: params.content },
    ...(params.msgid ? { msgid: params.msgid } : {}),
  })
}

/** 发菜单消息（自动应答的分支入口） */
export async function sendKfMenu(params: {
  openKfid: string
  externalUserid: string
  headContent: string
  items: Array<{ id: string; content: string }>
  tailContent?: string
  msgid?: string
}): Promise<SendResult> {
  return sendKfMessage(params.openKfid, {
    touser: params.externalUserid,
    msgtype: "msgmenu",
    msgmenu: {
      head_content: params.headContent,
      list: params.items.map((it) => ({ type: "click", click: { id: it.id, content: it.content } })),
      ...(params.tailContent ? { tail_content: params.tailContent } : {}),
    },
    ...(params.msgid ? { msgid: params.msgid } : {}),
  })
}

async function sendKfMessage(
  openKfid: string,
  body: Record<string, unknown>,
): Promise<SendResult> {
  const data = await wecomPostWithToken<{ errcode?: number; errmsg?: string; msgid?: string }>(
    "kf/send_msg",
    { open_kfid: openKfid, ...body },
  )
  return { msgid: data.msgid ?? "" }
}

/** 列出客服账号（联调时用来确认 open_kfid 填对了） */
export async function listKfAccounts(): Promise<Array<{ open_kfid: string; name: string }>> {
  const token = await getWecomAccessToken()
  const res = await fetch(`${API_BASE}/kf/account/list?access_token=${encodeURIComponent(token)}&offset=0&limit=100`)
  const data = (await res.json()) as {
    errcode?: number
    errmsg?: string
    account_list?: Array<{ open_kfid: string; name: string }>
  }
  if (data.errcode !== 0) {
    throw new WecomKfError(`列出客服账号失败 ${data.errcode}: ${data.errmsg ?? ""}`, data.errcode ?? 0)
  }
  return data.account_list ?? []
}

/** 落一条客服侧发出的消息（自动应答/人工回复都要留痕，工作台才看得到） */
export async function recordOutgoing(params: {
  msgid: string
  openKfid: string
  externalUserid: string
  sender: "auto_reply" | "agent"
  msgtype: string
  content: string
  operatorId?: string | null
  payload?: unknown
}): Promise<void> {
  // send_msg 的 msgid 由我们指定，天然幂等：重复写同一条无意义，直接跳过
  const [dup] = await dbi()
    .select({ msgid: wecomKfMessages.msgid })
    .from(wecomKfMessages)
    .where(and(eq(wecomKfMessages.msgid, params.msgid)))
    .limit(1)
  if (dup) return
  await dbi().insert(wecomKfMessages).values({
    msgid: params.msgid,
    openKfid: params.openKfid,
    externalUserid: params.externalUserid,
    sender: params.sender,
    msgtype: params.msgtype,
    content: params.content,
    operatorId: params.operatorId ?? null,
    payload: (params.payload ?? null) as Record<string, unknown> | null,
    sendTime: new Date(),
  })
}
