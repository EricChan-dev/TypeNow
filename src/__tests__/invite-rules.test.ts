/**
 * 邀请有礼规则层（src/lib/invite-rules.ts）。
 *
 * 这里看住三件容易在改动中被无声破坏的事：
 *   1. 受邀注册的天数 与 首购奖励 是两档不同的规则，不能互相串；
 *   2. **没有归因窗口**：2026-11 起邀请关系终身有效，任何「N 天内」的判定都不许回来；
 *   3. partner（终身会员）不参与天数制。
 *
 * 数值沿革：
 *   - 2026-09-29 收紧（注册 7→5；年卡 30/20→7/7；月卡 5/3→3/3）——
 *     原值一次年卡首购就送出 50 天会员，会让「拉人」比「卖课」更划算。
 *   - 2026-11 用户决策：注册 5→3（= 普通注册的 TRIAL_DAYS，不再因走邀请链接多拿），
 *     首购**只有邀请人**得天数（3 / 7），被邀请人不再叠送。
 *   - 2026-11 用户决策：取消 30 天归因窗口，邀请关系终身有效。
 *
 * 断言尽量引用常量，避免下次调数值时漏改。
 */
import { describe, it, expect } from "vitest"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import {
  INVITE_REGISTER_DAYS,
  INVITE_REGISTER_INVITER_DAYS,
  purchaseReward,
  inviteTrialExpiryFrom,
} from "@/lib/invite-rules"
import { TRIAL_DAYS } from "@/lib/trial-days"

const DAY_MS = 24 * 60 * 60 * 1000

describe("常量", () => {
  it("受邀注册 3 天；窗口常量已删除（2026-11 取消 30 天归因窗口）", () => {
    expect(INVITE_REGISTER_DAYS).toBe(3)
  })

  it("受邀注册与主动领取**同额** —— 走邀请链接不再多拿天数", () => {
    // 2026-11 用户决策：好友注册「还是得到三天体验会员，就和普通注册一样」。
    // 反向约束（必须更长）曾在 2026-09-29 ~ 2026-10 生效，现已作废。
    expect(INVITE_REGISTER_DAYS).toBe(TRIAL_DAYS)
  })

  it("邀请人注册档为 0 —— 不按人头给奖励", () => {
    // 2026-10-24 改回 0（此前是 1 天/人、无上限）。
    // 理由：按发展人员数量计酬是《禁止传销条例》第七条(二)「拉人头」的构成要件，
    // 而它又与「付 ¥699 取得推广资格」叠在一起，形成「交费拿资格 + 按人头计酬」
    // 的完整链条。佣金制按成交金额分成，不受影响。
    expect(INVITE_REGISTER_INVITER_DAYS).toBe(0)
  })
})

describe("purchaseReward", () => {
  it("年卡比月卡多（引导推广年卡）", () => {
    const yearly = purchaseReward("yearly")!
    const monthly = purchaseReward("monthly")!
    expect(yearly.inviterDays).toBeGreaterThan(monthly.inviterDays)
  })

  it("年卡 7 天", () => {
    expect(purchaseReward("yearly")).toEqual({ inviterDays: 7 })
  })

  it("月卡与季卡都是 3 天", () => {
    expect(purchaseReward("monthly")).toEqual({ inviterDays: 3 })
    expect(purchaseReward("quarterly")).toEqual({ inviterDays: 3 })
  })

  it("只奖励邀请人一侧 —— 被邀请人首购不再得天数（2026-11 用户决策）", () => {
    // 曾经是「双方对称」，本用例专门反向锁定：奖励对象里不能再出现第二个受益方。
    for (const plan of ["monthly", "quarterly", "yearly"]) {
      const r = purchaseReward(plan)!
      expect(Object.keys(r)).toEqual(["inviterDays"])
      expect(r.inviterDays).toBeGreaterThan(0)
    }
  })

  it("partner（终身会员）不参与天数制", () => {
    expect(purchaseReward("partner")).toBeNull()
  })

  it("未知套餐返回 null，不抛异常", () => {
    expect(purchaseReward("")).toBeNull()
    expect(purchaseReward("lifetime")).toBeNull()
  })
})

describe("归因窗口已取消（邀请关系终身有效）", () => {
  it("**源码断言**：首购发放不再按注册时间卡窗口", () => {
    const rules = readFileSync(join(process.cwd(), "src/lib/invite-rules.ts"), "utf8")
    const award = readFileSync(join(process.cwd(), "src/lib/auth/invite.ts"), "utf8")
    // 常量与判定函数都不能再存在 —— 留着就会有人再接回去
    expect(rules).not.toContain("INVITE_ATTRIBUTION_DAYS")
    expect(rules).not.toContain("isWithinAttributionWindow")
    expect(award).not.toContain("isWithinAttributionWindow")
    // 也不许换个写法重新按天数判断（createdAt 已不在 select 里）
    expect(award).not.toMatch(/createAt|createdAt/)
    expect(award).not.toMatch(/30\s*\*\s*24\s*\*\s*60\s*\*\s*60\s*\*\s*1000/)
  })
})

describe("inviteTrialExpiryFrom", () => {
  it("正好 INVITE_REGISTER_DAYS 天之后", () => {
    const base = 1_700_000_000_000
    expect(inviteTrialExpiryFrom(base).getTime()).toBe(base + INVITE_REGISTER_DAYS * DAY_MS)
  })

  it("与主动领取同额 —— 受邀不再多拿天数", () => {
    const base = Date.UTC(2026, 8, 26)
    expect(inviteTrialExpiryFrom(base).getTime()).toBe(base + TRIAL_DAYS * DAY_MS)
  })
})
