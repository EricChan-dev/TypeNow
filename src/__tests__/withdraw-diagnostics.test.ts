import { describe, expect, it } from "vitest"
import { diagnoseWithdrawFailure, transferStateLabel } from "@/lib/withdraw-diagnostics"

/**
 * 后台「失败原因 / 该做什么」的归因层。
 *
 * 守两件事：
 *   ① 真实的微信报文能被认出来（下面几条 raw 全部抄自线上库里的
 *      `withdrawal_requests.fail_reason`，不是编的）；
 *   ② 认不出来时**不许编原因** —— 必须落到 unknown 并给"先查单"的兜底动作，
 *      因为一句看似合理的错判会让运营按错的方向处理真钱。
 */
const PROD_NOT_ENOUGH =
  '出款失败：WeChat Pay error 403: {"code":"NOT_ENOUGH","message":"商户运营账户资金不足，充值后可以原单号发起重试，请勿更换商户单号"}'
const PROD_BAD_IP =
  '出款失败：WeChat Pay error 400: {"code":"INVALID_REQUEST","message":"此IP地址不允许调用接口，请按开发指引设置"}'

describe("真实报文 → 归因", () => {
  it("余额不足：归到 balance，必须立刻处理，并抽出错误码", () => {
    const d = diagnoseWithdrawFailure(PROD_NOT_ENOUGH)!
    expect(d.kind).toBe("balance")
    expect(d.urgent).toBe(true)
    expect(d.code).toBe("NOT_ENOUGH")
    expect(d.title).toContain("余额不足")
    expect(d.action).toContain("充值")
    // 原文要保留，运营可能要复制给微信客服
    expect(d.raw).toContain("NOT_ENOUGH")
  })

  it("IP 未加白名单：归到 ip，动作里要指到具体菜单", () => {
    const d = diagnoseWithdrawFailure(PROD_BAD_IP)!
    expect(d.kind).toBe("ip")
    expect(d.urgent).toBe(true)
    expect(d.action).toContain("设置接口安全 IP")
  })

  it("没有商家转账权限 / 场景未报备", () => {
    expect(diagnoseWithdrawFailure('{"code":"NO_AUTH"}')!.kind).toBe("permission")
    expect(diagnoseWithdrawFailure("未传入完整且对应的转账场景报备信息")!.kind).toBe("scene")
  })

  it("收款人账户异常：不需要平台连夜处理，归到 payee 且不标 urgent", () => {
    const d = diagnoseWithdrawFailure('{"code":"USER_ERROR","message":"当前用户状态异常"}')!
    expect(d.kind).toBe("payee")
    expect(d.urgent).toBe(false)
    expect(d.action).toContain("实名")
  })

  it("单号已存在：动作里必须明确写「绝不换号重发」", () => {
    const d = diagnoseWithdrawFailure('{"code":"ALREADY_EXISTS"}')!
    expect(d.kind).toBe("duplicate")
    expect(d.action).toContain("绝不换号重发")
  })

  it("频率超限：可等自动重试，不用人管", () => {
    const d = diagnoseWithdrawFailure("WeChat Pay error 429: FREQUENCY_LIMIT_EXCEED")!
    expect(d.kind).toBe("rate")
    expect(d.urgent).toBe(false)
  })

  it("结果未知：必须先查单，且不许重发新单", () => {
    const d = diagnoseWithdrawFailure("转账结果未知（网络/超时/5xx/验签失败）")!
    expect(d.kind).toBe("unknown_result")
    expect(d.action).toContain("查单")
    expect(d.action).toContain("不要驳回")
  })

  it("验签失败：指向配置漂移而不是资金问题", () => {
    expect(diagnoseWithdrawFailure('{"code":"SIGN_ERROR"}')!.kind).toBe("signature")
  })

  it("微信查不到该单", () => {
    expect(diagnoseWithdrawFailure("微信查不到该转账单")!.title).toContain("查不到")
  })
})

describe("边界：不编原因", () => {
  it("空 / null → 没有诊断（前端渲染占位符）", () => {
    expect(diagnoseWithdrawFailure(null)).toBeNull()
    expect(diagnoseWithdrawFailure("")).toBeNull()
    expect(diagnoseWithdrawFailure("   ")).toBeNull()
  })

  it("认不出来的报文 → unknown，动作是「先查单 + 找微信」", () => {
    const d = diagnoseWithdrawFailure("some brand new vendor error xyz")!
    expect(d.kind).toBe("unknown")
    expect(d.urgent).toBe(true)
    expect(d.action).toContain("查单")
    expect(d.action).toContain("微信支付技术支持")
  })
})

describe("子单状态说人话", () => {
  it("六种微信状态都有中文，且不混淆「失败」与「未发出」", () => {
    expect(transferStateLabel("SUCCESS")).toBe("已到账")
    expect(transferStateLabel("FAIL")).toContain("失败")
    expect(transferStateLabel("CANCELLED")).toContain("撤销")
    expect(transferStateLabel("WAIT_USER_CONFIRM")).toContain("确认")
    expect(transferStateLabel("UNKNOWN")).toContain("查单")
    expect(transferStateLabel("")).toBe("未发出")
    expect(transferStateLabel(null)).toBe("未发出")
  })

  it("小写 / 未知值不炸", () => {
    expect(transferStateLabel("success")).toBe("已到账")
    expect(transferStateLabel("SOMETHING_NEW")).toBe("SOMETHING_NEW")
  })
})
