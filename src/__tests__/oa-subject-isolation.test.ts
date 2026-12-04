import { afterEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({ lookup: vi.fn(), send: vi.fn() }))
vi.mock("@/lib/oa-notify", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/oa-notify")>()
  return { ...original, getOAOpenid: mocks.lookup }
})
vi.mock("@/lib/db", () => ({ db: { select: () => ({ from: () => ({ where: () => ({ limit: async () => [{ openid: "synthetic", appId: "app", name: "Name" }] }) }) }) } }))
vi.mock("@/lib/wechat", () => ({
  sendOATemplateMessage: mocks.send,
  isWeChatOAConfigured: () => true,
  sendOACustomerMessage: vi.fn(),
}))
import { notifyAwaitingConfirm } from "@/lib/payout/execute"
import { notifyWithdrawPaid, notifyWithdrawFailed, notifyPaymentSuccess, notifyCommissionSettled, notifyFeedbackAccepted, notifyFeedbackResolved } from "@/lib/oa-notify"
import { usableChannels } from "@/lib/notify"
import { findScenario } from "@/lib/lifecycle-scenarios"
import { resolveOASubject, NEW_OA_TEMPLATE_IDS, NEW_OA_TEMPLATE_FIELDS } from "@/lib/oa-template-subject"

const target = { userId: "u", openid: "synthetic", openidAppId: "app", phone: "123", nickname: null, optOutAt: null }
afterEach(() => { vi.unstubAllEnvs(); vi.clearAllMocks() })
describe("OA subject isolation", () => {
  it("defaults only absent or blank selectors to legacy", () => {
    expect([undefined, "", "  ", "legacy", "new", "NEW"].map(resolveOASubject)).toEqual(["legacy", "legacy", "legacy", "legacy", "new", "invalid"])
    expect(Object.values(NEW_OA_TEMPLATE_IDS)).toHaveLength(7)
  })
  it("blocks every transaction notification for an unknown selector", async () => {
    vi.stubEnv("WECHAT_OA_SUBJECT", "typo")
    vi.stubEnv("WECHAT_OA_APP_ID", "app")
    await Promise.all([
      notifyWithdrawPaid("u", 100, "bill"), notifyWithdrawFailed("u", 100, "bill"),
      notifyPaymentSuccess("u", { orderNo: "bill", product: "product", amountFen: 100 }),
      notifyCommissionSettled("u", { amountFen: 100, typeLabel: "x", product: "product" }),
      notifyFeedbackAccepted("u", "product"), notifyFeedbackResolved("u", "product"),
    ])
    expect(mocks.send).not.toHaveBeenCalled()
  })
  it("new subject sends its own template ids with exactly the verified field keys", async () => {
    vi.stubEnv("WECHAT_OA_SUBJECT", "new")
    vi.stubEnv("WECHAT_OA_APP_ID", "app")
    const at = new Date("2026-11-17T02:03:04Z")
    await Promise.all([
      notifyPaymentSuccess("u", { orderNo: "order-1", product: "年卡会员", amountFen: 9900, method: "alipay", paidAt: at }),
      notifyWithdrawPaid("u", 12345, "bill-1", at, "alipay"),
      notifyWithdrawFailed("u", 678, "bill-2", at),
    ])
    // 结算 / 反馈在新主体没有模板：不能为了"别空着"去借别的模板，只能不发。
    await Promise.all([
      notifyCommissionSettled("u", { amountFen: 100, typeLabel: "x", product: "product" }),
      notifyFeedbackAccepted("u", "product"),
      notifyFeedbackResolved("u", "product"),
    ])

    const calls = mocks.send.mock.calls.map(([openid, templateId, data]) => ({ openid, templateId, data }))
    expect(calls).toHaveLength(3)
    const byTemplate = new Map(calls.map((c) => [c.templateId, c.data]))
    expect(byTemplate.has(NEW_OA_TEMPLATE_IDS.paymentSuccess)).toBe(true)
    expect(byTemplate.has(NEW_OA_TEMPLATE_IDS.withdrawPaid)).toBe(true)
    expect(byTemplate.has(NEW_OA_TEMPLATE_IDS.withdrawFailed)).toBe(true)

    for (const [event, templateId] of Object.entries({
      paymentSuccess: NEW_OA_TEMPLATE_IDS.paymentSuccess,
      withdrawPaid: NEW_OA_TEMPLATE_IDS.withdrawPaid,
      withdrawFailed: NEW_OA_TEMPLATE_IDS.withdrawFailed,
    }) as [keyof typeof NEW_OA_TEMPLATE_FIELDS, string][]) {
      // 精确比对键集合：多一个字段微信也可能整条拒发，少一个则是空字段。
      expect(Object.keys(byTemplate.get(templateId)!).sort()).toEqual(
        [...NEW_OA_TEMPLATE_FIELDS[event]].sort(),
      )
    }

    expect(byTemplate.get(NEW_OA_TEMPLATE_IDS.paymentSuccess)).toMatchObject({
      character_string2: "order-1",
      thing3: "年卡会员",
      amount4: "99.00元",
      phrase5: "支付宝",
      time6: "2026-11-17 10:03:04",
    })
    expect(byTemplate.get(NEW_OA_TEMPLATE_IDS.withdrawPaid)).toMatchObject({
      amount1: "123.45元",
      thing2: "支付宝账户",
      time3: "2026-11-17 10:03:04",
    })
    expect(byTemplate.get(NEW_OA_TEMPLATE_IDS.withdrawFailed)).toMatchObject({
      time2: "2026-11-17 10:03:04",
      amount4: "6.78元",
      character_string5: "bill-2",
    })
    // 旧主体的字段键绝不能漏进新模板载荷。
    for (const data of byTemplate.values()) {
      expect(data).not.toHaveProperty("amount9")
      expect(data).not.toHaveProperty("thing13")
      expect(data).not.toHaveProperty("time7")
    }
  })
  it("legacy subject keeps its original ids and payloads", async () => {
    vi.stubEnv("WECHAT_OA_SUBJECT", "legacy")
    vi.stubEnv("WECHAT_OA_APP_ID", "app")
    await notifyPaymentSuccess("u", { orderNo: "order-1", product: "年卡会员", amountFen: 9900 })
    expect(mocks.send).toHaveBeenCalledTimes(1)
    const [openid, templateId, data] = mocks.send.mock.calls[0]
    expect(openid).toBe("synthetic")
    expect(templateId).toBe("QLl26QIW6gja1M2EVpLKZ5tuebSE1DkERT4JUAkpbiY")
    expect(data).toMatchObject({ character_string2: "order-1", amount9: "99.00元", thing13: "Name" })
    expect(data).not.toHaveProperty("amount4")
    expect(data).not.toHaveProperty("phrase5")
  })
  it.each(["new", "typo"])("blocks direct withdrawal confirmation for %s before lookup", async (subject) => {
    vi.stubEnv("WECHAT_OA_SUBJECT", subject)
    await notifyAwaitingConfirm("u", 100, "bill")
    expect(mocks.lookup).not.toHaveBeenCalled()
    expect(mocks.send).not.toHaveBeenCalled()
  })
  it("preserves legacy confirmation and contains lookup or transport failures", async () => {
    vi.stubEnv("WECHAT_OA_SUBJECT", "legacy")
    mocks.lookup.mockResolvedValueOnce("synthetic").mockRejectedValueOnce(new Error("secret"))
    mocks.send.mockResolvedValueOnce({ ok: true })
    await notifyAwaitingConfirm("u", 123, "bill")
    expect(mocks.send).toHaveBeenCalledWith("synthetic", "YZ0KYLLZFIUU1AEGGZNw3cO5go-4qJjKuFbtRoADeZw", { character_string2: "bill", amount6: "1.23元" }, expect.stringContaining("/home/partner?confirm=1"))
    await expect(notifyAwaitingConfirm("u", 123, "bill")).resolves.toBeUndefined()
  })
  it("resolves OA subject by user domain origin (miaoxueshe -> new, typenow -> legacy)", async () => {
    const { resolveOASubjectForOrigin } = await import("@/lib/oa-template-subject")
    expect(resolveOASubjectForOrigin("https://miaoxueshe.cn", "legacy")).toBe("new")
    expect(resolveOASubjectForOrigin("https://www.miaoxueshe.cn", "legacy")).toBe("new")
    expect(resolveOASubjectForOrigin("https://typenow.cn", "new")).toBe("legacy")
    expect(resolveOASubjectForOrigin("https://www.typenow.cn", "new")).toBe("legacy")
    expect(resolveOASubjectForOrigin("http://localhost:3000", "new")).toBe("new")
    expect(resolveOASubjectForOrigin(null, "legacy")).toBe("legacy")
  })
  it.each([null, "other", ""])("rejects mismatched or missing OA identity %s but keeps SMS", (openidAppId) => {
    const scenario = findScenario("monthly_expiring_1d")!
    vi.stubEnv("WECHAT_OA_SUBJECT", "legacy")
    vi.stubEnv("WECHAT_OA_APP_ID", "app")
    vi.stubEnv(scenario.templateIdEnv!, "legacy-template")
    vi.stubEnv("ALIYUN_SMS_NOTIFY_TEMPLATE_CODE", "sms")
    expect(usableChannels(scenario, { ...target, openidAppId })).toEqual(["sms"])
  })
  it("rejects OA channels when configured appid is missing", () => {
    const scenario = findScenario("monthly_expiring_1d")!
    vi.stubEnv("WECHAT_OA_APP_ID", "")
    vi.stubEnv(scenario.templateIdEnv!, "legacy-template")
    vi.stubEnv("ALIYUN_SMS_NOTIFY_TEMPLATE_CODE", "sms")
    expect(usableChannels(scenario, target)).toEqual(["sms"])
  })
  it.each(["new", "typo"])("removes only lifecycle template channel for %s", (subject) => {
    const scenario = findScenario("trial_expiring_24h")!
    vi.stubEnv(scenario.templateIdEnv!, "legacy-template")
    vi.stubEnv("ALIYUN_SMS_NOTIFY_TEMPLATE_CODE", "sms")
    vi.stubEnv("WECHAT_OA_APP_ID", "app")
    vi.stubEnv("WECHAT_OA_SUBJECT", subject)
    expect(usableChannels(scenario, target)).toEqual(["customer_service"])
    vi.stubEnv("WECHAT_OA_SUBJECT", "legacy")
    expect(usableChannels(scenario, target)).toEqual(["template", "customer_service"])
  })
})
