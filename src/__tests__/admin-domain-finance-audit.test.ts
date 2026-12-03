import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextResponse } from "next/server"
import { MySqlDialect } from "drizzle-orm/mysql-core"
import type { SQL } from "drizzle-orm"
import fs from "node:fs"
import path from "node:path"

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  select: vi.fn(),
  insert: vi.fn(),
  update: vi.fn(),
  transaction: vi.fn(),
  logAdminAction: vi.fn(),
  getCachedCount: vi.fn(),
}))

vi.mock("@/lib/admin-auth", () => ({ requireAdmin: mocks.auth }))
vi.mock("@/lib/db", () => ({
  db: {
    select: mocks.select,
    insert: mocks.insert,
    update: mocks.update,
    transaction: mocks.transaction,
  },
}))
vi.mock("@/lib/admin-audit", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/admin-audit")>()
  return {
    ...actual,
    logAdminAction: mocks.logAdminAction,
  }
})
vi.mock("@/lib/stats-cache", () => ({
  DAILY_TTL_MS: 86400_000,
  STATS_KEYS: {
    totalSentences: "total_sentences",
    totalCourses: "total_courses",
    totalLessons: "total_lessons",
  },
  getCachedCount: mocks.getCachedCount,
}))

import { GET as getDashboard } from "@/app/api/admin/dashboard/route"
import { GET as getExport } from "@/app/api/admin/finance-tools/export/route"
import { GET as getAlerts } from "@/app/api/admin/finance/alerts/route"
import { GET as getSettlements } from "@/app/api/admin/finance/settlements/route"
import { GET as getAuditLogs } from "@/app/api/admin/audit-logs/route"

const dialect = new MySqlDialect()

function renderSql(expr: SQL | undefined): { sql: string; params: unknown[] } {
  if (!expr) return { sql: "", params: [] }
  return dialect.sqlToQuery(expr)
}

function readSrc(relPath: string): string {
  return fs.readFileSync(path.join(process.cwd(), relPath), "utf8")
}

beforeEach(() => {
  vi.resetAllMocks()
  mocks.auth.mockResolvedValue({ userId: "admin-1" })
  mocks.getCachedCount.mockResolvedValue(10)
  mocks.logAdminAction.mockResolvedValue(undefined)
})

