import { randomUUID, createSign, createVerify, createDecipheriv } from "crypto"
import { readFileSync } from "fs"
// 定价与商品名的唯一事实源。放在 lib/pricing 而不是这里：
// 那个模块是纯函数且要同时被客户端价格页使用，不能反向依赖本文件的支付依赖。
import { findPlan, planAmount, type PlanKey } from "@/lib/pricing"
import { BRAND } from "@/lib/brand"
import { siteUrl } from "@/lib/site"

const WECHAT_PAY_HOST = "https://api.mch.weixin.qq.com"

function getConfig() {
  return {
    appId: process.env.WECHAT_PAY_APP_ID || process.env.WECHAT_APP_ID || "",
    mchId: process.env.WECHAT_PAY_MCH_ID || "",
    apiV3Key: process.env.WECHAT_PAY_API_V3_KEY || "",
    serialNo: process.env.WECHAT_PAY_SERIAL_NO || "",
    privateKey: process.env.WECHAT_PAY_PRIVATE_KEY || "",
    // 回调地址兜底：`notify_url` 在微信 v3 里是**可选参数**，传空串不报错、
    // 只是这笔单永远不会回调（2026-11-16 线上真实订单就是这样：nginx 全量日志里
    // `payment/notify` 请求数 0，最后靠前端轮询救回）。所以这里不允许它为空：
    // env 没配就按站点域名拼出来，宁可地址写错（能在日志里看见）也不要静默不回调。
    notifyUrl: process.env.WECHAT_PAY_NOTIFY_URL || siteUrl("/api/payment/notify"),
    sandbox: process.env.WECHAT_PAY_SANDBOX === "true",
    // ── 微信支付公钥模式（详见 verifyWechatPaySignature 上方注释）──
    // 公钥ID（PUB_KEY_ID_ 开头），商户平台「账户中心 → API 安全 → 微信支付公钥」可见
    publicKeyId: process.env.WECHAT_PAY_PUBLIC_KEY_ID || "",
    // 公钥本身：PEM 内容（.env 里换行写成 \n）或 base64 编码的 PEM
    publicKey: process.env.WECHAT_PAY_PUBLIC_KEY || "",
    // 或者放一个文件，给路径（推荐：文件放到仓库外，git pull 碰不到）
    publicKeyPath: process.env.WECHAT_PAY_PUBLIC_KEY_PATH || "",
  }
}

export function isWeChatPayConfigured(): boolean {
  const cfg = getConfig()
  return Boolean(cfg.mchId && cfg.apiV3Key && cfg.serialNo && cfg.privateKey)
}

/**
 * 渠道「可用」口径：与 `createNativeOrder` 的开发降级保持一致。
 *
 * 本地 `.env.local` 里 WECHAT_PAY_* 通常是空的，但 `createNativeOrder` 在
 * development 下会回一个假 `code_url`（见那边的注释）。如果这里只认「配齐了」，
 * 收银台在本地就永远只有支付宝一个渠道 —— PC 端「两个二维码」的界面没法自测。
 * 生产环境未配置则照旧不可用，绝不伪造。
 */
export function isWechatPayAvailable(): boolean {
  return isWeChatPayConfigured() || isDevMode()
}

export function wechatPayAppId(): string {
  return getConfig().appId
}

/**
 * 是否为开发环境。
 *
 * 支付相关的"模拟"兜底（假二维码、跳过验签、明文报文）都必须以此为条件，
 * 不能以"是否配置了微信支付"为条件：生产环境一旦漏配密钥，前者会静默降级
 * 成一个任何人可用的支付后门，后者只是报错。
 */
function isDevMode(): boolean {
  return process.env.NODE_ENV === "development"
}

function decodePrivateKey(encoded: string): string {
  // Support both raw PEM and base64-encoded PEM
  if (encoded.includes("-----BEGIN")) return encoded
  return Buffer.from(encoded, "base64").toString("utf-8")
}

function buildSignature(
  method: string,
  urlPath: string,
  timestamp: number,
  nonce: string,
  body: string
): string {
  const cfg = getConfig()
  const message = `${method}\n${urlPath}\n${timestamp}\n${nonce}\n${body}\n`
  const privateKey = decodePrivateKey(cfg.privateKey)
  const sign = createSign("RSA-SHA256")
  sign.update(message)
  return sign.sign(privateKey, "base64")
}

function buildAuthHeader(
  method: string,
  urlPath: string,
  body: string
): { Authorization: string; timestamp: string; nonce: string } {
  const cfg = getConfig()
  const timestamp = Math.floor(Date.now() / 1000)
  const nonce = randomUUID().replace(/-/g, "").substring(0, 32)
  const signature = buildSignature(method, urlPath, timestamp, nonce, body)
  const auth = `WECHATPAY2-SHA256-RSA2048 mchid="${cfg.mchId}",nonce_str="${nonce}",signature="${signature}",timestamp="${timestamp}",serial_no="${cfg.serialNo}"`
  return { Authorization: auth, timestamp: String(timestamp), nonce }
}

export interface CreateOrderParams {
  /** 档位 key，取值见 lib/pricing 的 PlanKey（含季度档） */
  plan: PlanKey
  outTradeNo: string
  description: string
  amount: number
}

export interface CreateOrderResult {
  code_url: string
  out_trade_no: string
}

export interface JsapiPayParams {
  appId: string
  timeStamp: string
  nonceStr: string
  package: string
  signType: "RSA"
  paySign: string
}

export interface H5OrderResult {
  h5_url: string
  out_trade_no: string
}

export interface QueryOrderResult {
  out_trade_no: string
  transaction_id?: string
  trade_state: string
  trade_state_desc: string
}

/**
 * 微信支付 v3 的公共请求头。
 *
 * 必须显式覆盖 Accept-Language：Node 的 fetch（undici）默认会带
 * `accept-language: *`，而微信支付的参数校验只接受 zh-CN / en-US，
 * 会对 `/v3/certificates` 直接返回
 *   406 {"code":"PARAM_ERROR","message":"传入了不支持的Accept-Language"}
 * 拿不到平台证书 → 回调验签必然失败 → 每笔真实回调都被 401 顶回去。
 *
 * 线上证据（2026-09-23，typenow-error.log）：该证书请求累计 11 次 406。
 */
function wechatPayBaseHeaders(): Record<string, string> {
  return {
    Accept: "application/json",
    "Accept-Language": "zh-CN",
  }
}

/**
 * 校验微信支付**应答**签名。
 *
 * 此前所有出站请求的应答都没有验签：谁能篡改到 api.mch.weixin.qq.com 的响应，
 * 就能给出一份伪造的「下单成功 / 查单已支付 / 转账成功」报文。APIv3 应答头里的
 * Wechatpay-Timestamp/Nonce/Signature/Serial 就是为此存在的，必须校验。
 *
 * 与回调共用同一份验签实现（报文格式完全一致），因此「应答能验通」等价于
 * 「回调能验通」——scripts/wechat-pay-verify-check.ts 可以在生产上只读地证明它。
 */
