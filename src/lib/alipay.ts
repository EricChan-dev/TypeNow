import crypto from "node:crypto"
import { getAlipayCertSn } from "./alipay-cert"

/**
 * 支付宝开放平台（网关 v2，RSA2）。
 *
 * 为什么不用官方 SDK：这个项目只用到 4 个接口（wap/page 下单、notify 验签、
 * 查询、分账 + 分账关系绑定），而 SDK 会带进一堆 CJS/ESM 兼容问题。
 * 签名规则本身只有十几行，自己写反而更可控 —— 也更容易在测试里造报文。
 *
 * 三个必须钉死的细节（踩过就不会再踩）：
 *   1. 请求签名的待签串是**未 urlencode** 的 `k=v&k=v`，按 key 的字典序排，只剔 `sign`
 *      （`sign_type` **要算进去**）；而通知验签要剔 `sign` + `sign_type`。两套规则
 *      混用会让所有请求都报 `isv.invalid-signature` —— 见 `buildSignContent` 注释。
 *      URL 里的值才做 encode。
 *   2. 金额一律是「元」的字符串，两位小数；本项目内部全用「分」，转换只在这一层。
 *   3. notify 的验签用的是**支付宝公钥**（不是应用公钥），且必须先按同样规则
 *      重排再验 —— 直接把收到的 query 串拿去验会 100% 失败。
 *
 * ⚠️ 当前状态：ALIPAY_* 全为空（商户号还没下来），所有函数在未配置时抛
 *    `AlipayNotConfiguredError`，调用方负责降级（不改变现有微信链路）。
 */

export class AlipayNotConfiguredError extends Error {
  constructor(message = "支付宝未配置") {
    super(message)
    this.name = "AlipayNotConfiguredError"
  }
}

export interface AlipayConfig {
  appId: string
  privateKey: string
  alipayPublicKey: string
  gateway: string
  notifyUrl: string
  returnUrl: string
  /** 可选的收款方 PID 校验：notify 里 seller_id 不一致时拒绝。 */
  sellerId?: string
  /**
   * 控制台「接口内容加密方式 = AES」下发的 base64 密钥（16 字节）。
   * 只在响应的 `*_response` 节点是密文字符串时才用到，普通支付接口不会加密。
   */
  encryptKey?: string
}

const DEFAULT_GATEWAY = "https://openapi.alipay.com/gateway.do"

/** 把环境变量里的密钥补成 PEM。控制台复制出来的通常只有 base64 主体。 */
function toPem(raw: string, kind: "PRIVATE" | "PUBLIC"): string {
  const trimmed = raw.trim().replace(/\\n/g, "\n")
  if (trimmed.includes("-----BEGIN")) return trimmed
  const body = trimmed.replace(/\s+/g, "")
  const header = kind === "PRIVATE" ? "PRIVATE KEY" : "PUBLIC KEY"
  const lines = body.match(/.{1,64}/g)?.join("\n") ?? body
  return `-----BEGIN ${header}-----\n${lines}\n-----END ${header}-----\n`
}

export function getAlipayConfig(): AlipayConfig | null {
  const appId = process.env.ALIPAY_APP_ID?.trim()
  const privateKey = process.env.ALIPAY_PRIVATE_KEY?.trim()
  const alipayPublicKey = process.env.ALIPAY_PUBLIC_KEY?.trim()
  if (!appId || !privateKey || !alipayPublicKey) return null

  const site = process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "") || "https://typenow.cn"
  return {
    appId,
    privateKey: toPem(privateKey, "PRIVATE"),
    alipayPublicKey: toPem(alipayPublicKey, "PUBLIC"),
    gateway: process.env.ALIPAY_GATEWAY?.trim() || DEFAULT_GATEWAY,
    notifyUrl: process.env.ALIPAY_NOTIFY_URL?.trim() || `${site}/api/payment/alipay/notify`,
    returnUrl: process.env.ALIPAY_RETURN_URL?.trim() || `${site}/home/membership`,
    sellerId: process.env.ALIPAY_SELLER_ID?.trim() || undefined,
    encryptKey: process.env.ALIPAY_ENCRYPT_KEY?.trim() || undefined,
  }
}

export function isAlipayConfigured(): boolean {
  return getAlipayConfig() !== null
}

function requireConfig(): AlipayConfig {
  const config = getAlipayConfig()
  if (!config) throw new AlipayNotConfiguredError()
  return config
}

