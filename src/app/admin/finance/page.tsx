"use client"

import { useRef, useState } from "react"
import { Alert, Button, Card, Col, Row, Space, Spin, Table, Tag, Typography } from "antd"
import { CrownOutlined, DollarOutlined, ReloadOutlined, WalletOutlined } from "@ant-design/icons"
import EChart from "@/components/admin/EChart"
import MetricCard from "@/components/admin/MetricCard"
import { financeDailyOption } from "@/lib/admin-chart-options"
import { AdminRangePicker } from "@/components/admin/AdminRangePicker"
import { DEFAULT_RANGE, rangeQueryString, type StatsRange } from "@/lib/admin-range"
import { listUrl, type ListFilter } from "@/lib/admin-links"
import { useAdminFetch } from "@/lib/admin-fetch"
import {
  formatFenAmount,
  type FinanceDayPoint,
  type FinancePlanBucket,
  type FinanceResponse,
  type FinanceStatusBucket,
} from "@/lib/finance"

const { Title, Text } = Typography

/**
 * 经营看板：回答「钱从哪来、留下多少、还欠谁多少」。
 *
 * 三组数字，语义完全不同，界面上必须分开摆（否则会被加在一起看）：
 *   ① **收入漏斗**（随 range）：总收入 → 减退款 → 净收入 → 减佣金 → 平台收入；
 *   ② **资金往来**（混合）：提现申请/完成（随 range）+ 待处理/欠款（此刻存量）；
 *   ③ **订阅与佣金转化**（混合）：新开（随 range）+ 生效中/累计出款/未处置（此刻存量）。
 */