export async function verifyWechatPayResponse(headers: Headers, body: string): Promise<void> {
  const ok = await verifyWechatPaySignature({
    timestamp: headers.get("Wechatpay-Timestamp") || "",
    nonce: headers.get("Wechatpay-Nonce") || "",
    body,
    signature: headers.get("Wechatpay-Signature") || "",
    serialNo: headers.get("Wechatpay-Serial") || "",
  })
  if (!ok) {
    throw new Error(
      `微信支付应答验签失败（serial=${headers.get("Wechatpay-Serial") || "缺失"}）`
    )
  }
}

/**
 * 微信支付请求失败。
 *
 * `kind` 是给**资金链路**用的：它决定调用方能不能安全地"当这件事没发生过"。
 *
 *   · `not_sent`  —— 请求根本没发出去（本地配置缺失、参数构建失败）。
 *                    钱一定没动，可以安全回滚本地状态。
 *   · `rejected`  —— 微信**明确拒绝**（4xx：参数错、权限不足、单号重复…）。
 *                    钱一定没动，可以安全回滚。
 *   · `uncertain` —— 结果未知（超时、网络中断、5xx、429、应答验签失败、
 *                    2xx 但响应体读不出来）。请求**可能已经被处理**，
 *                    调用方**绝不能**回滚本地状态，否则同一笔钱会被再操作一次。
 *
 * 这条区分是为提现链路加的。原来的实现把所有异常一视同仁地回滚佣金：
 * 转账超时（结果未知）时佣金被退回"可提现"，用户立刻能再提一次，而第一次
 * 可能已经到账 —— 那就是重复打款。资金动作里，"不知道结果"必须当成
 * "可能已经发生"，而不是"没发生"。
 */
export class WechatPayError extends Error {
  readonly kind: "not_sent" | "rejected" | "uncertain"
  readonly status?: number
  /** 微信错误码；资金逻辑不能依赖人类可读的 message。 */
  readonly code?: string

  constructor(message: string, kind: "not_sent" | "rejected" | "uncertain", status?: number, code?: string) {
    super(message)
    this.name = "WechatPayError"
    this.kind = kind
    this.status = status
    this.code = code
  }
}

async function wechatPayRequest(
  method: string,
  urlPath: string,
  body?: Record<string, unknown>
): Promise<Record<string, unknown>> {
  // 配置与签名头都在**发请求之前**构建。这一步失败意味着请求根本没发出去，
  // 钱一定没动 —— 标成 not_sent，调用方（提现）可以安全回滚。
  let cfg: ReturnType<typeof getConfig>
  let bodyStr: string
  let headers: Record<string, string>
  try {
    cfg = getConfig()
    bodyStr = body ? JSON.stringify(body) : ""
    headers = {
      ...wechatPayBaseHeaders(),
      "Content-Type": "application/json",
      ...buildAuthHeader(method, urlPath, bodyStr),
    }
  } catch (err) {
    throw new WechatPayError(
      `微信支付请求未能发出：${err instanceof Error ? err.message : String(err)}`,
      "not_sent",
    )
  }

  const url = `${cfg.sandbox ? WECHAT_PAY_HOST + "/sandboxnew" : WECHAT_PAY_HOST}${urlPath}`

  let res: Response
  try {
    res = await fetch(url, { method, headers, body: bodyStr || undefined })
  } catch (err) {
    // fetch 自己抛错 = 连响应都没拿到。请求是否已被微信处理**未知**。
    throw new WechatPayError(
      `微信支付请求未获得响应：${err instanceof Error ? err.message : String(err)}`,
      "uncertain",
    )
  }

  // 先取原文再验签：签名是对**原始字节**算的，JSON.parse 之后再序列化会破坏它
  let text: string
  try {
    text = await res.text()
  } catch (err) {
    // 已经拿到 2xx 却读不出响应体：请求很可能已被处理，按"结果未知"抛出
    throw new WechatPayError(
      `读取微信支付应答失败：${err instanceof Error ? err.message : String(err)}`,
      "uncertain",
      res.status,
    )
  }

  if (!res.ok) {
    // 4xx 是微信明确拒绝（参数错、权限不足、单号重复…），钱没动；
    // 5xx / 429 说明服务端可能正在处理，必须按"结果未知"对待。
    const kind = res.status >= 500 || res.status === 429 ? "uncertain" : "rejected"
    // 错误码单独保存，资金逻辑不能依赖 message 文案（官方明确说 message 仅供人工排查）。
    let code: string | undefined
    try {
      const parsed = JSON.parse(text) as { code?: unknown }
      if (typeof parsed.code === "string") code = parsed.code
    } catch {
      // 非 JSON 错误仍按 HTTP 状态分类，保留原文供日志排查。
    }
    throw new WechatPayError(`WeChat Pay error ${res.status}: ${text}`, kind, res.status, code)
  }

  // 生产环境必须验签。开发环境的模拟分支在上面已经提前 return，走不到这里；
  // 沙箱环境（sandboxnew）不提供应答签名，故显式豁免，避免本地沙箱联调被卡死。
  if (!cfg.sandbox) {
    try {
      await verifyWechatPayResponse(res.headers, text)
    } catch (err) {
      // 应答验签失败：响应内容不可信，但我们**确实发出了请求且拿到了 2xx** ——
      // 请求很可能已被处理，因此按"结果未知"抛出，而不是当成失败。
      throw new WechatPayError(
        `微信支付应答验签失败：${err instanceof Error ? err.message : String(err)}`,
        "uncertain",
        res.status,
      )
    }
  }

  try {
    return text ? (JSON.parse(text) as Record<string, unknown>) : {}
  } catch (err) {
    // 同样是 2xx 之后的解析失败：不能当成"没发生"
    throw new WechatPayError(
      `微信支付应答不是合法 JSON：${err instanceof Error ? err.message : String(err)}`,
      "uncertain",
      res.status,
    )
  }
}

function makeJsapiSignature(params: { appId: string; timeStamp: string; nonceStr: string; package: string }): string {
  const cfg = getConfig()
  const message = `${params.appId}\n${params.timeStamp}\n${params.nonceStr}\n${params.package}\n`
  const sign = createSign("RSA-SHA256")
  sign.update(message)
  return sign.sign(decodePrivateKey(cfg.privateKey), "base64")
}