describe("1. 仪表盘后端 API（dashboard/route.ts）", () => {
  it("自定义区间下 dailyUsers/dailyPractice/dailyEvents 均包含上界 lte，trialClaims 查 users.trial_claimed_at 且排除内部账号，并返回 todos", async () => {
    const capturedWheres: Array<{ fromTable: unknown; where?: SQL; grouped: boolean }> = []

    mocks.select.mockImplementation((fields?: Record<string, unknown>) => ({
      from: (table: unknown) => {
        const entry: { fromTable: unknown; where?: SQL; grouped: boolean } = {
          fromTable: table,
          grouped: false,
        }
        capturedWheres.push(entry)
        const rowsResult = () => {
          if (fields && "visitors" in fields) {
            return Promise.resolve([{ visitors: 12, anonymous: 3, events: 20 }])
          }
          if (fields && "fen" in fields && !("date" in fields)) {
            return Promise.resolve([{ n: 2, fen: 5800 }])
          }
          if (fields && "date" in fields) {
            return Promise.resolve([{ date: "2026-10-02", n: 5, fen: 2900 }])
          }
          return Promise.resolve([{ n: 4 }])
        }
        return {
          where: (w?: SQL) => {
            entry.where = w
            const p = rowsResult()
            return Object.assign(p, {
              groupBy: () => {
                entry.grouped = true
                return rowsResult()
              },
            })
          },
          then: (onfulfilled?: (v: unknown) => unknown, onrejected?: (e: unknown) => unknown) =>
            rowsResult().then(onfulfilled, onrejected),
        }
      },
    }))

    const res = await getDashboard(
      new Request("http://localhost/api/admin/dashboard?range=custom&from=2026-10-01&to=2026-10-07"),
    )
    expect(res.status).toBe(200)
    const body = await res.json()

    // 1) 四条按天趋势查询都必须带 <= 上界
    const groupedSqls = capturedWheres
      .filter((c) => c.grouped)
      .map((c) => renderSql(c.where).sql)
    expect(groupedSqls).toHaveLength(4)
    for (const sqlText of groupedSqls) {
      expect(sqlText).toContain("<=")
    }

    // 2) trialClaims 查 users.trial_claimed_at（不再查 analytics_events 的 trial_claimed），并排除 admin 与 dev
    const allSqls = capturedWheres.map((c) => {
      const q = renderSql(c.where)
      return `${q.sql} :: ${JSON.stringify(q.params)}`
    })
    expect(allSqls.some((s) => s.includes("trial_claimed") && !s.includes("trial_claimed_at"))).toBe(false)
    const trialQuery = allSqls.find((s) => s.includes("trial_claimed_at"))
    expect(trialQuery).toBeDefined()
    expect(trialQuery).toContain("admin")
    expect(trialQuery).toContain("dev")

    // 3) todos 结构齐全
    expect(body.todos).toEqual({
      pendingPartnerApps: 4,
      unhandledWithdrawals: 4,
      pendingStudio: 4,
      openFeedbacks: 4,
    })
    expect(body.activity.trialClaims).toBe(4)
  })

  it("todos 子查询部分异常时单项安全回退为 0，不影响其他待办与主面板响应", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    let callIdx = 0
    mocks.select.mockImplementation((fields?: Record<string, unknown>) => ({
      from: () => {
        callIdx += 1
        // 第 15 次为 pendingPartnerApps（正常返回 1），第 16~18 次模拟表异常抛错
        const shouldFail = callIdx >= 16
        const makeResult = () => {
          if (shouldFail) return Promise.reject(new Error("table locked"))
          if (fields && "visitors" in fields) return Promise.resolve([{ visitors: 1, anonymous: 0, events: 1 }])
          if (fields && "fen" in fields && !("date" in fields)) return Promise.resolve([{ n: 0, fen: 0 }])
          if (fields && "date" in fields) return Promise.resolve([])
          return Promise.resolve([{ n: 1 }])
        }
        return {
          where: () => {
            const p = makeResult()
            return Object.assign(p, {
              groupBy: () => makeResult(),
            })
          },
          then: (onfulfilled?: (v: unknown) => unknown, onrejected?: (e: unknown) => unknown) =>
            makeResult().then(onfulfilled, onrejected),
        }
      },
    }))

    const res = await getDashboard(new Request("http://localhost/api/admin/dashboard?range=today"))
    errSpy.mockRestore()
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.todos).toEqual({
      pendingPartnerApps: 1,
      unhandledWithdrawals: 0,
      pendingStudio: 0,
      openFeedbacks: 0,
    })
  })
})

