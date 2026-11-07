/**
 * 微信客服（企业微信「微信客服」）的 API 客户端。
 *
 * 为什么自己写而不是用 SDK：只需要四个接口（gettoken / sync_msg / send_msg /
 * 回调验签），官方 SDK 会把整个企业微信客户端拖进来；而且我们已经在
 * `lib/wechat.ts` 里维护着公众号的 access_token 缓存，两套写法放一起更好对齐。
 *
 * ── 几个容易踩的点 ──────────────────────────────────────────────────────────
 * 1. **secret 不是应用的 secret**：微信客服要在「应用管理 → 微信客服 → 通过
 *    API 管理」里拿，或给自建应用开「微信客服」权限后用它自己的 secret。
 *    拿公众号/自建应用的 secret 去换 token 会报 60020（ip 不在白名单）或 40001。
 * 2. **token 有 7200 秒**，但企业微信不保证到期才失效（同一 secret 重新获取会让
 *    旧的提前失效），所以缓存要留 5 分钟余量，并且**失败时清缓存重试一次**。
 * 3. **sync_msg 的 cursor 才是幂等边界**：回调里的 Token 只是「有新消息」的通知，
 *    真正拉取要从上次的 cursor 开始。cursor 丢了就会重复回复，所以它落在
 *    site_config 里（见 lib/kf-state.ts）。
 * 4. 发送消息的 `touser` 是 external_userid，`open_kfid` 是客服账号 id，
 *    两个都从收到的消息里取，不要写死。
 */

const API_BASE = "https://qyapi.weixin.qq.com/cgi-bin"

export interface KfConfig {
  corpId: string
  /** 可能还没配：回调握手只需要 corpId + token + aesKey，先让后台把回调存上。 */
  secret: string | null
  token: string
  encodingAESKey: string
}

export function getKfConfig(): KfConfig | null {
  const corpId = process.env.WECHAT_KF_CORP_ID
  const secret = process.env.WECHAT_KF_SECRET || null
  const token = process.env.WECHAT_KF_TOKEN
  const encodingAESKey = process.env.WECHAT_KF_ENCODING_AES_KEY
  // secret 不参与这里的判断：企业微信「保存回调」时就会发一次 GET 握手，
  // 那时如果因为缺 secret 而 500，后台根本存不上地址，连排错都无从下手。
  if (!corpId || !token || !encodingAESKey) return null
  return { corpId, secret, token, encodingAESKey }
}

export function isWeChatKfConfigured(): boolean {
  return getKfConfig() !== null
}

/** origin 取值（官方定义）：0 客户、1 系统事件、2 接待人员、3 接待人员机器人。 */
export const KF_ORIGIN_CUSTOMER = 0

export interface KfMessage {
  msgid: string
  open_kfid: string
  external_userid: string
  send_time: number
  origin: number
  msgtype: string
  text?: { content: string }
}

interface KfEnvelope {
  errcode?: number
  errmsg?: string
}

function assertOk(what: string, data: KfEnvelope): void {
  // errcode 缺省或 0 都算成功：同步接口在空列表时可能不带 errcode
  if (data.errcode && data.errcode !== 0) {
    throw new Error(`${what} 失败: ${data.errcode} ${data.errmsg ?? ""}`.trim())
  }
}

let tokenCache: { token: string; expiresAt: number } | null = null

async function fetchAccessToken(config: KfConfig & { secret: string }): Promise<string> {
  const url = `${API_BASE}/gettoken?corpid=${encodeURIComponent(config.corpId)}&corpsecret=${encodeURIComponent(config.secret)}`
  const res = await fetch(url, { cache: "no-store" })
  const data = (await res.json()) as KfEnvelope & { access_token?: string; expires_in?: number }
  assertOk("获取 access_token", data)
  if (!data.access_token) throw new Error("获取 access_token 失败: 响应里没有 access_token")
  // 提前 5 分钟过期，避免「刚好在请求途中失效」
  tokenCache = {
    token: data.access_token,
    expiresAt: Date.now() + Math.max(60, (data.expires_in ?? 7200) - 300) * 1000,
  }
  return data.access_token
}

export async function getKfAccessToken(): Promise<string> {
  const config = getKfConfig()
  if (!config) throw new Error("微信客服未配置（缺 WECHAT_KF_CORP_ID / TOKEN / ENCODING_AES_KEY）")
  if (!config.secret) throw new Error("缺少 WECHAT_KF_SECRET：回调能收，但拿不到 access_token，无法回复")
  if (tokenCache && tokenCache.expiresAt > Date.now()) return tokenCache.token
  return fetchAccessToken({ ...config, secret: config.secret })
}

/**
 * 调一个需要 access_token 的接口。42001（token 过期）/40014（不合法）时清缓存重试一次 ——
 * 交接班、改 secret、多实例各拿各的 token 都会触发，重试比让用户等下一次消息好。
 */
async function kfPost<T>(path: string, body: unknown): Promise<T> {
  const attempt = async (): Promise<T> => {
    const token = await getKfAccessToken()
    const res = await fetch(`${API_BASE}${path}?access_token=${encodeURIComponent(token)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
    })
    const data = (await res.json()) as T & KfEnvelope
    if (data.errcode === 42001 || data.errcode === 40014) {
      tokenCache = null
      throw Object.assign(new Error(`token 失效: ${data.errcode}`), { retryable: true })
    }
    assertOk(path, data)
    return data as T
  }

  try {
    return await attempt()
  } catch (e) {
    if ((e as { retryable?: boolean }).retryable) return attempt()
    throw e
  }
}

/**
 * 拉取消息。cursor 为空表示从头拉（微信只保留 3 天）。
 * 单页最多 1000 条，这里用 100，配合 has_more 循环拉完 —— 一次回调通常只有 1 条。
 */
export async function syncKfMessages(
  cursor: string,
  limit = 100,
): Promise<{ nextCursor: string; hasMore: boolean; messages: KfMessage[] }> {
  const data = await kfPost<{ next_cursor?: string; has_more?: number; msg_list?: KfMessage[] }>(
    "/kf/sync_msg",
    { cursor: cursor || undefined, limit, voice_format: 0 },
  )
  return {
    nextCursor: data.next_cursor ?? cursor,
    hasMore: data.has_more === 1,
    messages: data.msg_list ?? [],
  }
}

/** 发一条文本。content 超过 2000 字会被微信拒绝，上层负责截断。 */
export async function sendKfText(input: {
  openKfId: string
  toUser: string
  content: string
}): Promise<void> {
  await kfPost("/kf/send_msg", {
    touser: input.toUser,
    open_kfid: input.openKfId,
    msgtype: "text",
    text: { content: input.content },
  })
}

/**
 * 把客服会话转给人工接待人员。
 *
 * 没配 `WECHAT_KF_SERVICER` 时返回 false，由调用方退化成「给人工入口」的话术 ——
 * 转接失败比不转接更糟（用户以为已经转过去了）。
 */
export async function transferToHuman(input: {
  openKfId: string
  externalUserId: string
}): Promise<boolean> {
  const servicer = process.env.WECHAT_KF_SERVICER
  if (!servicer) return false
  try {
    await kfPost("/kf/service_state/trans", {
      open_kfid: input.openKfId,
      external_userid: input.externalUserId,
      servicer_userid: servicer,
    })
    return true
  } catch (e) {
    console.error("[wechat-kf] 转人工失败:", e)
    return false
  }
}
