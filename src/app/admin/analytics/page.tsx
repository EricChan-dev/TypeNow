"use client"

import { useState } from "react"
import Link from "next/link"
import {
  Alert,
  Button,
  Card,
  Col,
  Row,
  Select,
  Space,
  Spin,
  Table,
  Tag,
  Tooltip,
  Typography,
} from "antd"
import { LineChartOutlined, ReloadOutlined } from "@ant-design/icons"
import EChart from "@/components/admin/EChart"
import MetricCard from "@/components/admin/MetricCard"
import { funnelRateOption } from "@/lib/admin-chart-options"
import { DEFAULT_RANGE, rangeQueryString, type StatsRange } from "@/lib/admin-range"
import {
  INTERNAL_SCOPES,
  INTERNAL_SCOPE_LABELS,
  type InternalScope,
} from "@/lib/analytics-internal-scope"
import { AdminRangePicker } from "@/components/admin/AdminRangePicker"
import { eventsUrl, listUrl, type ListFilter } from "@/lib/admin-links"
import { useAdminFetch } from "@/lib/admin-fetch"

const { Title, Text } = Typography

interface FunnelStep {
  key: string
  label: string
  source: "db" | "events" | "traffic"
  value: number
  stepRate: number | null
  overallRate: number | null
}

interface Acquisition {
  visitors: number
  converted: number
  conversionRate: number | null
  visitorShortfall: boolean
  note: string
}

interface FunnelData {
  range: StatsRange
  rangeLabel: string
  cohortSize: number
  cohortNote: string
  acquisition: Acquisition
  funnel: FunnelStep[]
  breakdown: Breakdown
  domain: {
    registered: number
    practicedUsers: number
    practiceRecords: number
    paidUsers: number
    paidOrders: number
    revenueFen: number
    subscriptions: number
    visitors: number
  }
}

interface BreakdownRow {
  key: string
  label: string
  registered: number
  practiced: number
  paid: number
  practiceRate: number | null
  payRate: number | null
}

interface Breakdown {
  bySignupChannel: BreakdownRow[]
  byReferral: BreakdownRow[]
  byUtmSource: BreakdownRow[]
  consistency: { registeredSum: number; cohortSize: number; consistent: boolean }
}

function pct(v: number | null): string {
  if (v === null) return "—"
  return `${(v * 100).toFixed(1)}%`
}

interface DrillContext {
  range: StatsRange
  from: string | null
  to: string | null
  internal: InternalScope
}

function buildRangeListFilters(ctx: DrillContext): ListFilter[] {
  if (ctx.range === "custom") {
    return [
      { field: "range", value: ctx.range },
      { field: "from", value: ctx.from },
      { field: "to", value: ctx.to },
    ]
  }
  return [{ field: "range", value: ctx.range }]
}

/**
 * 每个漏斗步骤点进去看什么。自定义日期与内部流量口径一律随钻取链接透传。
 */
function stepHref(step: FunnelStep, ctx: DrillContext): string | null {
  const customFrom = ctx.range === "custom" ? ctx.from : null
  const customTo = ctx.range === "custom" ? ctx.to : null
  const rangeFilters = buildRangeListFilters(ctx)

  switch (step.key) {
    case "visited":
      return eventsUrl({
        range: ctx.range,
        from: customFrom,
        to: customTo,
        identity: "anonymous",
        internal: ctx.internal,
      })
    case "course_open":
    case "lesson_start":
    case "trial_claimed":
    case "pricing_view":
      return eventsUrl({
        event: step.key,
        range: ctx.range,
        from: customFrom,
        to: customTo,
        internal: ctx.internal,
      })
    case "registered":
      return listUrl("/admin/users", rangeFilters)
    case "practiced":
      return listUrl("/admin/practice", rangeFilters)
    case "paid":
      return listUrl("/admin/payments", [...rangeFilters, { field: "status", value: "paid" }])
    default:
      return null
  }
}

const SOURCE_TAG: Record<FunnelStep["source"], { color: string; label: string }> = {
  db: { color: "green", label: "数据库" },
  events: { color: "blue", label: "埋点" },
  traffic: { color: "cyan", label: "独立访客" },
}

const SOURCE_BAR: Record<FunnelStep["source"], string> = {
  db: "linear-gradient(90deg,#52c41a,#95de64)",
  events: "linear-gradient(90deg,#1677ff,#69b1ff)",
  traffic: "linear-gradient(90deg,#13c2c2,#87e8de)",
}

function stepLinkLabel(step: FunnelStep): string {
  return step.key === "visited" ? "看未登录访客 →" : "看明细 →"
}

