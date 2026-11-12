import { describe, expect, it } from "vitest"
import { AlipayPayoutAdapter, getPayoutProviderAdapter, WechatPayoutAdapter } from "@/lib/payout/provider-adapter"

describe("payout provider adapter boundary", () => {
  it("selects independent adapters by persisted provider", () => {
    expect(getPayoutProviderAdapter("wechat")).toBeInstanceOf(WechatPayoutAdapter)
    expect(getPayoutProviderAdapter("alipay")).toBeInstanceOf(AlipayPayoutAdapter)
  })

  it("never routes disabled Alipay payout through WeChat", async () => {
    const adapter = new AlipayPayoutAdapter()
    await expect(adapter.create({
      appId: "",
      outBillNo: "WDTEST",
      amount: 1000,
      remark: "推广佣金提现",
      notifyUrl: "",
      account: "alipay@example.com",
    })).rejects.toThrow("alipay_payout_adapter_not_configured")
    await expect(adapter.query("WDTEST")).rejects.toThrow("alipay_payout_adapter_not_configured")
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
