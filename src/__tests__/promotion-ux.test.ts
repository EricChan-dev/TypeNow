import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"

/**
 * 推广链路的「说人话」契约。
 *
 * 这一批都来自一次链路体检的结论：**机制不缺，缺的是闭环反馈** ——
 * 提现状态漏英文、落地页不说被邀请人能拿 5 天、以及两个会被刷的接口没限流。
 * 组件在 node 环境跑不起来（无 jsdom），沿用仓库惯例做源码文本断言。
 */

const ROOT = process.cwd()
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), "utf8")
function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1")
}

describe("提现流水：状态必须是中文，且 processing 要解释清楚", () => {
  const dash = stripComments(read("src/app/home/partner/PartnerDashboard.tsx"))

  it("三种状态都有中文标签", () => {
    expect(dash).toContain("function withdrawStatusView")
    expect(dash).toContain('"已到账"')
    expect(dash).toContain('"核对中"')
    expect(dash).toContain('"已失败"')
  })

  it("不再把英文状态直接渲染给用户", () => {
    // 以前是 `w.status === "completed" ? "已到账" : w.status`
    expect(dash).not.toMatch(/:\s*w\.status\s*\}/)
  })

  it("processing 明确说是『结果未确认、人工核对、别重复申请』——否则用户以为钱丢了", () => {
    expect(dash).toMatch(/转账结果尚未确认/)
    expect(dash).toMatch(/请勿重复申请/)
  })

  it("失败流水显示 failReason，而不是只给一个红点", () => {
    expect(dash).toContain("w.failReason")
    expect(dash).toContain("原因：")
  })
})

describe("资金与花钱的接口都要限流", () => {
  it("提现按用户限流（5 次/小时），且排在身份校验之后", () => {
    const route = stripComments(read("src/app/api/partner/withdraw/route.ts"))
    expect(route).toContain('"partner-withdraw-user"')
    expect(route).toMatch(/checkRateLimit\("partner-withdraw-user", session\.userId, 5, 3600_000\)/)
    expect(route).toContain("status: 429")
    // 匿名请求不该占桶：限流必须在 isPartner / wechatOpenid 校验之后
    expect(route.indexOf("partner-withdraw-user")).toBeGreaterThan(route.indexOf("请先开通合伙人版"))
  })

  it("查词接口限流（会触发 LLM 兜底，等于按词花钱）", () => {
    const route = stripComments(read("src/app/api/dict/word/route.ts"))
    expect(route).toContain('"dict-word-user"')
    expect(route).toMatch(/checkRateLimit\("dict-word-user", session\.userId, 60, 60_000\)/)
    expect(route).toContain("status: 429")
  })
})

describe("邀请落地页：把权益说出来，并照顾已登录的人", () => {
  const page = stripComments(read("src/app/ref/[code]/page.tsx"))
  const client = stripComments(read("src/app/ref/[code]/RefLandingClient.tsx"))

  it("被邀请人看到的奖励来自 invite-rules，不写死天数", () => {
    expect(client).toContain("INVITE_REGISTER_DAYS")
    expect(client).toMatch(/立得 \{INVITE_REGISTER_DAYS\} 天体验会员/)
    // 天数改口径时落地页必须跟着变，不能出现裸字面量
    expect(client).not.toMatch(/立得 5 天/)
  })

  it("已登录用户看到「邀请码对新注册才有效」，而不是被骗去点注册", () => {
    expect(page).toContain("getSession")
    expect(page).toContain("isLoggedIn={!!session}")
    expect(client).toContain("isLoggedIn")
    expect(client).toContain("邀请奖励只对新注册账号生效")
    expect(client).toContain("进入我的学习")
  })
})
