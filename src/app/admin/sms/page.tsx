"use client"

import { useMemo, useState } from "react"
import {
  Alert,
  Button,
  Card,
  Empty,
  Input,
  Space,
  Table,
  Tag,
  Tooltip,
  Typography,
} from "antd"
import { ReloadOutlined, SearchOutlined, UnorderedListOutlined } from "@ant-design/icons"
import { useAdminFetch } from "@/lib/admin-fetch"
import { formatAdminTime } from "@/lib/admin-time"
import { countAwaitingReceipt, todayShanghai } from "@/lib/sms-delivery"

const { Title, Text, Paragraph } = Typography

interface RecordRow {
  id: string
  phoneMasked: string | null
  bizId: string | null
  used: number
  createdAt: string
}

interface DeliveryItem {
  phoneNum: string
  sendDate: string | null
  sendStatus: number
  receiveDate: string | null
  errCode: string | null
  templateCode: string | null
  content: string | null
}

interface RecentBody {
  mode: "recent"
  records: RecordRow[]
}

interface DetailBody {
  mode: "detail"
  date: string
  phoneMasked: string | null
  records: RecordRow[]
  delivery:
    | { ok: true; total: number; items: DeliveryItem[] }
    | { ok: false; error: string }
}

type Body = RecentBody | DetailBody

/** 阿里云 sendStatus 的三个取值，含义与颜色一一对应 */
const STATUS: Record<number, { label: string; color: string }> = {
  1: { label: "等待回执", color: "orange" },
  2: { label: "发送失败", color: "red" },
  3: { label: "发送成功", color: "green" },
}

function statusTag(s: number) {
  const meta = STATUS[s] ?? { label: `未知(${s})`, color: "default" }
  return <Tag color={meta.color}>{meta.label}</Tag>
}

/** 常见阿里云短信投递错误码中文释义 */
const ERR_CODE_HINTS: Record<string, string> = {
  DELIVERED: "成功送达用户手机",
  "isv.MOBILE_NUMBER_ILLEGAL": "号码格式错误或无效号段",
  MOBILE_NUMBER_ILLEGAL: "号码格式错误或无效号段",
  "isv.BUSINESS_LIMIT_CONTROL": "触发阿里云频率限制（1条/分、5条/时、10条/天）",
  BUSINESS_LIMIT_CONTROL: "触发阿里云频率限制（1条/分、5条/时、10条/天）",
  PORT_NOT_OPEN: "运营商端口拦截 / 携号转网路由未更新",
  UNDELIV: "运营商投递失败（停机、空号或终端拦截）",
  "isv.BLACK_KEY_CONTROL_LIMIT": "命中黑名单或退订拦截",
  BLACK_KEY_CONTROL_LIMIT: "命中黑名单或退订拦截",
  MOBILE_IN_BLACK: "号码在运营商防骚扰/黑名单中",
  "isv.OUT_OF_SERVICE": "阿里云短信账户停机或余额不足",
  OUT_OF_SERVICE: "阿里云短信账户停机或余额不足",
  SP_UNKNOWN_ERROR: "运营商网关未知异常（常见于手机骚扰拦截）",
}

function resolveErrHint(code: string | null): string | null {
  if (!code) return null
  if (ERR_CODE_HINTS[code]) return ERR_CODE_HINTS[code]
  const upper = code.toUpperCase()
  for (const [k, v] of Object.entries(ERR_CODE_HINTS)) {
    if (k.toUpperCase() === upper || upper.includes(k.toUpperCase())) return v
  }
  return null
}

/** yyyyMMdd <-> YYYY-MM-DD 双向无损转换 */
function yyyymmddToIso(d: string): string {
  if (/^\d{8}$/.test(d)) {
    return `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`
  }
  const fallback = todayShanghai()
  return `${fallback.slice(0, 4)}-${fallback.slice(4, 6)}-${fallback.slice(6, 8)}`
}

function isoToYyyymmdd(iso: string): string {
  return iso.replace(/-/g, "")
}