/**
 * 公钥证书模式必须附带的两个序列号。
 *
 * 不配就返回空对象 —— 公钥模式（现在生产用的就是这种，`ALIPAY_PUBLIC_KEY`
 * 是裸 base64 公钥）带上这两个参数反而会被网关判成参数错误。
 * 配了什么会在 `getAlipayCertSn` 里决定，见该文件的注释。
 */
function certSnParams(): Record<string, string> {
  const sn = getAlipayCertSn()
  if (!sn) return {}
  return { app_cert_sn: sn.appCertSn, alipay_root_cert_sn: sn.rootCertSn }
}

/**
 * 请求签名用的待签串：**只剔除 `sign`**，其余参数（包括 `sign_type`）全部参与。
 *
 * ⚠️ 这里踩过一个大坑，别再改回去：支付宝「请求签名」与「异步通知验签」的规则
 * **不一样** —— 请求签名只剔 `sign`，通知验签要剔 `sign` + `sign_type`
 * （官方 Java SDK：`rsaSign` 直接签传入的整个 map，`rsaCheckV1` 才 remove 掉
 * `sign`/`sign_type`）。
 *
 * 我们之前把两者混成一个函数（都剔 `sign_type`），结果所有请求都报
 * `isv.invalid-signature`。2026-11-09 用四种组合对着网关实测才定位到：
 *   剔除 sign_type → 40002 isv.invalid-signature
 *   包含 sign_type → 40003 isv.not-online-app（验签通过，只是应用还没上线）
 *
 * 注意**不能**在这里做 urlencode：支付宝签名的是原始值，URL 编码只发生在
 * 最终拼 query 的时候。这两步一旦混在一起，会出现「本地验签通过、线上 400」。
 */
export function buildSignContent(params: Record<string, string>): string {
  return Object.keys(params)
    .filter((k) => k !== "sign" && params[k] !== undefined && params[k] !== "")
    .sort()
    .map((k) => `${k}=${params[k]}`)
    .join("&")
}

/**
 * 异步通知验签用的待签串：剔除 `sign` **和** `sign_type`。
 *
 * 与 `buildSignContent` 的差别见上面的注释 —— 通知报文里带 `sign_type`，
 * 但支付宝给通知签名时没有把它算进去，这里多留一个参数就会验签失败，
 * 后果是所有支付回调都被判为伪造、订单永远不激活。
 */
export function buildVerifyContent(params: Record<string, string>): string {
  return Object.keys(params)
    .filter((k) => k !== "sign" && k !== "sign_type" && params[k] !== undefined && params[k] !== "")
    .sort()
    .map((k) => `${k}=${params[k]}`)
    .join("&")
}

export function rsa2Sign(content: string, privateKey: string): string {
  const signer = crypto.createSign("RSA-SHA256")
  signer.update(content, "utf8")
  return signer.sign(privateKey, "base64")
}

export function rsa2Verify(content: string, signature: string, publicKey: string): boolean {
  try {
    const verifier = crypto.createVerify("RSA-SHA256")
    verifier.update(content, "utf8")
    return verifier.verify(publicKey, signature, "base64")
  } catch {
    return false
  }
}

/** 分 → 支付宝要求的「元」字符串（两位小数）。 */
export function fenToYuan(fen: number): string {
  if (!Number.isInteger(fen) || fen < 0) throw new Error(`金额非法: ${fen}`)
  return (fen / 100).toFixed(2)
}

interface GatewayParams {
  method: string
  bizContent: Record<string, unknown>
  /** 同步跳回地址（wap/page 支付用），不传则用配置里的默认值。 */
  returnUrl?: string
  notifyUrl?: string
}

/** 组装一个可直接 302 过去的网关 URL（GET 方式足够，page/wap 都支持）。 */
export function buildGatewayUrl({ method, bizContent, returnUrl, notifyUrl }: GatewayParams): string {
  const config = requireConfig()
  const params: Record<string, string> = {
    app_id: config.appId,
    method,
    format: "JSON",
    charset: "utf-8",
    sign_type: "RSA2",
    timestamp: new Date().toISOString().replace("T", " ").slice(0, 19),
    version: "1.0",
    notify_url: notifyUrl ?? config.notifyUrl,
    return_url: returnUrl ?? config.returnUrl,
    biz_content: JSON.stringify(bizContent),
    ...certSnParams(),
  }
  const sign = rsa2Sign(buildSignContent(params), config.privateKey)
  const query = Object.entries({ ...params, sign })
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join("&")
  return `${config.gateway}?${query}`
}

