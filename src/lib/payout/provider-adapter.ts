import {
  createAuthorizedTransfer,
  createTransferBill,
  queryTransferBill,
  type TransferBillQueryResult,
  type TransferBillResult,
} from "@/lib/wechat-pay"

export type PayoutProvider = "wechat" | "alipay"

export interface PayoutTransferInput {
  appId: string
  outBillNo: string
  amount: number
  remark: string
  notifyUrl: string
  account: string | null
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

/** 支付宝商家转账尚未接入时必须显式失败，禁止误送微信 API。 */
export class AlipayPayoutAdapter implements PayoutProviderAdapter {
  readonly provider = "alipay" as const
  async create(_input: PayoutTransferInput): Promise<PayoutTransferResult> {
    throw new Error("alipay_payout_adapter_not_configured")
  }
  async query(_outBillNo: string): Promise<PayoutTransferResult> {
    throw new Error("alipay_payout_adapter_not_configured")
  }
}

export function getPayoutProviderAdapter(provider: PayoutProvider): PayoutProviderAdapter {
  return provider === "wechat" ? new WechatPayoutAdapter() : new AlipayPayoutAdapter()
}