export default function AdminSmsPage() {
  const [phone, setPhone] = useState("")
  const [date, setDate] = useState(todayShanghai())
  // 页面挂载时默认自动加载一次「最近 50 条发送记录」
  const [query, setQuery] = useState<string | null>("/api/admin/sms?recent=1")

  const url = query
  const { data, error, loading, refetch } = useAdminFetch<Body>(url)

  const runByPhone = () => {
    const cleanPhone = phone.trim()
    if (!cleanPhone) return
    setQuery(`/api/admin/sms?phone=${encodeURIComponent(cleanPhone)}&date=${date}`)
  }

  const runRecent = () => setQuery("/api/admin/sms?recent=1")

  const runById = (r: RecordRow) => {
    // 从记录自身 createdAt 提取上海日期 yyyyMMdd，消除跨日查回执假阴性误判
    const formatted = formatAdminTime(r.createdAt)
    const recordDate = /^\d{4}-\d{2}-\d{2}/.test(formatted)
      ? formatted.slice(0, 10).replace(/-/g, "")
      : date
    setDate(recordDate)
    setQuery(`/api/admin/sms?id=${encodeURIComponent(r.id)}&date=${recordDate}&autoDate=1`)
  }

  const recent = data?.mode === "recent" ? (data as RecentBody) : null
  const detail = data?.mode === "detail" ? (data as DetailBody) : null

  const stuck = useMemo(() => {
    if (!detail || detail.delivery.ok !== true) return 0
    return countAwaitingReceipt(detail.delivery.items)
  }, [detail])

  const recentColumns = [
    {
      title: "发送时间",
      dataIndex: "createdAt",
      width: 180,
      render: (v: string) => formatAdminTime(v),
    },
    { title: "号码", dataIndex: "phoneMasked", width: 140 },
    {
      title: "bizId",
      dataIndex: "bizId",
      width: 240,
      ellipsis: true,
      render: (v: string | null) =>
        v ? (
          <Text copyable style={{ fontSize: 12 }}>
            {v}
          </Text>
        ) : (
          <Text type="secondary">无（改版前的老记录）</Text>
        ),
    },
    {
      title: "状态",
      dataIndex: "used",
      width: 100,
      render: (v: number) =>
        v ? <Tag color="blue">已验证</Tag> : <Text type="secondary">未使用</Text>,
    },
    {
      title: "操作",
      key: "actions",
      width: 100,
      fixed: "right" as const,
      render: (_: unknown, r: RecordRow) => (
        <Button size="small" onClick={() => runById(r)}>
          查回执
        </Button>
      ),
    },
  ]

  const deliveryColumns = [
    { title: "发送时间", dataIndex: "sendDate", width: 170 },
    {
      title: "号码",
      dataIndex: "phoneNum",
      width: 130,
      render: (v: string) => v || <Text type="secondary">—</Text>,
    },
    {
      title: "状态",
      dataIndex: "sendStatus",
      width: 110,
      render: (v: number) => statusTag(v),
    },
    {
      title: "接收时间",
      dataIndex: "receiveDate",
      width: 170,
      render: (v: string | null) => v ?? <Text type="secondary">—</Text>,
    },
    {
      title: "错误码",
      dataIndex: "errCode",
      width: 220,
      render: (v: string | null) => {
        if (!v) return <Text type="secondary">—</Text>
        const hint = resolveErrHint(v)
        return (
          <Space direction="vertical" size={0}>
            <Text code style={{ fontSize: 12 }}>
              {v}
            </Text>
            {hint ? (
              <Text type="secondary" style={{ fontSize: 12 }}>
                {hint}
              </Text>
            ) : null}
          </Space>
        )
      },
    },
    { title: "模板", dataIndex: "templateCode", width: 150 },
    {
      title: "内容",
      dataIndex: "content",
      width: 280,
      ellipsis: true,
      render: (v: string | null) =>
        v ? (
          <Tooltip title={v}>
            <span>{v}</span>
          </Tooltip>
        ) : (
          <Text type="secondary">—</Text>
        ),
    },
  ]

  const ownRecordColumns = [
    {
      title: "时间",
      dataIndex: "createdAt",
      width: 180,
      render: (v: string) => formatAdminTime(v),
    },
    {
      title: "bizId",
      dataIndex: "bizId",
      width: 240,
      ellipsis: true,
      render: (v: string | null) =>
        v ? (
          <Text copyable style={{ fontSize: 12 }}>
            {v}
          </Text>
        ) : (
          <Text type="secondary">无</Text>
        ),
    },
    {
      title: "状态",
      dataIndex: "used",
      width: 100,
      render: (v: number) =>
        v ? <Tag color="blue">已验证</Tag> : <Text type="secondary">未使用</Text>,
    },
  ]

  return (
    <div>
      <Title level={3} style={{ margin: 0 }}>
        短信回执
      </Title>
      <Paragraph type="secondary" style={{ marginTop: 4, marginBottom: 16 }}>
        验证码发出去了没有、卡在哪一环，这里一次看清。号码全程脱敏展示。
      </Paragraph>

      <Card size="small" style={{ marginBottom: 16 }}>
        <Space wrap align="center">
          <Input
            placeholder="手机号（11 位，回车可查）"
            value={phone}
            onChange={(e) => setPhone(e.target.value.replace(/\D/g, "").slice(0, 11))}
            onPressEnter={runByPhone}
            style={{ width: 200 }}
            maxLength={11}
            inputMode="numeric"
            allowClear
          />
          <input
            type="date"
            aria-label="查询日期"
            className="admin-date-input"
            value={yyyymmddToIso(date)}
            max={yyyymmddToIso(todayShanghai())}
            onChange={(e) => {
              if (e.target.value) setDate(isoToYyyymmdd(e.target.value))
            }}
          />
          <Button
            type="primary"
            icon={<SearchOutlined />}
            onClick={runByPhone}
            disabled={!phone.trim()}
            loading={loading && Boolean(url?.includes("phone="))}
          >
            查这个号码
          </Button>
          <Button icon={<UnorderedListOutlined />} onClick={runRecent}>
            最近发送
          </Button>
          {url ? (
            <Button icon={<ReloadOutlined />} onClick={refetch} loading={loading}>
              刷新
            </Button>
          ) : null}
        </Space>
      </Card>

      {error ? (
        <Alert type="error" showIcon message={error} style={{ marginBottom: 16 }} />
      ) : null}

      {!url ? (
        <Empty description="输入手机号查某天的发送与投递，或点「最近发送」看谁发了没到" />
      ) : null}

      {recent ? (
        <Card size="small" title="最近 50 条发送记录">
          <Table<RecordRow>
            rowKey="id"
            size="small"
            scroll={{ x: "max-content" }}
            loading={loading}
            dataSource={recent.records}
            pagination={false}
            locale={{ emptyText: "暂无发送记录" }}
            columns={recentColumns}
          />
        </Card>
      ) : null}

      {detail ? (
        <>
          <Card
            size="small"
            title={`${detail.phoneMasked ?? ""} · ${yyyymmddToIso(detail.date)}（${detail.date}）`}
            style={{ marginBottom: 16 }}
          >
            <Space direction="vertical" size={4} style={{ width: "100%" }}>
              <Text>
                我方发送记录 <Tag>{detail.records.length} 条</Tag>
                {detail.records.length === 0 ? (
                  <Text type="secondary">
                    （没有记录 = 请求没走到阿里云：被限流、人机校验未通过或接口报错）
                  </Text>
                ) : null}
              </Text>
              {detail.delivery.ok ? (
                <Text>
                  阿里云回执 <Tag>{detail.delivery.total} 条</Tag>
                  {stuck > 0 ? (
                    <Text type="danger">
                      其中 {stuck} 条停在「等待回执」——我们和阿里云都已受理，
                      是运营商/手机侧没送到（骚扰拦截、停机欠费或短信功能关闭）
                    </Text>
                  ) : null}
                </Text>
              ) : (
                <Text type="danger">回执查询失败：{detail.delivery.error}</Text>
              )}
            </Space>
          </Card>

          <Card size="small" title="阿里云投递回执" style={{ marginBottom: 16 }}>
            {detail.delivery.ok ? (
              <Table<DeliveryItem>
                rowKey={(r, idx) => [r.sendDate ?? "", r.phoneNum, r.sendStatus, idx ?? 0].join("-")}
                size="small"
                scroll={{ x: "max-content" }}
                loading={loading}
                dataSource={detail.delivery.items}
                pagination={false}
                locale={{ emptyText: "这天没有查到发送记录" }}
                columns={deliveryColumns}
              />
            ) : (
              <Alert type="error" showIcon message={detail.delivery.error} />
            )}
          </Card>

          <Card size="small" title="我方发送记录（verification_codes）" style={{ marginBottom: 16 }}>
            <Table<RecordRow>
              rowKey="id"
              size="small"
              scroll={{ x: "max-content" }}
              loading={loading}
              dataSource={detail.records}
              pagination={false}
              locale={{ emptyText: "这天没有发送记录" }}
              columns={ownRecordColumns}
            />
          </Card>

          <Alert
            type="info"
            showIcon
            message="常见错误码速查"
            description={
              <Space wrap size={[12, 4]}>
                <span>
                  <Text code>DELIVERED</Text> 成功送达
                </span>
                <span>
                  <Text code>isv.BUSINESS_LIMIT_CONTROL</Text> 触发阿里云频率限制
                </span>
                <span>
                  <Text code>isv.MOBILE_NUMBER_ILLEGAL</Text> 号码格式错误
                </span>
                <span>
                  <Text code>PORT_NOT_OPEN</Text> 运营商端口拦截/携号转网
                </span>
                <span>
                  <Text code>UNDELIV</Text> 停机/空号/终端拦截
                </span>
              </Space>
            }
          />
        </>
      ) : null}
    </div>
  )
}