export async function createJsapiOrder(
  params: CreateOrderParams & { openid: string }
): Promise<{ prepay_id: string; payment: JsapiPayParams; out_trade_no: string }> {
  const cfg = getConfig()
  if (!isWeChatPayConfigured()) throw new Error("微信支付未配置，暂时无法下单")
  const result = await wechatPayRequest("POST", "/v3/pay/transactions/jsapi", {
    appid: cfg.appId,
    mchid: cfg.mchId,
    description: params.description,
    out_trade_no: params.outTradeNo,
    notify_url: cfg.notifyUrl,
    amount: { total: params.amount, currency: "CNY" },
    payer: { openid: params.openid },
  })
  const prepayId = typeof result.prepay_id === "string" ? result.prepay_id : ""
  if (!prepayId) throw new Error("微信支付未返回预支付交易会话")
  const timeStamp = String(Math.floor(Date.now() / 1000))
  const nonceStr = randomUUID().replace(/-/g, "").slice(0, 32)
  const pkg = `prepay_id=${prepayId}`
  const payment: JsapiPayParams = {
    appId: cfg.appId, timeStamp, nonceStr, package: pkg, signType: "RSA",
    paySign: makeJsapiSignature({ appId: cfg.appId, timeStamp, nonceStr, package: pkg }),
  }
  return { prepay_id: prepayId, payment, out_trade_no: params.outTradeNo }
}

export async function createH5Order(
  params: CreateOrderParams & { clientIp: string }
): Promise<H5OrderResult> {
  const cfg = getConfig()
  if (!isWeChatPayConfigured()) throw new Error("微信支付未配置，暂时无法下单")
  const result = await wechatPayRequest("POST", "/v3/pay/transactions/h5", {
    appid: cfg.appId, mchid: cfg.mchId, description: params.description,
    out_trade_no: params.outTradeNo, notify_url: cfg.notifyUrl,
    amount: { total: params.amount, currency: "CNY" },
    scene_info: { payer_client_ip: params.clientIp, h5_info: { type: "Wap" } },
  })
  const h5Url = typeof result.h5_url === "string" ? result.h5_url : ""
  if (!h5Url) throw new Error("微信支付未返回 H5 支付链接")
  return { h5_url: h5Url, out_trade_no: params.outTradeNo }
}

export async function createNativeOrder(
  params: CreateOrderParams
): Promise<CreateOrderResult> {
  const cfg = getConfig()

  if (!isWeChatPayConfigured()) {
    // 仅开发环境返回假二维码。生产环境必须拒绝下单：否则用户拿到一个
    // 永远无法支付的二维码，同时在库里留下一条真实的 pending 订单。
    if (isDevMode()) {
      return {
        code_url: `weixin://wxpay/bizpayurl?pr=mock_${params.outTradeNo}`,
        out_trade_no: params.outTradeNo,
      }
    }
    throw new Error("微信支付未配置，暂时无法下单")
  }

  const urlPath = "/v3/pay/transactions/native"
  const expiresAt = new Date(Date.now() + 2 * 60 * 60 * 1000) // 2 hours

  // 把本次下单实际发给微信的回调地址记进日志。微信 v3 的 notify_url 是可选参数，
  // 传空或传错**都不会报错**，只会「永远不回调」——2026-11-16 那笔真实订单事后
  // 就查不到当时发的是什么地址（nginx 侧也只有 0 条回调），只能靠这行日志留证。
  console.log(
    `[WeChatPay] Native 下单 notify_url=${cfg.notifyUrl || "(空)"} out_trade_no=${params.outTradeNo}`,
  )

  const result = await wechatPayRequest("POST", urlPath, {
    appid: cfg.appId,
    mchid: cfg.mchId,
    out_trade_no: params.outTradeNo,
    description: params.description,
    notify_url: cfg.notifyUrl,
    amount: { total: params.amount, currency: "CNY" },
    time_expire: expiresAt.toISOString(),
  })

  return {
    code_url: result.code_url as string,
    out_trade_no: params.outTradeNo,
  }
}

/**
 * 微信退款（v3 `POST /v3/refund/domestic/refunds`）。
 *
 * ── 为什么只做「全额退款」──────────────────────────────────────────────────
 * 我们的商品是固定档位（月/季/年/合伙人），没有"部分使用后退一部分"的定价规则；
 * 而 `amount.refund` 与 `amount.total` 一旦填错，微信会以「金额非法」拒绝，
 * 或者退多了（不可逆）。所以这里**只允许退订单全额**，金额从本地订单里取，
 * 不接受调用方随意传数字。
 *
 * ── 结果可能是异步的 ───────────────────────────────────────────────────────
 * 微信对零钱/银行卡退款大多同步返回 SUCCESS，但也会返回 PROCESSING。
 * 因此调用方必须把"退款已受理"和"退款已到账"分开处理：
 * 本函数只负责**发起**，最终状态以 `REFUND.SUCCESS` 回调为准
 * （见 api/payment/notify 的 handleRefund）。
 */
export async function createRefund(params: {
  outTradeNo: string
  outRefundNo: string
  /** 订单原始金额（分） */
  totalFen: number
  /** 本次退款金额（分）。当前只支持全额 = totalFen */
  refundFen: number
  reason?: string
  notifyUrl?: string
}): Promise<{ refundId: string; status: string }> {
  if (!isWeChatPayConfigured()) {
    throw new Error("微信支付未配置")
  }
  if (params.refundFen <= 0 || params.refundFen > params.totalFen) {
    throw new Error("退款金额非法：必须大于 0 且不超过订单金额")
  }

  const body: Record<string, unknown> = {
    out_trade_no: params.outTradeNo,
    out_refund_no: params.outRefundNo,
    amount: {
      refund: params.refundFen,
      total: params.totalFen,
      currency: "CNY",
    },
  }
  if (params.reason) body.reason = params.reason
  if (params.notifyUrl) body.notify_url = params.notifyUrl

  const result = await wechatPayRequest("POST", "/v3/refund/domestic/refunds", body)
  return {
    refundId: String(result.refund_id ?? params.outRefundNo),
    status: String(result.status ?? "PROCESSING"),
  }
}

export async function queryOrder(
  outTradeNo: string
): Promise<QueryOrderResult> {
  const cfg = getConfig()

  if (!isWeChatPayConfigured()) {
    if (isDevMode()) {
      return {
        out_trade_no: outTradeNo,
        trade_state: "NOTPAY",
        trade_state_desc: "开发模式 - 未支付",
      }
    }
    throw new Error("微信支付未配置，无法查询订单")
  }

  const urlPath = `/v3/pay/transactions/out-trade-no/${outTradeNo}?mchid=${cfg.mchId}`
  const result = await wechatPayRequest("GET", urlPath)
  return result as unknown as QueryOrderResult
}

// ─── WeChat Pay platform certificate management ────────────────────────────────

interface PlatformCert {
  serial_no: string
  effective_time: string
  expire_time: string
  encrypt_certificate: {
    algorithm: string
    nonce: string
    associated_data: string
    ciphertext: string
  }
}

export interface CertEntry {
  serialNo: string
  publicKey: string
  expiresAt: number
}

let certCache: CertEntry[] | null = null
let certCacheExpiresAt = 0