export default function FinancePage() {
  const [range, setRange] = useState<StatsRange>(DEFAULT_RANGE)
  const [rangeFrom, setRangeFrom] = useState<string | null>(null)
  const [rangeTo, setRangeTo] = useState<string | null>(null)

  const {
    data: fetchedData,
    loading,
    error,
    refetch,
  } = useAdminFetch<FinanceResponse>(
    `/api/admin/finance?${rangeQueryString({ range, from: rangeFrom, to: rangeTo })}`,
  )

  // 保留最近一次有效数据：切换时间范围时依靠 MetricCard 与 EChart 的 loading 平滑过渡，
  // 避免整页卸载重挂载导致滚动条跳顶与闪烁。
  const lastDataRef = useRef<FinanceResponse | undefined>(undefined)
  if (fetchedData) {
    lastDataRef.current = fetchedData
  }
  const data = fetchedData ?? lastDataRef.current

  const headerControls = (
    <Space wrap>
      <AdminRangePicker
        value={{ range, from: rangeFrom, to: rangeTo }}
        onChange={(next) => {
          setRange(next.range)
          setRangeFrom(next.from)
          setRangeTo(next.to)
        }}
      />
      <Button icon={<ReloadOutlined />} loading={loading} onClick={refetch}>
        刷新
      </Button>
    </Space>
  )

  if (!data && loading) {
    return (
      <div>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 12 }}>
          <Title level={3} style={{ margin: 0 }}>经营看板</Title>
          {headerControls}
        </div>
        <div style={{ display: "flex", justifyContent: "center", padding: 80 }}>
          <Spin size="large" />
        </div>
      </div>
    )
  }

  if (!data) {
    return (
      <div>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 12 }}>
          <Title level={3} style={{ margin: 0 }}>经营看板</Title>
          {headerControls}
        </div>
        <Alert
          style={{ marginTop: 16 }}
          type="error"
          showIcon
          message="加载失败"
          description={error ?? "无数据"}
          action={
            <Button size="small" onClick={refetch}>
              重试
            </Button>
          }
        />
      </div>
    )
  }

  const { income, commission, platform, withdrawals, redeems, subscriptions, balances } = data
  const rangeLabel = data.rangeLabel
  const noDaily = !loading && data.daily.length === 0

  const withRangeFilters = (extra: ListFilter[] = []): ListFilter[] =>
    range === "custom"
      ? [
          { field: "range", value: range },
          { field: "from", value: rangeFrom },
          { field: "to", value: rangeTo },
          ...extra,
        ]
      : [{ field: "range", value: range }, ...extra]

  const paidDrill = listUrl("/admin/payments", withRangeFilters([{ field: "status", value: "paid" }]))

  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 12 }}>
        <Title level={3} style={{ margin: 0 }}>经营看板</Title>
        {headerControls}
      </div>
      <Text type="secondary" style={{ display: "block", marginTop: 4 }}>
        {rangeLabel} · 收入按到账时间归属，退款按退款时间归属，佣金按计提时间归属
      </Text>

      {error ? (
        <Alert
          style={{ marginTop: 16 }}
          type="error"
          showIcon
          message="刷新失败，当前展示上次已加载数据"
          description={error}
          action={
            <Button size="small" onClick={refetch}>
              重试
            </Button>
          }
        />
      ) : null}

      {/* ── ① 收入漏斗 ── */}
      <Text type="secondary" style={{ display: "block", margin: "20px 0 8px" }}>
        <DollarOutlined /> 收入漏斗 · {rangeLabel}
      </Text>
      <Row gutter={[16, 16]}>
        <Col xs={12} lg={8} xl={4}>
          <MetricCard
            title="总收入（毛）"
            value={formatFenAmount(income.grossFen)}
            prefix="¥"
            loading={loading}
            href={paidDrill}
            drillHint="已支付订单"
          />
        </Col>
        <Col xs={12} lg={8} xl={4}>
          <MetricCard
            title="退款"
            value={formatFenAmount(income.refundFen)}
            prefix="¥"
            valueStyle={{ color: "#EF4444" }}
            loading={loading}
            href={listUrl("/admin/payments", withRangeFilters([{ field: "status", value: "cancelled" }]))}
            drillHint="退款后订单置为已取消"
          />
        </Col>
        <Col xs={12} lg={8} xl={4}>
          <MetricCard
            title="净收入"
            value={formatFenAmount(income.netFen)}
            prefix="¥"
            loading={loading}
            drillHint={income.paidOrders > 0 ? `退款率 ${(income.refundRate * 100).toFixed(1)}%` : undefined}
          />
        </Col>
        <Col xs={12} lg={8} xl={4}>
          <MetricCard
            title="佣金（有效）"
            value={formatFenAmount(commission.accruedFen)}
            prefix="¥"
            valueStyle={{ color: "#F59E0B" }}
            loading={loading}
            drillHint={
              commission.clawedBackFen > 0
                ? `已扣回 ¥${formatFenAmount(commission.clawedBackFen)}（不计支出）`
                : undefined
            }
          />
        </Col>
        <Col xs={12} lg={8} xl={4}>
          <MetricCard
            title="平台收入"
            value={formatFenAmount(platform.incomeFen)}
            prefix="¥"
            valueStyle={{ color: "#6366F1" }}
            loading={loading}
            drillHint={income.netFen !== 0 ? `占净收入 ${(platform.margin * 100).toFixed(1)}%` : undefined}
          />
        </Col>
        <Col xs={12} lg={8} xl={4}>
          <MetricCard
            title="客单价"
            value={formatFenAmount(income.avgOrderFen)}
            prefix="¥"
            loading={loading}
            drillHint={`${income.paidOrders} 单 · ${income.payingUsers} 人付费`}
          />
        </Col>
      </Row>

      {/* ── ② 提现：流量 + 存量 ── */}
      <Text type="secondary" style={{ display: "block", margin: "24px 0 8px" }}>
        <WalletOutlined /> 提现与佣金负债 · 申请/完成随范围，待处理与余额为此刻存量
      </Text>
      <Row gutter={[16, 16]}>
        <Col xs={12} lg={8} xl={4}>
          <MetricCard
            title="提现申请"
            value={formatFenAmount(withdrawals.requestFen)}
            prefix="¥"
            loading={loading}
            href="/admin/withdrawals"
            drillHint={`${withdrawals.requestCount} 笔 · 提现流水（全部）`}
          />
        </Col>
        <Col xs={12} lg={8} xl={4}>
          <MetricCard
            title="已出款"
            value={formatFenAmount(withdrawals.completedFen)}
            prefix="¥"
            valueStyle={{ color: "#22C55E" }}
            loading={loading}
            href={listUrl("/admin/withdrawals", [{ field: "status", value: "completed" }])}
            drillHint={`${withdrawals.completedCount} 笔 · 按完成时间`}
          />
        </Col>
        <Col xs={12} lg={8} xl={4}>
          <MetricCard
            title="待处理提现（存量）"
            value={formatFenAmount(withdrawals.pendingFen)}
            prefix="¥"
            valueStyle={{ color: withdrawals.pendingCount > 0 ? "#F59E0B" : undefined }}
            loading={loading}
            href={listUrl("/admin/withdrawals", [
              { field: "status", value: "processing" },
              { field: "handled", value: "0" },
            ])}
            drillHint={`${withdrawals.pendingCount} 笔待处理/处理中`}
          />
        </Col>
        <Col xs={12} lg={8} xl={4}>
          <MetricCard
            title="可提现余额（存量）"
            value={formatFenAmount(balances.availableFen)}
            prefix="¥"
            loading={loading}
            drillHint="推广员此刻能提走的佣金"
          />
        </Col>
        <Col xs={12} lg={8} xl={4}>
          <MetricCard
            title="待生效佣金（历史存量）"
            value={formatFenAmount(balances.coolingFen)}
            prefix="¥"
            loading={loading}
            drillHint="冷静期已取消，仅历史数据会落在这里"
          />
        </Col>
        <Col xs={12} lg={8} xl={4}>
          <MetricCard
            title="未抵扣欠款（存量）"
            value={formatFenAmount(balances.unpaidDebtFen)}
            prefix="¥"
            valueStyle={{ color: balances.unpaidDebtFen > 0 ? "#EF4444" : undefined }}
            loading={loading}
            drillHint="退款回扣，下次提现抵扣"
          />
        </Col>
      </Row>

      {/* ── ③ 订阅 + 兑换 ── */}
      <Text type="secondary" style={{ display: "block", margin: "24px 0 8px" }}>
        <CrownOutlined /> 佣金负债与会员转化（当前存量） · 新开订阅与兑换随范围变化
      </Text>
      <Row gutter={[16, 16]}>
        <Col xs={12} lg={8} xl={4}>
          <MetricCard
            title={`新开订阅 · ${rangeLabel}`}
            value={subscriptions.newCount}
            loading={loading}
            href={listUrl("/admin/subscriptions", withRangeFilters())}
            drillHint="按创建时间"
          />
        </Col>
        <Col xs={12} lg={8} xl={4}>
          <MetricCard
            title="生效中订阅（存量）"
            value={subscriptions.activeCount}
            loading={loading}
            href={listUrl("/admin/subscriptions", [{ field: "status", value: "active" }])}
            drillHint="此刻仍生效"
          />
        </Col>
        <Col xs={12} lg={8} xl={4}>
          <MetricCard
            title={`佣金兑换会员 · ${rangeLabel}`}
            value={formatFenAmount(redeems.fen)}
            prefix="¥"
            loading={loading}
            drillHint={`${redeems.count} 笔 · ${redeems.days} 天会员`}
          />
        </Col>
        <Col xs={12} lg={8} xl={4}>
          <MetricCard
            title="累计已出款（存量）"
            value={formatFenAmount(balances.withdrawnAllFen)}
            prefix="¥"
            loading={loading}
            drillHint="历史佣金中已核销的部分"
          />
        </Col>
        <Col xs={12} lg={8} xl={4}>
          <MetricCard
            title="失败未处置（存量）"
            value={withdrawals.failedUnhandledCount}
            valueStyle={{ color: withdrawals.failedUnhandledCount > 0 ? "#EF4444" : undefined }}
            loading={loading}
            href={listUrl("/admin/withdrawals", [
              { field: "status", value: "failed" },
              { field: "handled", value: "0" },
            ])}
            drillHint={withdrawals.failedUnhandledCount > 0 ? "需人工核对资金" : "无"}
          />
        </Col>
        <Col xs={12} lg={8} xl={4}>
          <MetricCard
            title={`付费用户 · ${rangeLabel}`}
            value={income.payingUsers}
            loading={loading}
            drillHint={income.paidOrders > 0 ? `人均 ${formatFenAmount(income.grossFen / Math.max(1, income.payingUsers))} 元` : undefined}
          />
        </Col>
      </Row>

      <Card size="small" title={`每日收支趋势（${rangeLabel}）`} style={{ marginTop: 24 }}>
        <EChart
          option={financeDailyOption((data.daily ?? []) as FinanceDayPoint[])}
          height={300}
          loading={loading}
          empty={noDaily}
          emptyText="该时间范围内没有收支记录"
        />
      </Card>

      <Row gutter={[16, 16]} style={{ marginTop: 16 }}>
        <Col xs={24} xl={12}>
          <PlanTable title={`收入按方案（${rangeLabel}）`} rows={income.byPlan} showFen />
        </Col>
        <Col xs={24} xl={12}>
          <PlanTable title="生效中订阅按方案（存量）" rows={subscriptions.activeByPlan} />
        </Col>
      </Row>

      <Row gutter={[16, 16]} style={{ marginTop: 16 }}>
        <Col xs={24} xl={12}>
          <ProviderTable
            title={`收款按渠道（${rangeLabel}）`}
            rows={income.byProvider}
            showFen
            emptyText="该范围内没有已支付订单"
          />
        </Col>
        <Col xs={24} xl={12}>
          <ProviderTable
            title={`提现按渠道（${rangeLabel}）`}
            rows={withdrawals.byProvider}
            showFen
            showCompleted
            emptyText="该范围内没有提现申请"
          />
        </Col>
      </Row>

      <CommissionTable rows={commission.byStatus} accruedFen={commission.accruedFen} />

      <Alert
        style={{ marginTop: 20 }}
        type="info"
        showIcon
        message="口径说明"
        description={
          <>
            净收入 = 总收入 − 成功退款；平台收入 = 净收入 − 有效佣金（已扣回的佣金是退款撤销的，
            不算支出）。退款按<Text code>退款发生时间</Text>归属，所以「上月付款、这月退款」会把退款记在本期
            —— 这是现金流口径，逐期相加仍等于全期合计。提现按<Text code>完成时间</Text>计入出款；
            佣金兑换会员消耗佣金余额但<Text code>不发钱</Text>，与提现分开统计。
            标「存量」的数字是此刻的余额，不随上方时间范围变化。
          </>
        }
      />
    </div>
  )
}

