/**
 * 会员权益事实源的自检（src/lib/membership-benefits.ts）。
 *
 * 存在的理由：价格页曾经把权益在 4 处各写一份，漂移出「7 条里 4 条是代码里
 * 不存在的功能」。这份测试把当时的具体错误固化成回归约束：
 *
 *   1. 会员卖点必须**真的只给会员**（gate 为 content / grant / quota 且 pro > free）；
 *      "人人都有"的能力写进会员清单就是误导 —— 那正是 FSRS / 音素级 / AI 私教
 *      三条的性质。
 *   2. 额度数字必须**只有一份**：接口强制用的常量与文案渲染用的是同一份，
 *      因此这里同时断言路由确实从事实源 import，而不是自己写了个数。
 *   3. 已知的假宣称关键词不得重新出现（它们曾真实上线过）。
 *
 * **第 4 条（2026-10-10 已反转）：推广权益与付费档的关系。**
 * 2026-09-29 曾要求「推广权益不得回到付费档里」，理由是 `PARTNER_BENEFITS` 把
 * 「邀请链接 / 佣金 / 提现 / 看板」挂在 ¥399 商品上，命中《禁止传销条例》
 * 第七条(二) 的「变相入门费」。
 * 2026-10-10 为对齐现行版本合伙人版，该绑定被**主动恢复**（¥699 附赠推广权益）。
 * 这是已知风险下的决策，未经律师复核，见
 * docs/membership-alignment-risk-2026-10.md。
 * 最后一组测试因此改为看住越线后仍不可破的红线（单级、按销售额计酬、
 * 提现口径、不承诺收益、留痕）。
 *
 * 顺带守住一条工程约束：本模块**不许**引入 db/drizzle —— 价格页是客户端组件，
 * 拖进服务端依赖会污染浏览器 bundle。
 */
import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"
import {
  AI_OVERAGE_DIAMOND_COST,
  COMPARISON_NOTE,
  COMPARISON_ROWS,
  FREE_AI_ANALYZE_PER_DAY,
  FREE_AI_CHAT_PER_DAY,
  FREE_PRONUNCIATION_PER_DAY,
  INCLUDED_FOR_EVERYONE,
  LIFETIME_BENEFITS,
  MEMBER_DAILY_DIAMONDS,
  NOT_APPLICABLE,
  PRO_AI_ANALYZE_PER_DAY,
  PRO_AI_CHAT_PER_DAY,
  PRO_BENEFITS,
  PRO_PRONUNCIATION_UNLIMITED,
  PROMOTER_BENEFITS,
  PARTNER_AI_TALK_PER_DAY,
  PRO_AI_TALK_PER_DAY,
  UNLIMITED_LABEL,
  analyzeQuotaExhaustedMessage,
  pronunciationDailyLimit,
  pronunciationQuotaExhaustedMessage,
} from "@/lib/membership-benefits"

const ROOT = process.cwd()
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), "utf8")

/** 对比表的六列。新增列时这里会漏掉并让「字段齐全」测试失败——这是刻意的。 */
const COLUMNS = ["free", "monthly", "quarterly", "yearly", "lifetime"] as const

describe("额度常量", () => {
  it("跟读评分：会员不限次数、免费仍是 10 次（2026-11-19 用户决定）", () => {
    // null = 不限次数。用 null 而不是一个巨大的数字，是为了让路由能整段跳过计数。
    expect(pronunciationDailyLimit(true)).toBeNull()
    expect(pronunciationDailyLimit(false)).toBe(FREE_PRONUNCIATION_PER_DAY)
    expect(PRO_PRONUNCIATION_UNLIMITED).toBe(true)
  })

  it("会员其他额度严格高于免费额度（否则不构成差异化，不能当卖点）", () => {
    expect(PRO_AI_CHAT_PER_DAY).toBeGreaterThan(FREE_AI_CHAT_PER_DAY)
    expect(PRO_AI_ANALYZE_PER_DAY).toBeGreaterThan(FREE_AI_ANALYZE_PER_DAY)
  })

 it("免费用户的 AI 助手额度必须 > 0（2026-09-29 修正：原为 0，是配置错误）", () => {
 // 「每日 2 次免费提问」本来是给所有人的；此前误把 2 配到了 PRO 上、
    // 把免费设成 0，导致免费用户一次都用不了。这条看住它不许回退。
    expect(FREE_AI_CHAT_PER_DAY).toBeGreaterThan(0)
  })

  it("额度都是正整数", () => {
    for (const n of [
      FREE_PRONUNCIATION_PER_DAY,
      FREE_AI_CHAT_PER_DAY,
      PRO_AI_CHAT_PER_DAY,
      FREE_AI_ANALYZE_PER_DAY,
      PRO_AI_ANALYZE_PER_DAY,
      MEMBER_DAILY_DIAMONDS,
    ]) {
      expect(Number.isInteger(n)).toBe(true)
      expect(n).toBeGreaterThanOrEqual(0)
    }
  })

  it("AI 超额钻石单价与每日赠钻自洽（30 ÷ 5 = 6 次额外调用，成本口径见常量注释）", () => {
    expect(AI_OVERAGE_DIAMOND_COST).toBeGreaterThan(0)
    expect(MEMBER_DAILY_DIAMONDS % AI_OVERAGE_DIAMOND_COST).toBe(0)
  })
})