interface PrecreateInput {
  outTradeNo: string
  amountFen: number
  subject: string
  /** 商品描述，账单上会显示；缺省用 subject。 */
  body?: string
  returnUrl?: string
  /** 支付超时（分钟），默认 120 与微信侧一致。 */
  timeoutMinutes?: number
}

function commonBiz(input: PrecreateInput) {
  return {
    out_trade_no: input.outTradeNo,
    total_amount: fenToYuan(input.amountFen),
    subject: input.subject,
    body: input.body ?? input.subject,
    product_code: "QUICK_WAP_WAY",
    timeout_express: `${input.timeoutMinutes ?? 120}m`,
  }
}

/** 手机浏览器：手机网站支付（H5 收银台）。 */
export function createWapPayUrl(input: PrecreateInput): string {
  const biz = { ...commonBiz(input), product_code: "QUICK_WAP_WAY" }
  return buildGatewayUrl({ method: "alipay.trade.wap.pay", bizContent: biz, returnUrl: input.returnUrl })
}

/** 桌面浏览器：电脑网站支付。 */
export function createPagePayUrl(input: PrecreateInput): string {
  const biz = { ...commonBiz(input), product_code: "FAST_INSTANT_TRADE_PAY" }
  return buildGatewayUrl({ method: "alipay.trade.page.pay", bizContent: biz, returnUrl: input.returnUrl })
}

/**
 * PC 扫码：当面付预下单（`alipay.trade.precreate`）拿二维码串由我们自己渲染。
 *
 * 与 wap/page 的区别是**不跳转**：返回的 `qr_code` 是支付宝客户端能识别的
 * 二维码内容，前端用 qrcode 画出来，用户在手机上扫码即付 —— PC 端要的就是这个。
 *
 * 注意：`precreate` 需要签约**当面付**。没签约时这里返回 null（不是抛错），
 * 调用方回落到 `createPagePayUrl` 整页跳转，至少还能收钱 —— 少一个二维码
 * 比少一单生意好。
 */
export async function createAlipayQrCode(input: PrecreateInput): Promise<string | null> {
  const biz = {
    out_trade_no: input.outTradeNo,
    total_amount: fenToYuan(input.amountFen),
    subject: input.subject,
    body: input.body ?? input.subject,
    timeout_express: `${input.timeoutMinutes ?? 120}m`,
  }
  try {
    const res = await callAlipayApi("alipay.trade.precreate", biz)
    if (res.code !== "10000") {
      console.warn(
        `[alipay] 当面付预下单失败（将回落网页收银台）: code=${res.code} msg=${res.msg} sub=${res.subCode ?? ""}/${res.subMsg ?? ""}`,
      )
      return null
    }
    const node = res.raw.alipay_trade_precreate_response as Record<string, unknown> | undefined
    const qr = node?.qr_code
    return typeof qr === "string" && qr.length > 0 ? qr : null
  } catch (err) {
    console.warn("[alipay] 当面付预下单异常（将回落网页收银台）:", err)
    return null
  }
}

/**
 * 普通公钥模式下的 notify / return 验签。
 *
 * 支付宝回调是 form-urlencoded，`sign` 与 `sign_type` 不在签名串里；
 * 其余字段必须**原样**参与（包括中文，不要再 decode）。
 */
export function verifyAlipayNotify(params: Record<string, string>): boolean {
  const config = getAlipayConfig()
  if (!config) return false
  const sign = params.sign
  if (!sign) return false
  const content = buildVerifyContent(params)
  return rsa2Verify(content, sign, config.alipayPublicKey)
}

interface ApiResponse {
  code: string
  msg: string
  subCode?: string
  subMsg?: string
  raw: Record<string, unknown>
}

/**
 * 接口内容加密的解密：AES-128-CBC + 16 字节全零 IV + PKCS7，输入输出都是 base64。
 *
 * 控制台那个开关叫「接口内容加密方式」，和加签方式（RSA2）是两件事：它只让返回
 * 敏感信息的接口把 `*_response` 换成**密文字符串**，不改变待签名串的拼法，
 * 所以它**修不了** `isv.invalid-signature`（那是应用公钥没配对）。
 *
 * 普通支付接口（precreate / query / page.pay / wap.pay）的响应是明文，下面这段
 * 是防御性的：哪天用了会加密的接口（如 user.info.share），不至于拿到密文就崩。
 */