function ProviderTable({
  title,
  rows,
  showFen = false,
  showCompleted = false,
  emptyText,
}: {
  title: string
  rows: Array<{
    provider: string
    label: string
    count: number
    fen: number
    completedCount?: number
    completedFen?: number
  }>
  showFen?: boolean
  showCompleted?: boolean
  emptyText?: string
}) {
  const totalFen = rows.reduce((s, r) => s + r.fen, 0)
  const totalCount = rows.reduce((s, r) => s + r.count, 0)
  const totalDoneFen = rows.reduce((s, r) => s + (r.completedFen ?? 0), 0)
  const totalDoneCount = rows.reduce((s, r) => s + (r.completedCount ?? 0), 0)
  const noRows = totalCount === 0 && totalDoneCount === 0

  const columns = [
    { title: "渠道", dataIndex: "label", key: "label" },
    { title: "笔数", dataIndex: "count", key: "count", align: "right" as const },
    ...(showFen
      ? [
          {
            title: "金额",
            dataIndex: "fen",
            key: "fen",
            align: "right" as const,
            render: (v: number) => `¥${formatFenAmount(v)}`,
          },
          {
            title: "占比",
            dataIndex: "fen",
            key: "share",
            align: "right" as const,
            render: (v: number) => `${totalFen > 0 ? ((v / totalFen) * 100).toFixed(1) : "0.0"}%`,
          },
        ]
      : []),
    ...(showCompleted
      ? [
          { title: "已完成", dataIndex: "completedCount", key: "completedCount", align: "right" as const },
          {
            title: "已出款",
            dataIndex: "completedFen",
            key: "completedFen",
            align: "right" as const,
            render: (v?: number) => `¥${formatFenAmount(v ?? 0)}`,
          },
        ]
      : []),
  ]

  return (
    <Card size="small" title={title}>
      <Table
        size="small"
        scroll={{ x: "max-content" }}
        rowKey="provider"
        columns={columns}
        dataSource={rows}
        pagination={false}
        locale={{ emptyText: emptyText ?? "暂无数据" }}
        summary={
          noRows
            ? undefined
            : () => (
                <Table.Summary.Row>
                  <Table.Summary.Cell index={0}>合计</Table.Summary.Cell>
                  <Table.Summary.Cell index={1} align="right">
                    {totalCount}
                  </Table.Summary.Cell>
                  {showFen ? (
                    <>
                      <Table.Summary.Cell index={2} align="right">
                        ¥{formatFenAmount(totalFen)}
                      </Table.Summary.Cell>
                      <Table.Summary.Cell index={3} align="right">
                        100.0%
                      </Table.Summary.Cell>
                    </>
                  ) : null}
                  {showCompleted ? (
                    <>
                      <Table.Summary.Cell index={4} align="right">
                        {totalDoneCount}
                      </Table.Summary.Cell>
                      <Table.Summary.Cell index={5} align="right">
                        ¥{formatFenAmount(totalDoneFen)}
                      </Table.Summary.Cell>
                    </>
                  ) : null}
                </Table.Summary.Row>
              )
        }
      />
    </Card>
  )
}

