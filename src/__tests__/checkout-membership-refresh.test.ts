import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
describe("支付成功刷新会员", () => {
  it("服务端确认支付后刷新布局，保留收据", () => {
    const source = readFileSync("src/app/home/checkout/CheckoutClient.tsx", "utf8")
    const paid = source.slice(source.indexOf('if (data.status === "paid")'), source.indexOf('// 单次失败'))
    expect(paid).toContain("router.refresh()")
    expect(paid).toContain("setReceipt(")
  })
  it("首页重新获得焦点时刷新会员资料而不只是练习统计", () => {
    const source = readFileSync("src/components/home/HomeClientA.tsx", "utf8")
    const refresh = source.slice(source.indexOf("const refresh = () =>"), source.indexOf('// Animation'))
    expect(refresh).toContain("fetchMe()")
  })
})