describe("超额提示文案（evaluate 429 / limit 接口 / analyze 429 共用）", () => {
  it("免费用户 → 引导升级，卖点是「不限次数」而不是某个数字", () => {
    const msg = pronunciationQuotaExhaustedMessage(false)
    expect(msg).toContain(String(FREE_PRONUNCIATION_PER_DAY))
    expect(msg).toContain(UNLIMITED_LABEL)
    expect(msg).toContain("开通会员")
    // 免费档文案里只许出现免费额度这一个数字：会员侧口径是「不限次数」，
    // 没有任何内部数字可泄漏。若哪天有人把会员额度改回有限值并顺手写进文案，
    // 这条断言会失败（而不是让一个未经产品确认的数字变成公开承诺）。
    expect(msg.match(/\d+/g)).toEqual([String(FREE_PRONUNCIATION_PER_DAY)])
  })

  it("会员分支不再提钻石 —— 会员已经不限次数，提兜底等于承认额度仍有限", () => {
    const msg = pronunciationQuotaExhaustedMessage(true)
    expect(msg).not.toContain("钻石")
    expect(msg).not.toContain("开通会员")
  })

  it("讲解文案同构 —— 两个接口必须同一套口径", () => {
    expect(analyzeQuotaExhaustedMessage(false)).toContain("开通会员")
    expect(analyzeQuotaExhaustedMessage(true, 100)).toContain("颗钻石继续")
    expect(analyzeQuotaExhaustedMessage(true, 0)).toContain("钻石也不足")
  })
})

