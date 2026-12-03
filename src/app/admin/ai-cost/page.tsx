"use client"

import { useState } from "react"
import { Alert, Button, Card, Col, Row, Space, Spin, Table, Tag, Typography } from "antd"
import { ReloadOutlined } from "@ant-design/icons"
import EChart from "@/components/admin/EChart"
import MetricCard from "@/components/admin/MetricCard"
import { aiCostDailyOption, aiCostFeatureOption } from "@/lib/admin-chart-options"
import { DEFAULT_RANGE, rangeQueryString, type StatsRange } from "@/lib/admin-range"
import { AdminRangePicker } from "@/components/admin/AdminRangePicker"
import { featureLabel, type AiCostByFeature, type AiCostByModel, type AiCostResponse } from "@/lib/ai-cost"
import { useAdminFetch } from "@/lib/admin-fetch"

const { Title, Text } = Typography

/**
 * 成本数字的展示口径。
 *
 * 估算值常出现 0.003 元这种量级（几十万 token 才到「元」），toFixed(2)
 * 会把非零成本显示成 ¥0.00 —— 比空白更具误导性（"这是不是没在计费？"）。
 * 小于 1 分时显式写「<0.01」，大于等于 1 分才进常规两位小数。
 */
function yuan(v: number): string {
  if (v > 0 && v < 0.01) return "<0.01"
  return v.toFixed(2)
}

/**
 * AI 成本看板：回答「哪些功能在烧 token / 烧钱」。
 *
 * 数据全部来自 ai_usage_log（服务端埋点，见 lib/ai-usage.ts），
 * 不依赖客户端上报，广告拦截器挡不掉。成本是**估算**：
 * 按 DeepSeek 高峰时段价（保守上限，实际账单只会更低），价目表
 * 与口径见 lib/ai-cost.ts —— 页面不做任何单价计算，只做展示。
 */
