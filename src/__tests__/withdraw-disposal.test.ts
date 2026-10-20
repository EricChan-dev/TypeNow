import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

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
