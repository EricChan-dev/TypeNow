import { describe, it, expect } from "vitest"
import {
  describeSelfReferral,
  detectSelfReferral,
  sameVisitor,
} from "@/lib/referral-guard"

/**
 * 自我邀请防护的判定规则。
 *
 * 要防的场景：一个人用两个账号互邀 —— A 邀请 B，B 买年卡，50% 佣金回到 A。
 * 对平台来说等于凭空蒸发一半收入。
 *
 * 三类信号里只有两类能拿到（见 lib/referral-guard.ts 文件头）：
 *   硬身份（手机号 / 微信 openid）→ 命中即判自我邀请；
 *   弱身份（长期同一浏览器 visitor_id）→ 只用来拦佣金，不拦归因；
 *   同支付工具 → 拿不到（收款走 Native 扫码，回调无 payer openid）。
 */

describe("detectSelfReferral：硬身份", () => {
  it("同一账号 id 直接命中", () => {
    expect(detectSelfReferral({ userId: "u1" }, { userId: "u1" })).toBe("same_user")
  })

  it("手机号忽略 +86 / 空格 / 短横线", () => {
    expect(
      detectSelfReferral({ phone: "+86 138-0000-0000" }, { phone: "13800000000" }),
    ).toBe("same_phone")
  })

  it("openid 相同命中", () => {
    expect(
      detectSelfReferral({ wechatOpenid: "oABC123456789" }, { wechatOpenid: "oABC123456789" }),
    ).toBe("same_openid")
  })

  it("不同身份不误判", () => {
    expect(
      detectSelfReferral(
        { userId: "u1", phone: "13800000000", wechatOpenid: "oAAA111111" },
        { userId: "u2", phone: "13900000000", wechatOpenid: "oBBB222222" },
      ),
    ).toBeNull()
  })

  it("空值/残缺值绝不等于『相同』", () => {
    expect(detectSelfReferral({}, {})).toBeNull()
    // 手机号太短（脏数据）不参与比较，否则两个空串会被判成同一个人
    expect(detectSelfReferral({ phone: "123" }, { phone: "123" })).toBeNull()
    expect(detectSelfReferral({ phone: "" }, { phone: "" })).toBeNull()
    expect(detectSelfReferral({ wechatOpenid: null }, { wechatOpenid: null })).toBeNull()
    // openid 太短同样不参与（dev 假 openid 也比这个长）
    expect(detectSelfReferral({ wechatOpenid: "dev" }, { wechatOpenid: "dev" })).toBeNull()
  })
})

describe("sameVisitor：弱身份（同一浏览器）", () => {
  it("相同 visitor_id 命中", () => {
    expect(sameVisitor({ visitorId: "visitor_abcdef12" }, { visitorId: "visitor_abcdef12" })).toBe(
      true,
    )
  })

  it("取不到就不判（历史账号大量没有 visitor_id）", () => {
    expect(sameVisitor({}, {})).toBe(false)
    expect(sameVisitor({ visitorId: null }, { visitorId: "visitor_abcdef12" })).toBe(false)
    expect(sameVisitor({ visitorId: "" }, { visitorId: "" })).toBe(false)
  })
})

describe("describeSelfReferral：写进风险标记的说明", () => {
  it("说清是哪一类命中、涉及谁、以及佣金被跳过", () => {
    const detail = describeSelfReferral("same_visitor", {
      partnerId: "p1",
      buyerId: "b1",
      orderId: "o1",
    })
    expect(detail).toContain("疑似自我邀请")
    expect(detail).toContain("同一浏览器")
    expect(detail).toContain("partner=p1")
    expect(detail).toContain("buyer=b1")
    expect(detail).toContain("order=o1")
    expect(detail).toContain("佣金未生成")
  })

  it("没有 orderId 也不留空字段", () => {
    const detail = describeSelfReferral("same_phone", { partnerId: "p1", buyerId: "b1" })
    expect(detail).not.toContain("order=")
    expect(detail).toContain("手机号相同")
  })
})
