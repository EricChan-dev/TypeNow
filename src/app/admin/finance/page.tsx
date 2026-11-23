"use client"

import { useState } from "react"
import { Alert, Card, Col, Row, Space, Spin, Table, Tag, Typography } from "antd"
import { DollarOutlined, WalletOutlined } from "@ant-design/icons"
import EChart from "@/components/admin/EChart"
import MetricCard from "@/components/admin/MetricCard"
import { financeDailyOption } from "@/lib/admin-chart-options"
import { AdminRangePicker } from "@/components/admin/AdminRangePicker"
import { DEFAULT_RANGE, rangeQueryString, type StatsRange } from "@/lib/admin-range"
import { listUrl } from "@/lib/admin-links"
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
 *   ③ **订阅**（混合）：新开（随 range）+ 生效中（此刻存量）。
 *
 * 存量组刻意不跟时间筛选联动，并在标题上写明「全部」—— 把"此刻还欠着的钱"
 * 时间过滤成"这段时间欠的"是这类看板最常见的误读。
 *
 * 数字口径全部来自 lib/finance.ts（有单测），页面不做任何公式推导。
 */
export default function FinancePage() {
  const [range, setRange] = useState<StatsRange>(DEFAULT_RANGE)
  const [rangeFrom, setRangeFrom] = useState<string | null>(null)
  const [rangeTo, setRangeTo] = useState<string | null>(null)

  const { data, loading, error } = useAdminFetch<FinanceResponse>(
    `/api/admin/finance?${rangeQueryString({ range, from: rangeFrom, to: rangeTo })}`,
  )

  const rangeSegmented = (
    <AdminRangePicker
      value={{ range, from: rangeFrom, to: rangeTo }}
      onChange={(next) => {
        setRange(next.range)
        setRangeFrom(next.from)
        setRangeTo(next.to)
      }}
    />
  )

  if (loading) {
    return (
      <div style={{ display: "flex", justifyContent: "center", padding: 80 }}>
        <Spin />
      </div>
    )
  }

  if (error || !data) {
    return (
      <div>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 12 }}>
          <Title level={3} style={{ margin: 0 }}>经营看板</Title>
          {rangeSegmented}
        </div>
        <Alert style={{ marginTop: 16 }} type="error" showIcon message="加载失败" description={error ?? "无数据"} />
      </div>
    )
  }

  const { income, commission, platform, withdrawals, redeems, subscriptions, balances } = data
  const rangeLabel = data.rangeLabel
  const noDaily = data.daily.length === 0

  // 收入漏斗的钻取：已支付订单与已退款订单（finalizeRefund 会把订单置为 cancelled）
  const paidDrill = listUrl("/admin/payments", [
    { field: "range", value: range },
    { field: "status", value: "paid" },
  ])

  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 12 }}>
        <Title level={3} style={{ margin: 0 }}>经营看板</Title>
        {rangeSegmented}
      </div>
      <Text type="secondary" style={{ display: "block", marginTop: 4 }}>
        {rangeLabel} · 收入按到账时间归属，退款按退款时间归属，佣金按计提时间归属
      </Text>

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
            href={listUrl("/admin/payments", [
              { field: "range", value: range },
              { field: "status", value: "cancelled" },
            ])}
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
            href="/admin/withdrawals"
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
            href="/admin/withdrawals"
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
      <Row gutter={[16, 16]} style={{ marginTop: 16 }}>
        <Col xs={12} lg={8} xl={4}>
          <MetricCard
            title={`新开订阅 · ${rangeLabel}`}
            value={subscriptions.newCount}
            loading={loading}
            href={listUrl("/admin/subscriptions", [{ field: "range", value: range }])}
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
            loading={loading}
            href="/admin/withdrawals"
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

      {/* 趋势：四条曲线并排，直接看出"收入涨但平台收入没涨"是不是佣金/退款吃掉的 */}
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

      {/* ── 分渠道：收款的微信/支付宝、出款的微信/支付宝 ──
          两个渠道是两套商户号、两套对账文件、两套转账后台。合成一个总额时
          「微信收了多少、支付宝收了多少」要靠手工拆账单，这就是这两张表存在的理由。 */}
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

/**
 * 分渠道表：微信 / 支付宝恒定两行（0 也占行），与「合计」永远对得上。
 *
 * `showCompleted` 给提现用：提现有两个时点口径（申请 / 完成），
 * 两个都列出来才能回答「支付宝申请了 5 笔、实际出去 3 笔」这种问题。
 */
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
        // 两行都是 0 时 antd 的 summary 只会重复一遍空行，反而是噪声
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

/** 档位表：四个档位恒定出现（0 也占行），方便一眼看出某档位这期没开单。 */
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

/** 佣金账本按状态拆解。clawed_back 单列灰色，避免被当成"已花的钱"。 */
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
