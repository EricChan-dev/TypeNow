import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"

/**
 * 推广链路的「说人话」契约。
 *
 * 这一批都来自一次链路体检的结论：**机制不缺，缺的是闭环反馈** ——
 * 提现状态漏英文、落地页不说被邀请人能拿体验天数、以及两个会被刷的接口没限流。
 * 组件在 node 环境跑不起来（无 jsdom），沿用仓库惯例做源码文本断言。
 */

const ROOT = process.cwd()
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), "utf8")
function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1")
}

describe("推广看板：共享视觉基础", () => {
  it("看板使用独立作用域并保留推广中心标题", () => {
    const dashboard = stripComments(read("src/app/home/partner/PartnerDashboard.tsx"))
    expect(dashboard).toMatch(/className="partner-dashboard\b/)
    expect(dashboard).toContain("推广中心")
  })

  it("页面加载共享样式并对齐返回入口与看板轨道", () => {
    const page = stripComments(read("src/app/home/partner/page.tsx"))
    expect(page).toContain('import "./partner-dashboard.css"')
    expect(page).toContain("partner-page-shell")
    expect(page).toContain("partner-dashboard-track")
  })
})

describe("推广看板：响应式数据驾驶舱", () => {
  const dashboard = stripComments(read("src/app/home/partner/PartnerDashboard.tsx"))
  const css = read("src/app/home/partner/partner-dashboard.css")

  // 2026-11 改成「横幅 + 明细表」（用户选的 B+C）：
  // 旧版四张 360×160 的指标卡 + 侧栏卡 + 两张记录卡，1180 宽的轨道要滚 1445px，
  // 其中一半高度是空白。现在「多少钱 / 该做什么」在一条横幅里，明细进表格。
  it("横幅承载总览，明细进 Tab，今日任务留在右栏", () => {
    for (const section of ["pd-hero", "pd-body", "pd-tabs", "pd-panel", "pd-rail"]) {
      expect(dashboard).toContain(`className="${section}"`)
      expect(css, section).toContain(`.${section}`)
    }
    expect(dashboard).toContain("partner-dashboard__tasks")
    for (const label of ["今日任务", "复制邀请链接", "生成分享海报", "邀请明细", "佣金流水", "从第一笔佣金开始记录"]) {
      expect(dashboard).toContain(label)
    }
    // 分享链接与海报保留；官方成品素材入口和内容由共享开关隐藏。
    expect(dashboard).toContain("PROMOTION_MATERIALS_VISIBLE && tab === \"scripts\"")
    expect(dashboard).toContain('[["link", "邀请链接"], ["poster", "分享海报"]')
    expect(dashboard).not.toContain("领一份推广素材")
    expect(dashboard).not.toContain("max-w-lg mx-auto")
    expect(css).toContain("--partner-track-width: 1180px")
    expect(css).toContain("overflow-wrap: anywhere")
    expect(css).toContain(":focus-visible")
    expect(css).not.toContain("100vh")
  })

  it("主体是「左表格 / 右窄栏」，窄屏退回单列", () => {
    // 桌面两栏写在基础规则里，所以窄屏必须在 max-width 里改回单列
    expect(css).toMatch(/\.pd-body\s*\{[^}]*grid-template-columns: minmax\(0, 1fr\) 264px/)
    const mobile = css.slice(css.lastIndexOf("@media (max-width: 1023px)"))
    expect(mobile).toMatch(/\.pd-body\s*\{[^}]*grid-template-columns: minmax\(0, 1fr\)/)
  })

  it("可提现余额在横幅里优先，小屏三段各自成行", () => {
    const hero = dashboard.slice(dashboard.indexOf('className="pd-hero"'))
    expect(hero).toContain("可提现余额")
    expect(hero.indexOf("可提现余额")).toBeLessThan(hero.indexOf("累计佣金"))
    expect(hero.indexOf("累计佣金")).toBeLessThan(hero.indexOf("邀请注册"))
    const mobile = css.slice(css.lastIndexOf("@media (max-width: 1023px)"))
    expect(mobile).toMatch(/\.pd-hero\s*\{[^}]*grid-template-columns: minmax\(0, 1fr\)/)
    // 桌面上靠 grid-row/column 摆的三块，小屏必须回到单列，否则主数字会被挤成一列字宽
    expect(mobile).toMatch(/\.pd-hero__main\s*\{[^}]*grid-column: 1/)
    expect(mobile).toMatch(/\.pd-hero__actions\s*\{[^}]*grid-column: 1/)
    expect(mobile).toMatch(/\.pd-hero__stats\s*\{[^}]*grid-column: 1/)
  })

  it("明细复用真实数据及已有操作，不引入趋势占位", () => {
    for (const field of ["data.totalEarned", "data.withdrawn", "data.referredCount", "data.paidCount", "inviteSummary?.pendingCount", "invites.map", "commissions.map"]) {
      expect(dashboard).toContain(field)
    }
    expect(dashboard).toContain('onClick={copyLink}')
    expect(dashboard).toContain('onClick={generatePoster}')
    expect(dashboard).toContain('setDetailPanel("commissions")')
    expect(dashboard).toContain('setDetailPanel("invites")')
    expect(dashboard).toContain('router.push("/home/partner/withdraw")')
    expect(dashboard).toContain('onClick={handleConfirmTransfer}')
    expect(dashboard).not.toMatch(/较昨日|收益趋势|模拟数据/)
  })
})

describe("提现流水：状态必须是中文，且 processing 要解释清楚", () => {
  // 2026-10-22 提现记录迁到独立页 src/app/home/partner/withdraw/WithdrawClient.tsx
  const client = stripComments(read("src/app/home/partner/withdraw/WithdrawClient.tsx"))

  it("四种状态都有中文标签（含 pending 的『审核中』）", () => {
    expect(client).toContain("function withdrawStatusView")
    expect(client).toContain('"审核中"')
    expect(client).toContain('"已到账"')
    expect(client).toContain('"核对中"')
    expect(client).toContain('"已退回"')
  })

  it("不再把英文状态直接渲染给用户", () => {
    // 以前是 `w.status === "completed" ? "已到账" : w.status`
    expect(client).not.toMatch(/:\s*w\.status\s*\}/)
  })

  it("processing 明确说是『结果未确认、人工核对、别重复申请』——否则用户以为钱丢了", () => {
    expect(client).toMatch(/转账结果尚未确认/)
    expect(client).toMatch(/请勿重复申请/)
  })

  it("用户端绝不渲染 failReason（原始微信错误只进管理员后台）", () => {
    // 旧版曾把 w.failReason + 「原因：」渲染到提现记录里；
    // 商家侧出款失败（运营账户余额 / IP 白名单）是平台问题，用户只看到「审核中」。
    expect(client).not.toContain("failReason")
    expect(client).not.toContain("原因：")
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

describe("邀请落地页：已改为「首页 + 触达弹窗」", () => {
  // 2026-11 用户重做：不再有独立落地页。链路细节由 invite-landing-flow.test.ts 覆盖，
  // 这里只留一条「别把独立落地页加回来」的守卫。
  it("旧的独立落地页文件已删除，入口改成路由跳转", () => {
    expect(() => read("src/app/ref/[code]/RefLandingClient.tsx")).toThrow()
    expect(() => read("src/app/ref/[code]/page.tsx")).toThrow()
    expect(read("src/app/ref/[code]/route.ts")).toContain("NextResponse.redirect")
  })
})

describe("提现金额可输入且由服务端按整行选择", () => {
  // 提现表单已迁到独立页 src/app/home/partner/withdraw/WithdrawClient.tsx
  const client = stripComments(read("src/app/home/partner/withdraw/WithdrawClient.tsx"))

  it("提供金额输入、预计本次可提金额，并预填 + 「全部」按钮", () => {
    expect(client).toContain("withdrawAmount")
    expect(client).toContain('aria-label="提现金额"')
    expect(client).toContain("maxThisTime")
    // 预填：余额变化时自动填入「本次最多能提」，用户手改过则不动（autoAmountRef）
    expect(client).toContain("autoAmountRef")
    expect(client).toContain("setWithdrawAmount((prev) => (prev === \"\" || prev === autoAmountRef.current ? text : prev))")
    // 「全部」按钮：佣金整笔占用，避免用户看着最低金额去填小额
    expect(client).toContain("全部")
    expect(client).toContain("setWithdrawAmount(allAmountText)")
  })

  it("提交用户输入金额，服务端返回实际金额", () => {
    const route = stripComments(read("src/app/api/partner/withdraw/route.ts"))
    // 通道不再写死在客户端：2026-11-19 曾固定 "alipay"，2026-11 支付宝「商家转账」
    // 因产品准入被拒后切回微信，写死会让提现页整个指向一个必然 403 的通道。
    // 现在提交的是 applyDashboard 按 PAYOUT_*_ENABLED 选出的 provider。
    expect(client).toContain("payoutProvider: provider")
    expect(client).not.toContain('payoutProvider: "alipay"')
    expect(route).toContain("requestedAmount: requestedFen")
    expect(route).toContain("selectCommissionRows")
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

  it("顶部直接告警「还有几笔待核对」，而不是让管理员自己设筛选去数", () => {
    expect(page).toContain("需要人工核对")
    expect(page).toContain("summary.pendingReview")
    expect(page).toContain("只看待核对")
    // refine 的 getList 会丢掉 summary，所以必须单独取一次
    expect(page).toContain('fetch("/api/admin/withdrawals?pageSize=1")')
  })

  it("资源已在后台侧边栏注册", () => {
    const res = stripComments(read("src/lib/refine/resources.tsx"))
    expect(res).toContain('name: "withdrawals"')
    expect(res).toContain('list: "/admin/withdrawals"')
  })
})

describe("协议正文与 ¥699 门禁一致", () => {
  // 头部注释里保留历史价格（¥399/¥699）是必要的上下文，只看正文
  const agreement = read("src/lib/partner-agreement-snapshot.ts")

  it("不再声称『免费加入 / 无需支付任何费用』", () => {
    expect(agreement).not.toContain("无需支付任何费用")
    expect(agreement).not.toContain("加入条件：免费")
    expect(agreement).not.toContain("加入本合作**不收取任何费用**")
  })

  it("固定签约版本保留完整产品与价格说明，不随配置静默变化", () => {
    expect(agreement).toContain("合伙人版")
    expect(agreement).toContain("现价")
    expect(agreement).toContain("PARTNER_AGREEMENT_HTML")
  })

  it("终止合作不再承诺『不涉及费用退还』的免费口径", () => {
    expect(agreement).toContain("不影响您已购买的会员权益")
  })
})

describe("退款回扣：从欠款到提现抵扣", () => {
  it("withdrawProgress 会先抵扣欠款，而且没抵完不许提", async () => {
    const { withdrawProgress, WITHDRAW_MIN_FEN } = await import("@/lib/partner-rules")

    // 有钱没欠款：全额可提
    const clean = withdrawProgress(2000, 0)
    expect(clean.canWithdraw).toBe(true)
    expect(clean.payableFen).toBe(2000)
    expect(clean.offsetFen).toBe(0)

    // 欠款小于余额：抵扣后剩下的可提
    const partial = withdrawProgress(2500, 1450)
    expect(partial.canWithdraw).toBe(true)
    expect(partial.offsetFen).toBe(1450)
    expect(partial.payableFen).toBe(1050)
    expect(partial.debtRemainingFen).toBe(0)

    // 欠款大于余额：一分不能提，并算出还差多少
    const blocked = withdrawProgress(500, 1450)
    expect(blocked.canWithdraw).toBe(false)
    expect(blocked.payableFen).toBe(0)
    expect(blocked.debtRemainingFen).toBe(950)
    expect(blocked.shortfallFen).toBe(950)

    // 抵扣完仍有余额：零门槛后可正常提（payable 1000 ≥ 通道下限）
    const afterOffset = withdrawProgress(1100, 100)
    expect(afterOffset.payableFen).toBe(1000)
    expect(afterOffset.canWithdraw).toBe(true)

    // 平台最低提现金额为 ¥10（1000 分），低于此金额不能提
    const belowChannelMin = withdrawProgress(5, 0)
    expect(belowChannelMin.payableFen).toBe(5)
    expect(belowChannelMin.canWithdraw).toBe(false)
    expect(belowChannelMin.shortfallFen).toBe(WITHDRAW_MIN_FEN - 5)

    const aboveChannelMin = withdrawProgress(100, 0)
    expect(aboveChannelMin.payableFen).toBe(100)
    expect(aboveChannelMin.canWithdraw).toBe(false)

    const abovePlatformMin = withdrawProgress(1000, 0)
    expect(abovePlatformMin.canWithdraw).toBe(true)
  })

  it("退款命中已提现/已兑换的佣金 → 记欠款（幂等）；未提现的直接回扣", () => {
    const sub = stripComments(read("src/lib/subscription.ts"))
    expect(sub).toContain("partnerDebts")
    // reason 现在按状态二选一（withdrawn / redeemed），所以断言字面量本身
    expect(sub).toContain("退款回扣（佣金已提现，转为欠款待抵扣）")
    expect(sub).toContain("退款回扣（佣金已兑换会员时长，转为欠款待抵扣）")
    // 只把 cooling/available 改成 clawed_back
    expect(sub).toMatch(/r\.status === "cooling" \|\| r\.status === "available"/)
    // 唯一键冲突 = 已记过，静默跳过
    expect(sub).toContain("onDuplicateKeyUpdate")
  })

  it("提现时先抵扣、只打 payable，失败回滚要把抵扣也撤掉", () => {
    const route = stripComments(read("src/app/api/partner/withdraw/route.ts"))
    const decision = stripComments(read("src/app/api/admin/withdrawals/[id]/decision/route.ts"))
    // 出款失败的回滚在 lib/payout/execute.ts（批量任务与「审核通过当场出款」共用）
    const execute = stripComments(read("src/lib/payout/execute.ts"))
    expect(route).toContain("withdrawProgress(availableFen, debtTotal)")
    expect(route).toContain("amount: payable")
    // 失败回滚：佣金退回 available 的同时，欠款必须回到未抵扣。
    // 回滚路径有两条：后台驳回（decision）与出款明确失败（execute）。
    expect(decision).toMatch(/settledAt: null, settledWithdrawalId: null/)
    expect(execute).toMatch(/settledAt: null, settledWithdrawalId: null/)
    expect(route).toContain('code: "debt_offset"')
  })

  it("看板把欠款说出来，并且按扣除后的金额展示可提现", () => {
    const api = stripComments(read("src/app/api/partner/dashboard/route.ts"))
    expect(api).toContain("partnerDebts")
    expect(api).toContain("debt,")
    const dash = stripComments(read("src/app/home/partner/PartnerDashboard.tsx"))
    expect(dash).toContain("退款回扣")
    expect(dash).toContain("withdrawProgress(data.available, data.debt)")
  })
})

describe("提现步骤引导（静态页）", () => {
  const guidePath = "src/app/home/partner/withdraw/guide/page.tsx"
  const guide = fs.existsSync(path.join(ROOT, guidePath))
    ? stripComments(read(guidePath))
    : ""

  it("页面存在，且提现页有入口（说明页必须能被找到，不是藏起来的文档）", () => {
    expect(guide.length).toBeGreaterThan(0)
    const page = stripComments(read("src/app/home/partner/withdraw/page.tsx"))
    expect(page).toContain('href="/home/partner/withdraw/guide"')
    expect(page).toContain("步骤说明")
  })

  it("是纯静态：没有 use client / 不发请求 / FAQ 用原生 details", () => {
    // 说明页要能被收藏、转发、在"提现被拒想知道为什么"时单独打开，
    // 所以它不能依赖客户端数据 —— 一旦带上 fetch，它就只能在有数据时才有内容。
    expect(guide).not.toContain('"use client"')
    expect(guide).not.toContain("fetch(")
    expect(guide).toContain("<details")
    expect(guide).toContain("<summary")
  })

  it("门禁与提现页一致（未登录 → 登录；非合伙人 → 推广中心）", () => {
    // 不一致会出现「说明页能进、提现页被弹回」的割裂
    expect(guide).toContain('redirect("/login")')
    expect(guide).toContain("isPartner")
    expect(guide).toContain('redirect("/home/partner")')
  })

  it("数字全部取自 lib/partner-rules 与 lib/payout/config，禁止手写", () => {
    // 这一页的存在意义就是解释「为什么提不出来」；数字手写一次漂移就没可信度了。
    for (const sym of [
      "ATTRIBUTION_LABEL",
      "COMMISSION_SETTLEMENT_LABEL",
      "COMMISSION_SETTLEMENT_NOTE",
      "commissionPercent",
      "WITHDRAW_MIN_FEN",
      "fmtFen",
    ]) {
      expect(guide).toContain(sym)
    }
    // 双通道后按通道各取一次额度，数字仍不手写
    expect(guide).toContain('withdrawLimits("wechat")')
    expect(guide).toContain('withdrawLimits("alipay")')
    // 佣金比例经 commissionPercent 渲染，正文里不许出现硬编码百分比
    expect(guide).not.toMatch(/\d+%/)
    // 2026-11 取消归因窗口：不许再出现「N 天」的窗口口径，也不许再出现「冷静期 N 天」
    expect(guide).not.toMatch(/\d+\s*天归因/)
    expect(guide).not.toMatch(/冷静期\s*\d+\s*天/)
  })

  it("四种提现状态与 WithdrawClient 的用户端口径逐一对齐", () => {
    const client = stripComments(read("src/app/home/partner/withdraw/WithdrawClient.tsx"))
    for (const label of ["审核中", "核对中", "已到账", "已退回"]) {
      expect(client).toContain(`"${label}"`)
      expect(guide).toContain(`label: "${label}"`)
    }
    // 出款失败对用户只说「已退回」：原始微信错误串只进管理员后台
    expect(guide).not.toContain("failReason")
  })

  it("把三个高频客诉点在正文里说清楚", () => {
    // ① 累计有佣金、可提现是 0（现在只剩退款回扣）；② 不够整笔提取（佣金整行占用）；
    // ③ 待确认收款不到账（要在微信里点确认）
    expect(guide).toContain("退款回扣")
    expect(guide).toContain("整笔占用")
    expect(guide).toContain("确认收款")
  })
})
