import { describe, expect, it } from "vitest"
import {
  buildTransferBillBody,
  newTransferOutBillNo,
  transferNotifyUrl,
} from "@/lib/wechat-pay"
import {
  billAwaitingUserConfirm,
  classifyTransferBillState,
  isBillConfirmStale,
} from "@/lib/withdraw-safety"

describe("新版商家转账单", () => {
  it("生成只含数字和字母的商户单号", () => {
    const value = newTransferOutBillNo()
    expect(value).toMatch(/^[A-Za-z0-9]{1,32}$/)
  })

  it("构建现金营销场景的固定报备字段", () => {
    const body = buildTransferBillBody({
      appId: "wx123",
      outBillNo: "WDABC123",
      openid: "openid",
      amount: 10,
      remark: "推广佣金提现",
      notifyUrl: "https://typenow.cn/api/wechat/transfer-notify",
    })
    expect(body).toMatchObject({
      appid: "wx123",
      out_bill_no: "WDABC123",
      transfer_scene_id: "1000",
      transfer_amount: 10,
      transfer_remark: "推广佣金提现",
      user_recv_perception: "活动奖励",
    })
    expect(body.transfer_scene_report_infos).toEqual([
      { info_type: "活动名称", info_content: "TypeNow 推广合伙人" },
      { info_type: "奖励说明", info_content: "推广佣金提现" },
    ])
  })

  it("从支付回调地址派生无查询参数的转账回调地址", () => {
    const previous = process.env.WECHAT_PAY_NOTIFY_URL
    process.env.WECHAT_PAY_NOTIFY_URL = "https://typenow.cn/api/payment/notify?legacy=1"
    expect(transferNotifyUrl()).toBe("https://typenow.cn/api/wechat/transfer-notify")
    if (previous === undefined) delete process.env.WECHAT_PAY_NOTIFY_URL
    else process.env.WECHAT_PAY_NOTIFY_URL = previous
  })
})

describe("转账单状态安全判定", () => {
  it("只有 SUCCESS 算到账，FAIL/CANCELLED 才能回滚", () => {
    expect(classifyTransferBillState("SUCCESS")).toBe("completed")
    expect(classifyTransferBillState("FAIL")).toBe("failed_terminal")
    expect(classifyTransferBillState("CANCELLED")).toBe("failed_terminal")
    expect(classifyTransferBillState("PROCESSING")).toBe("in_flight")
    expect(classifyTransferBillState("FUTURE_STATE")).toBe("in_flight")
  })

  it("只有 WAIT_USER_CONFIRM 可以拉起确认页", () => {
    expect(billAwaitingUserConfirm("WAIT_USER_CONFIRM")).toBe(true)
    expect(billAwaitingUserConfirm("TRANSFERING")).toBe(false)
  })

  it("25 小时后才标记待确认单过期", () => {
    const created = new Date("2026-01-01T00:00:00Z")
    expect(isBillConfirmStale(created, created.getTime() + 24 * 3600_000)).toBe(false)
    expect(isBillConfirmStale(created, created.getTime() + 25 * 3600_000 + 1)).toBe(true)
  })
})