describe("PRO_BENEFITS · 会员卖点必须真的只给会员", () => {
  it("每条都有 label / claim / gate，且 id 唯一", () => {
    const ids = new Set<string>()
    for (const b of PRO_BENEFITS) {
      expect(b.id).toBeTruthy()
      expect(b.label).toBeTruthy()
      expect(b.claim).toBeTruthy()
      expect(ids.has(b.id)).toBe(false)
      ids.add(b.id)
    }
    expect(PRO_BENEFITS.length).toBeGreaterThan(0)
  })

  it("gate 只能是 content / grant / lifetime，或「pro > free 的 quota」", () => {
    for (const b of PRO_BENEFITS) {
      if (b.gate.kind === "quota") {
        // null = 不限次数，天然高于任何有限额度；有限值则必须严格大于免费档
        if (b.gate.proPerDay === null) {
          expect(b.gate.freePerDay).toBeGreaterThanOrEqual(0)
        } else {
          expect(b.gate.proPerDay).toBeGreaterThan(b.gate.freePerDay)
        }
        continue
      }
      // 若出现"人人都有"的权益，说明它被错当成会员卖点了。
      expect(["content", "grant", "lifetime"]).toContain(b.gate.kind)
    }
  })

  it("至少有一条 content 权益（本项目唯一真实门禁是免费档每日练习时长）", () => {
    expect(PRO_BENEFITS.some((b) => b.gate.kind === "content")).toBe(true)
  })

  it("额度类权益的文案里的数字与常量一致（不写死、不改口径）", () => {
    // 遍历**所有** quota 权益而不是逐个点名：以后再加额度点位时，
    // 漏掉文案同步会在这里失败，而不是悄悄漂移。
    const quotaBenefits = PRO_BENEFITS.filter((b) => b.gate.kind === "quota")
    expect(quotaBenefits.length).toBeGreaterThan(0)
    for (const b of quotaBenefits) {
      if (b.gate.kind !== "quota") continue
      const text = `${b.label} ${b.claim}`
      // 会员额度必须出现在文案里；null 表示不限次数，文案就要写「不限次数」。
      // 2026-11-19 起跟读评分就是这一档 —— 没有 500/1000 这类内部软上限，
      // 「不限次数」本身就是完整口径，不是对某个数字的委婉说法。
      expect(text).toContain(
        b.gate.proPerDay === null ? UNLIMITED_LABEL : String(b.gate.proPerDay),
      )
      // 免费额度若 > 0 也必须出现（否则用户不知道免费用得完多少）
      if (b.gate.freePerDay > 0) {
        expect(text).toContain(String(b.gate.freePerDay))
      }
    }
  })

  it("赠钻类权益的文案里的数字与常量一致", () => {
    const grants = PRO_BENEFITS.filter((b) => b.gate.kind === "grant")
    expect(grants.length).toBeGreaterThan(0)
    for (const b of grants) {
      if (b.gate.kind !== "grant") continue
      expect(`${b.label} ${b.claim}`).toContain(String(b.gate.diamondsPerDay))
    }
  })

  it("同一个能力在价格页与功能介绍页必须是同一个名字", () => {
    // 这曾经真的漂移过：价格页写「AI 句子解析」、功能介绍页写「AI 句子讲解」，
    // 同一个能力两个名字。用户面统一叫「讲解」（内部代码叫 analyze 没关系，
    // 那是对实现的描述）。
    const pricingSide = read("src/lib/membership-benefits.ts")
    const featuresSide = read("src/lib/product-features.ts")
    for (const [name, src] of [["membership-benefits", pricingSide], ["product-features", featuresSide]] as const) {
      expect(src, `${name} 不该再出现另一种叫法`).not.toContain("句子解析")
      expect(src, `${name} 应使用「句子讲解」`).toContain("句子讲解")
    }
  })

  it("AI 句子解析也进了权益清单（此前它只被限流、没有任何会员区分）", () => {
    const analyze = PRO_BENEFITS.find((b) => b.id === "ai-analyze")
    expect(analyze).toBeDefined()
    expect(analyze?.gate).toEqual({
      kind: "quota",
      freePerDay: FREE_AI_ANALYZE_PER_DAY,
      proPerDay: PRO_AI_ANALYZE_PER_DAY,
    })
    // 免费用户也有这一项（有全局缓存兜底），所以 free 必须 > 0
    expect(FREE_AI_ANALYZE_PER_DAY).toBeGreaterThan(0)
  })

  it("回归：不得再出现曾经上线过的假宣称", () => {
    // 这些词对应的功能在代码里不存在，或不属于会员专属。
    const banned = ["FSRS", "音素级", "报告导出", "自定义上传", "专属徽章", "听说读写"]
    const allText = [
      ...PRO_BENEFITS.map((b) => `${b.label} ${b.claim}`),
      ...LIFETIME_BENEFITS.map((b) => `${b.label} ${b.claim}`),
      ...PROMOTER_BENEFITS.map((b) => `${b.label} ${b.claim}`),
      ...COMPARISON_ROWS.map((r) => r.feature),
    ].join(" ")
    for (const word of banned) {
      expect(allText).not.toContain(word)
    }
  })

  it("会员卖点不能与「人人都有」的能力重复", () => {
    // 按关键能力词做交叉检查：出现在 INCLUDED_FOR_EVERYONE 的，不能同时
    // 作为 PRO_BENEFITS 的 label 出现。
    const included = INCLUDED_FOR_EVERYONE.join(" ")
    for (const b of PRO_BENEFITS) {
      expect(included).not.toContain(b.label)
    }
  })
})

