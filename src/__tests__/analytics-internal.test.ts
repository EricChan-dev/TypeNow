/**
 * 报表侧的「内部流量」口径（src/lib/analytics-internal*.ts）。
 *
 * 这里盯的是三个**静默出错**的地方 —— 每一个都不会报错，只会让报表数字变小：
 *
 *   1. 匿名事件被误删。`NULL NOT IN (...)` 在 SQL 三值逻辑里是 NULL 而不是 TRUE，
 *      少写一个 `IS NULL` 分支，全部匿名流量就会消失。而这在报表上只表现为
 *      「匿名访客突然归零」，看起来像"真的没人来"。
 *   2. `signup_channel` 为 NULL 的真实用户被误删。直接对内部谓词取反
 *      （`NOT (role='admin' OR channel='dev')`）会踩同一个坑 —— 而
 *      signup_channel 允许为 NULL（历史用户、手机号注册），一旦出错
 *      「注册数」会直接腰斩。
 *   3. 默认值不是 hide。后台不加参数时若默认全量，那 53% 的 admin 流量
 *      会立刻回到每一张报表里。
 *
 * 渲染 SQL 的方式与 admin-event-filter.test.ts 一致：用 MySQL dialect 把
 * drizzle 的 SQL 对象转成「真正的 SQL 文本 + 参数」，比断言对象结构更接近
 * 数据库实际收到的东西。
 *
 * 断言一律对**正则**做、不比对字面大小写：drizzle 的 MySQL dialect 输出关键字
 * 是大写的（`IS NULL` / `NOT IN`），把测试绑死在大小写上会让它一升级就红，
 * 而真正要钉住的是语义。
 */
import { describe, it, expect } from "vitest"
import { MySqlDialect } from "drizzle-orm/mysql-core"
import {
  INTERNAL_SCOPES,
  INTERNAL_SCOPE_LABELS,
  parseInternalScope,
} from "@/lib/analytics-internal-scope"
import { internalScopeWhere, internalUsersWhere } from "@/lib/analytics-internal"
import { parseEventFilter, buildEventWhere } from "@/lib/admin-event-filter"

const dialect = new MySqlDialect()

const params = (init: Record<string, string> = {}) => new URLSearchParams(init)

/** 渲染 SQL 对象；undefined（= 不加条件）保持 undefined，由调用方断言 */
function renderWhere(sqlObj: ReturnType<typeof internalScopeWhere>) {
  return sqlObj ? dialect.sqlToQuery(sqlObj) : undefined
}

const labelKeys = Object.keys(INTERNAL_SCOPE_LABELS)

describe("parseInternalScope", () => {
  it("缺省是 hide —— 默认就把自己人排掉", () => {
    expect(parseInternalScope(params())).toBe("hide")
    expect(parseInternalScope(params({ internal: "" }))).toBe("hide")
  })

  it("白名单内的值原样接受", () => {
    expect(parseInternalScope(params({ internal: "hide" }))).toBe("hide")
    expect(parseInternalScope(params({ internal: "all" }))).toBe("all")
    expect(parseInternalScope(params({ internal: "only" }))).toBe("only")
  })

  it("非法值回落 hide（不能因为写错参数就把内部流量放进来）", () => {
    expect(parseInternalScope(params({ internal: "hidden" }))).toBe("hide")
    expect(parseInternalScope(params({ internal: "1" }))).toBe("hide")
    expect(parseInternalScope(params({ internal: "ALL" }))).toBe("hide")
  })

  it("三种口径都有中文标签（下拉框直接用它）", () => {
    for (const s of INTERNAL_SCOPES) {
      expect(INTERNAL_SCOPE_LABELS[s].length).toBeGreaterThan(0)
    }
    // 标签表的键必须与口径清单一致，否则下拉框会少一项/多一项
    expect(labelKeys.sort()).toEqual([...INTERNAL_SCOPES].sort())
  })
})

