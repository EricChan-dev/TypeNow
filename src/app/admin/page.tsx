"use client"

import { Alert, Button, Card, Col, Row, Space, Table, Tag, Typography } from "antd"
import {
  UserOutlined,
  DollarOutlined,
  CrownOutlined,
  FileTextOutlined,
  ReloadOutlined,
  ThunderboltOutlined,
} from "@ant-design/icons"
import Link from "next/link"
import { useState } from "react"
import EChart from "@/components/admin/EChart"
import MetricCard from "@/components/admin/MetricCard"
import { multiLineOption } from "@/lib/admin-chart-options"
import { eventsUrl, listUrl, type EventsQuery, type ListFilter } from "@/lib/admin-links"
import { useAdminFetch } from "@/lib/admin-fetch"
import { DASHBOARD_DEFAULT_RANGE, rangeQueryString, type StatsRange } from "@/lib/admin-range"
import { AdminRangePicker } from "@/components/admin/AdminRangePicker"
import { formatAdminTime } from "@/lib/admin-time"
import { memberTierLabel } from "@/lib/pricing"

const { Title, Text } = Typography

interface DashboardTodos {
  pendingPartnerApps: number
  unhandledWithdrawals: number
  pendingStudio: number
  openFeedbacks: number
}

interface DashboardData {
  range: StatsRange
  rangeLabel: string
  activity: {
    newUsers: number
    activeUsers: number
    practiceRecords: number
    events: number
    visitors: number
    anonymousRate: number | null
    paidOrders: number
    revenueFen: number
    trialClaims: number
  }
  pendingFeedback: number
  todos?: DashboardTodos
  totals: {
    users: number
    activeSubscriptions: number
    sentences: number | null
    courses: number | null
    lessons: number | null
  }
  daily: Array<{ date: string; newUsers: number; practice: number; events: number; revenueFen: number }>
}

interface OrderRow {
  id: string
  userId: string
  userName: string | null
  userPhone: string | null
  plan: string
  amount: number
  status: string
  outTradeNo: string
  paidAt: string | null
  createdAt: string
}

const PLAN_LABELS: Record<string, string> = {
  monthly: "月度会员",
  quarterly: "季度会员",
  yearly: "年度会员",
  partner: "合伙人版",
}

const ORDER_STATUS_META: Record<string, { label: string; color: string }> = {
  paid: { label: "已支付", color: "green" },
  pending: { label: "待支付", color: "orange" },
  cancelled: { label: "已取消", color: "red" },
  expired: { label: "已过期", color: "default" },
}

function formatPlanLabel(plan: string): string {
  return PLAN_LABELS[plan] ?? memberTierLabel(plan)
}