describe("COMPARISON_ROWS · 对比表", () => {
  it("每行 6 个字段都齐全（含免费列与季度列）", () => {
    expect(COMPARISON_ROWS.length).toBeGreaterThan(0)
    for (const r of COMPARISON_ROWS) {
      expect(typeof r.feature).toBe("string")
      expect(r.feature.length).toBeGreaterThan(0)
      for (const key of COLUMNS) {
        expect(typeof r[key]).toBe("string")
        expect(r[key].length).toBeGreaterThan(0)
      }
    }
  })

  it("已不再有 partner 列（列名要表达语义，不能被误读成卖推广资格）", () => {
    for (const r of COMPARISON_ROWS) {
      expect((r as unknown as Record<string, unknown>).partner).toBeUndefined()
    }
  })

  it("存在免费列与付费列**不同**的行（否则这张表回答不了「为什么要付费」）", () => {
    const differing = COMPARISON_ROWS.filter(
      (r) => r.free !== r.monthly && r.free !== NOT_APPLICABLE,
    )
    expect(differing.length).toBeGreaterThan(0)
  })

  it("跟读评分与 AI 助手的行直接取自额度常量", () => {
    const row = (feature: string) => COMPARISON_ROWS.find((r) => r.feature === feature)
    expect(row("跟读评分")?.free).toContain(String(FREE_PRONUNCIATION_PER_DAY))
    expect(row("跟读评分")?.monthly).toContain(UNLIMITED_LABEL)
    expect(row("AI 私教助手")?.free).toContain(String(FREE_AI_CHAT_PER_DAY))
    expect(row("AI 私教助手")?.monthly).toContain(String(PRO_AI_CHAT_PER_DAY))
  })

  it("AI 口语行区分会员与合伙人额度（合伙人更高的唯一公开差异点）", () => {
    const row = COMPARISON_ROWS.find((r) => r.feature === "AI 口语对话")
    expect(row?.monthly).toContain(String(PRO_AI_TALK_PER_DAY))
    expect(row?.lifetime).toContain(String(PARTNER_AI_TALK_PER_DAY))
    expect(row?.lifetime).not.toBe(row?.monthly)
  })

  it("月/季/年三档功能一致（只差时长与价格）", () => {
    for (const r of COMPARISON_ROWS) {
      if (r.feature === "会员有效期" || r.feature === "价格") continue
      expect(r.monthly).toBe(r.quarterly)
      expect(r.monthly).toBe(r.yearly)
    }
  })

  it("价格行必须同时写出实收价与划线原价", () => {
    const price = COMPARISON_ROWS.find((r) => r.feature === "价格")
    expect(price).toBeDefined()
    // 三档订阅写「续费」，并挂出划线原价（2026-11-02 起重新挂回）。
    for (const key of ["monthly", "quarterly", "yearly"] as const) {
      expect(price?.[key]).toContain("续费")
      expect(price?.[key]).toContain("划线原价")
    }
    // 终身档没有续费这回事，只写「划线原价」；把终身档标成续费会是一句假话。
    expect(price?.lifetime).toContain("划线原价")
    expect(price?.lifetime).not.toContain("续费")
    /**
     * 「老用户 ¥1999」这句话必须消失：2026-11-02 起 `standardAmount` 与现价同值，
     * 任何人（包括买过会员的老用户）买合伙人版都是 ¥699，再写"老用户"就是
     * 描述一个不存在的收费规则 —— 2026-11 这正是线上事故（老用户被报 ¥1999）的成因。
     */
    expect(price?.lifetime).not.toContain("老用户")
  })
})

/**
 * 合规结构的回归护栏 —— **2026-10-10 已整体反转**。
 *
 * 上一版（2026-09-29）这一组断言的是「推广权益必须与付费档彻底分离」：
 * 对比表不得出现佣金/提现/邀请，LIFETIME_BENEFITS 只能有 lifetime gate，
 * COMPARISON_NOTE 必须点明「推广与付费无关」。那套断言现在**全部不再成立**，
 * 因为产品决策已改为「推广权益随合伙人版（¥699）附赠」。
 *
 * ⚠️ 这次反转不是合规结论的改变，而是**已知风险下的主动越线**：
 * 它直接命中文档 `docs/distribution-compliance.md:27-28` 的复核触发条件
 * 「把推广资格与任何付费商品重新绑定」。决策与风险披露见
 * docs/membership-alignment-risk-2026-10.md。
 *
 * 因此这一组测试的职责从「禁止付费绑定推广」改为**看住越线后仍不可破的红线**：
 *   1. 计酬依据必须是**销售额**而非人头数（两高一部 2013《意见》第 5 条）；
 *   2. 只能是**单级**推广，不得出现多级/团队计酬/拉人头表述；
 *   3. 提现口径必须与 partner/withdraw 代码事实一致（全额，无 ¥50 门槛）；
 *   4. COMPARISON_NOTE 必须点明推广为合伙人版专属，且不得承诺收益；
 *   5. 越线必须**留痕**：事实源里要引用风险文档，否则后人会误以为评过。
 */