/** 拉取并缓存微信支付平台证书（导出以便单测断言请求头）。 */
export async function getWechatPayCerts(): Promise<CertEntry[]> {
  // Return cached certs if still valid (cache for 6 hours)
  if (certCache && Date.now() < certCacheExpiresAt) {
    return certCache
  }

  const cfg = getConfig()
  const urlPath = "/v3/certificates"
  const bodyStr = ""
  const { Authorization } = buildAuthHeader("GET", urlPath, bodyStr)

  const url = `${WECHAT_PAY_HOST}${urlPath}`
  const res = await fetch(url, {
    method: "GET",
    headers: { ...wechatPayBaseHeaders(), Authorization },
  })

  if (!res.ok) {
    const errText = await res.text()
    console.error("[WeChat Pay] Failed to fetch certificates:", res.status, errText)
    // Fall back to cached certs even if expired
    if (certCache) return certCache
    throw new Error(`Failed to fetch WeChat platform certificates: ${res.status}`)
  }

  const data = await res.json()
  const certs: PlatformCert[] = (data as Record<string, unknown>).data as PlatformCert[] || []

  // Decrypt each certificate using the APIv3 key
  certCache = certs.map((cert) => {
    const { ciphertext, nonce, associated_data } = cert.encrypt_certificate
    const publicKey = decryptAesGcm(ciphertext, nonce, associated_data, cfg.apiV3Key)
    return {
      serialNo: cert.serial_no,
      publicKey,
      expiresAt: new Date(cert.expire_time).getTime(),
    }
  })

  certCacheExpiresAt = Date.now() + 6 * 60 * 60 * 1000 // 6 hours
  return certCache
}

/** 仅供测试：清空平台证书缓存，避免用例之间互相污染。 */
export function resetWechatPayCertCache(): void {
  certCache = null
  certCacheExpiresAt = 0
}

/**
 * 解密微信支付 v3 的 AES-256-GCM 报文（平台证书与回调 resource 通用）。
 *
 * 微信支付 APIv3 规范：
 *   key             = APIv3 密钥原样的 32 字节 UTF-8 内容（不是它的哈希）
 *   nonce           = UTF-8 字符串字节（不是 base64）
 *   associated_data = UTF-8 字符串字节（不是 base64）
 *   ciphertext      = base64，末尾 16 字节为 GCM auth tag
 *
 * 旧实现把 key 做了 SHA-256、又把 nonce / AAD 当 base64 解码，因此一旦真的
 * 配置了微信支付，验签通过后的解密必然抛错（回调全部 500）。
 */
export function decryptAesGcm(
  ciphertext: string,
  nonce: string,
  associatedData: string,
  apiV3Key: string,
): string {
  const key = Buffer.from(apiV3Key, "utf-8")
  if (key.length !== 32) {
    throw new Error("WECHAT_PAY_API_V3_KEY 必须为 32 字节")
  }
  const authTagLength = 16
  const ciphertextBytes = Buffer.from(ciphertext, "base64")
  if (ciphertextBytes.length <= authTagLength) {
    throw new Error("微信支付密文长度非法")
  }
  const tag = ciphertextBytes.subarray(ciphertextBytes.length - authTagLength)
  const actualCipher = ciphertextBytes.subarray(0, ciphertextBytes.length - authTagLength)
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(nonce, "utf-8"))
  decipher.setAuthTag(tag)
  if (associatedData) decipher.setAAD(Buffer.from(associatedData, "utf-8"))
  return Buffer.concat([decipher.update(actualCipher), decipher.final()]).toString("utf-8")
}

/**
 * Decrypt WeChat Pay v3 callback notification resource.
 * Used for both TRANSACTION.SUCCESS and REFUND.SUCCESS events.
 */
export function decryptNotifyResource(
  ciphertext: string,
  nonce: string,
  associatedData: string,
): Record<string, unknown> {
  const cfg = getConfig()
  if (cfg.apiV3Key) {
    const decrypted = decryptAesGcm(ciphertext, nonce, associatedData, cfg.apiV3Key)
    return JSON.parse(decrypted) as Record<string, unknown>
  }
  // 只有开发环境允许把明文 body 当作报文解析（便于本地模拟回调）。
  // 生产环境必须抛错：否则任何人提交明文 body 即可伪造一笔"已支付"。
  if (isDevMode()) {
    try {
      return JSON.parse(ciphertext) as Record<string, unknown>
    } catch {
      return {}
    }
  }
  throw new Error("微信支付未配置，无法解密回调报文")
}

// ─── 微信支付公钥模式 ──────────────────────────────────────────────────────────

/**
 * 微信支付「公钥模式」的应答头 Wechatpay-Serial 以它开头。
 *
 * 两种模式互斥、由商户平台侧决定，代码必须同时支持：
 *   - 平台证书模式（老）：serial 是十六进制平台证书序列号，需要
 *     GET /v3/certificates 下载平台证书（再用 APIv3 密钥解密）。
 *   - 公钥模式（新）：serial 是 PUB_KEY_ID_ 开头的公钥ID，**平台证书接口对这个
 *     商户直接 404**：
 *       {"code":"RESOURCE_NOT_EXISTS","message":"无可用的平台证书"}
 *     所以绝不能再去下载证书，必须用商户平台下载的微信支付公钥验签。
 *
 * 这就是线上「每笔回调都被 401 顶回去、履约只能靠前端 3 秒轮询」的根因。
 */
export const WECHATPAY_PUBLIC_KEY_ID_PREFIX = "PUB_KEY_ID_"

/** 报文时间戳允许的时钟偏移（秒）。微信官方建议 5 分钟。 */
export const WECHATPAY_TIMESTAMP_TOLERANCE_SECONDS = 300

function normalizePem(raw: string): string {
  // .env 里换行只能写成 \n（dotenv 只在双引号值里展开）；这里再兜一层，
  // 免得拿到 "-----BEGIN PUBLIC KEY-----\nMIIB..." 这种整行字符串。
  return raw.includes("\\n") ? raw.replace(/\\n/g, "\n") : raw
}

let publicKeyCache: { source: string; pem: string } | null = null

/** 仅供测试：清空公钥缓存，避免用例之间互相污染。 */
export function resetWechatPayPublicKeyCache(): void {
  publicKeyCache = null
}

/**
 * 读取微信支付公钥。
 * 优先 WECHAT_PAY_PUBLIC_KEY（PEM / base64），否则读 WECHAT_PAY_PUBLIC_KEY_PATH。
 * 未配置返回 null，由调用方决定是拒绝还是继续——不在这里抛，方便上层给出可定位的日志。
 */
export function loadWechatPayPublicKey(): string | null {
  const cfg = getConfig()
  const source = cfg.publicKey || cfg.publicKeyPath
  if (!source) return null
  if (publicKeyCache && publicKeyCache.source === source) return publicKeyCache.pem

  let pem: string
  if (cfg.publicKey) {
    pem = normalizePem(cfg.publicKey)
  } else {
    // 生产把公钥放在仓库外的文件里：发布是 git pull --ff-only，仓库内文件虽然被
    // .gitignore 挡住，但放外面更不容易被误提交/误删。
    pem = normalizePem(readFileSync(cfg.publicKeyPath, "utf-8"))
  }
  if (!pem.includes("-----BEGIN")) {
    pem = Buffer.from(pem, "base64").toString("utf-8")
  }
  if (!pem.includes("-----BEGIN")) {
    throw new Error("微信支付公钥内容非法：既不是 PEM，也不是 base64 编码的 PEM")
  }
  publicKeyCache = { source, pem }
  return pem
}

