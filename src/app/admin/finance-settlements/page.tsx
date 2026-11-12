"use client"

import { useState } from "react"
import { Alert, Button, Card, Form, Input, InputNumber, Select, Space, Table, Typography } from "antd"

interface RecordRow {
  id: string; withdrawalId: string; recipientType: "individual" | "business"; period: string
  grossFen: number; taxFen: number; netFen: number; evidenceRef: string; filingRef: string | null
  status: "draft" | "reviewed" | "filed"; revision: number
}

export default function FinanceSettlementsPage() {
  const [period, setPeriod] = useState(new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit" }).format(new Date()))
  const [rows, setRows] = useState<RecordRow[]>([])
  const [message, setMessage] = useState("")
  const [busy, setBusy] = useState(false)
  const [form] = Form.useForm()
  async function load() {
    setBusy(true); setMessage("")
    try {
      const response = await fetch(`/api/admin/finance/settlements?period=${encodeURIComponent(period)}`, { cache: "no-store" })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error || "查询失败")
      setRows(body.data)
    } catch (error) { setMessage(error instanceof Error ? error.message : "查询失败") }
    finally { setBusy(false) }
  }
  async function save(values: Record<string, unknown>) {
    setBusy(true); setMessage("")
    try {
      const response = await fetch("/api/admin/finance/settlements", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(values) })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error || "保存失败")
      form.setFieldsValue(body.data)
      setRows((current) => body.data.period === period
        ? [body.data, ...current.filter((row) => row.id !== body.data.id)]
        : current.filter((row) => row.id !== body.data.id))
      setMessage("档案已保存；未触发扣税、转账或税务申报。")
    } catch (error) { setMessage(error instanceof Error ? error.message : "保存失败") }
    finally { setBusy(false) }
  }
  return <Space direction="vertical" size="large" style={{ width: "100%" }}>
    <Typography.Title level={3}>佣金结算档案</Typography.Title>
    <Alert type="warning" showIcon message="会计核定后录入，金额单位为分" description="本页只记录核定结果，不计算税率、不自动扣税或申报。复核前须实际到账且实付金额一致。原始身份资料在合规资料库保管，仅填写资料编号；请勿输入完整身份证号、证件照片或外部链接。已申报记录禁止覆盖。" />
    {message && <Alert message={message} type="info" />}
    <Card title="按月查询">
      <Space><Input aria-label="查询月份" value={period} onChange={(e) => setPeriod(e.target.value)} placeholder="YYYY-MM" /><Button loading={busy} onClick={load}>查询</Button><Button onClick={() => { form.resetFields(); form.setFieldsValue({ period, revision: 0, status: "draft", recipientType: "individual", taxFen: 0 }) }}>新建档案</Button></Space>
      <Table<RecordRow> rowKey="id" dataSource={rows} pagination={{ pageSize: 20 }} scroll={{ x: 900 }} columns={[
        { title: "提现单", dataIndex: "withdrawalId" }, { title: "期间", dataIndex: "period" },
        { title: "税前（分）", dataIndex: "grossFen" }, { title: "税额（分）", dataIndex: "taxFen" },
        { title: "实付（分）", dataIndex: "netFen" }, { title: "状态", dataIndex: "status" },
        { title: "操作", fixed: "right", width: 110, render: (_, row) => <Button onClick={() => form.setFieldsValue(row)}>载入档案</Button> },
      ]} />
    </Card>
    <Card title="录入 / 复核">
      <Form form={form} layout="vertical" onFinish={save} initialValues={{ period, revision: 0, status: "draft", recipientType: "individual", taxFen: 0 }}>
        <Form.Item name="revision" hidden><InputNumber /></Form.Item>
        <Form.Item label="提现单号" name="withdrawalId" rules={[{ required: true }]}><Input maxLength={36} /></Form.Item>
        <Form.Item label="申报归属期" name="period" rules={[{ required: true, pattern: /^\d{4}-(0[1-9]|1[0-2])$/ }]}><Input placeholder="YYYY-MM" /></Form.Item>
        <Form.Item label="主体类型" name="recipientType"><Select options={[{ value: "individual", label: "个人" }, { value: "business", label: "企业 / 个体户" }]} /></Form.Item>
        <Form.Item label="税前应付（分）" name="grossFen" rules={[{ required: true }]}><InputNumber min={1} max={2147483647} precision={0} /></Form.Item>
        <Form.Item label="会计核定税额（分）" name="taxFen" rules={[{ required: true }]}><InputNumber min={0} max={2147483647} precision={0} /></Form.Item>
        <Form.Item label="实际支付（分）" name="netFen" rules={[{ required: true }]}><InputNumber min={0} max={2147483647} precision={0} /></Form.Item>
        <Form.Item label="身份 / 协议 / 发票等合规资料包编号" name="evidenceRef" rules={[{ required: true }]}><Input maxLength={191} /></Form.Item>
        <Form.Item label="税务申报回执编号（已申报必填）" name="filingRef"><Input maxLength={191} /></Form.Item>
        <Form.Item label="档案状态" name="status"><Select options={[{ value: "draft", label: "待核定" }, { value: "reviewed", label: "会计已复核" }, { value: "filed", label: "已实际申报并留回执" }]} /></Form.Item>
        <Button type="primary" htmlType="submit" loading={busy}>保存档案（不打款）</Button>
      </Form>
    </Card>
  </Space>
}