describe("合规结构：越线后仍不可破的红线", () => {
  it("佣金口径写的是「按实际成交金额」，不是按人数", () => {
    // 计酬依据是销售额而非人头数 —— 2013 年两高一部《意见》第 5 条划的线。
    const first = PROMOTER_BENEFITS.find((b) => b.id === "promoter-commission-first")
    const renew = PROMOTER_BENEFITS.find((b) => b.id === "promoter-commission-renew")
    expect(first?.claim).toContain("实际成交金额")
    expect(renew?.claim).toContain("实际成交金额")
  })

  it("提现口径是「全额」而不是「¥50 起」（后者与 partner/withdraw 不符）", () => {
    const withdraw = PROMOTER_BENEFITS.find((b) => b.id === "promoter-withdraw")
    expect(withdraw?.claim).toContain("全额")
    expect(withdraw?.claim).not.toContain("¥50")
  })

  it("全站口径不得出现多级分销 / 团队计酬 / 拉人头 / 躺赚类表述", () => {
    const all = [
      COMPARISON_NOTE,
      ...COMPARISON_ROWS.map((r) => r.feature),
      ...PROMOTER_BENEFITS.map((b) => `${b.label} ${b.claim}`),
      ...LIFETIME_BENEFITS.map((b) => `${b.label} ${b.claim}`),
      ...PRO_BENEFITS.map((b) => `${b.label} ${b.claim}`),
    ].join(" ")
    for (const word of ["下级", "多级", "层级", "团队计酬", "拉人头", "躺赚", "零风险", "月入过万"]) {
      expect(all).not.toContain(word)
    }
  })

  it("COMPARISON_NOTE 必须点明「推广为合伙人版专属」，且不得承诺收益", () => {
    expect(COMPARISON_NOTE).toContain("合伙人版")
    expect(COMPARISON_NOTE).toContain("推广")
    // 2026-10-10 起推广不再免费，说明里不得再出现「免费」。
    expect(COMPARISON_NOTE).not.toContain("免费")
  })

  it("PROMOTER_BENEFITS 全部是 promoter gate（现为合伙人版专属权益）", () => {
    expect(PROMOTER_BENEFITS.length).toBeGreaterThan(0)
    for (const b of PROMOTER_BENEFITS) {
      expect(b.gate.kind).toBe("promoter")
    }
  })

  it("LIFETIME_BENEFITS 只有 lifetime gate（学习权益，与推广权益分列表述）", () => {
    expect(LIFETIME_BENEFITS.length).toBeGreaterThan(0)
    for (const b of LIFETIME_BENEFITS) {
      expect(b.gate.kind).toBe("lifetime")
    }
  })

  it("越线必须留痕：事实源里要引用风险文档", () => {
    const src = read("src/lib/membership-benefits.ts")
    expect(src).toContain("membership-alignment-risk-2026-10")
    expect(src).toContain("未经律师复核")
  })
})

