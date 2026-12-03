/**
 * 域 D（AI 成本与对话日志、埋点分析与详情、首启漏斗、内容分析、短信回执排查）
 * 修复与升级专项单元测试。
 */
import fs from "node:fs"
import path from "node:path"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { MySqlDialect } from "drizzle-orm/mysql-core"
import type { SQL } from "drizzle-orm"
import { FEATURE_LABELS, featureLabel } from "@/lib/ai-cost"

const ROOT = process.cwd()
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), "utf8")
const dialect = new MySqlDialect()

function sqlText(expr: unknown): { sql: string; params: unknown[] } {
  if (!expr || typeof expr !== "object") return { sql: "", params: [] }
  try {
    return dialect.sqlToQuery(expr as SQL)
  } catch {
    return { sql: "", params: [] }
  }
}

// ── Mock 基础设施：支持路由级隔离测试 ─────────────────────────────────────────
const mocks = vi.hoisted(() => ({
  requireAdmin: vi.fn(),
  selectResults: [] as unknown[],
  capturedWheres: [] as unknown[],
  getSmsCredentials: vi.fn(),
  querySendDetails: vi.fn(),
}))

vi.mock("@/lib/admin-auth", () => ({
  requireAdmin: mocks.requireAdmin,
}))

vi.mock("@/lib/aliyun-sms", () => ({
  getSmsCredentials: mocks.getSmsCredentials,
  querySendDetails: mocks.querySendDetails,
}))

vi.mock("@/lib/db", () => ({
  db: {
    select: () => {
      const result = mocks.selectResults.shift() ?? []
      const chain: Record<string, unknown> = {}
      const passthrough = () => chain
      chain.from = passthrough
      chain.innerJoin = passthrough
      chain.leftJoin = passthrough
      chain.groupBy = passthrough
      chain.orderBy = passthrough
      chain.limit = passthrough
      chain.offset = passthrough
      chain.as = () => ({ vk: "vk", firstAt: "first_at", hasUser: "has_user" })
      chain.where = (w: unknown) => {
        mocks.capturedWheres.push(w)
        return chain
      }
      chain.then = (
        resolve: (v: unknown) => unknown,
        reject: (e: unknown) => unknown,
      ) =>
        result instanceof Error
          ? Promise.reject(result).then(resolve, reject)
          : Promise.resolve(result).then(resolve, reject)
      return chain
    },
  },
}))

import { GET as getAiChats } from "@/app/api/admin/ai-chats/route"
import { GET as getEventStats } from "@/app/api/admin/events/stats/route"
import { GET as getEventDetail } from "@/app/api/admin/events/[id]/route"
import { GET as getFunnel } from "@/app/api/admin/analytics/funnel/route"
import { GET as getContentAnalytics } from "@/app/api/admin/content-analytics/route"
import { GET as getSms } from "@/app/api/admin/sms/route"

beforeEach(() => {
  mocks.requireAdmin.mockResolvedValue({ id: "admin-1", role: "admin" })
  mocks.selectResults = []
  mocks.capturedWheres = []
  mocks.getSmsCredentials.mockReturnValue({ accessKeyId: "ak", accessKeySecret: "sk" })
  mocks.querySendDetails.mockReset()
})

