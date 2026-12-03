"use client"

import { Alert, App, Button, Card, Input, Segmented, Space, Table, Tag, Typography, Upload } from "antd"
import { DownloadOutlined, ReloadOutlined, WarningOutlined } from "@ant-design/icons"
import { useState } from "react"
import Link from "next/link"
import { todayShanghai } from "@/lib/admin-range"
import { formatAdminTime } from "@/lib/admin-time"
import { listUrl } from "@/lib/admin-links"
import { useAdminMobile } from "@/lib/hooks/useAdminMobile"
import { providerColor, providerLabel } from "@/lib/payout-channel"
import type { ReconcileItem, ReconcileResult } from "@/lib/finance-tools"

const { Title, Text } = Typography

interface AlertRow {
  id: string
  amount: number
  status: string
  payoutProvider?: string | null
  partnerTradeNo?: string | null
  outBillNo?: string | null
  createdAt: string
  settlementId: string | null
  reason: string
}

interface ReconcileResponse {
  period: string
  officialCount: number
  localCount: number
  counts: Record<string, number>
  data: ReconcileItem[]
  note: string
}

const RECONCILE_RESULT_META: Record<ReconcileResult, { label: string; color: string }> = {
  matched: { label: "一致", color: "green" },
  amount_mismatch: { label: "金额不符", color: "red" },
  status_mismatch: { label: "状态不符", color: "orange" },
  transaction_mismatch: { label: "交易单号不符", color: "orange" },
  local_missing: { label: "本地缺失", color: "red" },
  official_missing: { label: "官方账单缺失", color: "red" },
  unsupported_refund_row: { label: "退款单需核对退款表", color: "blue" },
}

const LOCAL_ORDER_STATUS_LABELS: Record<string, string> = {
  paid: "已支付",
  pending: "待支付",
  cancelled: "已取消",
  expired: "已过期",
}

const WITHDRAWAL_STATUS_META: Record<string, { label: string; color: string }> = {
  pending: { label: "待发起", color: "default" },
  processing: { label: "待核对", color: "gold" },
  completed: { label: "已出款", color: "green" },
  failed: { label: "已失败", color: "red" },
}