describe("事实源本身", () => {
  it("不得引入 db / drizzle（价格页是客户端组件，会被拖进浏览器 bundle）", () => {
    const src = read("src/lib/membership-benefits.ts")
    // 只看真实的 import 语句：注释里提到 "drizzle" 是说明性文字，不算引入。
    const importLines = src
      .split("\n")
      .filter((line) => line.trim().startsWith("import"))
      .join("\n")
    expect(importLines).not.toContain("@/lib/db")
    expect(importLines).not.toContain("drizzle")
    // 允许的依赖都是纯常量模块
    expect(importLines).toContain("@/lib/free-time")
    expect(importLines).toContain("@/lib/pricing")
    expect(importLines).toContain("@/lib/coins")
  })

  it("额度类权益的文案确实被面向用户的界面消费（不是只写在测试里）", () => {
    // 2026-10-08 从这张清单里移除了落地页（当时在 src/app/(public)/page.tsx，
    // 同日搬进 (landing) 路由组）：
    // 首页改版后不再展示会员价格与额度（价格统一去 /pricing），
    // 所以它不再 import 这个模块是**预期行为**，不是漂移。
    // 后来 /pricing 价格页下线（购买统一收进 App 内的 /home/membership），
    // PricingClient 一并删除 —— 清单换成接棒的会员页（MembershipPlans，
    // 渲染 FREE_AI_* 额度常量）与 AI 助手浮窗的额度用尽提示
    // （AiChatWidget，渲染 FREE_AI_CHAT_PER_DAY）。
    // 后端路由（chat/analyze/evaluate）也消费这些常量，但它们是报错文案，
    // 这里只钉住浏览器里能看到的界面。
    for (const p of [
      "src/app/home/membership/MembershipPlans.tsx",
      "src/components/layout/AiChatWidget.tsx",
    ]) {
      expect(read(p)).toContain("membership-benefits")
    }
  })

  it("PARTNER_BENEFITS 不得再被导出或被消费（它表达的正是「付费买推广身份」）", () => {
    // 只查**导出与消费**，不查字符串是否出现：在说明性注释里提到旧名字是有价值的
    // （它解释了这次合规改造为什么发生），把注释也算违规会让测试逼着人删掉理由。
    expect(read("src/lib/membership-benefits.ts")).not.toMatch(
      /export\s+(const|type|interface)\s+PARTNER_BENEFITS/,
    )
    for (const p of [
      // （/pricing 价格页下线时，PricingClient 与 (public)/pricing/page.tsx
      // 随之删除，从这份盯梢清单移除。）
 // 2026-10-08：落地页搬进 (landing) 路由组（该路由组自带顶栏/页脚，
      // 与 (public)/layout.tsx 的 Navbar+Footer 冲突）。被盯住的仍是首页本身。
      //
      // 2026-10-17：首页换成方案 08，新界面在 (landing-v2)；旧版整体保留在
      // (landing)/classic（/classic 仍可访问）。两个都要盯 —— 只盯新的会漏掉
      // 保留下来的旧页面里可能被重新引入的旧名字。
      "src/app/(landing-v2)/page.tsx",
      "src/app/(landing)/classic/page.tsx",
    ]) {
      expect(read(p)).not.toContain("PARTNER_BENEFITS")
    }
  })
})