export function decryptAlipayContent(ciphertextB64: string, keyB64: string): string {
  const key = Buffer.from(keyB64, "base64")
  if (key.length !== 16) {
    throw new Error(`支付宝 AES 密钥必须是 16 字节，当前 ${key.length} 字节`)
  }
  const decipher = crypto.createDecipheriv("aes-128-cbc", key, Buffer.alloc(16))
  const plain = Buffer.concat([
    decipher.update(Buffer.from(ciphertextB64, "base64")),
    decipher.final(),
  ])
  return plain.toString("utf8")
}

export interface AlipayPayloadResult {
  node: Record<string, unknown>
  nodeKey?: string
  /** 密文响应还原不出来时的错误，调用方原样当接口错误返回 */
  error?: { code: string; msg: string }
}

/**
 * 把网关响应体还原成 `*_response` 节点。
 *
 * 明文响应直接返回；加密响应的节点是**密文字符串**，此时官方要求先对「带双引号的
 * 密文原文」验签、再解密 —— 顺序不能反，未认证的密文不进解密器。
 */
export function decodeAlipayPayload(
  payload: Record<string, unknown>,
  opts: { alipayPublicKey: string; encryptKey?: string },
): AlipayPayloadResult {
  const nodeKey = Object.keys(payload).find((k) => k.endsWith("_response"))
  if (!nodeKey) return { node: {} }

  const rawNode = payload[nodeKey]
  if (typeof rawNode !== "string") {
    return { node: (rawNode ?? {}) as Record<string, unknown>, nodeKey }
  }

  const sign = typeof payload.sign === "string" ? payload.sign : ""
  if (!sign || !rsa2Verify(JSON.stringify(rawNode), sign, opts.alipayPublicKey)) {
    return { node: {}, error: { code: "RESPONSE_SIGN_INVALID", msg: "支付宝加密响应验签失败" } }
  }
  if (!opts.encryptKey) {
    return {
      node: {},
      error: {
        code: "ENCRYPT_KEY_MISSING",
        msg: "支付宝返回了加密内容，但未配置 ALIPAY_ENCRYPT_KEY",
      },
    }
  }
  try {
    const plain = decryptAlipayContent(rawNode, opts.encryptKey)
    return { node: JSON.parse(plain) as Record<string, unknown>, nodeKey }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    return { node: {}, error: { code: "DECRYPT_FAILED", msg: `支付宝加密响应解密失败：${msg}` } }
  }
}

/**
 * 同步调用网关（查询 / 分账 / 关系绑定）。
 *
 * 返回值只保留「成功与否 + 支付宝原始错误」，调用方不要依赖别的字段 ——
 * 各接口的响应结构不一样，硬猜字段会在联调时踩空。
 */
export async function callAlipayApi(
  method: string,
  bizContent: Record<string, unknown>,
): Promise<ApiResponse> {
  const config = requireConfig()
  const params: Record<string, string> = {
    app_id: config.appId,
    method,
    format: "JSON",
    charset: "utf-8",
    sign_type: "RSA2",
    timestamp: new Date().toISOString().replace("T", " ").slice(0, 19),
    version: "1.0",
    biz_content: JSON.stringify(bizContent),
    ...certSnParams(),
  }
  const sign = rsa2Sign(buildSignContent(params), config.privateKey)
  const body = new URLSearchParams({ ...params, sign }).toString()

  const res = await fetch(config.gateway, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded;charset=utf-8" },
    body,
  })
  const text = await res.text()

  let payload: Record<string, unknown> = {}
  try {
    payload = JSON.parse(text) as Record<string, unknown>
  } catch {
    return { code: "PARSE_ERROR", msg: text.slice(0, 200), raw: {} }
  }

  // 响应体形如 { "alipay_trade_query_response": { code, msg, ... }, "sign": "..." }
  const decoded = decodeAlipayPayload(payload, {
    alipayPublicKey: config.alipayPublicKey,
    encryptKey: config.encryptKey,
  })
  if (decoded.error) {
    return { code: decoded.error.code, msg: decoded.error.msg, raw: payload }
  }
  // 加密响应解出来后写回原始 payload，调用方读 raw[xxx_response] 时才拿得到字段
  if (decoded.nodeKey && typeof payload[decoded.nodeKey] === "string") {
    payload[decoded.nodeKey] = decoded.node
  }
  const node = decoded.node
  return {
    code: String(node.code ?? "UNKNOWN"),
    msg: String(node.msg ?? ""),
    subCode: node.sub_code ? String(node.sub_code) : undefined,
    subMsg: node.sub_msg ? String(node.sub_msg) : undefined,
    raw: payload,
  }
}

