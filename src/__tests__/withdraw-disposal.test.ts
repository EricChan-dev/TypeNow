import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import {
  canDispose,
  parseClaimedCommissionIds,
} from "@/lib/withdraw-safety"

const read = (p: string) => readFileSync(p, "utf8")
// 去掉注释，避免断言被注释里的同形文本误命中（测试写的是"绊线非保证"）
const stripComments = (src: string) =>
  src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "")

describe("migration 00045 提现资金处置列", () => {
  const sql = stripComments(read("db/migrations/00045_withdraw_disposal.sql"))

  it("两列都是可空 ADD COLUMN（旧代码安全）", () => {
    expect(sql).toContain("ADD COLUMN claimed_commission_ids TEXT NULL")
    expect(sql).toContain("ADD COLUMN handled_by VARCHAR(36) NULL")
  })

  it("带先 DDL 后部署的顺序警告与回滚语句", () => {
    expect(sql).toContain("先在数据库执行本 DDL，再部署新代码")
    expect(sql).toContain("DROP COLUMN claimed_commission_ids")
    expect(sql).toContain("DROP COLUMN handled_by")
    expect(sql).toContain("是否需要手动执行：需要")
  })
})

describe("schema withdrawalRequests 资金处置列", () => {
  const src = stripComments(read("src/lib/db/schema.ts"))

  it("declared handledBy + claimedCommissionIds", () => {
    expect(src).toContain('handledBy: varchar("handled_by", { length: 36 })')
    expect(src).toContain('claimedCommissionIds: text("claimed_commission_ids")')
  })

  it("策略注释承认 dispose 是唯一允许改 status 的后台路径", () => {
    // 该判据只写在策略注释里，而 stripComments 会把块注释剥掉 —— 对剥过的
    // src 断言等于断言自己删掉的目标。这里对原始源码断言（要查的就是注释）。
    expect(read("src/lib/db/schema.ts")).toContain(
      "dispose 接口在事务 + FOR UPDATE + 条件更新保护下流转",
    )
  })
})

describe("parseClaimedCommissionIds", () => {
  it("JSON 字符串数组 → 过滤空串后原样返回", () => {
    expect(parseClaimedCommissionIds('["a","b"]')).toEqual(["a", "b"])
    expect(parseClaimedCommissionIds('["a","","b"]')).toEqual(["a", "b"])
  })
  it("null/空串/坏 JSON/非数组/元素非字符串 → 一律 []，绝不抛错", () => {
    expect(parseClaimedCommissionIds(null)).toEqual([])
    expect(parseClaimedCommissionIds("")).toEqual([])
    expect(parseClaimedCommissionIds("not-json")).toEqual([])
    expect(parseClaimedCommissionIds('{"a":1}')).toEqual([])
    expect(parseClaimedCommissionIds("[1,2]")).toEqual([])
  })
})

describe("canDispose", () => {
  const ok = { claimedIds: ["c1"] }

  it("非 processing → 409 状态已流转", () => {
    for (const s of ["pending", "completed", "failed"]) {
      expect(canDispose(s, "confirm_paid", "", ok.claimedIds)).toEqual({
        ok: false,
        code: 409,
        message: "该单已被处置或状态已流转，请刷新后重试",
      })
    }
  })

  it("confirm_paid 不要求备注也不要求 claimedIds", () => {
    expect(canDispose("processing", "confirm_paid", "", [])).toEqual({ ok: true, code: 0, message: "" })
  })

  it("confirm_unpaid 备注必填", () => {
    expect(canDispose("processing", "confirm_unpaid", "   ", ok.claimedIds)).toEqual({
      ok: false,
      code: 422,
      message: "请填写未打款的处理依据（备注必填）",
    })
  })

  it("confirm_unpaid 缺佣金占用记录 → 422 人工处理指引", () => {
    // [""] 与 ["   "] 钉住 trim 口径：全空/纯空白占用都不算占用记录
    for (const ids of [[], [""], ["   "]]) {
      expect(canDispose("processing", "confirm_unpaid", "核实未打款", ids)).toEqual({
        ok: false,
        code: 422,
        message: "历史数据缺少佣金占用记录，无法自动回滚，请人工在佣金表处理后更新本单",
      })
    }
  })

  it("confirm_unpaid 合法 → ok", () => {
    expect(canDispose("processing", "confirm_unpaid", "核实未打款", ok.claimedIds)).toEqual({
      ok: true,
      code: 0,
      message: "",
    })
  })
})

describe("withdraw 路由预落单持久化佣金占用", () => {
  const src = stripComments(read("src/app/api/partner/withdraw/route.ts"))

  it("落单 values 带 claimedCommissionIds: JSON.stringify(picked)", () => {
    // 新实现把「占用佣金 + 落 pending 单」放进同一个事务，不再有单独的预落单
    // （Step 1.5）。占用 id 必须在插入时就写进 claimed_commission_ids，
    // 否则后台驳回/批量失败时无法精确回滚。
    expect(src).toContain("claimedCommissionIds: JSON.stringify(picked)")
  })
})

