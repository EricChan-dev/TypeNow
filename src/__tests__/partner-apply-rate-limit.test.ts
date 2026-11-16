import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

const route = readFileSync("src/app/api/partner/apply/route.ts", "utf8")

/**
 * 「免费申请开通推广权益」是这条合规逻辑的支点：必须存在一条真实可走的
 * 不付费路径。任何掐秒额度都会把它变成「理论上能走、实际上被卡住」。
 *
 * 2026-11-16 之前这里有 `checkRateLimit(..., 2, 3600_000)`，而且记账发生在
 * 校验之前——用户补了两遍材料就被回「请 60 分钟后再试」，一次都没提交成功。
 * 用户明确要求删掉限流，这里钉住它不要被顺手加回来。
 */
describe("免费申请合伙人：不做提交限流", () => {
  it("接口里没有限流调用", () => {
    // 注释里会提到这次被删掉的调用，所以只匹配「真的调用」的写法
    expect(route).not.toMatch(/=\s*checkRateLimit\(/)
    expect(route).not.toContain("@/lib/rate-limit")
  })

  it("不会因为提交次数返回 429", () => {
    expect(route).not.toContain("429")
    expect(route).not.toContain("Retry-After")
    expect(route).not.toContain("提交过于频繁")
  })

  it("防滥用仍然靠登录 + 邀请码 + 服务端校验", () => {
    expect(route).toContain("NEED_INVITE_CODE")
    expect(route).toContain("identityStorageConfigured()")
    expect(route).toContain("PARTNER_APPLY_NOTE_MIN")
    expect(route).toContain("PARTNER_APPLY_IMAGE_MAX_COUNT")
  })
})