export async function queryAlipayTrade(outTradeNo: string): Promise<ApiResponse> {
  return callAlipayApi("alipay.trade.query", { out_trade_no: outTradeNo })
}

/**
 * 发起支付宝交易退款（原路退回买家付款账户）。
 *
 * 传 `out_request_no` 保证幂等：同一笔订单重试复用同一个 `outRefundNo`，
 * 支付宝对相同 `out_request_no` 只退一次并返回原交易结果。
 */
export async function createAlipayRefund(params: {
  outTradeNo: string
  outRefundNo: string
  refundFen: number
  reason?: string
}): Promise<{ refundId: string; status: "SUCCESS" | "PROCESSING" }> {
  if (!Number.isInteger(params.refundFen) || params.refundFen <= 0) {
    throw new Error(`退款金额非法: ${params.refundFen}`)
  }
  const res = await callAlipayApi("alipay.trade.refund", {
    out_trade_no: params.outTradeNo,
    out_request_no: params.outRefundNo,
    refund_amount: fenToYuan(params.refundFen),
    refund_reason: params.reason || "管理员核实后退款",
  })
  if (res.code === "10000") {
    const node = readResponseNode(res.raw, "alipay_trade_refund_response")
    const refundId = typeof node.trade_no === "string" && node.trade_no ? node.trade_no : params.outRefundNo
    return { refundId, status: "SUCCESS" }
  }
  const detail = [res.subCode, res.subMsg || res.msg].filter(Boolean).join(" ")
  throw new Error(`支付宝网关拒绝退款 [${res.code}]${detail ? `：${detail}` : ""}`)
}

export interface RoyaltyReceiver {
  /** 支付宝登录号（手机号/邮箱）或 userId；本项目统一用登录号。 */
  account: string
  /** 实名姓名，必须与支付宝账户一致。 */
  name: string
  amountFen: number
  desc?: string
}

/**
 * 分账（支付成功后把钱直接拆给合伙人）。
 *
 * `out_request_no` 必须是**幂等键**：同一笔交易用同一个号重复调用，支付宝
 * 只会成功一次，这是防重复打款的第一道闸（第二道是本地 commission 状态）。
 *
 * ⚠️ 字段名（royalty_parameters / trans_in_type / trans_in）以官方文档为准，
 *    首次联调时若报参数错误，先核对这里，不要改上游调用点。
 */
export async function settleAlipayOrder(params: {
  outTradeNo: string
  outRequestNo: string
  receivers: RoyaltyReceiver[]
}): Promise<ApiResponse> {
  return callAlipayApi("alipay.trade.order.settle", {
    out_request_no: params.outRequestNo,
    trade_no: params.outTradeNo,
    royalty_parameters: params.receivers.map((r) => ({
      royalty_type: "transfer",
      trans_in_type: "loginName",
      trans_in: r.account,
      amount: fenToYuan(r.amountFen),
      desc: r.desc ?? "推广佣金",
    })),
  })
}

/**
 * 绑定分账关系：必须在第一次分账**之前**完成，否则 settle 会报
 * 「分账方关系不存在」。绑一次即可，之后重复调用是幂等的（返回已存在）。
 */
export async function bindAlipayRoyaltyRelation(params: {
  outRequestNo: string
  account: string
  name: string
  memo?: string
}): Promise<ApiResponse> {
  return callAlipayApi("alipay.trade.royalty.relation.bind", {
    out_request_no: params.outRequestNo,
    royalty_entity: {
      type: "loginName",
      account: params.account,
      name: params.name,
      memo: params.memo ?? "喵学未来推广佣金",
    },
  })
}

// ── 出款：单笔转账到支付宝账户（alipay.fund.trans.uni.transfer）─────────────
//
// 与上面的分账（alipay.trade.order.settle）是两条完全不同的路，别混：
//   · 分账：钱在平台账户里、支付成功当场拆给收款方，只需要收款方登录号；
//   · 转账：平台账户主动出款到收款人的支付宝余额，**要求收款人已完成实名**，
//     且必须在商家控制台报备「转账场景」后才允许调用（2022 年后的合规要求）。
// 提现（平台欠合伙人的推广佣金）走的是后者。
//
// 两个必须由环境变量提供的商户侧参数，缺了只能报错、不能猜：
//   · ALIPAY_TRANSFER_PRODUCT_CODE —— 产品码，默认单笔无密转账到支付宝账户；
//   · ALIPAY_TRANSFER_SCENE_ID     —— 转账场景报备编号（控制台「资金工具 →
//     转账」里申请后给出），未报备时接口会直接拒绝，所以没有默认值。