function PlanTable({
  title,
  rows,
  showFen = false,
}: {
  title: string
  rows: FinancePlanBucket[]
  showFen?: boolean
}) {
  const totalFen = rows.reduce((s, r) => s + r.fen, 0)
  const totalCount = rows.reduce((s, r) => s + r.count, 0)

  const columns = [
    { title: "方案", dataIndex: "label", key: "label" },
    { title: "笔数", dataIndex: "count", key: "count", align: "right" as const },
    ...(showFen
      ? [
          {
            title: "金额",
            dataIndex: "fen",
            key: "fen",
            align: "right" as const,
            render: (v: number) => `¥${formatFenAmount(v)}`,
          },
          {
            title: "占比",
            dataIndex: "fen",
            key: "share",
            align: "right" as const,
            render: (v: number) => `${totalFen > 0 ? ((v / totalFen) * 100).toFixed(1) : "0.0"}%`,
          },
        ]
      : []),
  ]

  return (
    <Card size="small" title={title}>
      <Table<FinancePlanBucket>
        size="small"
        scroll={{ x: "max-content" }}
        rowKey="plan"
        columns={columns}
        dataSource={rows}
        pagination={false}
        summary={() => (
          <Table.Summary.Row>
            <Table.Summary.Cell index={0}>合计</Table.Summary.Cell>
            <Table.Summary.Cell index={1} align="right">
              {totalCount}
            </Table.Summary.Cell>
            {showFen ? (
              <>
                <Table.Summary.Cell index={2} align="right">
                  ¥{formatFenAmount(totalFen)}
                </Table.Summary.Cell>
                <Table.Summary.Cell index={3} align="right">
                  100.0%
                </Table.Summary.Cell>
              </>
            ) : null}
          </Table.Summary.Row>
        )}
      />
    </Card>
  )
}