function verifyWithPublicKeyMaterial(
  publicKey: string,
  message: string,
  signature: string,
): boolean {
  try {
    const verifier = createVerify("RSA-SHA256")
    verifier.update(message)
    return verifier.verify(publicKey, signature, "base64")
  } catch (err) {
    console.error("[WeChat Pay] 验签异常:", err)
    return false
  }
}

/**
 * 校验一条微信支付签名的公共实现——**应答与回调的报文格式完全一致**：
 *   message = timestamp + "\n" + nonce + "\n" + body + "\n"
 *
 * 两者共用同一份实现是有意的：公钥是否可用、报文格式是否正确，用任意一个真实
 * 请求就能验证（例如 GET /v3/pay/transactions/out-trade-no/...），不必等到真的
 * 有用户付款才能确认回调能不能验签。
 */
export async function verifyWechatPaySignature(params: {
  timestamp: string
  nonce: string
  body: string
  signature: string
  serialNo: string
}): Promise<boolean> {
  const { timestamp, nonce, body, signature, serialNo } = params

  if (!timestamp || !nonce || !signature || !serialNo) {
    console.error(
      `[WeChat Pay] 验签缺少必要字段：timestamp=${Boolean(timestamp)} nonce=${Boolean(nonce)} signature=${Boolean(signature)} serial=${Boolean(serialNo)}`
    )
    return false
  }

  // 时钟窗口：重放一份很久以前抓到的合法报文是唯一能绕过"验签"的攻击面。
  // 微信每次请求都会重新签名，5 分钟足够覆盖网络与重试。
  const ts = Number(timestamp)
  if (!Number.isFinite(ts)) {
    console.error(`[WeChat Pay] 报文时间戳非法：${timestamp}`)
    return false
  }
  const skew = Math.abs(Math.floor(Date.now() / 1000) - ts)
  if (skew > WECHATPAY_TIMESTAMP_TOLERANCE_SECONDS) {
    console.error(
      `[WeChat Pay] 报文时间戳超出 ${WECHATPAY_TIMESTAMP_TOLERANCE_SECONDS}s 窗口（相差 ${skew}s），拒绝`
    )
    return false
  }

  const message = `${timestamp}\n${nonce}\n${body}\n`

  if (serialNo.startsWith(WECHATPAY_PUBLIC_KEY_ID_PREFIX)) {
    // ── 公钥模式 ──
    const cfg = getConfig()
    let pem: string | null
    try {
      pem = loadWechatPayPublicKey()
    } catch (err) {
      console.error("[WeChat Pay] 读取微信支付公钥失败:", err)
      return false
    }
    if (!pem) {
      console.error(
        `[WeChat Pay] 报文来自公钥模式（serial=${serialNo}），但未配置微信支付公钥。` +
          `请设置 WECHAT_PAY_PUBLIC_KEY_ID 与 WECHAT_PAY_PUBLIC_KEY（或 WECHAT_PAY_PUBLIC_KEY_PATH），拒绝`
      )
      return false
    }
    // 公钥模式下微信只有一把公钥，serial 的作用是"该用公钥验签"而不是选钥匙。
    // 配了 ID 就顺手核对；不一致只告警不拒绝——真正的安全边界是下面的密码学
    // 验签，而密钥来自我们自己的环境变量，不匹配也伪造不出签名。
    if (cfg.publicKeyId && cfg.publicKeyId !== serialNo) {
      console.warn(
        `[WeChat Pay] 公钥ID 不一致：报文=${serialNo} 配置=${cfg.publicKeyId}（仍按配置的公钥验签）`
      )
    }
    return verifyWithPublicKeyMaterial(pem, message, signature)
  }

  // ── 平台证书模式 ──
  const certs = await getWechatPayCerts()
  const cert = certs.find((c) => c.serialNo === serialNo)
  if (!cert) {
    console.error(`[WeChat Pay] Certificate not found for serial: ${serialNo}`)
    return false
  }
  return verifyWithPublicKeyMaterial(cert.publicKey, message, signature)
}

/**
 * 校验回调 resource 里的 mchid / appid 是否属于本商户。
 *
 * 防御场景：同一套 APIv3 密钥或公钥对接了多个商户号、或用错了 appid 时，一笔
 * 属于别人的回调会被当成本商户的订单处理（out_trade_no 恰好撞车就会误开会员）。
 * 字段缺失时不拦（兼容历史报文），有值就必须一致。
 */
export function matchesWechatPayMerchant(resource: {
  mchid?: string
  appid?: string
}): { ok: boolean; reason?: string } {
  const cfg = getConfig()
  if (cfg.mchId && resource.mchid && resource.mchid !== cfg.mchId) {
    return { ok: false, reason: `mchid 不匹配（回调 ${resource.mchid} / 本商户 ${cfg.mchId}）` }
  }
  if (cfg.appId && resource.appid && resource.appid !== cfg.appId) {
    return { ok: false, reason: `appid 不匹配（回调 ${resource.appid} / 本应用 ${cfg.appId}）` }
  }
  return { ok: true }
}

export async function verifyNotifySignature(
  timestamp: string,
  nonce: string,
  body: string,
  signature: string,
  serialNo: string,
): Promise<boolean> {
  if (!isWeChatPayConfigured()) {
    // 仅开发环境放行。生产环境必须拒绝：否则 /api/payment/notify 无需任何
    // 签名即可被伪造，直接给任意账号开通会员。
    if (isDevMode()) return true
    console.error("[WeChat Pay] 支付参数未配置，拒绝回调通知")
    return false
  }

  try {
    return await verifyWechatPaySignature({ timestamp, nonce, body, signature, serialNo })
  } catch (err) {
    console.error("[WeChat Pay] Signature verification error:", err)
    return false
  }
}

export function generateOutTradeNo(): string {
  const ts = Date.now().toString(36).toUpperCase()
  const rand = randomUUID().replace(/-/g, "").substring(0, 6).toUpperCase()
  return `TYPENOW-${ts}-${rand}`
}

/**
 * 下单金额（分）。
 *
 * 价格唯一来源是 lib/pricing。`isFirstPurchase` **必须由服务端**根据
 * 「该用户是否已有已支付订单」推导（见 api/payment/create-order），
 * 绝不接受客户端传入 —— 那等于把定价权交给浏览器。
 *
 * 未知档位返回 null，由调用方拒绝，而不是回落到某个默认价。
 */
export function getPlanAmount(plan: string, isFirstPurchase: boolean): number | null {
  return planAmount(plan, isFirstPurchase)
}