export default function FinanceToolsPage() {
  const { message } = App.useApp()
  const isMobile = useAdminMobile()
  const [period, setPeriod] = useState(() => todayShanghai().slice(0, 7))
  const [exportingKind, setExportingKind] = useState<string | null>(null)
  const [file, setFile] = useState<File | null>(null)
  const [loading, setLoading] = useState(false)
  const [result, setResult] = useState<ReconcileResponse | null>(null)
  const [viewFilter, setViewFilter] = useState<"diff" | "all">("diff")
  const [alerts, setAlerts] = useState<AlertRow[]>([])
  const [alertsTruncated, setAlertsTruncated] = useState(false)
  const [alertsLoading, setAlertsLoading] = useState(false)

  async function download(kind: string) {
    setExportingKind(kind)
    try {
      const response = await fetch(
        `/api/admin/finance-tools/export?period=${encodeURIComponent(period)}&kind=${encodeURIComponent(kind)}`,
      )
      if (!response.ok) {
        const body = await response.json().catch(() => ({}))
        throw new Error(body.error ?? `导出失败 (HTTP ${response.status})`)
      }
      const blob = await response.blob()
      const objectUrl = URL.createObjectURL(blob)
      const anchor = document.createElement("a")
      anchor.href = objectUrl
      anchor.download = `finance-${kind}-${period}.csv`
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      URL.revokeObjectURL(objectUrl)
      message.success("CSV 导出成功")
    } catch (error) {
      message.error(error instanceof Error ? error.message : "CSV 导出失败")
    } finally {
      setExportingKind(null)
    }
  }

  async function reconcile() {
    if (!file) {
      message.warning("请先选择微信商户平台解密后的 CSV 账单")
      return
    }
    setLoading(true)
    try {
      const form = new FormData()
      form.set("period", period)
      form.set("file", file)
      const response = await fetch("/api/admin/finance-tools/reconcile", { method: "POST", body: form })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error ?? `HTTP ${response.status}`)
      const typed = body as ReconcileResponse
      setResult(typed)
      const hasDiff = typed.data.some((item) => item.result !== "matched")
      setViewFilter(hasDiff ? "diff" : "all")
      message.success("对账完成（只读，未修改订单状态）")
    } catch (error) {
      message.error(error instanceof Error ? error.message : "对账失败")
    } finally {
      setLoading(false)
    }
  }

  async function scanAlerts() {
    setAlertsLoading(true)
    try {
      const response = await fetch("/api/admin/finance/alerts")
      const body = await response.json()
      if (!response.ok) throw new Error(body.error ?? `HTTP ${response.status}`)
      setAlerts(body.data ?? [])
      setAlertsTruncated(Boolean(body.truncated))
    } catch (error) {
      message.error(error instanceof Error ? error.message : "异常扫描失败")
    } finally {
      setAlertsLoading(false)
    }
  }

  const diffItems = result ? result.data.filter((item) => item.result !== "matched") : []
  const shownReconcileRows = result ? (viewFilter === "diff" ? diffItems : result.data) : []
  const reconcileRowKey = (r: ReconcileItem, idx?: number) =>
    `${r.outTradeNo}-${r.transactionId ?? "none"}-${r.result}-${idx ?? 0}`

  const reconcileColumns = [
    {
      title: "商户单号",
      dataIndex: "outTradeNo",
      key: "outTradeNo",
      width: 240,
      render: (outTradeNo: string) =>
        outTradeNo ? (
          <Space size={6}>
            <Text copyable>{outTradeNo}</Text>
            <Link
              href={listUrl("/admin/payments", [{ field: "q", value: outTradeNo }])}
              style={{ color: "#4F46E5", fontSize: 12 }}
            >
              查订单
            </Link>
          </Space>
        ) : (
          "—"
        ),
    },
    {
      title: "微信交易单号",
      dataIndex: "transactionId",
      key: "transactionId",
      width: 220,
      render: (txId: string | null) => (txId ? <Text copyable>{txId}</Text> : "—"),
    },
    {
      title: "本地金额 / 状态",
      key: "local",
      width: 170,
      render: (_: unknown, r: ReconcileItem) => {
        if (r.localAmountFen == null && !r.localStatus) return <Text type="secondary">—</Text>
        const amountStr = r.localAmountFen != null ? `¥${(r.localAmountFen / 100).toFixed(2)}` : "—"
        const statusStr = r.localStatus ? (LOCAL_ORDER_STATUS_LABELS[r.localStatus] ?? r.localStatus) : "—"
        return `${amountStr} · ${statusStr}`
      },
    },
    {
      title: "官方账单金额 / 状态",
      key: "official",
      width: 190,
      render: (_: unknown, r: ReconcileItem) => {
        if (r.officialAmountFen == null && !r.officialStatus) return <Text type="secondary">—</Text>
        const amountStr = r.officialAmountFen != null ? `¥${(r.officialAmountFen / 100).toFixed(2)}` : "—"
        const statusStr = r.officialStatus ?? "—"
        return `${amountStr} · ${statusStr}`
      },
    },
    {
      title: "核对结论",
      dataIndex: "result",
      key: "result",
      width: 170,
      render: (res: ReconcileResult) => {
        const meta = RECONCILE_RESULT_META[res]
        return <Tag color={meta?.color ?? "default"}>{meta?.label ?? res}</Tag>
      },
    },
  ]

  const alertColumns = [
    {
      title: "单号",
      key: "billNo",
      width: 220,
      render: (_: unknown, r: AlertRow) => {
        const no = r.outBillNo || r.partnerTradeNo || r.id
        return <Text copyable>{no}</Text>
      },
    },
    {
      title: "渠道",
      dataIndex: "payoutProvider",
      key: "payoutProvider",
      width: 90,
      render: (v: string | null | undefined) => (
        <Tag color={providerColor(v ?? "wechat")}>{providerLabel(v ?? "wechat")}</Tag>
      ),
    },
    {
      title: "金额",
      dataIndex: "amount",
      key: "amount",
      width: 110,
      render: (value: number) => `¥${((value ?? 0) / 100).toFixed(2)}`,
    },
    {
      title: "状态",
      dataIndex: "status",
      key: "status",
      width: 100,
      render: (s: string) => {
        const meta = WITHDRAWAL_STATUS_META[s]
        return <Tag color={meta?.color ?? "default"}>{meta?.label ?? s}</Tag>
      },
    },
    {
      title: "原因",
      dataIndex: "reason",
      key: "reason",
    },
    {
      title: "创建时间",
      dataIndex: "createdAt",
      key: "createdAt",
      width: 175,
      render: (v: string) => formatAdminTime(v),
    },
    {
      title: "操作",
      fixed: isMobile ? undefined : ("right" as const),
      width: 150,
      render: (_: unknown, row: AlertRow) => {
        const targetQuery = row.outBillNo || row.partnerTradeNo || row.id
        const withdrawHref = listUrl("/admin/withdrawals", [{ field: "q", value: targetQuery }])
        return (
          <Space size={8}>
            <Link href={withdrawHref} style={{ color: "#4F46E5" }}>
              去处理
            </Link>
            {(row.settlementId || row.status === "completed") && (
              <Link href="/admin/finance-settlements" style={{ color: "#4F46E5" }}>
                结算档案
              </Link>
            )}
          </Space>
        )
      },
    },
  ]

  return (
    <div>
      <Title level={3}>财务工具</Title>
      <Text type="secondary">按中国时区自然月导出收入、佣金和提现数据；官方账单对账只读，不会改支付状态。</Text>

      <Card title="财务 CSV 导出" style={{ marginTop: 16 }}>
        <Space wrap>
          <Input
            value={period}
            onChange={(event) => setPeriod(event.target.value)}
            placeholder="YYYY-MM"
            style={{ width: 120 }}
          />
          <Button icon={<DownloadOutlined />} loading={exportingKind === "orders"} onClick={() => download("orders")}>
            订单收入 CSV
          </Button>
          <Button icon={<DownloadOutlined />} loading={exportingKind === "refunds"} onClick={() => download("refunds")}>
            退款 CSV
          </Button>
          <Button
            icon={<DownloadOutlined />}
            loading={exportingKind === "commissions"}
            onClick={() => download("commissions")}
          >
            佣金 CSV
          </Button>
          <Button
            icon={<DownloadOutlined />}
            loading={exportingKind === "withdrawals"}
            onClick={() => download("withdrawals")}
          >
            提现申请 CSV
          </Button>
          <Button
            icon={<DownloadOutlined />}
            loading={exportingKind === "transfers"}
            onClick={() => download("transfers")}
          >
            微信子转账 CSV
          </Button>
          <Button
            icon={<DownloadOutlined />}
            loading={exportingKind === "settlements"}
            onClick={() => download("settlements")}
          >
            结算档案 CSV
          </Button>
          <Button icon={<DownloadOutlined />} loading={exportingKind === "audit"} onClick={() => download("audit")}>
            导出审计 CSV
          </Button>
        </Space>
        <div style={{ marginTop: 12 }}>
          <Text type="secondary">所有时间列均已折算为北京时间（Asia/Shanghai）；不会估算手续费；提现属于支出记录，不并入收入。</Text>
        </div>
      </Card>

      <Card title="微信官方账单对账" style={{ marginTop: 16 }}>
        <Space wrap>
          <Input
            value={period}
            onChange={(event) => setPeriod(event.target.value)}
            placeholder="YYYY-MM"
            style={{ width: 120 }}
          />
          <Upload
            accept=".csv,text/csv"
            maxCount={1}
            beforeUpload={(next) => {
              setFile(next)
              return false
            }}
            onRemove={() => {
              setFile(null)
              return true
            }}
          >
            <Button>选择解密后的 CSV</Button>
          </Upload>
          <Button type="primary" loading={loading} onClick={reconcile}>
            开始只读对账
          </Button>
        </Space>
        <div style={{ marginTop: 12 }}>
          <Text type="secondary">匹配官方微信交易号、商户订单号、金额和状态；不会调用支付接口，也不会直接修改支付订单状态。</Text>
        </div>

        {result ? (
          <div style={{ marginTop: 16 }}>
            <Alert
              type={diffItems.length > 0 ? "warning" : "success"}
              showIcon
              message={`对账完成（${result.period}）：本地订单 ${result.localCount} 笔 · 官方账单 ${result.officialCount} 笔 · 共 ${result.data.length} 条核对记录`}
              description={
                <div>
                  <Space wrap style={{ marginTop: 4 }}>
                    {Object.entries(result.counts).map(([key, value]) => {
                      const meta = RECONCILE_RESULT_META[key as ReconcileResult]
                      return (
                        <Tag key={key} color={meta?.color ?? "default"}>
                          {meta?.label ?? key}: {value}
                        </Tag>
                      )
                    })}
                  </Space>
                  <div style={{ marginTop: 6 }}>{result.note}</div>
                </div>
              }
            />

            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 12, marginBottom: 8 }}>
              <Segmented
                value={viewFilter}
                onChange={(val) => setViewFilter(val as "diff" | "all")}
                options={[
                  { label: `仅看差异 (${diffItems.length})`, value: "diff" },
                  { label: `显示全部 (${result.data.length})`, value: "all" },
                ]}
              />
              <Text type="secondary" style={{ fontSize: 12 }}>
                当前显示 {shownReconcileRows.length} 条
              </Text>
            </div>

            <Table
              rowKey={reconcileRowKey}
              size="small"
              scroll={{ x: "max-content" }}
              columns={reconcileColumns}
              dataSource={shownReconcileRows}
              pagination={{ pageSize: 20, showSizeChanger: true }}
              locale={{ emptyText: viewFilter === "diff" ? "全部账目核对一致，无差异记录" : "暂无对账明细" }}
            />
          </div>
        ) : null}
      </Card>

      <Card
        title="出款异常扫描"
        style={{ marginTop: 16 }}
        extra={
          <Button icon={<ReloadOutlined />} loading={alertsLoading} onClick={scanAlerts}>
            扫描异常
          </Button>
        }
      >
        {alertsTruncated ? (
          <Alert
            type="warning"
            showIcon
            style={{ marginBottom: 12 }}
            message="异常记录超过 200 条，当前仅展示最早的 200 条，请优先处理后再重新扫描"
          />
        ) : null}
        <Table
          rowKey="id"
          size="small"
          scroll={{ x: "max-content" }}
          dataSource={alerts}
          columns={alertColumns}
          pagination={{ pageSize: 10 }}
          locale={{ emptyText: "尚未扫描或暂无异常" }}
        />
      </Card>

      <Alert
        style={{ marginTop: 16 }}
        type="warning"
        showIcon
        icon={<WarningOutlined />}
        message="手工对账注意事项"
        description="微信商户平台下载的账单需要先在本地解密为 CSV；本工具只生成差异结果，严禁用对账结果直接改支付状态。"
      />
    </div>
  )
}