function CommissionTable({ rows, accruedFen }: { rows: FinanceStatusBucket[]; accruedFen: number }) {
  const columns = [
    {
      title: "状态",
      dataIndex: "label",
      key: "label",
      render: (label: string, row: FinanceStatusBucket) => (
        <Tag color={row.status === "clawed_back" ? "default" : row.status === "available" ? "green" : "blue"}>
          {label}
        </Tag>
      ),
    },
    { title: "笔数", dataIndex: "count", key: "count", align: "right" as const },
    {
      title: "金额",
      dataIndex: "fen",
      key: "fen",
      align: "right" as const,
      render: (v: number, row: FinanceStatusBucket) => (
        <Space size={4}>
          <span>¥{formatFenAmount(v)}</span>
          {row.status !== "clawed_back" && accruedFen > 0 ? (
            <Text type="secondary" style={{ fontSize: 12 }}>
              {((v / accruedFen) * 100).toFixed(1)}%
            </Text>
          ) : null}
        </Space>
      ),
    },
    {
      title: "首购 / 续费",
      key: "type",
      align: "right" as const,
      render: (_: unknown, row: FinanceStatusBucket) =>
        `¥${formatFenAmount(row.firstFen)} / ¥${formatFenAmount(row.renewalFen)}`,
    },
  ]

  return (
    <Card size="small" title="佣金账本按状态（本期产生）" style={{ marginTop: 16 }}>
      <Table<FinanceStatusBucket>
        size="small"
        scroll={{ x: "max-content" }}
        rowKey="status"
        columns={columns}
        dataSource={rows}
        pagination={false}
        locale={{ emptyText: "该时间范围内没有产生佣金（可能没有推广成交）" }}
      />
    </Card>
  )
}