export default function AiCostPage() {
  const [range, setRange] = useState<StatsRange>(DEFAULT_RANGE)
  const [rangeFrom, setRangeFrom] = useState<string | null>(null)
  const [rangeTo, setRangeTo] = useState<string | null>(null)

  const { data, loading, error, refetch } = useAdminFetch<AiCostResponse>(
    `/api/admin/ai-cost?${rangeQueryString({ range, from: rangeFrom, to: rangeTo })}`,
  )

  // 保留上一次成功返回的数据，切换时间范围或刷新时不整页卸载闪白
  const [cachedData, setCachedData] = useState<AiCostResponse | null>(null)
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
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 12 }}>
          <Title level={3} style={{ margin: 0 }}>AI 成本看板</Title>
          {toolbar}
        </div>
        <Alert style={{ marginTop: 16 }} type="error" showIcon message="加载失败" description={error ?? "无数据"} />
      </div>
    )
  }

  const t = viewData.totals
  const noData = !loading && t.calls === 0
  const featureEmpty = !loading && viewData.byFeature.length === 0
  const dailyEmpty = !loading && viewData.byDay.length === 0

  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 12 }}>
        <Title level={3} style={{ margin: 0 }}>AI 成本看板</Title>
        {toolbar}
      </div>
      <Text type="secondary" style={{ display: "block", marginTop: 4 }}>
        哪个功能调用 AI 最多 · 按 DeepSeek 高峰价估算（空闲时段约为其一半，实际账单更低）
      </Text>

      {error ? (
        <Alert style={{ marginTop: 16 }} type="error" showIcon message="加载失败" description={error} />
      ) : null}

      {noData ? (
        <Alert
          style={{ marginTop: 16 }}
          type="info"
          showIcon
          message="所选时间范围内没有 AI 调用记录"
          description="服务端用量埋点自 2026-10-19 起生效；更早的历史调用没有记录，无法回溯统计。"
        />
      ) : null}

      {/* 总量指标。失败率单独给：LLM 网关抖动/超时最先在这里显形，
          混在总量里就只剩"调用数变多但成功没变多"这种难读的信号。 */}
      <Row gutter={[16, 16]} style={{ marginTop: 20, opacity: loading ? 0.72 : 1, transition: "opacity 0.2s" }}>
        <Col xs={12} md={8} xl={4}>
          <MetricCard title="总调用" value={t.calls.toLocaleString()} />
        </Col>
        <Col xs={12} md={8} xl={4}>
          <MetricCard title="失败" value={t.errors.toLocaleString()} />
        </Col>
        <Col xs={12} md={8} xl={4}>
          <MetricCard title="输入 tokens" value={t.promptTokens.toLocaleString()} />
        </Col>
        <Col xs={12} md={8} xl={4}>
          <MetricCard title="输出 tokens" value={t.completionTokens.toLocaleString()} />
        </Col>
        <Col xs={12} md={8} xl={4}>
          <MetricCard
            title="估算成本"
            value={yuan(t.costYuan)}
            prefix="¥"
            valueStyle={{ color: "#EC4899" }}
            drillHint="高峰价上限估算"
          />
        </Col>
        <Col xs={12} md={8} xl={4}>
          <MetricCard title="平均耗时" value={t.avgLatencyMs === null ? "—" : `${t.avgLatencyMs} ms`} />
        </Col>
      </Row>

      {/* 按功能：看板的核心问题「哪个功能调用 AI 最多」在这里回答。
          外包滚动容器限制最大高度，避免功能项增多后页面被无限拉长。 */}
      <Card title={`按功能拆解（${viewData.byFeature.length} 个功能 · 按 tokens 降序）`} style={{ marginTop: 20 }}>
        <div style={{ maxHeight: 460, overflowY: "auto" }}>
          <EChart
            option={aiCostFeatureOption(
              viewData.byFeature.map((r) => ({
                feature: r.feature,
                label: featureLabel(r.feature),
                promptTokens: r.promptTokens,
                completionTokens: r.completionTokens,
              })),
            )}
            height={Math.max(220, viewData.byFeature.length * 40)}
            loading={loading}
            empty={featureEmpty}
            emptyText="该时间范围内没有任何 AI 调用"
          />
        </div>
      </Card>

      <Card title="每日 token 消耗" style={{ marginTop: 20 }}>
        <EChart
          option={aiCostDailyOption(viewData.byDay)}
          height={280}
          loading={loading}
          empty={dailyEmpty}
          emptyText="该时间范围内没有任何 AI 调用"
        />
      </Card>

      <FeatureTable rows={viewData.byFeature} loading={loading} />
      <ModelTable rows={viewData.byModel} loading={loading} />

      <Alert
        style={{ marginTop: 20 }}
        type="info"
        showIcon
        message="成本估算口径"
        description={
          <>
            估算 = 输入（缓存未命中 + 命中）与输出 tokens 分别乘 DeepSeek 官方价目
            （<Text code>lib/ai-cost.ts</Text> 的 DEEPSEEK_PRICING，高峰时段价）。
            按**高峰价**计是保守上限：空闲时段为半价，实际账单只会更低；
            自定义路由的模型没有公开价目，按 0 元计并在模型表中标「未计价」。
          </>
        }
      />
    </div>
  )
}

