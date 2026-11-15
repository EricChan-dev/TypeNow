import { describe, expect, it } from "vitest"
import { AlipayPayoutAdapter, getPayoutProviderAdapter, WechatPayoutAdapter } from "@/lib/payout/provider-adapter"

describe("payout provider adapter boundary", () => {
  it("selects independent adapters by persisted provider", () => {
    expect(getPayoutProviderAdapter("wechat")).toBeInstanceOf(WechatPayoutAdapter)
    expect(getPayoutProviderAdapter("alipay")).toBeInstanceOf(AlipayPayoutAdapter)
  })

  it("支付宝单只走支付宝适配器：缺实名/未配置时本地拒绝，绝不落回微信", async () => {
    const adapter = new AlipayPayoutAdapter()
    // 支付宝强制实名：连账号都没给姓名就必须在本地挡住，不能发出去再被拒
    await expect(adapter.create({
      appId: "",
      outBillNo: "WDTEST",
      amount: 1000,
      remark: "推广佣金提现",
      notifyUrl: "",
      account: "alipay@example.com",
    })).rejects.toThrow("alipay_recipient_name_missing")

    await expect(adapter.create({
      appId: "",
      outBillNo: "WDTEST",
      amount: 1000,
      remark: "推广佣金提现",
      notifyUrl: "",
      account: null,
      realName: "张三",
    })).rejects.toThrow("alipay_recipient_missing")

    // 未配置 ALIPAY_* 时，query 也必须显式失败（不是返回空结果被误当成成功）
    const prev = { app: process.env.ALIPAY_APP_ID, key: process.env.ALIPAY_PRIVATE_KEY, pub: process.env.ALIPAY_PUBLIC_KEY }
    delete process.env.ALIPAY_APP_ID
    delete process.env.ALIPAY_PRIVATE_KEY
    delete process.env.ALIPAY_PUBLIC_KEY
    try {
      await expect(adapter.query("WDTEST")).rejects.toThrow("支付宝转账未配置")
    } finally {
      if (prev.app !== undefined) process.env.ALIPAY_APP_ID = prev.app
      if (prev.key !== undefined) process.env.ALIPAY_PRIVATE_KEY = prev.key
      if (prev.pub !== undefined) process.env.ALIPAY_PUBLIC_KEY = prev.pub
    }
  })

  it("rejects a missing WeChat recipient before provider API call", async () => {
    const adapter = new WechatPayoutAdapter()
    await expect(adapter.create({
      appId: "wx",
      outBillNo: "WDTEST",
      amount: 1000,
      remark: "推广佣金提现",
      notifyUrl: "https://example.test/notify",
      account: null,
    })).rejects.toThrow("wechat_recipient_missing")
  })
})
