import { describe, expect, it } from "vitest"
import { drizzle } from "drizzle-orm/mysql2"
import { eq, sql } from "drizzle-orm"
import * as schema from "@/lib/db/schema"

/**
 * 后台「用户管理」列表曾经整页 500，根因是 SQL 歧义，不是数据问题：
 *
 *   select `users`.`id`, coalesce(`n`, 0), coalesce(`n`, 0) from `users`
 *   left join (select `user_id`, count(*) as `n` ...) `practice_agg` ...
 *   left join (select `user_id`, count(*) as `n` ...) `paid_agg` ...
 *
 * Drizzle 在 sql`` 模板里引用子查询列时**只渲染列名本身**（不带派生表别名），
 * 于是两个 left join 的派生表各有一列 n，MySQL 直接报
 * ERROR 1052 (ER_NON_UNIQ_ERROR) "Column 'n' in field list is ambiguous"。
 *
 * 这里把两条子查询的构造方式照抄 route 里的写法（同款别名），断言渲染出的
 * 两个 coalesce 引用的是**不同列名**。改回同名别名就会立刻红。
 */

const { practiceRecords, paymentOrders, users } = schema

function render(practiceAlias: string, paidAlias: string) {
  const db = drizzle.mock({ schema, mode: "default" })
  const practiceAgg = db
    .select({ userId: practiceRecords.userId, n: sql<number>`count(*)`.as(practiceAlias) })
    .from(practiceRecords)
    .groupBy(practiceRecords.userId)
    .as("practice_agg")
  const paidAgg = db
    .select({ userId: paymentOrders.userId, n: sql<number>`count(*)`.as(paidAlias) })
    .from(paymentOrders)
    .where(eq(paymentOrders.status, "paid"))
    .groupBy(paymentOrders.userId)
    .as("paid_agg")

  return db
    .select({
      id: users.id,
      practiceCount: sql<number>`coalesce(${practiceAgg.n}, 0)`,
      paidOrderCount: sql<number>`coalesce(${paidAgg.n}, 0)`,
    })
    .from(users)
    .leftJoin(practiceAgg, eq(practiceAgg.userId, users.id))
    .leftJoin(paidAgg, eq(paidAgg.userId, users.id))
    .toSQL()
}

describe("后台用户列表的计数子查询", () => {
  it("两个子查询的计数列必须不同名，否则 select 里的 coalesce 会歧义", () => {
    const { sql: text } = render("practice_count", "paid_count")
    expect(text).toContain("as `practice_count`")
    expect(text).toContain("as `paid_count`")
    expect(text).toContain("coalesce(`practice_count`, 0)")
    expect(text).toContain("coalesce(`paid_count`, 0)")
  })

  it("两个 coalesce 不能渲染成同一列名（这是 1052 的成因）", () => {
    const { sql: text } = render("practice_count", "paid_count")
    const referenced = [...text.matchAll(/coalesce\(`([^`]+)`, 0\)/g)].map((m) => m[1])
    expect(referenced).toHaveLength(2)
    expect(new Set(referenced).size).toBe(2)
  })

  it("route 源码里不能再出现同名 n 别名", async () => {
    const fs = await import("node:fs/promises")
    const source = await fs.readFile("src/app/api/admin/users/route.ts", "utf8")
    const aliases = [...source.matchAll(/count\(\*\)`?\.as\("([^"]+)"\)/g)].map((m) => m[1])
    expect(aliases.length).toBeGreaterThanOrEqual(2)
    expect(new Set(aliases).size).toBe(aliases.length)
  })
})