/** 按功能明细表。默认按 token 总量降序（API 已排），列头可点重新排序。 */
function FeatureTable({ rows, loading }: { rows: AiCostByFeature[]; loading: boolean }) {
  const numSorter = (
    key: "calls" | "errors" | "promptTokens" | "completionTokens" | "cacheHitTokens" | "costYuan",
  ) => (a: AiCostByFeature, b: AiCostByFeature) => a[key] - b[key]

  const columns = [
    {
      title: "功能",
      dataIndex: "feature",
      key: "feature",
      sorter: (a: AiCostByFeature, b: AiCostByFeature) =>
        featureLabel(a.feature).localeCompare(featureLabel(b.feature), "zh-CN"),
      render: (v: string) => featureLabel(v),
    },
    {
      title: "调用次数",
      dataIndex: "calls",
      key: "calls",
      align: "right" as const,
      sorter: numSorter("calls"),
      render: (v: number) => v.toLocaleString(),
    },
    {
      title: "失败",
      dataIndex: "errors",
      key: "errors",
      align: "right" as const,
      sorter: numSorter("errors"),
      render: (v: number) => v.toLocaleString(),
    },
    {
      title: "输入 tokens",
      dataIndex: "promptTokens",
      key: "promptTokens",
      align: "right" as const,
      sorter: numSorter("promptTokens"),
      render: (v: number) => v.toLocaleString(),
    },
    {
      title: "输出 tokens",
      dataIndex: "completionTokens",
      key: "completionTokens",
      align: "right" as const,
      sorter: numSorter("completionTokens"),
      render: (v: number) => v.toLocaleString(),
    },
    {
      title: "缓存命中",
      dataIndex: "cacheHitTokens",
      key: "cacheHitTokens",
      align: "right" as const,
      sorter: numSorter("cacheHitTokens"),
      render: (v: number) => v.toLocaleString(),
    },
    {
      title: "估算成本",
      dataIndex: "costYuan",
      key: "costYuan",
      align: "right" as const,
      sorter: numSorter("costYuan"),
      render: (v: number) => `¥${yuan(v)}`,
    },
    {
      title: "平均耗时",
      dataIndex: "avgLatencyMs",
      key: "avgLatencyMs",
      align: "right" as const,
      sorter: (a: AiCostByFeature, b: AiCostByFeature) =>
        (a.avgLatencyMs ?? -1) - (b.avgLatencyMs ?? -1),
      render: (v: number | null) => (v === null ? "—" : `${v.toLocaleString()} ms`),
    },
  ]

  return (
    <Card title="按功能明细" style={{ marginTop: 20 }}>
      <Table<AiCostByFeature>
        size="small"
        scroll={{ x: "max-content" }}
        rowKey="feature"
        loading={loading}
        columns={columns}
        dataSource={rows}
        pagination={false}
        locale={{ emptyText: "该时间范围内没有数据" }}
      />
    </Card>
  )
}

/** 按模型明细表。自定义路由模型标「未计价」，不冒充有成本数字。 */
function ModelTable({ rows, loading }: { rows: AiCostByModel[]; loading: boolean }) {
  const numSorter = (key: "calls" | "promptTokens" | "completionTokens" | "costYuan") => (
    a: AiCostByModel,
    b: AiCostByModel,
  ) => a[key] - b[key]

  const columns = [
    {
      title: "模型",
      dataIndex: "model",
      key: "model",
      sorter: (a: AiCostByModel, b: AiCostByModel) => a.model.localeCompare(b.model),
    },
    {
      title: "调用次数",
      dataIndex: "calls",
      key: "calls",
      align: "right" as const,
      sorter: numSorter("calls"),
      render: (v: number) => v.toLocaleString(),
    },
    {
      title: "输入 tokens",
      dataIndex: "promptTokens",
      key: "promptTokens",
      align: "right" as const,
      sorter: numSorter("promptTokens"),
      render: (v: number) => v.toLocaleString(),
    },
    {
      title: "输出 tokens",
      dataIndex: "completionTokens",
      key: "completionTokens",
      align: "right" as const,
      sorter: numSorter("completionTokens"),
      render: (v: number) => v.toLocaleString(),
    },
    {
      title: "估算成本",
      dataIndex: "costYuan",
      key: "costYuan",
      align: "right" as const,
      sorter: numSorter("costYuan"),
      render: (v: number) => `¥${yuan(v)}`,
    },
    {
      title: "计价状态",
      dataIndex: "priced",
      key: "priced",
      align: "right" as const,
      sorter: (a: AiCostByModel, b: AiCostByModel) => Number(a.priced) - Number(b.priced),
      render: (priced: boolean) =>
        priced ? <Tag color="green">已计价</Tag> : <Tag color="orange">未计价（自定义路由）</Tag>,
    },
  ]

  return (
    <Card title="按模型明细" style={{ marginTop: 20 }}>
      <Table<AiCostByModel>
        size="small"
        scroll={{ x: "max-content" }}
        rowKey="model"
        loading={loading}
        columns={columns}
        dataSource={rows}
        pagination={false}
        locale={{ emptyText: "该时间范围内没有数据" }}
      />
    </Card>
  )
}