export type AlipayPayoutErrorKind = "not_sent" | "rejected" | "duplicate" | "uncertain"

/**
 * 转账失败时按「钱到底有没有动」分类，供上层决定能不能回滚本地佣金状态。
 *
 * 与 `classifyTransferFailure` 的原则一致：**默认不安全**。只有请求根本没发出去
 * （本地配置缺失）或支付宝明确以参数/权限错误拒绝时，才认为钱没动。
 */
export class AlipayPayoutError extends Error {
  readonly kind: AlipayPayoutErrorKind
  readonly code: string
  readonly subCode?: string

  constructor(
    kind: AlipayPayoutErrorKind,
    message: string,
    opts: { code?: string; subCode?: string } = {},
  ) {
    super(message)
    this.name = "AlipayPayoutError"
    this.kind = kind
    this.code = opts.code ?? ""
    this.subCode = opts.subCode
  }
}

export interface AlipayPayoutConfig {
  /** 业务产品码，uni.transfer 必传。 */
  productCode: string
  /** 转账场景报备编号，控制台下发；未配置则不传（部分老商户可用）。 */
  sceneId: string | null
  /**
   * 转账场景名称。2023 之后 `alipay.fund.trans.uni.transfer` 强制要求
   * 「转账场景报备」：`transfer_scene_name` 必须是开放平台里已报备的场景名，
   * 否则回 `TRANSFER_SCENE_NAME_ILLEGAL`；完全不给则回 `TRANSFER_SCENE_NAME_BLANK`。
   */
  sceneName: string | null
  /**
   * 场景报备补充信息（`transfer_scene_report_infos`），必填项由所报备的场景决定。
   * 这里用环境变量给，形如 `info_type:info_content|info_type:info_content`。
   */
  reportInfos: Array<{ info_type: string; info_content: string }> | null
  /** 收款人标识类型：登录号（手机号/邮箱）或支付宝 userId。 */
  identityType: "ALIPAY_LOGON_ID" | "ALIPAY_USER_ID"
  /** 业务场景，uni.transfer 常见 DIRECT_TRANSFER（直接转账）。 */
  bizScene: string
}

export function getAlipayPayoutConfig(): AlipayPayoutConfig | null {
  if (!isAlipayConfigured()) return null
  const identityType =
    process.env.ALIPAY_TRANSFER_IDENTITY_TYPE?.trim() === "ALIPAY_USER_ID"
      ? "ALIPAY_USER_ID"
      : "ALIPAY_LOGON_ID"
  return {
    // alipay.fund.trans.uni.transfer 的产品码只有三种合法值：
    //   TRANS_ACCOUNT_NO_PWD（转支付宝账户·免密）/ TRANS_BANKCARD_NO_PWD / STD_BIZ_TRANSFER
    // 老接口 alipay.fund.trans.toaccount.transfer 用的 TRANSFER_TO_ALIPAY_ACCOUNT 在
    // uni.transfer 上传会被判「参数product_code取值不合法」(INVALID_PARAMETER)。
    productCode: process.env.ALIPAY_TRANSFER_PRODUCT_CODE?.trim() || "TRANS_ACCOUNT_NO_PWD",
    sceneId: process.env.ALIPAY_TRANSFER_SCENE_ID?.trim() || null,
    sceneName: process.env.ALIPAY_TRANSFER_SCENE_NAME?.trim() || null,
    reportInfos: parseReportInfos(process.env.ALIPAY_TRANSFER_SCENE_REPORT_INFOS ?? ""),
    identityType,
    bizScene: process.env.ALIPAY_TRANSFER_BIZ_SCENE?.trim() || "DIRECT_TRANSFER",
  }
}

/**
 * 解析 `ALIPAY_TRANSFER_SCENE_REPORT_INFOS`：
 *   `佣金报酬说明:推广佣金发放|报备编号:123456`
 * 也接受 JSON 数组（`[{"info_type":"…","info_content":"…"}]`），配错就当没配，
 * 绝不在资金链路上抛异常。
 */
