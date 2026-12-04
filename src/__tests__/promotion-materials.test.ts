/**
 * 推广素材库与推广规则的守门测试。
 *
 * 这组测试守的是**两件会持续复发的事**，而不是某次改动：
 *
 * 1. **素材里混进禁用词。** 禁用词表来自 distribution-compliance.md 第七节，
 *    是最高检文中要求平台做敏感词拦截的那张表。素材是靠人不断新增的，
 *    没有测试挡着，下一次加素材一定会漏。
 *
 * 2. **复制按钮又无条件把邀请链接拼上去。** 原先的写法是
 *    `text + " " + inviteLink`，在小红书直接违反《交易导流违规管理细则》
 *    （禁止发布链接/二维码/水印，处罚可到永久封禁账号）。
 *    这种"看起来更贴心"的改动最容易被重新引入，所以用源码断言钉住。
 */
import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"
import {
  BANNED_WORDS,
  PLATFORM_RULES,
  PROMOTION_MATERIALS,
  PROMOTION_MATERIALS_PUBLISHED_AT,
  PROMOTION_MATERIALS_VERSION,
  PROMOTION_MATERIALS_VISIBLE,
  buildCopyText,
  canAttachLink,
  findBannedWords,
  materialsForPlatform,
  ruleForPlatform,
  type PromotionPlatform,
} from "@/lib/promotion-materials"
import {
  ATTRIBUTION_LABEL,
  COMMISSION_COOLING_DAYS,
  MIN_WITHDRAW_FEN,
  WITHDRAW_CHANNEL_MIN_FEN,
  WITHDRAW_MIN_FEN,
  commissionInitialStatus,
  fmtFen,
  withdrawProgress,
} from "@/lib/partner-rules"

const ROOT = process.cwd()
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), "utf8")