export default function AdminDashboard() {
  const [range, setRange] = useState<StatsRange>(DASHBOARD_DEFAULT_RANGE)
  const [rangeFrom, setRangeFrom] = useState<string | null>(null)
  const [rangeTo, setRangeTo] = useState<string | null>(null)

  const { data, loading, error, refetch } = useAdminFetch<DashboardData>(
    `/api/admin/dashboard?${rangeQueryString({ range, from: rangeFrom, to: rangeTo })}`,
  )
  const {
    data: orderData,
    loading: ordersLoading,
    refetch: refetchOrders,
  } = useAdminFetch<{ data: OrderRow[] }>("/api/admin/payment-orders?pageSize=10")

  const orders = orderData?.data ?? []
  const a = data?.activity
  const t = data?.totals
  const todos = data?.todos

  const handleRefresh = () => {
    refetch()
    refetchOrders()
  }

  // 自定义区间必须同时携带 from / to，否则目标列表缺参回退到近一周，条数与卡片对不上
  const withRangeFilters = (extra: ListFilter[] = []): ListFilter[] =>
    range === "custom"
      ? [
          { field: "range", value: range },
          { field: "from", value: rangeFrom },
          { field: "to", value: rangeTo },
          ...extra,
        ]
      : [{ field: "range", value: range }, ...extra]

  const withRangeEvents = (extra: Omit<EventsQuery, "range" | "from" | "to"> = {}): string =>
    eventsUrl(
      range === "custom"
        ? { range, from: rangeFrom, to: rangeTo, ...extra }
        : { range, ...extra },
    )

  const hasTodos =
    !!todos &&
    (todos.pendingPartnerApps > 0 ||
      todos.unhandledWithdrawals > 0 ||
      todos.pendingStudio > 0 ||
      todos.openFeedbacks > 0)

  const metricVal = (val: number | undefined): number | string => {
    if (val !== undefined) return val
    return error ? "—" : 0
  }

  const orderColumns = [
    {
      title: "用户",
      key: "user",
      render: (_: unknown, r: OrderRow) => (
        <Link href={`/admin/users/${r.userId}`} style={{ color: "#4F46E5" }}>
          {r.userName || "（无名）"}
          {r.userPhone ? ` · ${r.userPhone.slice(0, 3)}****${r.userPhone.slice(-4)}` : ""}
        </Link>
      ),
    },
    {
      title: "方案",
      dataIndex: "plan",
      key: "plan",
      width: 110,
      render: (p: string) => formatPlanLabel(p),
    },
    {
      title: "金额",
      dataIndex: "amount",
      key: "amount",
      width: 100,
      render: (v: number) => `¥${(v / 100).toFixed(2)}`,
    },
    {
      title: "状态",
      dataIndex: "status",
      key: "status",
      width: 90,
      render: (s: string) => {
        const meta = ORDER_STATUS_META[s]
        return <Tag color={meta?.color ?? "default"}>{meta?.label ?? s}</Tag>
      },
    },
    {
      title: "支付时间",
      dataIndex: "paidAt",
      key: "paidAt",
      width: 230,
      render: (d: string | null, r: OrderRow) =>
        d ? (
          formatAdminTime(d)
        ) : r.createdAt ? (
          <Text type="secondary">{formatAdminTime(r.createdAt)}（下单时间）</Text>
        ) : (
          "—"
        ),
    },
  ]

  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 12 }}>
        <Title level={3} style={{ margin: 0 }}>管理仪表盘</Title>
        <Space wrap>
          <AdminRangePicker
            value={{ range, from: rangeFrom, to: rangeTo }}
            onChange={(next) => {
              setRange(next.range)
              setRangeFrom(next.from)
              setRangeTo(next.to)
            }}
          />
          <Button icon={<ReloadOutlined />} loading={loading || ordersLoading} onClick={handleRefresh}>
            刷新
          </Button>
        </Space>
      </div>

      {error ? (
        <Alert
          style={{ marginTop: 16 }}
          type="error"
          showIcon
          message="仪表盘数据加载失败"
          description={error}
          action={
            <Button size="small" onClick={handleRefresh}>
              重试
            </Button>
          }
        />
      ) : null}

      {hasTodos && todos ? (
        <Alert
          style={{ marginTop: 16 }}
          type="warning"
          showIcon
          message="高优待办巡检提醒"
          description={
            <Space wrap size={[8, 8]} style={{ marginTop: 4 }}>
              {todos.pendingPartnerApps > 0 ? (
                <Link href="/admin/subscriptions">
                  <Tag color="purple" style={{ cursor: "pointer", marginInlineEnd: 0 }}>
                    推广审批待处理：{todos.pendingPartnerApps} 项 →
                  </Tag>
                </Link>
              ) : null}
              {todos.unhandledWithdrawals > 0 ? (
                <Link href={listUrl("/admin/withdrawals", [{ field: "handled", value: "0" }])}>
                  <Tag color="volcano" style={{ cursor: "pointer", marginInlineEnd: 0 }}>
                    提现待核对/处理：{todos.unhandledWithdrawals} 笔 →
                  </Tag>
                </Link>
              ) : null}
              {todos.pendingStudio > 0 ? (
                <Link href="/admin/studio">
                  <Tag color="gold" style={{ cursor: "pointer", marginInlineEnd: 0 }}>
                    课程审核待处理：{todos.pendingStudio} 门 →
                  </Tag>
                </Link>
              ) : null}
              {todos.openFeedbacks > 0 ? (
                <Link href="/admin/feedback">
                  <Tag color="orange" style={{ cursor: "pointer", marginInlineEnd: 0 }}>
                    用户反馈待跟进：{todos.openFeedbacks} 条 →
                  </Tag>
                </Link>
              ) : null}
            </Space>
          }
        />
      ) : null}

      <Text type="secondary" style={{ display: "block", margin: "16px 0 8px" }}>
        <ThunderboltOutlined /> 行为指标 · {data?.rangeLabel ?? "—"} · 点卡片看构成这些数的记录
      </Text>
      <Row gutter={[16, 16]}>
        <Col xs={12} lg={6}>
          <MetricCard
            title="独立访客"
            value={metricVal(a?.visitors)}
            loading={loading}
            href={withRangeEvents({ identity: "anonymous" })}
            drillHint="仅看未登录的原始记录"
          />
        </Col>
        <Col xs={12} lg={6}>
          <MetricCard
            title="新增用户"
            value={metricVal(a?.newUsers)}
            prefix={<UserOutlined />}
            loading={loading}
            href={listUrl("/admin/users", withRangeFilters())}
            drillHint="这段时间注册的用户"
          />
        </Col>
        <Col xs={12} lg={6}>
          <MetricCard
            title="活跃用户（有练习）"
            value={metricVal(a?.activeUsers)}
            loading={loading}
            href={listUrl("/admin/users", withRangeFilters([{ field: "active", value: 1 }]))}
            drillHint="这段时间练过的用户"
          />
        </Col>
        <Col xs={12} lg={6}>
          <MetricCard
            title="练习句数"
            value={metricVal(a?.practiceRecords)}
            loading={loading}
            href={listUrl("/admin/practice", withRangeFilters())}
            drillHint="逐条练习记录"
          />
        </Col>
        <Col xs={12} lg={6}>
          <MetricCard
            title="埋点事件"
            value={metricVal(a?.events)}
            loading={loading}
            href={withRangeEvents()}
            drillHint="埋点分析"
          />
        </Col>
        <Col xs={12} lg={6}>
          <MetricCard
            title="付费订单"
            value={metricVal(a?.paidOrders)}
            prefix={<DollarOutlined />}
            loading={loading}
            href={listUrl("/admin/payments", withRangeFilters([{ field: "status", value: "paid" }]))}
            drillHint="已支付订单"
          />
        </Col>
        <Col xs={12} lg={6}>
          <MetricCard
            title="收入"
            value={a ? (a.revenueFen / 100).toFixed(2) : error ? "—" : "0.00"}
            prefix={a || !error ? "¥" : undefined}
            valueStyle={{ color: "#22C55E" }}
            loading={loading}
            href={listUrl("/admin/payments", withRangeFilters([{ field: "status", value: "paid" }]))}
            drillHint="已支付订单"
          />
        </Col>
        <Col xs={12} lg={6}>
          <MetricCard
            title="领取体验会员"
            value={metricVal(a?.trialClaims)}
            loading={loading}
            href={listUrl("/admin/users", withRangeFilters([{ field: "trial", value: 1 }]))}
            drillHint="这段时间领取的用户"
          />
        </Col>
      </Row>

      <Text type="secondary" style={{ display: "block", marginTop: 8, fontSize: 12 }}>
        {a?.anonymousRate === null || a?.anonymousRate === undefined
          ? "未登录事件占比：—（这段时间没有埋点事件）"
          : `未登录事件占比：${(a.anonymousRate * 100).toFixed(1)}%`}
        {" · "}独立访客按一年期 typ_vid cookie 去重（lib/visitor.ts），缺失时退回按会话计，
        因此这个数只会偏大、可当下界看；它含未注册的人，所以「独立访客 − 新增用户」
        大致就是来了但没注册的规模。
      </Text>

      <Card
        size="small"
        title={`行为趋势（${data?.rangeLabel ?? "—"}）`}
        style={{ marginTop: 16 }}
        extra={<Link href={withRangeEvents()} style={{ color: "#4F46E5" }}>埋点分析 →</Link>}
      >
        <EChart
          option={multiLineOption(
            (data?.daily ?? []) as unknown as Record<string, string | number>[],
            "date",
            [
              { key: "newUsers", label: "新增用户" },
              { key: "practice", label: "练习句数" },
              { key: "events", label: "埋点事件" },
            ],
          )}
          height={260}
          loading={loading}
          empty={!loading && (data?.daily?.length ?? 0) === 0}
          emptyText="该时间范围内没有行为数据"
        />
      </Card>

      <Text type="secondary" style={{ display: "block", margin: "24px 0 8px" }}>
        <FileTextOutlined /> 内容与存量 · 全部（不受上方时间范围影响）
      </Text>
      <Row gutter={[16, 16]}>
        <Col xs={12} lg={6}>
          <MetricCard
            title="用户总数"
            value={metricVal(t?.users)}
            loading={loading}
            href="/admin/users"
            drillHint="全部用户"
          />
        </Col>
        <Col xs={12} lg={6}>
          <MetricCard
            title="活跃订阅"
            value={metricVal(t?.activeSubscriptions)}
            prefix={<CrownOutlined />}
            valueStyle={{ color: "#6366F1" }}
            loading={loading}
            href={listUrl("/admin/subscriptions", [{ field: "status", value: "active" }])}
            drillHint="生效中的订阅"
          />
        </Col>
        <Col xs={12} lg={6}>
          <MetricCard
            title="课程"
            value={t?.courses ?? "—"}
            loading={loading}
            href="/admin/courses"
            drillHint="课程管理"
          />
        </Col>
        <Col xs={12} lg={6}>
          <MetricCard
            title="课时"
            value={t?.lessons ?? "—"}
            loading={loading}
            href="/admin/lessons"
            drillHint="课时管理"
          />
        </Col>
        <Col xs={12} lg={6}>
          <MetricCard
            title="句子库（每日更新）"
            value={t?.sentences ?? "—"}
            loading={loading}
            href="/admin/sentences"
            drillHint="句子管理"
          />
        </Col>
        <Col xs={12} lg={6}>
          <MetricCard
            title="待处理反馈"
            value={metricVal(data?.pendingFeedback)}
            valueStyle={
              (data?.pendingFeedback ?? 0) > 0 ? { color: "#FA8C16" } : undefined
            }
            loading={loading}
            href="/admin/feedback"
            drillHint="去处理"
          />
        </Col>
      </Row>

      <Card
        title="最近支付"
        style={{ marginTop: 24 }}
        extra={<Link href="/admin/payments" style={{ color: "#4F46E5" }}>查看全部 →</Link>}
      >
        <Table
          columns={orderColumns}
          dataSource={orders}
          rowKey="id"
          loading={ordersLoading}
          pagination={false}
          size="small"
          locale={{ emptyText: "暂无订单" }}
          scroll={{ x: "max-content" }}
        />
      </Card>
    </div>
  )
}