describe("dispose 接口：结构与资金安全", () => {
  const src = stripComments(
    read("src/app/api/admin/withdrawals/[id]/dispose/route.ts"),
  )

  it("POST + requireAdmin + 只接受两种 action", () => {
    expect(src).toContain("export async function POST")
    expect(src).toContain("requireAdmin()")
    expect(src).toContain('"confirm_paid"')
    expect(src).toContain('"confirm_unpaid"')
  })

  it("事务内 FOR UPDATE 行锁 + 条件更新受 affectedRows 保护", () => {
    // drizzle 的行锁 API 是小写 .for("update")（与 withdraw 路由 claim 事务同款）；
    // 大写 "FOR UPDATE" 只存在于注释里、会被 stripComments 剥掉，故断言 API 本形
    expect(src).toContain('.for("update")')
    expect(src).toContain("affectedRows")
    // 条件更新守卫在 TS 源码里是 drizzle eq() 双引号形；计划里的 SQL 单引号形不会出现
    expect(src).toContain('status, "processing")')
  })

  it("未打款回滚精确到 claimedIds，且撤销欠款抵扣", () => {
    expect(src).toContain("inArray(partnerCommissions.id, claimedIds)")
    expect(src).toContain("settledWithdrawalId: null")
    // 回滚完整性守卫：恢复行数 ≠ 期望占用数必须整体回滚（最关键的资金
    // 守卫，漏钉则误删后 CI 不红——审查变异实验证实）
    expect(src).toContain("affectedRows(restored) !== claimedIds.length")
  })

  it("通知在事务提交之后才发", () => {
    // 仓内惯例：db 判空后收拢为非空局部量 database 再开事务（withdraw 路由同款）；
    // 计划写的 "await tx.transaction" 把外层连接与回调内的 tx 混写了
    expect(src.indexOf("await database.transaction")).toBeGreaterThanOrEqual(0)
    // 「提交之后」用事务后 catch 里的 500 文案做分界：500 文案只存在于
    // try/catch（事务调用）之后、首个 pushNotice 之前；若有人把通知挪进
    // 事务回调，此断言即红（只比 transaction 下标大钉不住回调体）
    expect(src.indexOf("pushNotice(")).toBeGreaterThan(src.indexOf("处置失败，请人工核对后重试"))
  })

  it("事务失败打 CRITICAL 日志并回 500", () => {
    expect(src).toContain("CRITICAL")
    expect(src).toContain("处置失败，请人工核对后重试")
  })
})

describe("文案对齐：不再谎报「自动更新」", () => {
  it("常量已改为平台确认口径", () => {
    const src = stripComments(read("src/lib/withdraw-safety.ts"))
    expect(src).toContain(
      'export const AWAITING_CONFIRM_WITHDRAW_MESSAGE = "提现已受理，平台确认到账后提现记录会更新，请勿重复申请"',
    )
  })

  it("伙伴端 fallback 字面量与「T+1 批次出款」口径一致", () => {
    // 2026-10-22 提现表单迁到独立页 src/app/home/partner/withdraw/WithdrawClient.tsx
    const src = stripComments(read("src/app/home/partner/withdraw/WithdrawClient.tsx"))
    expect(src).toContain("提现已提交，平台审核后${whenFallback}转账到${provider === \"wechat\" ? \"微信零钱\" : \"支付宝账户\"}")
    expect(src).not.toContain("会自动更新状态")
  })

  it("withdraw-batch-display 测试断言同步", () => {
    const src = stripComments(read("src/__tests__/withdraw-batch-display.test.ts"))
    // 2026-11 起兜底文案按通道分支（微信零钱 / 支付宝账户）。这里比对的是
    // 另一个测试文件的**源码文本**，里面带着转义后的 \" —— 所以只断言不会
    // 随文案漂移的骨架 + 两个通道各自的关键词，不去逐字复刻转义序列。
    expect(src).toContain("提现已提交，平台审核后${whenFallback}转账到")
    expect(src).toContain("微信零钱")
    expect(src).toContain("支付宝账户")
  })
})

describe("admin 页资金处置入口", () => {
  const src = stripComments(read("src/app/admin/withdrawals/page.tsx"))

  it("processing 行有确认到账/确认未打款两个入口，走 dispose 接口", () => {
    expect(src).toContain("openDispose(row, \"confirm_paid\")")
    expect(src).toContain("openDispose(row, \"confirm_unpaid\")")
    expect(src).toContain("/dispose`")
    // 入口红线：只对 processing 行出现（completed/failed/pending 不出处置按钮）
    expect(src).toContain('{row.status === "processing" && (')
    expect(src).toContain("width={280}")
  })

  it("处置 Modal：uncertain 行带查单警示，未打款备注必填占位", () => {
    // 2026-11：提现分微信/支付宝两条出款链路，查单目标得按渠道走，
    // 不能再把所有人指到「微信商户平台」。
    expect(src).toContain("微信商家转账 / 支付宝转账")
    expect(src).toContain("未打款的处理依据（必填）")
    expect(src).toContain("destroyOnHidden")
    // 前端空备注拦截（后端 canDispose 422 为第二重）
    expect(src).toContain('!disposeNote.trim()')
  })

  it("提交后 invalidate 列表", () => {
    expect(src).toContain('invalidate({ resource: "withdrawals", invalidates: ["list"] })')
  })
})