export default function AnalyticsPage() {
  const [range, setRange] = useState<StatsRange>(DEFAULT_RANGE)
  const [rangeFrom, setRangeFrom] = useState<string | null>(null)
  const [rangeTo, setRangeTo] = useState<string | null>(null)
  const [internal, setInternal] = useState<InternalScope>("hide")

  const qs = rangeQueryString({ range, from: rangeFrom, to: rangeTo })
  const apiUrl = `/api/admin/analytics/funnel?${qs}${internal !== "hide" ? `&internal=${internal}` : ""}`
  const { data, loading, error, refetch } = useAdminFetch<FunnelData>(apiUrl)

  // 保留上次成功拉取的数据，切换范围/口径或刷新时平滑过渡，不整页闪白
  const [cachedData, setCachedData] = useState<FunnelData | null>(null)
  if (data && data !== cachedData) {
    setCachedData(data)
  }
  const viewData = data ?? cachedData

  const toolbar = (
    <Space wrap>
      <AdminRangePicker
        value={{ range, from: rangeFrom, to: rangeTo }}
        onChange={(next) => {
          setRange(next.range)
          setRangeFrom(next.from)
          setRangeTo(next.to)
        }}
      />
      <Tooltip title="admin 账号与 dev 渠道测试号算内部流量；默认排除">
        <Select
          style={{ width: 136 }}
          value={internal}
          onChange={(v) => setInternal(v)}
          options={INTERNAL_SCOPES.map((s) => ({
            label: INTERNAL_SCOPE_LABELS[s],
            value: s,
          }))}
        />
      </Tooltip>
      <Button icon={<ReloadOutlined />} onClick={refetch} loading={loading}>
        刷新
      </Button>
    </Space>
  )

  if (!viewData && loading) {
    return (
      <div style={{ display: "flex", justifyContent: "center", padding: 80 }}>
        <Spin />
      </div>
    )
  }

  if (!viewData) {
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
          <Title level={3} style={{ margin: 0 }}>
            数据分析
          </Title>
          {toolbar}
        </div>
        <Alert
          style={{ marginTop: 16 }}
          type="error"
          showIcon
          message="加载失败"
          description={error ?? "无数据"}
        />
      </div>
    )
  }

  const drillCtx: DrillContext = {
    range,
    from: rangeFrom,
    to: rangeTo,
    internal,
  }
  const customFrom = range === "custom" ? rangeFrom : null
  const customTo = range === "custom" ? rangeTo : null
  const rangeFilters = buildRangeListFilters(drillCtx)

  const top = viewData.funnel[0]?.value ?? 0
  const maxValue = Math.max(top, 1)
  const funnelEmpty = !loading && viewData.funnel.every((s) => s.value === 0)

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
        <Title level={3} style={{ margin: 0 }}>
          数据分析
        </Title>
        {toolbar}
      </div>
      <Text type="secondary" style={{ display: "block", marginTop: 4 }}>
        首启漏斗 · 访问站点 → 注册 → 打开课程 → 进入练习 → 练完一句 → 领取体验 → 看定价 → 付费
      </Text>

      {error ? (
        <Alert style={{ marginTop: 16 }} type="error" showIcon message="加载失败" description={error} />
      ) : null}

      {/* 获客：流量 → 注册 */}
      <Card
        title={`获客（流量 → 注册 · ${viewData.rangeLabel}）`}
        style={{ marginTop: 20, opacity: loading ? 0.75 : 1, transition: "opacity 0.2s" }}
      >
        <Row gutter={[16, 16]}>
          <Col xs={12} md={8}>
            <MetricCard
              title="独立访客"
              value={viewData.acquisition.visitors}
              href={eventsUrl({
                range,
                from: customFrom,
                to: customTo,
                identity: "anonymous",
                internal,
              })}
              drillHint="仅看未登录的原始记录"
            />
          </Col>
          <Col xs={12} md={8}>
            <MetricCard title="其中已归属账号" value={viewData.acquisition.converted} />
          </Col>
          <Col xs={12} md={8}>
            <MetricCard title="注册转化率" value={pct(viewData.acquisition.conversionRate)} />
          </Col>
        </Row>

        {viewData.acquisition.visitorShortfall ? (
          <Alert
            style={{ marginTop: 12 }}
            type="warning"
            showIcon
            message="访客数不完整，转化率暂不计算"
            description={viewData.acquisition.note}
          />
        ) : (
          <Text type="secondary" style={{ display: "block", marginTop: 12, fontSize: 12 }}>
            「其中已归属账号」= 这批访客里后来注册/登录过的人；注册转化率 = 已归属账号 ÷ 独立访客。
            {" "}{viewData.acquisition.note}
          </Text>
        )}
      </Card>

      {/* 关键指标 */}
      <Row
        gutter={[16, 16]}
        style={{ marginTop: 20, opacity: loading ? 0.75 : 1, transition: "opacity 0.2s" }}
      >
        <Col xs={12} md={6}>
          <MetricCard
            title={`注册用户（${viewData.rangeLabel}）`}
            value={viewData.domain.registered}
            href={listUrl("/admin/users", rangeFilters)}
            drillHint="这段时间注册的用户"
          />
        </Col>
        <Col xs={12} md={6}>
          <MetricCard
            title="练过至少一句"
            value={viewData.domain.practicedUsers}
            href={listUrl("/admin/users", [...rangeFilters, { field: "active", value: 1 }])}
            drillHint="这段时间练过的用户"
          />
        </Col>
        <Col xs={12} md={6}>
          <MetricCard
            title="付费用户"
            value={viewData.domain.paidUsers}
            href={listUrl("/admin/payments", [...rangeFilters, { field: "status", value: "paid" }])}
            drillHint="已支付订单"
          />
        </Col>
        <Col xs={12} md={6}>
          <MetricCard
            title="累计收入"
            value={(viewData.domain.revenueFen / 100).toFixed(2)}
            prefix="¥"
            valueStyle={{ color: "#22C55E" }}
            href={listUrl("/admin/payments", [...rangeFilters, { field: "status", value: "paid" }])}
            drillHint="已支付订单"
          />
        </Col>
      </Row>

      <Text type="secondary" style={{ display: "block", marginTop: 8, fontSize: 12 }}>
        注册 / 练过至少一句 / 付费 三个数取自数据库，不受客户端埋点是否被拦截影响。
        付费口径含测试单（历史上有两笔 1 分钱测试订单）。
      </Text>

      {/* 漏斗 */}
      <Card title={`首启漏斗（${viewData.rangeLabel}）`} style={{ marginTop: 20 }}>
        <EChart
          option={funnelRateOption(
            viewData.funnel.map((s) => ({ label: s.label, value: s.value, stepRate: s.stepRate })),
          )}
          height={Math.max(220, viewData.funnel.length * 40)}
          loading={loading}
          empty={funnelEmpty}
          emptyText="该时间范围内没有任何漏斗数据"
        />

        <div style={{ marginTop: 16 }}>
          {viewData.funnel.map((step) => {
            const width = Math.min(100, Math.round((step.value / maxValue) * 100))
            const href = stepHref(step, drillCtx)
            return (
              <div key={step.key} style={{ marginBottom: 14 }}>
                <div
                  style={{
                    display: "flex",
                    alignItems: "baseline",
                    gap: 8,
                    marginBottom: 4,
                    flexWrap: "wrap",
                  }}
                >
                  <span style={{ fontWeight: 600, minWidth: 110 }}>{step.label}</span>
                  <Tag color={SOURCE_TAG[step.source].color} style={{ marginRight: 0 }}>
                    {SOURCE_TAG[step.source].label}
                  </Tag>
                  <span style={{ fontSize: 18, fontWeight: 700 }}>{step.value.toLocaleString()}</span>
                  <span style={{ color: "#999", fontSize: 12 }}>
                    上一步转化 {pct(step.stepRate)} · 整体 {pct(step.overallRate)}
                  </span>
                  {href ? (
                    <Link href={href} style={{ fontSize: 12 }}>
                      {stepLinkLabel(step)}
                    </Link>
                  ) : null}
                </div>
                <div style={{ height: 10, background: "rgba(127,127,127,0.15)", borderRadius: 5 }}>
                  <div
                    style={{
                      width: `${width}%`,
                      height: "100%",
                      borderRadius: 5,
                      background: SOURCE_BAR[step.source],
                    }}
                  />
                </div>
              </div>
            )
          })}
        </div>

        <Alert
          style={{ marginTop: 8 }}
          type="warning"
          showIcon
          message="口径说明（两段分母不同）"
          description={viewData.cohortNote}
        />

        <Alert
          style={{ marginTop: 8 }}
          type="info"
          showIcon
          message="数据来源说明"
          description={
            <>
              绿色步骤取自数据库（注册 / 练完至少一句 / 付费），不受客户端上报影响；
              蓝色步骤只有埋点能回答。因此蓝色数字明显偏低时，通常是埋点被广告拦截器挡掉
              或漏发，而不是用户没做。
              青色第一步按一年期 visitor cookie 去重（见 lib/visitor.ts），它含**未注册的人**，
              所以和后面各步不是同一个分母，不要跨段算比率。
              点每一步的「看明细」可以核对背后是哪些具体记录。
            </>
          }
        />
      </Card>

      {/* 按来源拆解 */}
      <Card title={`按来源拆解（${viewData.rangeLabel}）`} style={{ marginTop: 20 }}>
        <Text type="secondary" style={{ fontSize: 12 }}>
          三个维度用的是同一个同期群（都是「{viewData.rangeLabel}注册的 {viewData.cohortSize} 人」），
          所以每一张表里的注册数之和都应当等于 {viewData.cohortSize}。
          「练过率」「付费率」的分母都是本行的注册数，可以横向比。
        </Text>

        {!viewData.breakdown.consistency.consistent ? (
          <Alert
            style={{ marginTop: 12 }}
            type="warning"
            showIcon
            message="分渠道注册数之和与同期群总数不一致，这一页的数字先不要用"
            description={
              `分渠道相加得到 ${viewData.breakdown.consistency.registeredSum} 人，` +
              `而同期群总数是 ${viewData.breakdown.consistency.cohortSize} 人。` +
              `这说明两处的时间范围过滤口径漂移了（见 funnel 路由的注释），` +
              `需要先修代码再看数。`
            }
          />
        ) : null}

        <Alert
          style={{ marginTop: 12 }}
          type="info"
          showIcon
          message="「注册渠道」是建号入口，不是流量来源"
          description={
            <>
              注册渠道指的是用户**从哪个入口建的号**（公众号扫码 / 微信内授权 / 手机号…），
              它天然偏向微信。想知道「从哪个平台看到你的」，要看下面的 <b>UTM 来源</b> ——
              那才是小红书笔记、抖音视频带 utm_source 参数时的落点。
              「推荐关系」看的是推广体系到底有没有在起作用。
            </>
          }
        />

        <BreakdownTable
          title="按注册渠道"
          rows={viewData.breakdown.bySignupChannel}
          loading={loading}
        />
        <BreakdownTable
          title="按推荐关系（推广 vs 自然）"
          rows={viewData.breakdown.byReferral}
          loading={loading}
        />
        <BreakdownTable
          title="按 UTM 来源"
          rows={viewData.breakdown.byUtmSource}
          loading={loading}
        />

        <Text type="secondary" style={{ display: "block", marginTop: 12, fontSize: 12 }}>
          「付费」与上方漏斗同口径：该渠道注册的人里，有多少人有过<b>已支付</b>订单。
          推广期的最低可用基线就是这里的数字 —— 拿它去告诉推广员「发一条大概能带来多少人」。
        </Text>
      </Card>

      <Card size="small" style={{ marginTop: 20 }}>
        <Space>
          <LineChartOutlined />
          <Text>
            事件分布、趋势、页面排行、24 小时分布与原始记录都在{" "}
            <Link
              href={eventsUrl({
                range,
                from: customFrom,
                to: customTo,
                internal,
              })}
            >
              埋点分析
            </Link>{" "}
            页，可按事件 / 身份 / 页面 / 关键词筛。
          </Text>
        </Space>
      </Card>
    </div>
  )
}

