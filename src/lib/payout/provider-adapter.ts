import {
  createAuthorizedTransfer,
  createTransferBill,
  isWeChatPayConfigured,
  queryTransferBill,
  type TransferBillQueryResult,
  type TransferBillResult,
} from "@/lib/wechat-pay"
import {
  createAlipayTransfer,
  isAlipayPayoutConfigured,
  queryAlipayTransfer,
  type AlipayTransferResult,
} from "@/lib/alipay"

export type PayoutProvider = "wechat" | "alipay"

export interface PayoutTransferInput {
  /** 微信转账必需；支付宝不使用。 */
  appId: string
  outBillNo: string
  amount: number
  remark: string
  notifyUrl: string
  /** 收款账号：微信 openid / 支付宝登录号（手机号或邮箱）。 */
  account: string | null
  /** 支付宝强制校验的收款人实名；微信不需要。 */
  realName?: string | null
  authorization?: { authorizationId: string | null; outAuthorizationNo: string | null } | null
}

export interface PayoutTransferResult {
  state: string
  transferBillNo?: string | null
  packageInfo?: string | null
  failReason?: string | null
}

export interface PayoutProviderAdapter {
  readonly provider: PayoutProvider
  create(input: PayoutTransferInput): Promise<PayoutTransferResult>
  query(outBillNo: string): Promise<PayoutTransferResult>
}

function normalizeWechat(result: TransferBillResult): PayoutTransferResult {
  return {
    state: result.state,
    transferBillNo: result.transferBillNo || null,
    packageInfo: result.packageInfo || null,
    failReason: null,
  }
}

function normalizeWechatQuery(result: TransferBillQueryResult): PayoutTransferResult {
  return {
    state: result.state,
    transferBillNo: result.transferBillNo || null,
    packageInfo: null,
    failReason: result.failReason || null,
  }
}

export class WechatPayoutAdapter implements PayoutProviderAdapter {
  readonly provider = "wechat" as const

  async create(input: PayoutTransferInput): Promise<PayoutTransferResult> {
    if (!input.account) throw new Error("wechat_recipient_missing")
    if (input.authorization?.authorizationId || input.authorization?.outAuthorizationNo) {
      return normalizeWechat(await createAuthorizedTransfer({
        appId: input.appId,
        outBillNo: input.outBillNo,
        authorizationId: input.authorization.authorizationId,
        outAuthorizationNo: input.authorization.outAuthorizationNo,
        amount: input.amount,
        remark: input.remark,
      }))
    }
    return normalizeWechat(await createTransferBill({
      appId: input.appId,
      outBillNo: input.outBillNo,
      openid: input.account,
      amount: input.amount,
      remark: input.remark,
      notifyUrl: input.notifyUrl,
    }))
  }

  async query(outBillNo: string): Promise<PayoutTransferResult> {
    return normalizeWechatQuery(await queryTransferBill(outBillNo))
  }
}

/**
 * 支付宝出款适配器。
 *
 * 与微信的差异（都是钱层面的，改之前先读）：
 *   · 没有「用户确认收款」这一步 —— 发起即入账，所以不存在 packageInfo，
 *     也不能像微信那样把 WAIT_USER_CONFIRM 当作待确认；
 *   · 收款人必须是已实名的支付宝账户，`realName` 与账号实名不一致时
 *     支付宝会直接拒绝（rejected，钱没动，可安全回滚）；
 *   · 没有异步通知，对账只能靠按单号查（`query`）。
 */
export class AlipayPayoutAdapter implements PayoutProviderAdapter {
  readonly provider = "alipay" as const

  async create(input: PayoutTransferInput): Promise<PayoutTransferResult> {
    if (!input.account) throw new Error("alipay_recipient_missing")
    if (!input.realName) throw new Error("alipay_recipient_name_missing")
    const result = await createAlipayTransfer({
      outBizNo: input.outBillNo,
      amountFen: input.amount,
      account: input.account,
      realName: input.realName,
      remark: input.remark,
    })
    return normalizeAlipay(result)
  }

  async query(outBillNo: string): Promise<PayoutTransferResult> {
    return normalizeAlipay(await queryAlipayTransfer(outBillNo))
  }
}

function normalizeAlipay(result: AlipayTransferResult): PayoutTransferResult {
  return {
    // 支付宝只有 SUCCESS/FAIL/PROCESSING 三态，PROCESSING 与微信的
    // ACCEPTED/TRANSFERING 同属「在飞」，聚合逻辑（split-state）一视同仁。
    state: result.state,
    transferBillNo: result.payFundOrderId ?? result.orderId ?? null,
    packageInfo: null,
    failReason: result.failReason ?? null,
  }
}

export function getPayoutProviderAdapter(provider: PayoutProvider): PayoutProviderAdapter {
  return provider === "wechat" ? new WechatPayoutAdapter() : new AlipayPayoutAdapter()
}

/**
 * 通道级「能不能出款」判断（不含额度、不含渠道开关）。
 *
 * 微信还额外要求 appId + 转账回调地址（在 execute.transferConfig 里校验），
 * 这里只判最底层的前置条件，调用方按需再叠加。
 */
export function isPayoutProviderConfigured(provider: PayoutProvider): boolean {
  return provider === "alipay" ? isAlipayPayoutConfigured() : isWeChatPayConfigured()
}