function parseReportInfos(raw: string): Array<{ info_type: string; info_content: string }> | null {
  const text = raw.trim()
  if (!text) return null
  try {
    if (text.startsWith("[")) {
      const parsed = JSON.parse(text)
      if (!Array.isArray(parsed)) return null
      const items = parsed
        .map((item) => ({
          info_type: String(item?.info_type ?? item?.infoType ?? "").trim(),
          info_content: String(item?.info_content ?? item?.infoContent ?? "").trim(),
        }))
        .filter((item) => item.info_type && item.info_content)
      return items.length ? items : null
    }
    const items = text
      .split("|")
      .map((pair) => {
        const at = pair.indexOf(":")
        if (at <= 0) return null
        return { info_type: pair.slice(0, at).trim(), info_content: pair.slice(at + 1).trim() }
      })
      .filter((item): item is { info_type: string; info_content: string } => !!item && !!item.info_type && !!item.info_content)
    return items.length ? items : null
  } catch {
    return null
  }
}

export function isAlipayPayoutConfigured(): boolean {
  return getAlipayPayoutConfig() !== null
}

export interface AlipayTransferInput {
  /** 商户侧幂等单号（≤64 位，同一单号重复调用不会重复出款）。 */
  outBizNo: string
  amountFen: number
  /** 收款人支付宝登录号（手机号/邮箱）。 */
  account: string
  /** 与支付宝实名一致的姓名；登录号收款时支付宝强制校验。 */
  realName: string
  title?: string
  remark?: string
}

export interface AlipayTransferResult {
  /**
   * `NOT_EXIST` 只由**查单**返回：支付宝明确说没有这笔转账单。
   *
   * 与 `PROCESSING` 的区别是「还要不要再等」：PROCESSING 表示单子在支付宝那边
   * 真实存在、只是没到终态；NOT_EXIST 表示单号从未落地。对账层必须区分这两者 ——
   * 把 NOT_EXIST 当成 PROCESSING 会让子单永远停在「在途」，之后任何重试都被
   * 「已有在途单」跳过，运营看到的是「审核通过但什么都没发生」（2026-11 踩到）。
   */
  state: "SUCCESS" | "FAIL" | "PROCESSING" | "NOT_EXIST"
  orderId?: string | null
  payFundOrderId?: string | null
  failReason?: string | null
}

function readResponseNode(
  raw: Record<string, unknown> | undefined,
  suffix: string,
): Record<string, unknown> {
  if (!raw) return {}
  const key = Object.keys(raw).find((k) => k.endsWith(suffix))
  if (!key) return {}
  const node = raw[key]
  return typeof node === "object" && node !== null ? (node as Record<string, unknown>) : {}
}

/**
 * 网关错误 → 可判定的失败类型。
 *
 * 关键是别把 `ACQ.SYSTEM_ERROR`（40004）当成"明确拒绝"：它既可能是参数错，
 * 也可能是支付宝内部超时，后者钱可能已经动了。宁可人工核对，也不重复打款。
 */
function payoutErrorFromApi(res: ApiResponse, outBizNo: string): AlipayPayoutError {
  const text = `${res.subCode ?? ""} ${res.subMsg ?? ""} ${res.msg ?? ""}`
  const code = res.code
  const opts = { code, subCode: res.subCode }

  if (/DUPLICATE|重复(请求|调用)/i.test(text)) {
    // 单号已存在 = 上一笔其实已被受理，必须查单收口，不能当失败
    return new AlipayPayoutError("duplicate", `支付宝转账单号已存在：${text}`.trim(), opts)
  }
  /**
   * 注意：**不能**把 `code === "40004"`（Business Failed）整类当成「未知」。
   * 支付宝把「参数错、权限不足、场景没报备、余额不足」全部塞在 40004 里，
   * 这些情况请求根本没被受理，钱一分没动。之前按 40004 → uncertain 处理，
   * 结果子单停在 UNKNOWN、父单停在「提现中」，后台既看不到原因也没有重试按钮
   * —— 2026-11 那笔 ¥30 就是这么卡住的。
   */
  if (/SYSTEM_ERROR|SYSTEM_BUSY|ACQ\.SYSTEM_ERROR|unknow|unknown|TIMEOUT|NETWORK/i.test(text)) {
    return new AlipayPayoutError("uncertain", `支付宝转账结果未知：${text}`.trim(), opts)
  }
  // 明确「没被受理」= 可以安全用原单号重试，且应当给运营一个重试入口
  if (
    /^isv\.|INVALID|MISSING|PARAM|PERMISSION|FORBIDDEN|UNAUTHORIZED|NOT_ENOUGH|INSUFFICIENT|BALANCE_IS_NOT_ENOUGH|TRANSFER_SCENE|SCENE_NAME|REPORT_INFO|EXCEED|LIMIT_EXCEED|ACCOUNT_NOT_EXIST|PAYEE/i.test(
      text,
    )
  ) {
    return new AlipayPayoutError("rejected", `支付宝拒绝转账：${text}`.trim(), opts)
  }
  return new AlipayPayoutError("uncertain", `支付宝转账失败：${outBizNo} ${text}`.trim(), opts)
}