describe("1. AI 成本词表、看板与 AI 对话日志", () => {
  it("FEATURE_LABELS 完整覆盖全部线上与管理端 AI 功能中文名", () => {
    const expected: Record<string, string> = {
      studio_parse: "投稿课程文档解析",
      studio_repair: "投稿课程 AI 修复",
      "ai-talk-turn": "AI 口语对练（单轮）",
      "ai-talk-summary": "AI 口语对练总结",
      "structure-translations": "句子结构双语解析",
      "word-details": "词汇详情 AI 生成",
      wechat_kf: "微信客服 AI 自动回复",
      admin_material_analyze: "教材导入 AI 拆句（后台）",
      admin_course_generate: "AI 一键建课（后台）",
      admin_sentence_split: "句子意群拆分（后台）",
      admin_extract_sentences: "文本批量抽句（后台）",
    }
    for (const [key, label] of Object.entries(expected)) {
      expect(FEATURE_LABELS[key]).toBe(label)
      expect(featureLabel(key)).toBe(label)
    }
  })

  it("AI 成本看板消除整页切换闪白、提供刷新按钮与列排序", () => {
    const src = read("src/app/admin/ai-cost/page.tsx")
    expect(src).not.toMatch(/if\s*\(\s*loading\s*\)\s*\{/)
    expect(src).toContain("刷新")
    expect(src).toContain("refetch")
    expect(src).toMatch(/maxHeight|Math\.min/)
    // ModelTable 与 FeatureTable 均具备列排序 sorter
    const modelSection = src.slice(src.indexOf("function ModelTable"))
    expect(modelSection).toContain("sorter")
  })

  it("AI 对话日志接口对关键词做 LIKE 转义，并扩展匹配 answer 与 error_message", async () => {
    mocks.selectResults = [
      [],
      [{ total: 0 }],
      [{ total: 0, errors: 0, freeQuota: 0, diamonds: 0, avgLatency: null }],
    ]
    const res = await getAiChats(new Request("http://localhost/api/admin/ai-chats?q=100%25_test"))
    expect(res.status).toBe(200)
    const rendered = mocks.capturedWheres.map(sqlText)
    expect(rendered[0].sql).toContain("answer")
    expect(rendered[0].sql).toContain("error_message")
    // 百分号与下划线均已转义
    expect(rendered[0].params).toContain("%100\\%\\_test%")
  })

  it("AI 对话日志页面支持 URL 钻取同步、空耗时占位、展开行快捷操作且去除外层多余 padding", () => {
    const src = read("src/app/admin/ai-chats/page.tsx")
    expect(src).toContain("useSearchParams")
    expect(src).toContain("Suspense")
    expect(src).toContain("当前筛选用户")
    expect(src).toContain("全部时间")
    expect(src).not.toContain("style={{ padding: 24 }}")
    expect(src).toContain("复制提问")
    expect(src).toContain("复制回答")
    expect(src).toContain("只看该用户对话")
  })
})

describe("2. 埋点分析与事件详情", () => {
  it("events/stats 按日粒度补齐缺失日期 0 值桶，不把稀疏事件画成相邻天", async () => {
    mocks.selectResults = [
      [{ events: 3, users: 2, anonymous: 0, sessions: 2, visitors: 2, first: "2026-10-01 10:00:00", last: "2026-10-03 12:00:00" }],
      [{ eventType: "click", events: 3, users: 2, lastAt: "2026-10-03 12:00:00" }],
      [{ page: "/home", count: 3, users: 2 }],
      [{ hour: 10, count: 3 }],
      [
        { bucket: "2026-10-01", count: 2 },
        { bucket: "2026-10-03", count: 1 },
      ],
    ]
    const res = await getEventStats(
      new Request("http://localhost/api/admin/events/stats?range=custom&from=2026-10-01&to=2026-10-04"),
    )
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.granularity).toBe("day")
    expect(body.rangeLabel).toContain("2026-10-01")
    expect(body.trend).toEqual([
      { bucket: "2026-10-01", click: 2 },
      { bucket: "2026-10-02", click: 0 },
      { bucket: "2026-10-03", click: 1 },
      { bucket: "2026-10-04", click: 0 },
    ])
  })

  it("events/[id] 同时存在 userId 与 visitorId 时用 OR 串联注册前后的完整行为轨迹", async () => {
    mocks.selectResults = [
      [{
        id: 50,
        eventType: "register_success",
        userId: "user-123",
        visitorId: "vis-abc",
        pageUrl: "/login",
        sessionId: "sess-1",
        properties: { method: "wechat" },
        createdAt: "2026-10-20 10:00:00",
        userName: "测试用户",
        userPhone: "13812345678",
        userIsPro: 0,
        userCreatedAt: "2026-10-20 10:00:00",
        userReferredBy: null,
      }],
      [{ id: 48, eventType: "page_view", pageUrl: "/", properties: null, createdAt: "2026-10-20 09:58:00", userId: null }],
      [{ id: 52, eventType: "course_open", pageUrl: "/home/courses/1", properties: null, createdAt: "2026-10-20 10:01:00", userId: "user-123" }],
      [{ n: 5 }],
    ]
    const res = await getEventDetail(new Request("http://localhost/api/admin/events/50"), {
      params: Promise.resolve({ id: "50" }),
    })
    expect(res.status).toBe(200)
    // 第 2、3 次查询是前后上下文，WHERE 必须同时匹配 user_id 与 visitor_id
    const beforeSql = sqlText(mocks.capturedWheres[1])
    expect(beforeSql.sql.toLowerCase()).toContain("or")
    expect(beforeSql.params).toContain("user-123")
    expect(beforeSql.params).toContain("vis-abc")
  })

  it("埋点列表与详情页修复自定义日期透传、行点击冒泡拦截、字典口径与列宽约束", () => {
    const listSrc = read("src/app/admin/events/page.tsx")
    expect(listSrc).toContain('p.set("from", rangeFrom)')
    expect(listSrc).toContain('p.set("to", rangeTo)')
    expect(listSrc).toContain("stopPropagation()")
    expect(listSrc).toContain("访问流量")
    expect(listSrc).toMatch(/dataIndex:\s*"pageUrl"[\s\S]{0,80}width:\s*\d+/)
    expect(listSrc).toMatch(/dataIndex:\s*"properties"[\s\S]{0,80}width:\s*\d+/)

    const detailSrc = read("src/app/admin/events/[id]/page.tsx")
    expect(detailSrc).toContain("复制")
    expect(detailSrc).toMatch(/dataIndex:\s*"pageUrl"[\s\S]{0,80}width:\s*\d+/)
    expect(detailSrc).toMatch(/dataIndex:\s*"properties"[\s\S]{0,80}width:\s*\d+/)
  })
})

