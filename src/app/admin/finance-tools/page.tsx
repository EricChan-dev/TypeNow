"use client"

import { Alert, Button, Card, Input, Space, Table, Tag, Typography, Upload, message } from "antd"
import { DownloadOutlined, ReloadOutlined, WarningOutlined } from "@ant-design/icons"
import { useState } from "react"
import Link from "next/link"

const { Title, Text } = Typography

type AlertRow = { id: string; amount: number; status: string; createdAt: string; settlementId: string | null; reason: string }

export default function FinanceToolsPage() {
  const now = new Date()
  const [period, setPeriod] = useState(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`)
  const [file, setFile] = useState<File | null>(null)
  const [loading, setLoading] = useState(false)
  const [result, setResult] = useState<{ counts: Record<string, number>; data: unknown[]; note: string } | null>(null)
  const [alerts, setAlerts] = useState<AlertRow[]>([])
  const [alertsLoading, setAlertsLoading] = useState(false)

  const download = (kind: string) => {
    window.location.href = `/api/admin/finance-tools/export?period=${period}&kind=${kind}`
  }

  async function reconcile() {
    if (!file) return message.warning("请先选择微信商户平台解密后的 CSV 账单")
    setLoading(true)
    try {
      const form = new FormData()
      form.set("period", period)
      form.set("file", file)
      const response = await fetch("/api/admin/finance-tools/reconcile", { method: "POST", body: form })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error ?? `HTTP ${response.status}`)
      setResult(body)
      message.success("对账完成（只读，未修改订单状态）")
    } catch (error) { message.error(error instanceof Error ? error.message : "对账失败") }
    finally { setLoading(false) }
  }

  async function scanAlerts() {
    setAlertsLoading(true)
    try {
      const response = await fetch("/api/admin/finance/alerts")
      const body = await response.json()
      if (!response.ok) throw new Error(body.error ?? `HTTP ${response.status}`)
      setAlerts(body.data ?? [])
    } catch (error) { message.error(error instanceof Error ? error.message : "异常扫描失败") }
    finally { setAlertsLoading(false) }
  }

  return (
    <div>
      <Title level={3}>财务工具</Title>
      <Text type="secondary">按中国时区自然月导出收入、佣金和提现数据；官方账单对账只读，不会改支付状态。</Text>
      <Card title="财务 CSV 导出" style={{ marginTop: 16 }}>
        <Space wrap>
          <Input value={period} onChange={(event) => setPeriod(event.target.value)} placeholder="YYYY-MM" style={{ width: 110 }} />
          <Button icon={<DownloadOutlined />} onClick={() => download("orders")}>订单收入 CSV</Button>
          <Button icon={<DownloadOutlined />} onClick={() => download("refunds")}>退款 CSV</Button>
          <Button icon={<DownloadOutlined />} onClick={() => download("commissions")}>佣金 CSV</Button>
          <Button icon={<DownloadOutlined />} onClick={() => download("withdrawals")}>提现申请 CSV</Button>
          <Button icon={<DownloadOutlined />} onClick={() => download("transfers")}>微信子转账 CSV</Button>
          <Button icon={<DownloadOutlined />} onClick={() => download("settlements")}>结算档案 CSV</Button>
          <Button icon={<DownloadOutlined />} onClick={() => download("audit")}>导出审计 CSV</Button>
        </Space>
        <div style={{ marginTop: 12 }}><Text type="secondary">不会估算微信手续费；提现是资金支出记录，不会并入收入。</Text></div>
      </Card>
      <Card title="微信官方账单对账" style={{ marginTop: 16 }}>
        <Space wrap>
          <Input value={period} readOnly style={{ width: 110 }} />
          <Upload accept=".csv,text/csv" maxCount={1} beforeUpload={(next) => { setFile(next); return false }} onRemove={() => { setFile(null); return true }}>
            <Button>选择解密后的 CSV</Button>
          </Upload>
          <Button type="primary" loading={loading} onClick={reconcile}>开始只读对账</Button>
        </Space>
        <div style={{ marginTop: 12 }}><Text type="secondary">匹配官方微信交易号、商户订单号、金额和状态；不会调用支付接口，也不会直接修改支付订单状态。</Text></div>
        {result && <Alert style={{ marginTop: 16 }} type="info" message={`本地 ${result.data.length} 条结果`} description={<><Space wrap>{Object.entries(result.counts).map(([key, value]) => <Tag key={key}>{key}: {value}</Tag>)}</Space><div>{result.note}</div></>} />}
      </Card>
      <Card title="出款异常扫描" style={{ marginTop: 16 }} extra={<Button icon={<ReloadOutlined />} loading={alertsLoading} onClick={scanAlerts}>扫描异常</Button>}>
        <Table<AlertRow> rowKey="id" size="small" scroll={{ x: "max-content" }} dataSource={alerts} pagination={{ pageSize: 10 }} locale={{ emptyText: "尚未扫描或暂无异常" }} columns={[
          { title: "提现单", dataIndex: "id", ellipsis: true },
          { title: "金额", dataIndex: "amount", render: (value: number) => `¥${(value / 100).toFixed(2)}` },
          { title: "状态", dataIndex: "status" },
          { title: "原因", dataIndex: "reason" },
          { title: "处理", render: (_, row) => <Space><Link href="/admin/withdrawals">提现处理</Link>{row.settlementId && <Link href="/admin/finance-settlements">结算档案</Link>}</Space> },
        ]} />
      </Card>
      <Alert style={{ marginTop: 16 }} type="warning" showIcon icon={<WarningOutlined />} message="手工对账注意事项" description="微信商户平台下载的账单需要先在本地解密为 CSV；本工具只生成差异结果，严禁用对账结果直接改支付状态。" />
    </div>
  )
}