function mapTransferStatus(status: unknown): AlipayTransferResult["state"] {
  const s = String(status ?? "").trim().toUpperCase()
  if (s === "SUCCESS") return "SUCCESS"
  if (s === "FAIL") return "FAIL"
  // DEALING 与任何未知新枚举都按「处理中」——结果未定，绝不回滚
  return "PROCESSING"
}

/** 发起一笔转账（幂等：同一 outBizNo 重复调用不会重复出款）。 */
export async function createAlipayTransfer(
  input: AlipayTransferInput,
): Promise<AlipayTransferResult> {
  const payout = getAlipayPayoutConfig()
  if (!payout) {
    throw new AlipayPayoutError("not_sent", "支付宝转账未配置（缺 ALIPAY_* 或转账参数）")
  }
  const biz: Record<string, unknown> = {
    out_biz_no: input.outBizNo,
    trans_amount: fenToYuan(input.amountFen),
    product_code: payout.productCode,
    biz_scene: payout.bizScene,
    order_title: input.title ?? "推广佣金",
    remark: input.remark ?? "推广佣金提现",
    payee_info: {
      identity: input.account,
      identity_type: payout.identityType,
      name: input.realName,
    },
  }
  if (payout.sceneId) biz.transfer_scene_id = payout.sceneId
  if (payout.sceneName) biz.transfer_scene_name = payout.sceneName
  if (payout.reportInfos) biz.transfer_scene_report_infos = payout.reportInfos

  const res = await callAlipayApi("alipay.fund.trans.uni.transfer", biz)
  if (res.code !== "10000") throw payoutErrorFromApi(res, input.outBizNo)

  const node = readResponseNode(res.raw, "alipay_fund_trans_uni_transfer_response")
  const failReason = node.fail_reason ?? node.sub_msg ?? null
  return {
    state: mapTransferStatus(node.status),
    orderId: node.order_id ? String(node.order_id) : null,
    payFundOrderId: node.pay_fund_order_id ? String(node.pay_fund_order_id) : null,
    failReason: failReason ? String(failReason) : null,
  }
}

/**
 * 按商户单号查单（对账用）。
 *
 * 「交易不存在」是**未知**而不是失败：可能是查询比受理快，也可能是单号根本
 * 没发出去。返回 PROCESSING 让上层继续查，不要据此回滚。
 */
export async function queryAlipayTransfer(outBizNo: string): Promise<AlipayTransferResult> {
  const payout = getAlipayPayoutConfig()
  if (!payout) {
    throw new AlipayPayoutError("not_sent", "支付宝转账未配置（缺 ALIPAY_* 或转账参数）")
  }
  const res = await callAlipayApi("alipay.fund.trans.common.query", {
    out_biz_no: outBizNo,
    product_code: payout.productCode,
    biz_scene: payout.bizScene,
  })
  if (res.code !== "10000") {
    const err = payoutErrorFromApi(res, outBizNo)
    // 查不到单：交给对账层决定「再等等」还是「可以重发」，这里只如实上报 NOT_EXIST。
    // 不能直接返回 PROCESSING —— 那等于把「从未发出」永久伪装成「在途」。
    if (/TRADE_NOT_EXIST|交易不存在|NOT_EXIST|ORDER_NOT_EXIST/i.test(`${res.subCode ?? ""} ${res.subMsg ?? ""}`)) {
      return { state: "NOT_EXIST" }
    }
    throw err
  }
  const node = readResponseNode(res.raw, "alipay_fund_trans_common_query_response")
  const failReason = node.fail_reason ?? node.sub_msg ?? null
  return {
    state: mapTransferStatus(node.status),
    orderId: node.order_id ? String(node.order_id) : null,
    payFundOrderId: node.pay_fund_order_id ? String(node.pay_fund_order_id) : null,
    failReason: failReason ? String(failReason) : null,
  }
}