describe("接口与文案同源（防漂移的核心）", () => {
  it("evaluate 路由从事实源 import 额度，而不是自己写数或自己写三元分支", () => {
    const src = read("src/app/api/youdao/evaluate/route.ts")
    expect(src).toContain("@/lib/membership-benefits")
    expect(src).toContain("pronunciationDailyLimit")
    // 档位判定收敛在 lib/membership-benefits（免费 / 会员 / 合伙人三档）：
    // 路由用 membershipTier 取档、用 pronunciationDailyLimit 取额度，自己不再写
    // `isPro ? A : B` 这种两分支 —— 每加一档就要同时改 4 个路由。
    expect(src).toContain("membershipTier")
    // 500/1000 那种「不公开的日软上限」已被删除：只剩一个模型，会员真正不限次。
    expect(src).not.toContain("pronunciationDailyCap")
    expect(src).not.toContain("PRO_PRONUNCIATION_PER_DAY")
    // 旧实现是"每用户 30 次/小时"的硬编码常量，不得回退
    expect(src).not.toContain("MAX_EVALUATE_PER_USER_HOUR")
  })

  it("额度只读接口与 evaluate 路由同一份档位判定（否则界面会撒谎）", () => {
    const src = read("src/app/api/youdao/evaluate/limit/route.ts")
    // 同一份额度模型：档位走 membershipTier，额度走 pronunciationDailyLimit
    // （会员侧返回 null = 不限次数）。500/1000 那套软上限已删除。
    expect(src).toContain("pronunciationDailyLimit")
    expect(src).toContain("membershipTier")
    expect(src).toContain("isPartner")
    expect(src).not.toContain("pronunciationDailyCap")
  })

  it("analyze 路由用「日期键 + 一天窗口」的每日额度，且按会员区分", () => {
    const src = read("src/app/api/knowledge/analyze/route.ts")
    expect(src).toContain("@/lib/membership-benefits")
    expect(src).toContain("PRO_AI_ANALYZE_PER_DAY")
    expect(src).toContain("FREE_AI_ANALYZE_PER_DAY")
    // 日期键 + 一天窗口：跨天重置，且不会被清理截短成 1 小时
    expect(src).toContain("toShanghaiDateStr()")
    expect(src).toContain("DAY_MS")
    // 旧实现是「每用户 20 次/小时」，且提示写着"今日"——文案与窗口不符
    expect(src).not.toContain("MAX_ANALYZE_PER_HOUR")
    expect(src).not.toContain('"knowledge-analyze-hour"')
  })

  it("chat 路由从事实源 import 免费与会员两档额度", () => {
    const src = read("src/app/api/chat/route.ts")
    expect(src).toContain("@/lib/membership-benefits")
    expect(src).toContain("PRO_AI_CHAT_PER_DAY")
    // 免费额度也要走同一份常量，否则免费用户的门槛会各写一份
    expect(src).toContain("FREE_AI_CHAT_PER_DAY")
  })

  it("超额走钻石兜底：三个 AI 路由共用 lib/diamond-ledger 的唯一记账实现", () => {
    // 2026-10 前「超额扣钻」只活在 chat 里且手写事务，evaluate / analyze 是当天硬停。
    // 三处各抄一份事务代码必然漂移（并发超额消费的坑见 diamond-ledger 注释），
    // 所以钉住：扣费 / 退款只许走 spendDiamonds / refundDiamonds，单价只许引常量。
    for (const p of [
      "src/app/api/youdao/evaluate/route.ts",
      "src/app/api/knowledge/analyze/route.ts",
      "src/app/api/chat/route.ts",
    ]) {
      const src = read(p)
      expect(src).toContain("spendDiamonds")
      expect(src).toContain("refundDiamonds")
      expect(src).toContain("AI_OVERAGE_DIAMOND_COST")
    }
    // 免费文案 / 会员钻石文案共用同一 builder（limit 卡片与 429 不会各说各话）
    expect(read("src/app/api/youdao/evaluate/route.ts")).toContain(
      "pronunciationQuotaExhaustedMessage",
    )
    expect(read("src/app/api/youdao/evaluate/limit/route.ts")).toContain(
      "pronunciationQuotaExhaustedMessage",
    )
    expect(read("src/app/api/knowledge/analyze/route.ts")).toContain(
      "analyzeQuotaExhaustedMessage",
    )
  })

  it("rate-limit 的清理按桶窗口，而不是硬编码的 1 小时", () => {
    // 硬编码会把「每天 N 次」的每日额度在 1 小时后清空，静默变成每小时额度。
    const src = read("src/lib/rate-limit.ts")
    expect(src).toContain("bucket.windowMs")
    expect(src).not.toMatch(/filter\(\(t\) => now - t < 3600_000\)/)
  })

  it("落地页不再宣称「基础课程永久免费」，免费口径引用 FREE_PRACTICE_MINUTES_PER_DAY", () => {
    // 2026-10 文案对齐：免费档的真实口径是「每天免费练 30 分钟（lib/free-time），
    // 全站课程完整可用」，不是「基础课程永久免费」。
    // 数字必须从常量插值 —— 下次调免费额度时落地页自动跟上。
    for (const p of [
      "src/app/(landing-v2)/page.tsx",
      "src/app/(landing)/classic/page.tsx",
    ]) {
      const src = read(p)
      expect(src).not.toContain("基础课程永久免费")
      expect(src).toContain("FREE_PRACTICE_MINUTES_PER_DAY")
    }
  })

  it("试用 banner 用「体验会员」口径，不再借用付费档名字或虚标权益", () => {
    // HomeClient 的试用横幅曾写成付费档的名字（当时叫「畅学版」，2026-11 起
    // 改名「会员卡」）和「无限练习时长」（代码里不存在的权益）。统一为
    // WelcomeTrialModal 的「体验会员」口径；价值表述 = 解锁全部课程 + 各项每日额度。
    const src = read("src/components/home/HomeClient.tsx")
    expect(src).not.toContain("无限练习时长")
    expect(src).not.toContain("会员卡特权")
    expect(src).toContain("体验会员")
  })
})