/**
 * 微信支付订单商品名（会出现在用户的账单里）。
 *
 * 商品名直接取 `spec.label`，因此终身档现在显示为「TypeNow 合伙人版」。
 *
 * ⚠️ 2026-10-10 反向改动：2026-09-29 时这里刻意**不叫**「合伙人」（当时该商品
 * 只是纯学习权益，推广资格免费开放）。现在推广权益重新随该商品附赠，
 * 「合伙人版」是准确的商品名，但仍属未经律师复核的越线，
 * 见 docs/membership-alignment-risk-2026-10.md。
 */
export function getPlanDescription(plan: string): string {
  const spec = findPlan(plan)
  if (!spec) return `${BRAND.nameZh} 会员`
  return `${BRAND.nameZh} ${spec.label}`
}

// ── 商家转账（新版 transfer-bills，2025-01-15 后唯一对新商户开放的接口）────────
//
// 旧接口 /v3/transfer/batches 对新商户直接报 NO_AUTH，且没有查单能力；新版把
// 「发起 / 查询 / 撤销 / 终态回调」补齐了。资金安全判据（withdraw-safety）依赖
// 查单来收口"结果未知"的单子，这是这次迁移最大的收益。
//
// 与旧接口的三个关键差异（写代码时容易踩）：
//   · out_bill_no 只允许**数字和大小写字母**（旧接口的 WD-xxx 带连字符不合法）；
//   · 转账场景是必填的报备项（现金营销 = 1000），还要带两条固定明细；
//   · 创建成功不等于到账：默认要用户在微信里点「确认收款」（24h 不确认系统
//     关单退资金），package_info 只在 WAIT_USER_CONFIRM 状态返回。

/**
 * 转账场景（官方「转账场景报备信息字段说明」）：
 *   · 1000 现金营销 —— 向参与营销活动的用户发放现金奖励；
 *     报备明细固定两条：活动名称 + 奖励说明；收款感知默认「活动奖励」。
 *   · 1005 佣金报酬 —— 向劳务提供方（销售、团长、主播）支付佣金/报酬；
 *     报备明细固定两条：岗位类型 + 报酬说明；收款感知默认「劳务报酬」。
 *
 * ⚠️ 我们付的是**推广佣金**，按性质应报 1005；历史实现报的是 1000（错配，
 * 见 docs/project-audit-2026-10-24.md 的 C9）。为什么不做成写死常量：微信只允许
 * 用**已报备批准**的场景发起转账，而报备是运营在商户平台提的、有审核周期。
 * 写死意味着「报备一通过就得发版」，所以这里读 env，报备通过后改一行配置即可：
 *
 *   WECHAT_PAY_TRANSFER_SCENE=1005
 *
 * 场景是**强绑定**的：免确认授权按场景生效、报备明细按场景校验、用户收款感知
 * 按场景取默认值。所以在 1000 上给用户做的授权，切到 1005 后会全部作废、需要
 * 重新授权 —— 切换场景必须在开放授权之前完成。
 */
export const TRANSFER_SCENE_CASH_MARKETING = "1000"
export const TRANSFER_SCENE_COMMISSION = "1005"

/** 当前生效的转账场景。默认 1000 = 生产已报备的那个，避免未报备时误发。 */
export function transferSceneId(): string {
  const raw = (process.env.WECHAT_PAY_TRANSFER_SCENE || "").trim()
  return raw || TRANSFER_SCENE_CASH_MARKETING
}

/**
 * 场景报备明细（固定两条，info_type 不可自定义、顺序不可换）。
 *
 * 两套字段完全不通用：1000 只认「活动名称/奖励说明」，1005 只认「岗位类型/报酬说明」，
 * 传错会被微信以「未传入完整且对应的转账场景报备信息」拒绝。
 */
export function buildTransferSceneReport(
  sceneId: string,
  remark: string
): { info_type: string; info_content: string }[] {
  const content = remark.slice(0, 32)
  if (sceneId === TRANSFER_SCENE_COMMISSION) {
    return [
      { info_type: "岗位类型", info_content: "推广合伙人" },
      { info_type: "报酬说明", info_content: content },
    ]
  }
  return [
    { info_type: "活动名称", info_content: `${BRAND.nameZh}推广合伙人` },
    { info_type: "奖励说明", info_content: content },
  ]
}

/**
 * 用户收款感知：不传则展示场景默认值。
 *
 * 显式传是为了让用户看到的收款原因与我们的实际业务一致（1000 只能说「活动奖励」，
 * 1005 才能说「劳务报酬」）。传了不在该场景白名单里的值会被拒，所以必须跟着场景走。
 */
export function transferUserPerception(sceneId: string): string {
  return sceneId === TRANSFER_SCENE_COMMISSION ? "劳务报酬" : "活动奖励"
}

/** 回调通知路径：notify_url 不允许携带查询参数，只能靠路径区分业务。 */
const TRANSFER_NOTIFY_PATH = "/api/wechat/transfer-notify"

/**
 * 转账回调通知地址。微信要求 HTTPS、公网可达、无查询参数。
 * 直接复用支付回调（WECHAT_PAY_NOTIFY_URL）的站点 origin，保证联调/生产
 * 切换域名时只改一处；也可用 WECHAT_PAY_TRANSFER_NOTIFY_URL 整体覆盖。
 */
export function transferNotifyUrl(): string {
  const override = process.env.WECHAT_PAY_TRANSFER_NOTIFY_URL
  if (override) return override
  const base = process.env.WECHAT_PAY_NOTIFY_URL || ""
  if (!base) return ""
  try {
    return new URL(TRANSFER_NOTIFY_PATH, base).toString()
  } catch {
    return ""
  }
}

/**
 * 生成新版转账单的商户单号。
 *
 * 微信要求 out_bill_no ≤32 位、**只含数字与大小写字母**（无连字符/下划线），
 * 且商户系统内唯一。用「WD + 时间戳 base36 + 随机串」保证：同一毫秒内碰撞
 * 概率可忽略，且人眼可读出大致申请时间。
 */
export function newTransferOutBillNo(): string {
  const ts = Date.now().toString(36).toUpperCase()
  const rand = randomUUID().replace(/-/g, "").substring(0, 8).toUpperCase()
  return `WD${ts}${rand}`
}

export interface CreateTransferBillParams {
  appId: string
  outBillNo: string
  openid: string
  /** 金额（分） */
  amount: number
  /** 转账备注，用户可见；同时作为场景报备的「报酬说明」 */
  remark: string
  notifyUrl: string
}

export interface TransferBillResult {
  outBillNo: string
  transferBillNo: string
  /** 发起后的单据状态：WAIT_USER_CONFIRM 才能引导用户确认收款 */
  state: string
  /** 拉起确认页的 package 参数，仅 WAIT_USER_CONFIRM 状态返回 */
  packageInfo: string | null
  createTime: string
}