describe("internalScopeWhere（作用在 analytics_events 上）", () => {
  it("scope=all 不加条件（返回 undefined）", () => {
    expect(internalScopeWhere("all")).toBeUndefined()
    expect(renderWhere(internalScopeWhere("all"))).toBeUndefined()
  })

  it("hide：匿名必须保留 —— `IS NULL` 分支少了整段匿名流量就没了", () => {
    const q = renderWhere(internalScopeWhere("hide"))!
    expect(q.sql).toMatch(/IS NULL/i)
    // 内部账号的判定走子查询，users 表要出现
    expect(q.sql).toContain("users")
  })

  it("hide 用的是 NOT IN 而不是裸 IN（方向不能反）", () => {
    expect(renderWhere(internalScopeWhere("hide"))!.sql).toMatch(/NOT IN/i)
  })

  it("only：匿名被排除，只留内部账号", () => {
    const q = renderWhere(internalScopeWhere("only"))!
    expect(q.sql).toMatch(/\bIN\b/i)
    expect(q.sql).not.toMatch(/NOT IN/i)
    // 不要 IS NULL 分支：只看内部账号，匿名行本来就不属于这一口径
    expect(q.sql).not.toMatch(/IS NULL/i)
  })

  it("hide 与 only 的条件互不相同（同一个表达式就没意义了）", () => {
    expect(renderWhere(internalScopeWhere("hide"))!.sql).not.toBe(
      renderWhere(internalScopeWhere("only"))!.sql,
    )
  })
})

describe("internalUsersWhere（作用在 users 表上）", () => {
  it("scope=all 不加条件", () => {
    expect(internalUsersWhere("all")).toBeUndefined()
  })

  it("hide：显式写出 signup_channel IS NULL（否则真实用户会被一起判掉）", () => {
    const q = renderWhere(internalUsersWhere("hide"))!
    expect(q.sql).toMatch(/IS NULL/i)
    // 不能只是对内部谓词取反 —— 那正是三值逻辑出错的地方
    expect(q.sql).toContain("<>")
    expect(q.sql).toContain("admin")
    expect(q.sql).toContain("dev")
  })

  it("hide 与 only 互为反面且都不带子查询（作用在本表上）", () => {
    const hide = renderWhere(internalUsersWhere("hide"))!
    const only = renderWhere(internalUsersWhere("only"))!
    expect(hide.sql).not.toBe(only.sql)
    // users 本表条件不该再套 SELECT id FROM users（那是事件表才需要的）
    expect(hide.sql.toLowerCase()).not.toContain("select")
    expect(only.sql.toLowerCase()).not.toContain("select")
  })
})

describe("与埋点筛选器的接线", () => {
  it("缺省筛选就带上内部流量条件（默认 hide）", () => {
    const f = parseEventFilter(params({ range: "all" }))
    expect(f.internal).toBe("hide")
    const q = renderWhere(buildEventWhere(f))!
    expect(q.sql).toContain("users")
  })

  it("internal=all 时完全不套内部流量过滤", () => {
    const w = buildEventWhere(parseEventFilter(params({ range: "all", internal: "all" })))
    // range=all + internal=all → 没有任何条件，drizzle 视为不加 WHERE
    expect(w).toBeUndefined()
  })

  it("即使按 userId 钻取也照常应用口径（否则点进 admin 详情是空表）", () => {
    const q = renderWhere(buildEventWhere(parseEventFilter(params({ userId: "u1", range: "all" }))))!
    expect(q.sql).toContain("users")
    expect(q.params).toContain("u1")
  })

  it("切到 only 时条件与默认 hide 不同（下拉框真的起作用）", () => {
    const hide = renderWhere(buildEventWhere(parseEventFilter(params({ range: "all" }))))!
    const only = renderWhere(
      buildEventWhere(parseEventFilter(params({ range: "all", internal: "only" }))),
    )!
    expect(hide.sql).not.toBe(only.sql)
  })
})
