"use client"

import { Suspense, useCallback, useMemo, useState } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import Link from "next/link"
import {
  Alert,
  Card,
  Col,
  Descriptions,
  Drawer,
  Empty,
  Input,
  Row,
  Select,
  Space,
  Spin,
  Statistic,
  Table,
  Tag,
  Tooltip,
  Typography,
} from "antd"
import { ReloadOutlined, BookOutlined } from "@ant-design/icons"
import EChart from "@/components/admin/EChart"
import {
  EVENT_CATEGORIES,
  EVENT_CATEGORY_LABELS,
  EVENT_META,
  FUNNEL_STEPS,
  ALLOWED_EVENTS,
  eventLabel,
  eventsByCategory,
} from "@/lib/analytics-events"
import { RANGE_OPTIONS, DEFAULT_RANGE, rangeLabel, type StatsRange } from "@/lib/admin-range"
import {
  INTERNAL_SCOPES,
  INTERNAL_SCOPE_LABELS,
  type InternalScope,
} from "@/lib/analytics-internal-scope"
import { AdminRangePicker } from "@/components/admin/AdminRangePicker"
import { eventDetailUrl } from "@/lib/admin-links"
import { useAdminFetch } from "@/lib/admin-fetch"
import {
  hourlyOption,
  eventRankOption,
  pageRankOption,
  trendOption,
  type TrendPoint,
} from "@/lib/admin-chart-options"
import { formatAdminTime } from "@/lib/admin-time"

const { Title, Text, Paragraph } = Typography

interface StatsData {
  range: StatsRange
  rangeLabel: string
  granularity: "day" | "month"
  summary: {
    events: number
    users: number
    sessions: number
    visitors: number
    anonymous: number
    anonymousRate: number | null
    firstAt: string | null
    lastAt: string | null
  }
  series: string[]
  trend: TrendPoint[]
  byEvent: Array<{ eventType: string; events: number; users: number; lastAt: string | null }>
  pages: Array<{ page: string; count: number; users: number }>
  hourly: Array<{ hour: number; count: number }>
}

interface EventRow {
  id: string
  eventType: string
  userId: string | null
  visitorId: string | null
  userName: string | null
  userPhone: string | null
  userIsPro: number | null
  pageUrl: string | null
  sessionId: string | null
  properties: Record<string, unknown> | null
  createdAt: string
}

function fmtTime(v: string | null | undefined): string {
  if (!v) return "—"
  return formatAdminTime(v)
}

/** 事件下拉选项：按分类分组，显示中文名 + 原始事件名。 */
const EVENT_SELECT_OPTIONS = eventsByCategory().map((group) => ({
  label: group.label,
  options: group.events.map((e) => ({
    label: `${EVENT_META[e].label}（${e}）`,
    value: e,
  })),
}))

export default function EventsPage() {
  return (
    <Suspense
      fallback={
        <div style={{ display: "flex", justifyContent: "center", padding: 80 }}>
          <Spin />
        </div>
      }
    >
      <EventsExplorer />
    </Suspense>
  )
}

/**
 * 埋点分析。
 *
 * 设计取向：**URL 是筛选条件的唯一来源**。
 */