describe("2. 财务导出与异常扫描后端（export/route.ts & finance/alerts/route.ts）", () => {
  it("export/route.ts 输出上海时区时间、补齐提现渠道与单号列，并改用 logAdminAction 记审计", async () => {
    mocks.select.mockReturnValue({
      from: () => ({
        where: () => ({
          orderBy: () => ({
            limit: vi.fn().mockResolvedValue([
              {
                id: "w-1",
                partnerId: "p-1",
                payoutProvider: "alipay",
                amountFen: 5000,
                outBillNo: "OB123",
                partnerTradeNo: "PT456",
                transferId: "TX789",
                transferState: "SUCCESS",
                status: "completed",
                failReason: null,
                createdAt: new Date("2026-11-01T02:27:38.000Z"),
                completedAt: new Date("2026-11-01T03:00:00.000Z"),
              },
            ]),
          }),
        }),
      }),
    })

    const req = new Request("http://localhost/api/admin/finance-tools/export?period=2026-11&kind=withdrawals")
    const res = await getExport(req)
    expect(res.status).toBe(200)
    const csv = await res.text()

    // 北京时间 10:27:38 与 11:00:00，不含 UTC ISO 的 T02:27:38.000Z
    expect(csv).toContain("2026-11-01 10:27:38")
    expect(csv).toContain("2026-11-01 11:00:00")
    expect(csv).not.toContain("2026-11-01T02:27:38")
    expect(csv).toContain("payoutProvider")
    expect(csv).toContain("partnerTradeNo")
    expect(csv).toContain("outBillNo")
    expect(csv).toContain("alipay")
    expect(csv).toContain("PT456")

    expect(mocks.insert).not.toHaveBeenCalled()
    expect(mocks.logAdminAction).toHaveBeenCalledWith(
      { userId: "admin-1" },
      {
        action: "finance_export",
        targetType: "finance",
        targetId: "2026-11",
        targetLabel: "withdrawals (2026-11)",
        detail: { kind: "withdrawals", period: "2026-11", rows: 1 },
      },
      req,
    )
  })

  it("finance/alerts/route.ts 保持单次 leftJoin 并补选 partnerTradeNo / outBillNo / payoutProvider / amount / createdAt", async () => {
    let selectedFields: Record<string, unknown> = {}
    const limit = vi.fn().mockResolvedValue([
      {
        id: "w-1",
        amount: 3000,
        status: "failed",
        payoutProvider: "alipay",
        partnerTradeNo: "PT-1",
        outBillNo: "OB-1",
        createdAt: new Date("2026-11-02T00:00:00Z"),
        settlementId: null,
      },
    ])
    mocks.select.mockImplementation((fields: Record<string, unknown>) => {
      selectedFields = fields
      return {
        from: () => ({
          leftJoin: () => ({
            where: () => ({
              orderBy: () => ({ limit }),
            }),
          }),
        }),
      }
    })

    const res = await getAlerts()
    expect(res.status).toBe(200)
    expect(Object.keys(selectedFields)).toEqual(
      expect.arrayContaining(["id", "amount", "status", "payoutProvider", "partnerTradeNo", "outBillNo", "createdAt", "settlementId"]),
    )
    const body = await res.json()
    expect(body.data[0]).toMatchObject({
      id: "w-1",
      payoutProvider: "alipay",
      partnerTradeNo: "PT-1",
      outBillNo: "OB-1",
    })
  })
})

describe("3. 结算档案 GET 移除读噪音 & 操作审计后端修复", () => {
  it("GET /api/admin/finance/settlements 不再写入 finance_read 审计日志", async () => {
    mocks.select.mockReturnValue({
      from: () => ({
        where: () => ({
          orderBy: () => ({
            limit: vi.fn().mockResolvedValue([{ id: "s-1", period: "2026-11" }]),
          }),
        }),
      }),
    })

    const res = await getSettlements(
      new Request("http://localhost/api/admin/finance/settlements?period=2026-11"),
    )
    expect(res.status).toBe(200)
    expect(mocks.insert).not.toHaveBeenCalled()
  })

  it("GET /api/admin/audit-logs 对 q 做 escapeLike 并搜 targetId/ip，且操作人下拉按 groupBy 去重", async () => {
    let listWhere: SQL | undefined
    let groupByCalled = false

    let selectCall = 0
    mocks.select.mockImplementation(() => {
      selectCall += 1
      if (selectCall === 1) {
        return {
          from: () => ({
            where: (w?: SQL) => {
              listWhere = w
              return {
                orderBy: () => ({
                  limit: () => ({
                    offset: vi.fn().mockResolvedValue([]),
                  }),
                }),
              }
            },
          }),
        }
      }
      if (selectCall === 2) {
        return {
          from: () => ({
            where: () => Promise.resolve([{ total: 0 }]),
          }),
        }
      }
      // 第 3 次：actors 下拉聚合
      const chain = {
        where: () => chain,
        groupBy: () => {
          groupByCalled = true
          return chain
        },
        orderBy: () => ({
          limit: vi.fn().mockResolvedValue([
            { adminId: "a-1", adminLabel: "管理员甲" },
            { adminId: "a-2", adminLabel: "管理员乙" },
          ]),
        }),
      }
      return { from: () => chain }
    })

    const res = await getAuditLogs(
      new Request("http://localhost/api/admin/audit-logs?q=100%25_ip"),
    )
    expect(res.status).toBe(200)
    const body = await res.json()

    const rendered = renderSql(listWhere)
    expect(rendered.sql).toContain("`target_id` like")
    expect(rendered.sql).toContain("`ip` like")
    expect(rendered.params).toContain("%100\\%\\_ip%")
    expect(groupByCalled).toBe(true)
    expect(body.actors).toEqual([
      { id: "a-1", label: "管理员甲" },
      { id: "a-2", label: "管理员乙" },
    ])
  })
})

