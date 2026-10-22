import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"
import { shouldSendMoneySms, yuan } from "@/lib/notices"
import { FREQUENCY } from "@/lib/lifecycle-scenarios"

/**
 * 站内通知 + 钱相关短信的契约。
 *
 * 决策背景：微信模板消息限制太严（认证服务号、逐类申请、只能服务通知、必须关注
 * 公众号），所以先做零依赖的站内收件箱；短信只给**两条钱相关**的通知兜底，
 * 并复用主动触达那套 24h 冷却 + 每周 2 条。
 */

const ROOT = process.cwd()
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), "utf8")
function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1")
}

describe("钱相关短信的频控（复用主动触达口径）", () => {
  const now = new Date("2026-10-17T12:00:00+08:00")

  it("从未发过 → 允许", () => {
    expect(shouldSendMoneySms({ lastSentAt: null, sentInWindow: 0, now })).toEqual({ allowed: true })
  })

  it("24h 内已经发过 → 冷却拒绝", () => {
    const r = shouldSendMoneySms({
      lastSentAt: new Date(now.getTime() - 2 * 60 * 60 * 1000),
      sentInWindow: 1,
      now,
    })
    expect(r.allowed).toBe(false)
    if (!r.allowed) expect(r.reason).toBe("cooldown")
  })

  it("窗口内已发满每周上限 → 周上限拒绝", () => {
    const r = shouldSendMoneySms({
      lastSentAt: new Date(now.getTime() - 48 * 60 * 60 * 1000),
      sentInWindow: FREQUENCY.maxPerWeek,
      now,
    })
    expect(r.allowed).toBe(false)
    if (!r.allowed) expect(r.reason).toBe("weekly_cap")
  })

  it("冷却过了、也没到周上限 → 允许", () => {
    const r = shouldSendMoneySms({
      lastSentAt: new Date(now.getTime() - (FREQUENCY.cooldownHours + 1) * 60 * 60 * 1000),
      sentInWindow: 1,
      now,
    })
    expect(r.allowed).toBe(true)
  })
})

describe("金额格式化", () => {
  it("分 → ¥x.xx（与其它页面的 fmt 口径一致）", () => {
    expect(yuan(0)).toBe("¥0.00")
    expect(yuan(9950)).toBe("¥99.50")
    expect(yuan(1)).toBe("¥0.01")
  })
})

describe("通知绝不会把资金路径带崩", () => {
  const notices = stripComments(read("src/lib/notices.ts"))

  it("pushNotice 内部吞掉所有异常，只打日志", () => {
    expect(notices).toMatch(/catch \(e\) \{[\s\S]{0,200}console\.error\("\[notices\] 站内通知写入失败/)
    // 没有 rethrow
    expect(notices).not.toMatch(/catch \(e\) \{[\s\S]{0,200}throw /)
  })

  it("模板未配置 / 没手机号 记 skipped，不记 failed（避免日志噪声）", () => {
    expect(notices).toContain('"ALIYUN_SMS_MONEY_TEMPLATE_CODE 未配置"')
    expect(notices).toContain('"用户没有手机号"')
    expect(notices).toMatch(/mark\("skipped"/)
  })
})

describe("触发点接线", () => {
  it("好友注册 → 通知邀请人（含对方得 N 天，天数来自 INVITE_REGISTER_DAYS）", () => {
    const invite = stripComments(read("src/lib/auth/invite.ts"))
    expect(invite).toContain('kind: "invite_registered"')
    expect(invite).toContain("INVITE_REGISTER_DAYS")
    expect(invite).toContain('link: "/home/partner"')
  })

  it("佣金入账 → 通知推广员 + 一条短信（钱相关）", () => {
    const sub = stripComments(read("src/lib/subscription.ts"))
    expect(sub).toContain('kind: "commission_earned"')
    expect(sub).toContain("smsMoney: { type:")
    // 写在 insert 成功之后：内部才能证明钱真的记上了
    expect(sub.indexOf('kind: "commission_earned"')).toBeGreaterThan(
      sub.indexOf("await db.insert(partnerCommissions)"),
    )
  })

  it("提现三态各有通知，只有『已到账』额外发短信", () => {
    // 提现改成 T+1 后，三态分散在两个文件：
    //   · 提交/待审核 → api/partner/withdraw（withdraw_review）
    //   · 到账/驳回   → api/admin/withdrawals/[id]/decision（withdraw_paid / withdraw_failed）
    const route = stripComments(read("src/app/api/partner/withdraw/route.ts"))
    const decision = stripComments(read("src/app/api/admin/withdrawals/[id]/decision/route.ts"))
    expect(route).toContain('kind: "withdraw_review"')
    expect(decision).toContain('kind: "withdraw_paid"')
    expect(decision).toContain('kind: "withdraw_failed"')

    // 只有到账那条带 smsMoney，且必须紧跟在 withdraw_paid 的 pushNotice 里
    const paidIdx = decision.indexOf('kind: "withdraw_paid"')
    const smsIdx = decision.indexOf('smsMoney: { type: "提现已到账"')
    expect(paidIdx).toBeGreaterThan(-1)
    expect(smsIdx).toBeGreaterThan(paidIdx)
    expect(smsIdx).toBeLessThan(paidIdx + 400)

    // 驳回那条不带短信
    const failedIdx = decision.indexOf('kind: "withdraw_failed"')
    expect(failedIdx).toBeGreaterThan(-1)
    expect(decision.slice(failedIdx, failedIdx + 400)).not.toContain("smsMoney")
  })

  it("抵扣退款回扣时补一条 debt_offset，退款产生欠款时补 debt_created", () => {
    const route = stripComments(read("src/app/api/partner/withdraw/route.ts"))
    expect(route).toContain('kind: "debt_offset"')
    const sub = stripComments(read("src/lib/subscription.ts"))
    expect(sub).toContain('kind: "debt_created"')
  })
})