function BreakdownTable({
  title,
  rows,
  loading,
}: {
  title: string
  rows: BreakdownRow[]
  loading: boolean
}) {
  const columns = [
    { title: "来源", dataIndex: "label", key: "label" },
    {
      title: "注册",
      dataIndex: "registered",
      key: "registered",
      align: "right" as const,
    },
    {
      title: "练过至少一句",
      dataIndex: "practiced",
      key: "practiced",
      align: "right" as const,
    },
    {
      title: "练过率",
      key: "practiceRate",
      align: "right" as const,
      render: (_: unknown, r: BreakdownRow) => pct(r.practiceRate),
    },
    {
      title: "付费",
      dataIndex: "paid",
      key: "paid",
      align: "right" as const,
    },
    {
      title: "付费率",
      key: "payRate",
      align: "right" as const,
      render: (_: unknown, r: BreakdownRow) => (
        <Text strong={r.paid > 0}>{pct(r.payRate)}</Text>
      ),
    },
  ]

  return (
    <div style={{ marginTop: 16 }}>
      <Text strong>{title}</Text>
      <Table<BreakdownRow>
        size="small"
        scroll={{ x: "max-content" }}
        style={{ marginTop: 8 }}
        rowKey="key"
        loading={loading}
        columns={columns}
        dataSource={rows}
        pagination={false}
        locale={{ emptyText: "该时间范围内没有数据" }}
      />
    </div>
  )
}