describe("4. 前端五大页面契约与交互修复校验", () => {
  it("仪表盘（admin/page.tsx）：错误提示、手动刷新、待办巡检条、自定义区间钻取、最近支付汉化与加载态", () => {
    const src = readSrc("src/app/admin/page.tsx")
    expect(src).toContain('type="error"')
    expect(src).toContain("重试")
    expect(src).toContain("刷新")
    expect(src).toContain("todos")
    expect(src).toContain("/admin/subscriptions")
    expect(src).toContain("/admin/studio")
    expect(src).toContain("/admin/payments")
    expect(src).toContain("查看全部")
    expect(src).toContain("ordersLoading")
    expect(src).toContain("已取消")
    expect(src).toContain("已过期")
    expect(src).toContain("下单时间")
    expect(src).toContain("#4F46E5")
    expect(src).not.toContain("#1677ff")
    // 自定义区间 from / to 透传
    expect(src).toMatch(/range === "custom"/)
  })

  it("经营看板（admin/finance/page.tsx）：不卸载整页闪烁、刷新按钮、自定义钻取、第3组标题与提现精准钻取", () => {
    const src = readSrc("src/app/admin/finance/page.tsx")
    expect(src).not.toMatch(/if\s*\(\s*loading\s*\)\s*\{/)
    expect(src).toContain("!data && loading")
    expect(src).toContain("refetch")
    expect(src).toContain("佣金负债与会员转化")
    expect(src).toContain('"processing"')
    expect(src).toContain('"failed"')
    expect(src).toContain('"completed"')
    expect(src).toMatch(/range === "custom"/)
  })

  it("财务工具（admin/finance-tools/page.tsx）：App.useApp、上海默认月、Blob 导出、对账明细表与异常精准直达", () => {
    const src = readSrc("src/app/admin/finance-tools/page.tsx")
    expect(src).toContain("App.useApp()")
    expect(src).toContain("todayShanghai")
    expect(src).not.toContain("window.location.href")
    expect(src).toContain("blob()")
    for (const tagText of [
      "一致",
      "金额不符",
      "状态不符",
      "交易单号不符",
      "本地缺失",
      "官方账单缺失",
      "退款单需核对退款表",
    ]) {
      expect(src).toContain(tagText)
    }
    expect(src).toContain("localCount")
    expect(src).toContain("officialCount")
    expect(src).toContain("truncated")
    expect(src).toContain('listUrl("/admin/withdrawals"')
  })

  it("佣金结算档案（admin/finance-settlements/page.tsx）：自动加载、汉化、移动端固定列、折合元提示、算实发与已申报只读锁", () => {
    const src = readSrc("src/app/admin/finance-settlements/page.tsx")
    expect(src).toContain("todayShanghai")
    expect(src).toContain("useEffect")
    expect(src).toContain("useAdminMobile")
    expect(src).toContain('scroll={{ x: "max-content" }}')
    expect(src).toContain("草稿")
    expect(src).toContain("已复核")
    expect(src).toContain("已申报归档")
    expect(src).toContain("折合 ¥")
    expect(src).toContain("自动算实发")
  })

  it("操作审计（admin/audit-logs/page.tsx）：自定义区间传 from/to、applied.rangeLabel、UA Tooltip、变更列宽与扩展 TARGET_HREF", () => {
    const src = readSrc("src/app/admin/audit-logs/page.tsx")
    expect(src).toContain('p.set("from", rangeFrom)')
    expect(src).toContain('p.set("to", rangeTo)')
    expect(src).toContain("rangeLabel")
    expect(src).toContain('r.userAgent || "无 User-Agent 记录"')
    for (const target of [
      "studio_project",
      "knowledge_lesson",
      "media_link",
      "feedback",
      "withdrawal",
      "subscription",
    ]) {
      expect(src).toContain(target)
    }
  })
})
