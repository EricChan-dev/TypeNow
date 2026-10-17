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

describe("提现金额只读（服务端只支持全额）", () => {
  const dash = stripComments(read("src/app/home/partner/PartnerDashboard.tsx"))

  it("不再有可编辑的金额输入框（输小了会被服务端拒，用户以为坏了）", () => {
    expect(dash).not.toContain('type="number"')
    expect(dash).not.toContain("withdrawAmount")
    expect(dash).toContain("全额提现")
  })

  it("提交的金额就是全部可提余额", () => {
    expect(dash).toMatch(/const amount = Math\.round\(data\?\.available \?\? 0\)/)
  })
})

describe("自我邀请防护接在两个产生支出的地方", () => {
  it("佣金写入前判定：硬身份 + 同一浏览器，命中就跳过并留风险标记", () => {
    const sub = stripComments(read("src/lib/subscription.ts"))
    expect(sub).toContain("detectSelfReferral")
    expect(sub).toContain("sameVisitor")
    expect(sub).toContain("partnerRiskFlags")
    expect(sub).toContain('flagType: "self_referral"')
    // 跳过 = 直接 return，不能继续走到 insert(partnerCommissions)
    expect(sub.indexOf("疑似自我邀请")).toBeLessThan(sub.indexOf("partnerCommissions").toString().length + 0 === 0 ? 0 : sub.indexOf('values({', sub.indexOf("await db.insert(partnerCommissions)")))
  })

  it("注册归因也做硬身份兜底（手机号 / 微信 openid）", () => {
    const phone = stripComments(read("src/app/api/auth/verify-code/route.ts"))
    const wechat = stripComments(read("src/app/api/auth/wechat/callback/route.ts"))
    expect(phone).toContain("detectSelfReferral")
    expect(wechat).toContain("detectSelfReferral")
  })

  it("「同支付工具」明确记录为拿不到（Native 扫码没有 payer openid）", () => {
    const guard = read("src/lib/referral-guard.ts")
    expect(guard).toContain("同支付工具")
    expect(guard).toContain("Native")
  })
})

describe("后台提现流水页", () => {
  const api = stripComments(read("src/app/api/admin/withdrawals/route.ts"))
  const put = stripComments(read("src/app/api/admin/withdrawals/[id]/route.ts"))
  const page = stripComments(read("src/app/admin/withdrawals/page.tsx"))

  it("列表只读，待核对优先排序", () => {
    expect(api).toContain("requireAdmin")
    expect(api).toContain("pendingFirst")
    expect(api).toContain("needsReview")
    expect(api).toContain("maskPhone")
  })

  it("筛选支持 status / handled / q", () => {
    for (const field of ["status", "handled", "q"]) {
      expect(api).toContain(`searchParams.get("${field}")`)
    }
    expect(page).toContain("批次号 / 手机号")
    expect(page).toContain("未核对")
    expect(page).toContain("已核对")
  })

  it("唯一写操作是人工核对标记，**不允许**改资金状态", () => {
    // PUT 只 set handledAt / handledNote，出现 status 赋值就是越界
    expect(put).toContain("handledAt")
    expect(put).toContain("handledNote")
    expect(put).not.toMatch(/set\(\{[^}]*\bstatus:/)
    expect(put).toContain("handled 必须是布尔值")
  })

  it("资源已在后台侧边栏注册", () => {
    const res = stripComments(read("src/lib/refine/resources.tsx"))
    expect(res).toContain('name: "withdrawals"')
    expect(res).toContain('list: "/admin/withdrawals"')
  })
})

describe("协议正文与 ¥699 门禁一致", () => {
  // 头部注释里保留历史价格（¥399/¥699）是必要的上下文，只看正文
  const agreement = stripComments(read("src/app/(public)/partner-agreement/page.tsx"))

  it("不再声称『免费加入 / 无需支付任何费用』", () => {
    expect(agreement).not.toContain("无需支付任何费用")
    expect(agreement).not.toContain("加入条件：免费")
    expect(agreement).not.toContain("加入本合作**不收取任何费用**")
  })

  it("写明推广资格随合伙人版开通，且价格从 lib/pricing 取（不手写金额）", () => {
    expect(agreement).toContain("合伙人版")
    expect(agreement).toContain("formatYuan(partnerPlan?.firstAmount")
    // 手写 ¥699 会与价格改动漂移
    expect(agreement).not.toContain("¥699")
  })

  it("终止合作不再承诺『不涉及费用退还』的免费口径", () => {
    expect(agreement).toContain("不影响您已购买的会员权益")
  })
})
