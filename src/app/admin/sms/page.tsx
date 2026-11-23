"use client"

import { useMemo, useState } from "react"
import {
  Alert, Button, Card, Empty, Input, Space, Table, Tag, Typography,
} from "antd"
import { ReloadOutlined, SearchOutlined } from "@ant-design/icons"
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

/**
 * 短信回执查询。
 *
 * 这张页面存在的理由只有一条：**用户说「收不到验证码」时，能在 10 秒内分清
 * 是谁的问题**，而不是像 2026-10-27 那次一样，临时写脚本登上服务器跑一遍。
 *
 * 判定口径（页面里也写了）：
 *   · 「我方记录」没有行 → 请求根本没走到阿里云（限流/人机校验没通过/接口报错）；
 *   · 有行 + 回执 sendStatus=3 → 送到了，用户没看到是他手机侧的事；
 *   · 有行 + sendStatus=1 且无接收时间 → **我们和阿里云都受理了，卡在运营商**
 *     （骚扰拦截/停机/欠费），这是我们唯一可以确定「不是自己代码问题」的证据；
 *   · 有行 + sendStatus=2 → 阿里云明确失败，errCode 就是原因。
 */
export default function AdminSmsPage() {
  const [phone, setPhone] = useState("")
  const [date, setDate] = useState(todayShanghai())
  // null = 还没查过（不请求）；有值时拼成查询 URL
  const [query, setQuery] = useState<string | null>(null)

  const url = query
  const { data, error, loading, refetch } = useAdminFetch<Body>(url)

  const runByPhone = () => setQuery(`/api/admin/sms?phone=${encodeURIComponent(phone.trim())}&date=${date}`)
  const runRecent = () => setQuery("/api/admin/sms?recent=1")
  const runById = (id: string) => setQuery(`/api/admin/sms?id=${id}&date=${date}`)

  const recent = data?.mode === "recent" ? (data as RecentBody) : null
  const detail = data?.mode === "detail" ? (data as DetailBody) : null

  // 回执里「有发送记录但没送到」的条数：直接把结论摆在页面上，不用管理员自己数
  const stuck = useMemo(() => {
    if (!detail || detail.delivery.ok !== true) return 0
    return countAwaitingReceipt(detail.delivery.items)
  }, [detail])

  return (
    <div>
      <Title level={4} style={{ marginBottom: 4 }}>短信回执</Title>
      <Paragraph type="secondary" style={{ marginBottom: 16 }}>
        验证码发出去了没有、卡在哪一环，这里一次看清。号码只显示脱敏后的形式。
      </Paragraph>

      <Card size="small" style={{ marginBottom: 16 }}>
        <Space wrap>
          <Input
            placeholder="手机号（11 位）"
            value={phone}
            onChange={(e) => setPhone(e.target.value.replace(/\D/g, "").slice(0, 11))}
            style={{ width: 180 }}
            maxLength={11}
            inputMode="numeric"
          />
          <Input
            placeholder="日期 yyyyMMdd"
            value={date}
            onChange={(e) => setDate(e.target.value.replace(/\D/g, "").slice(0, 8))}
            style={{ width: 140 }}
            maxLength={8}
            inputMode="numeric"
          />
          <Button type="primary" icon={<SearchOutlined />} onClick={runByPhone} disabled={!phone.trim()}>
            查这个号码
          </Button>
          <Button icon={<ReloadOutlined />} onClick={runRecent}>
            最近发送
          </Button>
          {url && <Button onClick={refetch}>刷新</Button>}
        </Space>
      </Card>

      {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 16 }} />}

      {!url && (
        <Empty description="输入手机号查某天的发送与投递，或点「最近发送」看谁发了没到" />
      )}

      {recent && (
        <Card size="small" title="最近 50 条发送记录">
          <Table<RecordRow>
            rowKey="id"
            size="small"
            scroll={{ x: "max-content" }}
            loading={loading}
            dataSource={recent.records}
            pagination={false}
            columns={[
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
                ellipsis: true,
                render: (v: string | null) =>
                  v ? <Text copyable style={{ fontSize: 12 }}>{v}</Text> : <Text type="secondary">无（改版前的老记录）</Text>,
              },
              {
                title: "状态",
                dataIndex: "used",
                width: 100,
                render: (v: number) => (v ? <Tag color="blue">已验证</Tag> : <Text type="secondary">未使用</Text>),
              },
              {
                title: "",
                width: 100,
                render: (_: unknown, r: RecordRow) => (
                  <Button size="small" onClick={() => runById(r.id)}>查回执</Button>
                ),
              },
            ]}
          />
        </Card>
      )}

      {detail && (
        <>
          <Card
            size="small"
            title={`${detail.phoneMasked ?? ""} · ${detail.date}`}
            style={{ marginBottom: 16 }}
          >
            <Space direction="vertical" size={4} style={{ width: "100%" }}>
              <Text>
                我方发送记录 <Tag>{detail.records.length} 条</Tag>
                {detail.records.length === 0 && (
                  <Text type="secondary">（没有记录 = 请求没走到阿里云：被限流、人机校验未通过或接口报错）</Text>
                )}
              </Text>
              {detail.delivery.ok ? (
                <Text>
                  阿里云回执 <Tag>{detail.delivery.total} 条</Tag>
                  {stuck > 0 && (
                    <Text type="danger">
                      其中 {stuck} 条停在「等待回执」——我们和阿里云都已受理，
                      是运营商/手机侧没送到（骚扰拦截、停机欠费或短信功能关闭）
                    </Text>
                  )}
                </Text>
              ) : (
                <Text type="danger">回执查询失败：{detail.delivery.error}</Text>
              )}
            </Space>
          </Card>

          <Card size="small" title="阿里云投递回执" style={{ marginBottom: 16 }}>
            {detail.delivery.ok ? (
              <Table<DeliveryItem>
                rowKey={(r) => `${r.sendDate}-${r.phoneNum}-${r.sendStatus}-${r.content ?? ""}`}
                size="small"
                scroll={{ x: "max-content" }}
                dataSource={detail.delivery.items}
                pagination={false}
                locale={{ emptyText: "这天没有查到发送记录" }}
                columns={[
                  { title: "发送时间", dataIndex: "sendDate", width: 170 },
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
                    width: 120,
                    render: (v: string | null) => v ?? <Text type="secondary">—</Text>,
                  },
                  { title: "模板", dataIndex: "templateCode", width: 150 },
                  { title: "内容", dataIndex: "content", ellipsis: true },
                ]}
              />
            ) : (
              <Alert type="error" showIcon message={detail.delivery.error} />
            )}
          </Card>

          <Card size="small" title="我方发送记录（verification_codes）">
            <Table<RecordRow>
              rowKey="id"
              size="small"
              scroll={{ x: "max-content" }}
              dataSource={detail.records}
              pagination={false}
              locale={{ emptyText: "这天没有发送记录" }}
              columns={[
                {
                  title: "时间",
                  dataIndex: "createdAt",
                  width: 180,
                  render: (v: string) => formatAdminTime(v),
                },
                {
                  title: "bizId",
                  dataIndex: "bizId",
                  ellipsis: true,
                  render: (v: string | null) =>
                    v ? <Text copyable style={{ fontSize: 12 }}>{v}</Text> : <Text type="secondary">无</Text>,
                },
                {
                  title: "状态",
                  dataIndex: "used",
                  width: 100,
                  render: (v: number) => (v ? <Tag color="blue">已验证</Tag> : <Text type="secondary">未使用</Text>),
                },
              ]}
            />
          </Card>
        </>
      )}
    </div>
  )
}