describe("3. 首启漏斗与内容分析", () => {
  it("analytics/funnel 在自定义历史区间下为订单收入与新访客查询均补上时间上界 to", async () => {
    mocks.selectResults = [
      [{ n: 10 }], // cohortSize
      [{ n: 5 }],  // practicedUsers
      [{ n: 2 }],  // paidUsers
      [{ n: 3, fen: 9900 }], // ordersRow
      [{ n: 8 }],  // subsRow
      [],          // eventRows
      [],          // dailyRows
      [],          // pageRows
      [{ visitors: 20, converted: 10 }], // visitorRow
      [{ key: "wechat", registered: 10, practiced: 5, paid: 2 }], // channelRows
      [{ key: "organic", registered: 10, practiced: 5, paid: 2 }], // referralRows
      [{ key: "(无来源参数)", registered: 10, practiced: 5, paid: 2 }], // utmRows
    ]
    const res = await getFunnel(
      new Request("http://localhost/api/admin/analytics/funnel?range=custom&from=2026-09-01&to=2026-09-10"),
    )
    expect(res.status).toBe(200)

    const allSqls = mocks.capturedWheres.map((w) => sqlText(w).sql)
    const paidAtSql = allSqls.find((s) => s.includes("paid_at")) ?? ""
    expect(paidAtSql).toContain(">=")
    expect(paidAtSql).toContain("<=")
    const visitorSql = allSqls.find((s) => s.includes("IS NOT NULL") && s.includes(">=")) ?? ""
    expect(visitorSql).toContain("<=")
  })

  it("首启漏斗页支持无闪白切换、内部流量口径切换与自定义日期钻取透传", () => {
    const src = read("src/app/admin/analytics/page.tsx")
    expect(src).not.toMatch(/if\s*\(\s*loading\s*\)\s*\{/)
    expect(src).toContain("internal")
    expect(src).toContain("刷新")
    expect(src).toContain("rangeFrom")
    expect(src).toContain("rangeTo")
  })

  it("content-analytics 接口在课程打开查询中关联返回课程标题，且兼容无 title 兜底", async () => {
    mocks.selectResults = [
      [{ id: "c1", title: "已有练习课", deletedAt: null, people: 3, count: 9 }],
      [
        { id: "c1", title: "已有练习课", people: 5 },
        { id: "c2", title: "仅打开未练习课", people: 4 },
      ],
    ]
    const res = await getContentAnalytics(
      new Request("http://localhost/api/admin/content-analytics?section=course&from=2026-10-01&to=2026-10-07"),
    )
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.opens).toEqual([
      { id: "c1", title: "已有练习课", people: 5 },
      { id: "c2", title: "仅打开未练习课", people: 4 },
    ])
  })
})

describe("4. 短信回执排查", () => {
  it("按 id 查询跨日历史记录时自动对齐记录自身的上海日期，且对回执 items 中手机号做脱敏", async () => {
    // 2026-10-27T16:30:00Z 对应上海时间 2026-10-28 00:30:00 -> 20261028
    const recordCreatedAt = new Date("2026-10-27T16:30:00.000Z")
    mocks.selectResults = [
      [{ phone: "13912345678", createdAt: recordCreatedAt }],
      [{
        id: "rec-1",
        phone: "13912345678",
        bizId: "biz-123",
        used: 0,
        createdAt: recordCreatedAt,
      }],
    ]
    mocks.querySendDetails.mockResolvedValueOnce({
      ok: true,
      total: 1,
      items: [
        {
          phoneNum: "13912345678",
          sendDate: "2026-10-28 00:30:01",
          sendStatus: 3,
          receiveDate: "2026-10-28 00:30:05",
          errCode: "DELIVERED",
          templateCode: "SMS_123",
          content: "您的验证码123456",
        },
      ],
    })

    // 即使前端误带了其它默认日期但带了 autoDate=1（或未传 date），都会对齐到 20261028
    const res = await getSms(
      new Request("http://localhost/api/admin/sms?id=rec-1&date=20261203&autoDate=1"),
    )
    expect(res.status).toBe(200)
    expect(mocks.querySendDetails).toHaveBeenCalledWith("13912345678", "20261028")

    const body = await res.json()
    expect(body.date).toBe("20261028")
    expect(body.phoneMasked).toBe("139****5678")
    expect(body.delivery.ok).toBe(true)
    expect(body.delivery.items[0].phoneNum).toBe("139****5678")
    expect(JSON.stringify(body)).not.toContain("13912345678")
  })

  it("短信回执页默认自动拉取最近记录、升级原生日历框、补充阿里云错误码中文释义", () => {
    const src = read("src/app/admin/sms/page.tsx")
    expect(src).toContain('useState<string | null>("/api/admin/sms?recent=1")')
    expect(src).toContain('type="date"')
    expect(src).toContain("admin-date-input")
    expect(src).toContain("DELIVERED")
    expect(src).toContain("BUSINESS_LIMIT_CONTROL")
    expect(src).toContain("PORT_NOT_OPEN")
  })
})
