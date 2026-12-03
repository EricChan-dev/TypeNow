"use client"

import { useCallback, useEffect, useState } from "react"
import { Alert, App, Button, Card, Form, Input, InputNumber, Select, Space, Table, Tag, Typography } from "antd"
import { todayShanghai } from "@/lib/admin-range"
import { useAdminMobile } from "@/lib/hooks/useAdminMobile"

interface RecordRow {
  id: string
  withdrawalId: string
  recipientType: "individual" | "business" | "company"
  period: string
  grossFen: number
  taxFen: number
  netFen: number
  evidenceRef: string
  filingRef: string | null
  status: "draft" | "reviewed" | "filed"
  revision: number
}

const STATUS_META: Record<string, { label: string; color: string }> = {
  draft: { label: "草稿", color: "default" },
  reviewed: { label: "已复核", color: "blue" },
  filed: { label: "已申报归档", color: "green" },
}

const RECIPIENT_LABELS: Record<string, string> = {
  individual: "个人",
  business: "企业/个体户",
  company: "企业/个体户",
}

function fenToYuanText(fen: number | null | undefined): string {
  const n = typeof fen === "number" && Number.isFinite(fen) ? fen : 0
  return `折合 ¥${(n / 100).toFixed(2)} 元`
}

export default function FinanceSettlementsPage() {
  const { message } = App.useApp()
  const isMobile = useAdminMobile()
  const [period, setPeriod] = useState(() => todayShanghai().slice(0, 7))
  const [rows, setRows] = useState<RecordRow[]>([])
  const [notice, setNotice] = useState<{ type: "success" | "error"; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [editingRecord, setEditingRecord] = useState<RecordRow | null>(null)
  const [form] = Form.useForm()

  const grossFen = Form.useWatch("grossFen", form) as number | undefined
  const taxFen = Form.useWatch("taxFen", form) as number | undefined
  const netFen = Form.useWatch("netFen", form) as number | undefined

  const isLockedFiled = editingRecord?.status === "filed"

  const load = useCallback(async (targetPeriod: string) => {
    setBusy(true)
    setNotice(null)
    try {
      const response = await fetch(
        `/api/admin/finance/settlements?period=${encodeURIComponent(targetPeriod)}`,
        { cache: "no-store" },
      )
      const body = await response.json()
      if (!response.ok) throw new Error(body.error || "查询失败")
      setRows(body.data ?? [])
    } catch (error) {
      setNotice({ type: "error", text: error instanceof Error ? error.message : "查询失败" })
    } finally {
      setBusy(false)
    }
  }, [])

  // 页面挂载时自动按上海当前月份加载一次列表
  useEffect(() => {
    const initialPeriod = todayShanghai().slice(0, 7)
    void load(initialPeriod)
  }, [load])

  const handlePeriodChange = (nextPeriod: string) => {
    setPeriod(nextPeriod)
    // 若当前未在编辑已有档案，同步更新下方录入表单的申报归属期
    if (!editingRecord) {
      form.setFieldValue("period", nextPeriod)
    }
  }

  const handleStartNew = () => {
    setEditingRecord(null)
    setNotice(null)
    form.resetFields()
    form.setFieldsValue({
      period,
      revision: 0,
      status: "draft",
      recipientType: "individual",
      taxFen: 0,
    })
  }

  const handleLoadRecord = (row: RecordRow) => {
    setEditingRecord(row)
    setNotice(null)
    form.setFieldsValue({
      ...row,
      recipientType: row.recipientType === "company" ? "business" : row.recipientType,
    })
  }

  const handleAutoCalcNet = () => {
    const gross = typeof grossFen === "number" && Number.isFinite(grossFen) ? grossFen : 0
    const tax = typeof taxFen === "number" && Number.isFinite(taxFen) ? taxFen : 0
    const computed = Math.max(0, Math.trunc(gross - tax))
    form.setFieldValue("netFen", computed)
  }

  async function save(values: Record<string, unknown>) {
    setBusy(true)
    setNotice(null)
    try {
      const response = await fetch("/api/admin/finance/settlements", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(values),
      })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error || "保存失败")
      const saved = body.data as RecordRow
      setEditingRecord(saved)
      form.setFieldsValue(saved)
      setRows((current) =>
        saved.period === period
          ? [saved, ...current.filter((row) => row.id !== saved.id)]
          : current.filter((row) => row.id !== saved.id),
      )
      const okMsg = "档案已保存；未触发扣税、转账或税务申报。"
      setNotice({ type: "success", text: okMsg })
      message.success("结算档案保存成功")
    } catch (error) {
      const errMsg = error instanceof Error ? error.message : "保存失败"
      setNotice({ type: "error", text: errMsg })
    } finally {
      setBusy(false)
    }
  }

  const columns = [
    {
      title: "提现单号",
      dataIndex: "withdrawalId",
      key: "withdrawalId",
      width: 220,
      render: (v: string) => <Typography.Text copyable>{v}</Typography.Text>,
    },
    {
      title: "主体类型",
      dataIndex: "recipientType",
      key: "recipientType",
      width: 120,
      render: (t: string) => RECIPIENT_LABELS[t] ?? t,
    },
    { title: "期间", dataIndex: "period", key: "period", width: 100 },
    {
      title: "税前",
      dataIndex: "grossFen",
      key: "grossFen",
      width: 130,
      render: (v: number) => `¥${(v / 100).toFixed(2)}（${v}分）`,
    },
    {
      title: "税额",
      dataIndex: "taxFen",
      key: "taxFen",
      width: 130,
      render: (v: number) => `¥${(v / 100).toFixed(2)}（${v}分）`,
    },
    {
      title: "实付",
      dataIndex: "netFen",
      key: "netFen",
      width: 130,
      render: (v: number) => `¥${(v / 100).toFixed(2)}（${v}分）`,
    },
    {
      title: "状态",
      dataIndex: "status",
      key: "status",
      width: 120,
      render: (s: string) => {
        const meta = STATUS_META[s]
        return <Tag color={meta?.color ?? "default"}>{meta?.label ?? s}</Tag>
      },
    },
    {
      title: "操作",
      fixed: isMobile ? undefined : ("right" as const),
      width: 110,
      render: (_: unknown, row: RecordRow) => (
        <Button size="small" onClick={() => handleLoadRecord(row)}>
          载入档案
        </Button>
      ),
    },
  ]

  return (
    <Space direction="vertical" size="large" style={{ width: "100%" }}>
      <Typography.Title level={3} style={{ margin: 0 }}>
        佣金结算档案
      </Typography.Title>
      <Alert
        type="warning"
        showIcon
        message="会计核定后录入，金额单位为分"
        description="本页只记录核定结果，不计算税率、不自动扣税或申报。复核前须实际到账且实付金额一致。原始身份资料在合规资料库保管，仅填写资料编号；请勿输入完整身份证号、证件照片或外部链接。已申报记录禁止覆盖。"
      />

      {notice ? (
        <Alert
          type={notice.type}
          showIcon
          closable
          onClose={() => setNotice(null)}
          message={notice.text}
        />
      ) : null}

      <Card title="按月查询">
        <Space wrap style={{ marginBottom: 12 }}>
          <Input
            aria-label="查询月份"
            value={period}
            onChange={(e) => handlePeriodChange(e.target.value)}
            placeholder="YYYY-MM"
            style={{ width: 130 }}
          />
          <Button type="primary" loading={busy} onClick={() => load(period)}>
            查询
          </Button>
          <Button onClick={handleStartNew}>新建档案</Button>
        </Space>
        <Table
          rowKey="id"
          size="small"
          loading={busy}
          dataSource={rows}
          columns={columns}
          pagination={{ pageSize: 20 }}
          locale={{ emptyText: "该月份暂无结算档案" }}
          scroll={{ x: "max-content" }}
        />
      </Card>

      <Card
        title={
          editingRecord
            ? `编辑 / 复核档案（提现单 ${editingRecord.withdrawalId} · 版本 v${editingRecord.revision}）`
            : "录入新结算档案"
        }
      >
        {isLockedFiled ? (
          <Alert
            style={{ marginBottom: 16 }}
            type="info"
            showIcon
            message="该档案已申报归档（只读锁定）"
            description="已申报归档的记录禁止覆盖修改。如需更正申报，请由会计在线下税务系统处理并另行留档，或点击上方「新建档案」录入其他提现单。"
          />
        ) : null}

        <Form
          form={form}
          layout="vertical"
          disabled={isLockedFiled}
          onFinish={save}
          initialValues={{
            period,
            revision: 0,
            status: "draft",
            recipientType: "individual",
            taxFen: 0,
          }}
        >
          <Form.Item name="revision" hidden>
            <InputNumber />
          </Form.Item>
          <Form.Item
            label="提现单号"
            name="withdrawalId"
            rules={[{ required: true, message: "请输入提现单号" }]}
          >
            <Input maxLength={36} placeholder="请输入关联的提现申请 ID" />
          </Form.Item>
          <Form.Item
            label="申报归属期"
            name="period"
            rules={[
              { required: true, message: "请输入申报归属期（YYYY-MM）" },
              { pattern: /^\d{4}-(0[1-9]|1[0-2])$/, message: "归属期格式必须为 YYYY-MM" },
            ]}
          >
            <Input placeholder="YYYY-MM" style={{ maxWidth: 200 }} />
          </Form.Item>
          <Form.Item
            label="主体类型"
            name="recipientType"
            rules={[{ required: true, message: "请选择收款主体类型" }]}
          >
            <Select
              style={{ maxWidth: 240 }}
              options={[
                { value: "individual", label: "个人" },
                { value: "business", label: "企业/个体户" },
              ]}
            />
          </Form.Item>
          <Form.Item
            label="税前应付（分）"
            name="grossFen"
            extra={fenToYuanText(grossFen)}
            rules={[{ required: true, message: "请输入税前应付金额（整数分）" }]}
          >
            <InputNumber min={1} max={2147483647} precision={0} style={{ width: 240 }} />
          </Form.Item>
          <Form.Item
            label="会计核定税额（分）"
            name="taxFen"
            extra={fenToYuanText(taxFen)}
            rules={[{ required: true, message: "请输入会计核定税额（整数分，无税填 0）" }]}
          >
            <InputNumber min={0} max={2147483647} precision={0} style={{ width: 240 }} />
          </Form.Item>
          <Form.Item
            label="实际支付（分）"
            extra={fenToYuanText(netFen)}
            required
          >
            <Space wrap align="center">
              <Form.Item
                name="netFen"
                noStyle
                rules={[{ required: true, message: "请输入实际支付金额（整数分）" }]}
              >
                <InputNumber min={0} max={2147483647} precision={0} style={{ width: 240 }} />
              </Form.Item>
              <Button size="small" disabled={isLockedFiled} onClick={handleAutoCalcNet}>
                按 税前 - 税额 自动算实发
              </Button>
            </Space>
          </Form.Item>
          <Form.Item
            label="身份 / 协议 / 发票等合规资料包编号"
            name="evidenceRef"
            rules={[{ required: true, message: "请输入合规资料包编号（请勿填身份证号或外链）" }]}
          >
            <Input maxLength={191} placeholder="例如：DOC-202611-001" />
          </Form.Item>
          <Form.Item label="税务申报回执编号（已申报归档必填）" name="filingRef">
            <Input maxLength={191} placeholder="例如：TAX-202611-001" />
          </Form.Item>
          <Form.Item
            label="档案状态"
            name="status"
            rules={[{ required: true, message: "请选择档案状态" }]}
          >
            <Select
              style={{ maxWidth: 280 }}
              options={[
                { value: "draft", label: "草稿" },
                { value: "reviewed", label: "已复核" },
                { value: "filed", label: "已申报归档" },
              ]}
            />
          </Form.Item>
          <Button type="primary" htmlType="submit" loading={busy} disabled={isLockedFiled}>
            保存档案（不打款）
          </Button>
        </Form>
      </Card>
    </Space>
  )
}