function EventsExplorer() {
  const router = useRouter()
  const searchParams = useSearchParams()

  const event = searchParams.get("event") ?? ""
  const category = searchParams.get("category") ?? ""
  const identity = searchParams.get("identity") ?? "all"
  const internalParam = searchParams.get("internal")
  const internal: InternalScope = (INTERNAL_SCOPES as readonly string[]).includes(
    internalParam ?? "",
  )
    ? (internalParam as InternalScope)
    : "hide"
  const pageUrl = searchParams.get("pageUrl") ?? ""
  const q = searchParams.get("q") ?? ""
  const userId = searchParams.get("userId") ?? ""
  const rangeParam = searchParams.get("range")
  const range = RANGE_OPTIONS.some((o) => o.value === rangeParam)
    ? (rangeParam as StatsRange)
    : DEFAULT_RANGE
  const rangeFrom = searchParams.get("from")
  const rangeTo = searchParams.get("to")
  const current = Number(searchParams.get("current") ?? "1") || 1
  const pageSize = Number(searchParams.get("pageSize") ?? "20") || 20

  const [dictionaryOpen, setDictionaryOpen] = useState(false)

  // 图表和表格共用同一串 query，自定义范围必须透传 from / to
  const filterQuery = useMemo(() => {
    const p = new URLSearchParams()
    if (event) p.set("event", event)
    if (category) p.set("category", category)
    if (identity !== "all") p.set("identity", identity)
    if (internal !== "hide") p.set("internal", internal)
    if (pageUrl) p.set("pageUrl", pageUrl)
    if (q) p.set("q", q)
    if (userId) p.set("userId", userId)
    p.set("range", range)
    if (range === "custom") {
      if (rangeFrom) p.set("from", rangeFrom)
      if (rangeTo) p.set("to", rangeTo)
    }
    return p.toString()
  }, [event, category, identity, internal, pageUrl, q, userId, range, rangeFrom, rangeTo])

  const listQuery = useMemo(() => {
    const p = new URLSearchParams(filterQuery)
    p.set("current", String(current))
    p.set("pageSize", String(pageSize))
    return p.toString()
  }, [filterQuery, current, pageSize])

  const detailHref = useCallback(
    (id: string) => {
      const qs = searchParams.toString()
      const back = qs ? `/admin/events?${qs}` : "/admin/events"
      return `${eventDetailUrl(id)}?back=${encodeURIComponent(back)}`
    },
    [searchParams],
  )

  const {
    data: stats,
    loading: statsLoading,
    error: statsError,
    refetch: refetchStats,
  } = useAdminFetch<StatsData>(`/api/admin/events/stats?${filterQuery}`)

  const {
    data: listData,
    loading: listLoading,
    error: listError,
    refetch: refetchList,
  } = useAdminFetch<{ data: EventRow[]; total: number }>(`/api/admin/events?${listQuery}`)

  const rows = listData?.data ?? []
  const total = listData?.total ?? 0
  const error = statsError ?? listError

  const setParam = useCallback(
    (patch: Record<string, string | null>, resetPage = true) => {
      const p = new URLSearchParams(searchParams.toString())
      for (const [key, value] of Object.entries(patch)) {
        if (!value) p.delete(key)
        else p.set(key, value)
      }
      if (resetPage) p.delete("current")
      const qs = p.toString()
      router.replace(qs ? `/admin/events?${qs}` : "/admin/events", { scroll: false })
    },
    [router, searchParams],
  )

  const summary = stats?.summary
  const hasData = (summary?.events ?? 0) > 0

  const columns = [
    {
      title: "时间",
      dataIndex: "createdAt",
      width: 165,
      render: (v: string, row: EventRow) => (
        <Link href={detailHref(row.id)} onClick={(e) => e.stopPropagation()}>
          {fmtTime(v)}
        </Link>
      ),
    },
    {
      title: "事件",
      dataIndex: "eventType",
      width: 130,
      render: (v: string) => (
        <Tooltip title={`${v} — ${EVENT_META[v as keyof typeof EVENT_META]?.description ?? ""}`}>
          <Space size={4}>
            <Tag color={v in EVENT_META ? "blue" : "default"}>{eventLabel(v)}</Tag>
          </Space>
        </Tooltip>
      ),
    },
    {
      title: "用户",
      dataIndex: "userId",
      width: 160,
      render: (_: string | null, row: EventRow) => {
        if (!row.userId) {
          return (
            <Space direction="vertical" size={2}>
              <Tag style={{ marginRight: 0 }}>匿名</Tag>
              {row.visitorId ? (
                <Tooltip title={`按此访客筛选完整轨迹：${row.visitorId}`}>
                  <a
                    onClick={(e) => {
                      e.stopPropagation()
                      setParam({ q: row.visitorId })
                    }}
                  >
                    <Text code style={{ fontSize: 12 }}>
                      {row.visitorId.slice(0, 8)}
                    </Text>
                  </a>
                </Tooltip>
              ) : (
                <Text type="secondary" style={{ fontSize: 12 }}>
                  无访客标识
                </Text>
              )}
            </Space>
          )
        }
        return (
          <Space size={4}>
            <Link href={`/admin/users/${row.userId}`} onClick={(e) => e.stopPropagation()}>
              {row.userName || "(未命名)"}
            </Link>
            {row.userPhone ? (
              <Text type="secondary" style={{ fontSize: 12 }}>
                {row.userPhone}
              </Text>
            ) : null}
          </Space>
        )
      },
    },
    {
      title: "页面",
      dataIndex: "pageUrl",
      width: 220,
      ellipsis: true,
      render: (v: string | null) =>
        v ? (
          <a
            onClick={(e) => {
              e.stopPropagation()
              setParam({ pageUrl: v })
            }}
          >
            {v}
          </a>
        ) : (
          <Text type="secondary">—</Text>
        ),
    },
    {
      title: "属性",
      dataIndex: "properties",
      width: 280,
      ellipsis: true,
      render: (v: Record<string, unknown> | null) => {
        if (!v || Object.keys(v).length === 0) return <Text type="secondary">—</Text>
        const text = JSON.stringify(v)
        return (
          <Tooltip
            title={
              <pre style={{ margin: 0, maxWidth: 420, whiteSpace: "pre-wrap" }}>
                {JSON.stringify(v, null, 2)}
              </pre>
            }
          >
            <Text code style={{ fontSize: 12 }}>
              {text}
            </Text>
          </Tooltip>
        )
      },
    },
    {
      title: "操作",
      key: "actions",
      width: 70,
      fixed: "right" as const,
      render: (_: unknown, row: EventRow) => (
        <Link href={detailHref(row.id)} onClick={(e) => e.stopPropagation()}>
          详情
        </Link>
      ),
    },
  ]

  const hasFilter = Boolean(
    event ||
      category ||
      pageUrl ||
      q ||
      userId ||
      identity !== "all" ||
      internal !== "hide" ||
      range !== DEFAULT_RANGE,
  )

  const emptyLocale = {
    emptyText: <Empty description={hasFilter ? "当前筛选下没有记录" : "还没有任何埋点上报"} />,
  }

  const paginationConfig = {
    current,
    pageSize,
    total,
    showSizeChanger: true,
    pageSizeOptions: ["20", "50", "100"],
    showTotal: (t: number, r: [number, number]) => `第 ${r[0]}-${r[1]} 条 / 共 ${t} 条`,
    onChange: (page: number, size: number) =>
      setParam({ current: String(page), pageSize: String(size) }, false),
  }

  return (
    <div>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: 12,
        }}
      >
        <div>
          <Title level={3} style={{ margin: 0 }}>
            埋点分析
          </Title>
          <Text type="secondary">每一条上报的原始记录，以及它聚合出来的趋势</Text>
        </div>
        <Space wrap>
          <AdminRangePicker
            value={{ range, from: rangeFrom, to: rangeTo }}
            onChange={(next) =>
              setParam({
                range: next.range,
                from: next.from ?? "",
                to: next.to ?? "",
              })
            }
          />
          <Tooltip title="把当前筛选重新拉一遍">
            <a
              onClick={() => {
                refetchStats()
                refetchList()
              }}
            >
              <ReloadOutlined /> 刷新
            </a>
          </Tooltip>
          <a onClick={() => setDictionaryOpen(true)}>
            <BookOutlined /> 事件字典
          </a>
        </Space>
      </div>

      {error ? (
        <Alert style={{ marginTop: 16 }} type="error" showIcon message="加载失败" description={error} />
      ) : null}

      {/* ── 筛选条 ── */}
      <Card size="small" style={{ marginTop: 16 }}>
        <Row gutter={[12, 12]}>
          <Col xs={24} md={8} lg={6}>
            <Select
              allowClear
              showSearch
              style={{ width: "100%" }}
              placeholder="按事件筛"
              value={event || undefined}
              onChange={(v) => setParam({ event: v ?? null })}
              options={EVENT_SELECT_OPTIONS}
              optionFilterProp="label"
            />
          </Col>
          <Col xs={12} md={4} lg={3}>
            <Select
              allowClear
              style={{ width: "100%" }}
              placeholder="分类"
              value={category || undefined}
              onChange={(v) => setParam({ category: v ?? null })}
              options={EVENT_CATEGORIES.map((c) => ({ label: EVENT_CATEGORY_LABELS[c], value: c }))}
            />
          </Col>
          <Col xs={12} md={4} lg={3}>
            <Select
              style={{ width: "100%" }}
              value={identity}
              onChange={(v) => setParam({ identity: v === "all" ? null : v })}
              options={[
                { label: "全部身份", value: "all" },
                { label: "仅匿名", value: "anonymous" },
                { label: "仅登录", value: "registered" },
              ]}
            />
          </Col>
          <Col xs={12} md={4} lg={3}>
            <Tooltip title="admin 账号与 dev 渠道测试号算内部流量；默认不显示">
              <Select
                style={{ width: "100%" }}
                value={internal}
                onChange={(v) => setParam({ internal: v === "hide" ? null : v })}
                options={INTERNAL_SCOPES.map((s) => ({
                  label: INTERNAL_SCOPE_LABELS[s],
                  value: s,
                }))}
              />
            </Tooltip>
          </Col>
          <Col xs={24} md={8} lg={5}>
            <Input
              key={`pageUrl:${pageUrl}`}
              allowClear
              placeholder="页面路径包含…"
              defaultValue={pageUrl}
              onBlur={(e) => setParam({ pageUrl: e.target.value.trim() || null })}
              onPressEnter={(e) =>
                setParam({ pageUrl: (e.target as HTMLInputElement).value.trim() || null })
              }
              onChange={(e) => {
                if (e.target.value === "" && pageUrl) {
                  setParam({ pageUrl: null })
                }
              }}
            />
          </Col>
          <Col xs={24} md={8} lg={4}>
            <Input.Search
              key={`q:${q}`}
              allowClear
              placeholder="关键词：页面 / 属性内容"
              defaultValue={q}
              onSearch={(v) => setParam({ q: v.trim() || null })}
            />
          </Col>
          {hasFilter ? (
            <Col xs={24} lg={24} style={{ display: "flex", alignItems: "center" }}>
              <a onClick={() => router.replace("/admin/events", { scroll: false })}>清空全部筛选</a>
            </Col>
          ) : null}
        </Row>

        {userId ? (
          <div style={{ marginTop: 12 }}>
            <Space>
              <Text type="secondary">已限定用户：</Text>
              <Tag closable onClose={() => setParam({ userId: null })}>
                <Link href={`/admin/users/${userId}`}>{userId}</Link>
              </Tag>
            </Space>
          </div>
        ) : null}

        {event && EVENT_META[event as keyof typeof EVENT_META] ? (
          <Alert
            style={{ marginTop: 12 }}
            type="info"
            showIcon
            message={`${EVENT_META[event as keyof typeof EVENT_META].label}（${event}）`}
            description={EVENT_META[event as keyof typeof EVENT_META].description}
          />
        ) : null}
      </Card>

      {/* ── 汇总 ── */}
      <Row gutter={[16, 16]} style={{ marginTop: 16 }}>
        <Col xs={12} md={6}>
          <Card size="small">
            <Statistic
              title={`事件总数（${stats?.rangeLabel ?? rangeLabel(range)}）`}
              value={summary?.events ?? 0}
              loading={statsLoading}
            />
          </Card>
        </Col>
        <Col xs={12} md={6}>
          <Card size="small">
            <Statistic title="独立用户" value={summary?.users ?? 0} loading={statsLoading} />
          </Card>
        </Col>
        <Col xs={12} md={6}>
          <Card size="small">
            <Statistic title="独立访客" value={summary?.visitors ?? 0} loading={statsLoading} />
          </Card>
        </Col>
        <Col xs={12} md={6}>
          <Card size="small">
            <Statistic
              title="匿名占比"
              value={
                summary?.anonymousRate === null || summary?.anonymousRate === undefined
                  ? "—"
                  : (summary.anonymousRate * 100).toFixed(1)
              }
              suffix={
                summary?.anonymousRate === null || summary?.anonymousRate === undefined ? "" : "%"
              }
              loading={statsLoading}
            />
          </Card>
        </Col>
      </Row>

      {summary?.firstAt ? (
        <Text type="secondary" style={{ display: "block", marginTop: 8, fontSize: 12 }}>
          最早一条：{fmtTime(summary.firstAt)} · 最新一条：{fmtTime(summary.lastAt)}
          {" · "}会话数 {summary.sessions}
          {" · "}独立访客按一年期 visitor cookie 去重（lib/visitor.ts）；缺失时退回按会话计，
          因此这个数只会偏大，可当下界看
        </Text>
      ) : null}

      {/* ── 图表 ── */}
      <Row gutter={[16, 16]} style={{ marginTop: 16 }}>
        <Col xs={24} lg={16}>
          <Card
            size="small"
            title={`事件趋势（按${stats?.granularity === "month" ? "月" : "天"}，堆叠）`}
            extra={
              <Text type="secondary" style={{ fontSize: 12 }}>
                只画次数最多的 {stats?.series.length ?? 0} 个事件
              </Text>
            }
          >
            <EChart
              option={trendOption(
                stats?.trend ?? [],
                stats?.series ?? [],
                stats?.granularity ?? "day",
              )}
              height={300}
              loading={statsLoading}
              empty={!statsLoading && !hasData}
            />
          </Card>
        </Col>
        <Col xs={24} lg={8}>
          <Card size="small" title="24 小时分布">
            <EChart
              option={hourlyOption(stats?.hourly ?? [])}
              height={300}
              loading={statsLoading}
              empty={!statsLoading && !hasData}
            />
          </Card>
        </Col>
        <Col xs={24} lg={12}>
          <Card size="small" title="事件排行（次数 vs 独立用户）">
            <div style={{ maxHeight: 420, overflowY: "auto" }}>
              <EChart
                option={eventRankOption(stats?.byEvent ?? [])}
                height={Math.max(260, (stats?.byEvent.length ?? 0) * 34)}
                loading={statsLoading}
                empty={!statsLoading && (stats?.byEvent.length ?? 0) === 0}
              />
            </div>
          </Card>
        </Col>
        <Col xs={24} lg={12}>
          <Card size="small" title="页面排行">
            <div style={{ maxHeight: 420, overflowY: "auto" }}>
              <EChart
                option={pageRankOption(stats?.pages ?? [])}
                height={Math.max(260, (stats?.pages.length ?? 0) * 34)}
                loading={statsLoading}
                empty={!statsLoading && (stats?.pages.length ?? 0) === 0}
              />
            </div>
          </Card>
        </Col>
      </Row>

      {/* ── 明细 ── */}
      <Card
        size="small"
        title="明细记录"
        style={{ marginTop: 16 }}
        extra={
          <Text type="secondary" style={{ fontSize: 12 }}>
            点任意一行看上下文（同一用户/访客前后各 15 条）
          </Text>
        }
      >
        <Table
          columns={columns}
          dataSource={rows}
          rowKey="id"
          size="small"
          loading={listLoading}
          locale={emptyLocale}
          pagination={paginationConfig}
          onRow={(row) => ({
            onClick: () => router.push(detailHref(row.id)),
            style: { cursor: "pointer" },
          })}
          scroll={{ x: "max-content" }}
        />
      </Card>

      {/* ── 事件字典抽屉 ── */}
      <Drawer
        title="事件字典"
        width={560}
        open={dictionaryOpen}
        onClose={() => setDictionaryOpen(false)}
      >
        <Paragraph type="secondary" style={{ fontSize: 12 }}>
          共 {ALLOWED_EVENTS.length} 个事件。这里是与后端白名单（
          <Text code>src/lib/analytics-events.ts</Text>）同源的清单 ——
          往白名单加事件却忘了写说明，TypeScript 会直接报错。
        </Paragraph>

        {eventsByCategory().map((group) => (
          <Card
            key={group.category}
            size="small"
            title={group.label}
            style={{ marginBottom: 12 }}
            styles={{ body: { padding: 12 } }}
          >
            {group.events.map((e) => (
              <div key={e} style={{ marginBottom: 12 }}>
                <Space size={6} wrap>
                  <Text strong>{EVENT_META[e].label}</Text>
                  <Text code style={{ fontSize: 12 }}>
                    {e}
                  </Text>
                  {FUNNEL_STEPS.some((s) => s.key === e) ? <Tag color="blue">漏斗步骤</Tag> : null}
                  <a
                    style={{ fontSize: 12 }}
                    onClick={() => {
                      setParam({ event: e, category: null })
                      setDictionaryOpen(false)
                    }}
                  >
                    看记录
                  </a>
                </Space>
                <div>
                  <Text type="secondary" style={{ fontSize: 12 }}>
                    {EVENT_META[e].description}
                  </Text>
                </div>
                {EVENT_META[e].props.length > 0 ? (
                  <div style={{ marginTop: 4 }}>
                    <Text type="secondary" style={{ fontSize: 12 }}>
                      properties：
                      {EVENT_META[e].props.map((p) => (
                        <Text key={p} code style={{ fontSize: 11 }}>
                          {p}
                        </Text>
                      ))}
                    </Text>
                  </div>
                ) : null}
              </div>
            ))}
          </Card>
        ))}

        <Descriptions
          size="small"
          column={1}
          title="漏斗步骤取数口径"
          items={FUNNEL_STEPS.map((s) => ({
            key: s.key,
            label: s.label,
            children:
              s.source === "db" ? (
                <Tag color="green">业务表（数据库权威）</Tag>
              ) : s.source === "traffic" ? (
                <Tag color="cyan">访问流量（按访客去重）</Tag>
              ) : (
                <Tag color="blue">埋点（可能被拦截器挡掉）</Tag>
              ),
          }))}
        />
      </Drawer>
    </div>
  )
}
