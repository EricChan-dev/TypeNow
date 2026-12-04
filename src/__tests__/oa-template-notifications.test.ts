/**
 * 交易/服务类模板消息：ID 与字段必须和公众号后台模板一致。
 *
 * 字段名不是随便起的：2026-10-24 用 `get_all_private_template` 拉过真实模板，
 * 比如「提现成功通知」是 amount1/time7/character_string5/thing8 ——
 * 之前代码发的是 first/keyword1，线上必然参数错误。
 */
import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"

const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), "utf8")
const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "")

const oa = strip(read("src/lib/oa-notify.ts"))
const payout = strip(read("src/lib/payout/execute.ts"))
const payment = strip(read("src/app/api/payment/notify/route.ts"))
const subscription = strip(read("src/lib/subscription.ts"))
const feedback = strip(read("src/app/api/feedback/route.ts"))
const feedbackAdmin = strip(read("src/app/api/admin/feedback/[id]/route.ts"))
const decision = strip(read("src/app/api/admin/withdrawals/[id]/decision/route.ts"))
const dispose = strip(read("src/app/api/admin/withdrawals/[id]/dispose/route.ts"))

describe("模板字段映射", () => {
  it("提现成功模板按后台字段发送，不再用 first/keyword", () => {
    expect(oa).toContain("j6sGztv7HT5lTTA_1aHwe2O9tVXwKNviSbROvS_FfEg")
    expect(oa).toContain("amount1: templateAmount(amountFen)")
    expect(oa).toContain("time7: templateTime(at)")
    expect(oa).toContain("character_string5: cs(billNo")
    expect(oa).toContain("thing8: thing(")
    expect(payout).not.toContain("first: \"提现成功通知\"")
    expect(payout).not.toContain("keyword1:")
  })

  it("提现失败 / 支付成功 / 结算成功 的字段齐全", () => {
    expect(oa).toContain("time2: templateTime(at)")
    expect(oa).toContain("amount4: templateAmount(amountFen)")
    expect(oa).toContain("time6: templateTime(at)")
    expect(oa).toContain("character_string2: cs(input.orderNo)")
    expect(oa).toContain("thing3: thing(input.product)")
    expect(oa).toContain("amount9: templateAmount(input.amountFen)")
    expect(oa).toContain("thing13: thing(payer)")
    expect(oa).toContain("thing6: thing(input.typeLabel)")
    expect(oa).toContain("thing17: thing(input.product)")
  })
})

describe("事件接线", () => {
  it("支付成功只在 pending→paid 的激活路径发送", () => {
    expect(payment).toContain("notifyPaymentSuccess(existing.userId")
    // 幂等分支（affectedRows===0）直接 return，不会重复发
    expect(payment).toMatch(/affectedRows\(updateResult\) === 0[\s\S]{0,900}?return NextResponse\.json/)
  })

  it("佣金入账发结算成功模板", () => {
    expect(subscription).toContain("notifyCommissionSettled(partner.id")
    expect(subscription).toContain("COMMISSION_TYPE_LABELS[isFirst ? \"first\" : \"renewal\"]")
  })

  it("提现失败在驳回/处置失败时发，到账在 mark_paid/confirm_paid 时发", () => {
    expect(decision).toContain("notifyWithdrawFailed(")
    expect(dispose).toContain("notifyWithdrawFailed(")
    expect(decision).toContain("notifyPaid(")
    expect(dispose).toContain("notifyPaid(")
  })

  it("反馈提交不发受理模板，仅管理员 resolved 时发处理结果", () => {
    expect(feedback).not.toContain("notifyFeedbackAccepted(")
    expect(feedbackAdmin).toContain("notifyFeedbackResolved(row.userId")
    expect(feedbackAdmin).toContain('nextStatus === "resolved"')
  })
})

describe("到期触达渠道", () => {
  it("月/季卡仅到期前 1 天走短信兜底，前 3 天与体验会员不发短信；体验到期后 48h 内可发客服消息", async () => {
    const { findScenario } = await import("@/lib/lifecycle-scenarios")
    expect(findScenario("trial_expiring_24h")?.channels).not.toContain("sms")
    expect(findScenario("monthly_expiring_3d")?.channels).not.toContain("sms")
    expect(findScenario("monthly_expiring_1d")?.channels).toContain("sms")
    const trial = findScenario("trial_expired_1d")
    expect(trial?.channels).toContain("customer_service")
    expect(trial?.window).toEqual({ from: 0, to: 48 })
    const upcoming = findScenario("trial_expiring_24h")
    expect(upcoming?.channels).toEqual(["template", "customer_service"])
    expect(upcoming?.window).toEqual({ from: -48, to: 0 })
    expect(findScenario("registered_no_trial")?.channels).toContain("customer_service")
  })
})