describe("素材库的留档形态", () => {
  it("带版本号与发布日期 —— 这是「物料审核记录」这类留档物的最小可用形态", () => {
    expect(PROMOTION_MATERIALS_VERSION).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(PROMOTION_MATERIALS_PUBLISHED_AT).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })

  it("每条素材都有唯一 id（改素材要能找到是哪一条被改过）", () => {
    const ids = PROMOTION_MATERIALS.map((m) => m.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it("每个平台都有规则，且规则标了依据与时间 —— 不标日期的红线表比没有更危险", () => {
    const platforms: PromotionPlatform[] = ["小红书", "抖音", "微信"]
    for (const p of platforms) {
      const rule = ruleForPlatform(p)
      expect(rule, `${p} 缺规则`).not.toBeNull()
      expect(rule!.asOf.length).toBeGreaterThan(0)
      expect(rule!.note.length).toBeGreaterThan(0)
      expect(materialsForPlatform(p).length).toBeGreaterThan(0)
    }
  })

  it("2026-12-04 起分平台合规骨架话术正式对外展示，且覆盖至少 8 个细分场景", () => {
    expect(PROMOTION_MATERIALS_VISIBLE).toBe(true)
    expect(PROMOTION_MATERIALS_VERSION).toBe("2026-12-04")
    expect(PROMOTION_MATERIALS_PUBLISHED_AT).toBe("2026-12-04")
    expect(PROMOTION_MATERIALS.length).toBeGreaterThanOrEqual(8)
    expect(materialsForPlatform("微信").length).toBeGreaterThanOrEqual(4)
    expect(materialsForPlatform("小红书").length).toBeGreaterThanOrEqual(3)
    expect(materialsForPlatform("抖音").length).toBeGreaterThanOrEqual(1)
  })
})

describe("禁用词（distribution-compliance.md 第七节）", () => {
  it("禁用词表覆盖三类：收益承诺 / 传销结构 / 缴费入门", () => {
    for (const w of ["零风险", "躺赚", "月入过万", "拉人头", "团队计酬", "加盟", "保证金"]) {
      expect(BANNED_WORDS as readonly string[]).toContain(w)
    }
  })

  it("findBannedWords 能真的查出来（否则下面的全量断言是空转）", () => {
    expect(findBannedWords("跟我做，零风险月入过万")).toEqual(
      expect.arrayContaining(["零风险", "月入过万"]),
    )
    expect(findBannedWords("这是一段干净的文案")).toEqual([])
  })

  it("**全部素材**的骨架、示例、why 都不含禁用词", () => {
    const offenders: string[] = []
    for (const m of PROMOTION_MATERIALS) {
      // 只查"要发出去的内容"和"解释文案"。
      // avoid 是**禁令列表**，本身必然要提到被禁的东西
      // （例如「不要承诺保底收益」），所以它对禁用词单独放宽 —— 见下一个用例。
      for (const f of [m.scene, m.example, m.why, ...m.skeleton]) {
        const hit = findBannedWords(f)
        if (hit.length) offenders.push(`${m.id}: ${hit.join("/")} ← ${f.slice(0, 30)}`)
      }
    }
    expect(offenders).toEqual([])
  })

  it("avoid 里提到禁用词时，必须处在否定语境里（不能变成正面宣称）", () => {
    for (const m of PROMOTION_MATERIALS) {
      for (const a of m.avoid) {
        if (findBannedWords(a).length) {
          expect(a, `${m.id} 的 avoid 提到禁用词却不是禁令语气：${a}`).toMatch(
            /不要|禁止|避免|⚠️/,
          )
        }
      }
    }
  })
})

describe("平台导流红线：复制按钮不得无条件拼链接", () => {
  it("小红书：不允许放链接，也不允许放二维码", () => {
    const rule = ruleForPlatform("小红书")!
    expect(rule.linkAllowed).toBe(false)
    expect(rule.qrAllowed).toBe(false)
    // 规则文本要点明处罚，否则推广员不会当真
    expect(rule.note).toContain("永久封禁")
  })

  it("微信：允许链接与二维码（唯一能直接带到产品的场景）", () => {
    const rule = ruleForPlatform("微信")!
    expect(rule.linkAllowed).toBe(true)
    expect(rule.qrAllowed).toBe(true)
  })

  it("buildCopyText 在小红书**不拼链接**，并且如实告知调用方", () => {
    const r = buildCopyText("笔记正文", "小红书", "https://typenow.cn/ref/ABCD1234")
    expect(r.linkIncluded).toBe(false)
    expect(r.text).not.toContain("typenow.cn")
    expect(r.text).not.toContain("/ref/")
  })

  it("buildCopyText 在微信拼上链接", () => {
    const r = buildCopyText("私聊正文", "微信", "https://typenow.cn/ref/ABCD1234")
    expect(r.linkIncluded).toBe(true)
    expect(r.text).toContain("https://typenow.cn/ref/ABCD1234")
  })

  it("canAttachLink 与规则表同源（不是另写一份判断）", () => {
    for (const rule of PLATFORM_RULES) {
      expect(canAttachLink(rule.platform)).toBe(rule.linkAllowed)
    }
  })

  it("小红书素材的骨架与示例里不得出现链接或二维码字样", () => {
    for (const m of materialsForPlatform("小红书")) {
      for (const text of [m.example, ...m.skeleton]) {
        expect(text).not.toMatch(/https?:\/\//)
        expect(text).not.toContain("/ref/")
      }
    }
  })

  it("**源码断言**：推广中心的复制走 buildCopyText，不再手拼 inviteLink", () => {
    const src = read("src/app/home/partner/PartnerDashboard.tsx")
    expect(src).toContain("buildCopyText")
    // 旧写法是 `s.text + " " + inviteLink`；出现它就说明红线又被绕过了
    expect(src).not.toMatch(/\.text\s*\+\s*["'`]\s*["'`]\s*\+\s*inviteLink/)
  })
})

describe("骨架不能退化回成品话术", () => {
  it("每条素材的骨架是多步结构（≥2 步），不是一条可以直接抄的成品", () => {
    for (const m of PROMOTION_MATERIALS) {
      expect(m.skeleton.length, `${m.id} 骨架只有 ${m.skeleton.length} 步`).toBeGreaterThanOrEqual(2)
    }
  })

  it("骨架里不得已经包含邀请链接（那是复制时才拼的东西）", () => {
    for (const m of PROMOTION_MATERIALS) {
      for (const s of m.skeleton) {
        expect(s).not.toMatch(/https?:\/\/typenow/)
      }
    }
  })
})

describe("推广规则数值（lib/partner-rules）", () => {
  it("归因长期有效、冷静期 0 天（当日可提）、提现零门槛", () => {
    /**
     * 2026-11-12：**取消 90 天归因窗口**，用户决策原话
     * 「去掉 90 天归因窗口期吧，只要注册绑定即可」。
     *
     * 文案里不能再出现天数：窗口已经不存在，任何"还剩 N 天"的说法都是
     * 看板与佣金链路漂移的老问题（看板说还有 30 天、代码判已过期）。
     */
    expect(ATTRIBUTION_LABEL).toBe("注册即绑定，长期有效")
    expect(ATTRIBUTION_LABEL).not.toMatch(/\d+\s*天/)
    expect(ATTRIBUTION_LABEL).toContain("绑定")
    // 2026-11：7 → 0，取消冷静期，佣金当日入账、当日可提、即日结
    expect(COMMISSION_COOLING_DAYS).toBe(0)
    // 平台最低提现金额为 ¥10（1000 分）
    expect(MIN_WITHDRAW_FEN).toBe(1000)
    // 微信通道下限仍为 0.10 元，但平台业务门槛更高
    expect(WITHDRAW_CHANNEL_MIN_FEN).toBe(10)
    expect(WITHDRAW_MIN_FEN).toBe(1000)
  })

  it("冷却期为 0 时新佣金直接落 available（唯一判定点）", () => {
    expect(commissionInitialStatus()).toBe("available")
    // 兜底分支仍在：将来若要恢复冷静期，只改常数就够
    expect(commissionInitialStatus(7)).toBe("cooling")
  })

  it("withdrawProgress：零门槛下余额达通道下限就能提，差多少要算准", () => {
    // 月卡一单佣金 ¥14.5 —— 高于通道下限，当场可提
    const ok = withdrawProgress(1450)
    expect(ok.canWithdraw).toBe(true)
    expect(ok.shortfallFen).toBe(0)
    expect(ok.hasBalance).toBe(true)

    // 低于微信单笔最低（¥0.10）：不能提，但要算出还差多少
    const small = withdrawProgress(5)
    expect(small.canWithdraw).toBe(false)
    expect(small.hasBalance).toBe(true)
    expect(small.shortfallFen).toBe(995)
    expect(fmtFen(small.shortfallFen)).toBe("¥9.95")

    // 差 1 分也不能提：通道下限是硬下限
    const edge = withdrawProgress(999)
    expect(edge.canWithdraw).toBe(false)
    expect(edge.shortfallFen).toBe(1)

    // 一分钱都没有：和"差下限"是两种状态
    const empty = withdrawProgress(0)
    expect(empty.canWithdraw).toBe(false)
    expect(empty.hasBalance).toBe(false)

    // shortfall 不得为负（界面会显示"还差 -¥x"）
    expect(withdrawProgress(20000).shortfallFen).toBe(0)
  })

  it("**源码断言**：佣金链路与提现路由都从 partner-rules 取数，不再各写一份字面量", () => {
    const sub = read("src/lib/subscription.ts")
    /**
     * 2026-11-12：归因窗口取消（改为长期有效）后方向又翻回来了 ——
     * 断言"佣金链路不许出现窗口判定"，归因有效性必须走 partner-rules 的
     * `isAfterAttributionBind`。关键是不能出现裸的天数字面量：一旦有人
     * 在链路里手写天数，就会出现「界面说长期有效、代码判已过期」这类
     * 直接让推广员少拿钱的故障。
     */
    expect(sub).toContain("isAfterAttributionBind")
    expect(sub).not.toContain("isWithinAttributionWindow")
    expect(sub).not.toContain("ATTRIBUTION_WINDOW_DAYS")
    expect(sub).not.toContain("90 * 24 * 60 * 60 * 1000")
    expect(sub).not.toMatch(/createdAt\)\.getTime\(\)\s*-?\s*orderTime/)
    // 冷静期不能再出现裸的 15 天字面量
    expect(sub).not.toContain("15 * 24 * 60 * 60 * 1000")
    expect(sub).toContain("COMMISSION_COOLING_DAYS")
    // 2026-11：新佣金必须经唯一判定点落 available，不能再写死 status: "cooling"
    expect(sub).toContain("commissionInitialStatus()")
    expect(sub).not.toContain('status: "cooling"')
    // 佣金比例不能再写字面量（否则协议改了、这里不改，推广员会被少付钱）
    expect(sub).not.toMatch(/isFirst \? 0\.5 : 0\.3/)
    // 2026-10 分档后：比例经 commissionRateFor(plan, isFirst) 从 partner-rules 取
    // （会员卡首单 60% / 续签 40%，合伙人版固定 50%）
    expect(sub).toContain("commissionRateFor")

    const withdraw = read("src/app/api/partner/withdraw/route.ts")
    expect(withdraw).not.toMatch(/const MIN_WITHDRAW = 5000/)
    // 不再有 50 元门槛；卡的是通道下限，且同样从 partner-rules 取
    expect(withdraw).not.toContain("5000")
    expect(withdraw).toContain("WITHDRAW_MIN_FEN")
  })

  it("**源码断言**：提现门槛在界面上有解释，不能只有灰按钮", () => {
    const src = read("src/app/home/partner/PartnerDashboard.tsx")
    expect(src).toContain("withdrawProgress")
  })
})

describe("无门槛提现（2026-10 用户要求）", () => {
  it("界面 / 协议 / 接口里没有 ¥50 门槛残留（注释里说明历史原因不算）", () => {
    // 只看真实会给用户看的文案与判定：注释里写"以前是满 50 元"是必要的背景说明
    const strip = (t: string) =>
      t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1")
    const dash = strip(read("src/app/home/partner/PartnerDashboard.tsx"))
    const join = strip(read("src/app/home/partner/PartnerJoin.tsx"))
    const agreement = strip(read("src/lib/partner-agreement-snapshot.ts"))
    const route = strip(read("src/app/api/partner/withdraw/route.ts"))
    for (const src of [dash, join, agreement]) {
      expect(src).not.toContain("¥50")
      expect(src).not.toContain("满 ¥")
    }
    // 接口不该再写死 5000（¥50）
    expect(route).not.toContain("5000")
  })

  it("界面区分「一分钱都没有」和「低于通道下限」两种不可提状态", () => {
    // 2026-10-22 提现表单与说明文案迁到独立页 WithdrawClient
    const client = read("src/app/home/partner/withdraw/WithdrawClient.tsx")
    // 两种文案都要在，且都读 partner-rules 的下限常量
    expect(client).toContain("暂无佣金可提")
    expect(client).toContain("再累计")
    expect(client).toContain("WITHDRAW_MIN_FEN")
    expect(client).toContain("最低提现金额")
  })

  it("通道下限的来源写在代码里（含商户平台配置路径），避免有人再按 ¥50 改回去", () => {
    const rules = read("src/lib/partner-rules.ts")
    expect(rules).toContain("单笔转账最低金额默认为 0.3 元")
    expect(rules).toContain("商家转账到零钱")
    expect(rules).toContain("转账配置")
  })

  it("协议正文与代码口径一致：最低提现 ¥10", () => {
    const agreement = read("src/lib/partner-agreement-snapshot.ts")
    expect(agreement).toContain("最低提现金额")
    expect(agreement).toContain("¥10")
  })
})