export interface TransferBillQueryResult {
  outBillNo: string
  transferBillNo: string
  state: string
  /** 失败/退资金时的原因（如 PAYEE_ACCOUNT_ABNORMAL） */
  failReason: string | null
  amount: number
  openid: string | null
  createTime: string
  updateTime: string
}

/**
 * 构建「发起转账」请求体（纯函数，便于单测）。
 *
 * 报备明细与收款感知都由场景派生（见 buildTransferSceneReport / transferUserPerception）：
 * 1000 = 活动名称 + 奖励说明 /「活动奖励」；1005 = 岗位类型 + 报酬说明 /「劳务报酬」。
 * 每条 info_content ≤32 字符。
 *
 * 不传 user_name（收款人实名）：≥2000 元才强制，当前单笔上限远低于此；
 * 不传也意味着拿不到 API 电子回单（回单去商户平台手动下载）。
 */
export function buildTransferBillBody(params: CreateTransferBillParams): Record<string, unknown> {
  const sceneId = transferSceneId()
  const remark = params.remark.slice(0, 32)
  return {
    appid: params.appId,
    out_bill_no: params.outBillNo,
    transfer_scene_id: sceneId,
    openid: params.openid,
    transfer_amount: params.amount,
    transfer_remark: remark,
    notify_url: params.notifyUrl,
    user_recv_perception: transferUserPerception(sceneId),
    transfer_scene_report_infos: buildTransferSceneReport(sceneId, remark),
  }
}

/**
 * 发起一笔转账（用户确认收款模式）。
 *
 * 返回 2xx 不代表到账 —— 只有 state=WAIT_USER_CONFIRM 才能引导用户确认，
 * ACCEPTED/PROCESSING 是"受理了但还没到待确认"，由调用方落 processing 后
 * 交给查单对账收口。
 *
 * ⚠️ 错误语义：`ALREADY_EXISTS`（400）表示**这笔单号的单据已经存在**（多半是
 * 上一次请求其实被微信受理了），此时绝不能按"明确拒绝"回滚本地资金状态，
 * 必须走查单拿权威结果。这里保留 WechatPayError 的 kind=rejected 原样抛出，
 * 由调用方（payout-batch）对 status=400 + ALREADY_EXISTS 做特判。
 */
export async function createTransferBill(
  params: CreateTransferBillParams
): Promise<TransferBillResult> {
  if (!isWeChatPayConfigured()) {
    throw new WechatPayError("微信支付未配置", "not_sent")
  }

  const urlPath = "/v3/fund-app/mch-transfer/transfer-bills"
  const result = await wechatPayRequest("POST", urlPath, buildTransferBillBody(params))

  return {
    outBillNo: String(result.out_bill_no ?? params.outBillNo),
    transferBillNo: String(result.transfer_bill_no ?? ""),
    state: String(result.state ?? ""),
    packageInfo: typeof result.package_info === "string" ? result.package_info : null,
    createTime: String(result.create_time ?? ""),
  }
}

/**
 * 商户单号查转账单。
 *
 * API 只支持查**最近 30 天**的单据，所以本地必须落库保存 transfer_bill_no
 * 与状态流转（见 withdrawal_requests.wx_transfer_id / wx_transfer_state）。
 * fail_reason 只在失败/退资金时返回。
 */
export async function queryTransferBill(outBillNo: string): Promise<TransferBillQueryResult> {
  if (!isWeChatPayConfigured()) {
    throw new WechatPayError("微信支付未配置", "not_sent")
  }

  const urlPath = `/v3/fund-app/mch-transfer/transfer-bills/out-bill-no/${encodeURIComponent(outBillNo)}`
  const result = await wechatPayRequest("GET", urlPath)

  return {
    outBillNo: String(result.out_bill_no ?? outBillNo),
    transferBillNo: String(result.transfer_bill_no ?? ""),
    state: String(result.state ?? ""),
    failReason: typeof result.fail_reason === "string" ? result.fail_reason : null,
    amount: Number(result.transfer_amount ?? 0),
    openid: typeof result.openid === "string" ? result.openid : null,
    createTime: String(result.create_time ?? ""),
    updateTime: String(result.update_time ?? ""),
  }
}

/**
 * 撤销转账（仅用户确认收款之前可撤）。
 *
 * 返回成功只表示撤销请求已受理（CANCELING，异步），以查单为准；
 * 用户已经确认的单子撤不掉（400），由调用方忽略后交给查单收口。
 */
export async function cancelTransferBill(
  outBillNo: string
): Promise<{ state: string }> {
  if (!isWeChatPayConfigured()) {
    throw new WechatPayError("微信支付未配置", "not_sent")
  }

  const urlPath = `/v3/fund-app/mch-transfer/transfer-bills/out-bill-no/${encodeURIComponent(outBillNo)}/cancel`
  const result = await wechatPayRequest("POST", urlPath)
  return { state: String(result.state ?? "") }
}

// ── 免确认收款授权（用户授权后转账，无需逐笔确认）──────────────────────────
//
// 拆单的前提就是这一套能力：一笔 ¥344.5 拆成 2 笔，如果每笔都要用户点确认，
// 拆单等于把体验做坏。用户授权一次（长期有效）后，转账走
// `/transfer-bills/transfer`，微信直接打款、不再返回 WAIT_USER_CONFIRM。
//
// 三条容易踩的坑：
//   ① **授权按 transfer_scene_id 绑定**。在 1000 上拿到的授权，切到 1005 后作废，
//      必须重新授权 —— 所以切换场景要在开放授权之前完成。
//   ② 同一微信号在同一场景下，WAIT_USER_CONFIRM + TAKING_EFFECT 的授权单最多 5 个；
//      一个用户账号应只保留一个生效中的授权，重复申请要复用而不是新建。
//   ③ `/transfer-bills/transfer` **没有 notify_url 参数**，也就是没有转账回调，
//      结果只能靠查单（`queryTransferBill` 通用）收口。

/**
 * 授权结果通知地址。
 *
 * 微信要求 HTTPS、公网可达、无查询参数；与转账回调一样从支付回调地址派生，
 * 保证换域名时只改一处。
 */
export function transferAuthNotifyUrl(): string {
  const override = process.env.WECHAT_PAY_AUTH_NOTIFY_URL
  if (override) return override
  const base = process.env.WECHAT_PAY_NOTIFY_URL || ""
  if (!base) return ""
  try {
    return new URL("/api/wechat/auth-notify", base).toString()
  } catch {
    return ""
  }
}

/**
 * 生成商户侧授权单号。
 *
 * 规则与 out_bill_no 相同：≤32 位、**只含数字与大小写字母**。用 AU + 时间戳 base36
 * + 随机串，保证同一毫秒内碰撞概率可忽略，且人眼能读出申请时间。
 */
export function newTransferAuthNo(): string {
  const ts = Date.now().toString(36).toUpperCase()
  const rand = randomUUID().replace(/-/g, "").substring(0, 8).toUpperCase()
  return `AU${ts}${rand}`
}

