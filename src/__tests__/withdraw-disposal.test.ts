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

  it("pre-insert values 带 claimedCommissionIds: JSON.stringify(claimedIds)", () => {
    // 计划原锚点是 slice(0, indexOf("const rollbackClaim"))，但实际文件里
    // rollbackClaim 定义在预落单（Step 1.5）之前，按它切会把预落单整段切掉、
    // 断言恒假。改用预落单自己的 catch 作上界：head 恰好覆盖到预落单 try 块为止。
    const head = src.slice(0, src.indexOf("catch (preInsertErr)"))
    expect(head).toContain("claimedCommissionIds: JSON.stringify(claimedIds)")
  })
})