export interface CreateTransferAuthParams {
  appId: string
  outAuthorizationNo: string
  openid: string
  /** 授权详情里展示的"开通账号"，≤32 字符，不能带表情 */
  userDisplayName: string
  notifyUrl: string
}

export interface TransferAuthResult {
  outAuthorizationNo: string
  /** 固定返回 WAIT_USER_CONFIRM；用户授权后由回调/查单变成 TAKING_EFFECT */
  state: string
  /** 拉起微信授权页的 package，仅待确认状态有效 */
  packageInfo: string | null
  createTime: string
}

/** 构建「发起免确认收款授权」请求体（纯函数，便于单测）。 */
export function buildTransferAuthBody(params: CreateTransferAuthParams): Record<string, unknown> {
  return {
    out_authorization_no: params.outAuthorizationNo,
    appid: params.appId,
    openid: params.openid,
    transfer_scene_id: transferSceneId(),
    user_display_name: params.userDisplayName.slice(0, 32),
    // 用户收款感知必须与场景匹配（1000→活动奖励、1005→劳务报酬），传错会被拒
    user_recv_perception: transferUserPerception(transferSceneId()),
    authorization_notify_url: params.notifyUrl,
  }
}

/**
 * 发起免确认收款授权申请。
 *
 * 返回 2xx 只表示**受理**，用户还得在微信里点一次授权；结果通过
 * `authorization_notify_url` 回调或 `queryTransferAuthorization` 查单收口。
 */
export async function createTransferAuthorization(
  params: CreateTransferAuthParams
): Promise<TransferAuthResult> {
  if (!isWeChatPayConfigured()) {
    throw new WechatPayError("微信支付未配置", "not_sent")
  }

  const urlPath = "/v3/fund-app/mch-transfer/user-confirm-authorization"
  const result = await wechatPayRequest("POST", urlPath, buildTransferAuthBody(params))

  return {
    outAuthorizationNo: String(result.out_authorization_no ?? params.outAuthorizationNo),
    state: String(result.state ?? ""),
    packageInfo: typeof result.package_info === "string" ? result.package_info : null,
    createTime: String(result.create_time ?? ""),
  }
}

export interface TransferAuthQueryResult {
  outAuthorizationNo: string
  /** 微信侧授权单号，TAKING_EFFECT 时才有 */
  authorizationId: string | null
  /** WAIT_USER_CONFIRM / TAKING_EFFECT / CLOSED */
  state: string
  /** 授权绑定的场景，必须与当前场景一致才能用于转账 */
  sceneId: string | null
  closeReason: string | null
  authorizeTime: string | null
}

/**
 * 按商户单号查授权结果。
 *
 * 授权单不存在时微信返回 404 NOT_FOUND（例如用户超期未确认且超过 30 天保留期），
 * 这种情况按"没有授权"处理即可，不是错误。
 */
export async function queryTransferAuthorization(
  outAuthorizationNo: string
): Promise<TransferAuthQueryResult | null> {
  if (!isWeChatPayConfigured()) {
    throw new WechatPayError("微信支付未配置", "not_sent")
  }

  const urlPath = `/v3/fund-app/mch-transfer/user-confirm-authorization/out-authorization-no/${encodeURIComponent(outAuthorizationNo)}`
  let result: Record<string, unknown>
  try {
    result = await wechatPayRequest("GET", urlPath)
  } catch (e) {
    if (e instanceof WechatPayError && e.status === 404) return null
    throw e
  }

  const closeInfo = (result.close_info ?? null) as Record<string, unknown> | null
  return {
    outAuthorizationNo: String(result.out_authorization_no ?? outAuthorizationNo),
    authorizationId: typeof result.authorization_id === "string" ? result.authorization_id : null,
    state: String(result.state ?? ""),
    sceneId: typeof result.transfer_scene_id === "string" ? result.transfer_scene_id : null,
    closeReason: closeInfo && typeof closeInfo.close_reason === "string" ? closeInfo.close_reason : null,
    authorizeTime: typeof result.authorize_time === "string" ? result.authorize_time : null,
  }
}

export interface AuthorizedTransferParams {
  appId: string
  outBillNo: string
  /** 微信侧授权单号（优先）*/
  authorizationId?: string | null
  /** 商户侧授权单号（与 authorizationId 二选一）*/
  outAuthorizationNo?: string | null
  amount: number
  remark: string
}

/**
 * 构建「用户授权后转账」请求体（纯函数，便于单测）。
 *
 * 与 `buildTransferBillBody` 的区别：**没有 openid、没有 notify_url**，改传授权单号
 * —— 收款人由授权决定，结果也没有回调，只能查单。
 */
export function buildAuthorizedTransferBody(
  params: AuthorizedTransferParams
): Record<string, unknown> {
  const sceneId = transferSceneId()
  const remark = params.remark.slice(0, 32)
  const body: Record<string, unknown> = {
    appid: params.appId,
    out_bill_no: params.outBillNo,
    transfer_scene_id: sceneId,
    transfer_amount: params.amount,
    transfer_remark: remark,
    user_recv_perception: transferUserPerception(sceneId),
    transfer_scene_report_infos: buildTransferSceneReport(sceneId, remark),
  }
  if (params.authorizationId) body.authorization_id = params.authorizationId
  else if (params.outAuthorizationNo) body.out_authorization_no = params.outAuthorizationNo
  return body
}

/**
 * 用户授权后转账（免确认，静默到账）。
 *
 * ⚠️ 与「发起转账」的错误语义完全一致，调用方必须复用同一套判定：
 *   · 2xx + state=SUCCESS → 到账；
 *   · ACCEPTED/PROCESSING/TRANSFERING → 非终态，查单收口；
 *   · ALREADY_EXISTS → 单号已存在，**绝不能换号重发**，先查单。
 *
 * 返回结构复用 TransferBillResult（没有 package_info：这个接口不需要用户确认）。
 */
export async function createAuthorizedTransfer(
  params: AuthorizedTransferParams
): Promise<TransferBillResult> {
  if (!isWeChatPayConfigured()) {
    throw new WechatPayError("微信支付未配置", "not_sent")
  }
  if (!params.authorizationId && !params.outAuthorizationNo) {
    // 没有授权单号时微信必然拒绝，且属于"参数根本没发对"，标 not_sent 更准确
    throw new WechatPayError("缺少免确认授权单号", "not_sent")
  }

  const urlPath = "/v3/fund-app/mch-transfer/transfer-bills/transfer"
  const result = await wechatPayRequest("POST", urlPath, buildAuthorizedTransferBody(params))

  return {
    outBillNo: String(result.out_bill_no ?? params.outBillNo),
    transferBillNo: String(result.transfer_bill_no ?? ""),
    state: String(result.state ?? ""),
    packageInfo: null,
    createTime: String(result.create_time ?? ""),
  }
}
