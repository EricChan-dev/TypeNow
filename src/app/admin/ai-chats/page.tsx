"use client"

/**
 * 后台「AI 对话日志」页面。
 *
 * 这个页面回答的是 AI 私教上线以来一直答不了的问题：**用户问了什么、AI 答了什么、
 * 失败多不多、谁在刷免费额度**。此前对话完全不落库，只有 diamond_logs 记了
 * "扣了多少钻石"，所以用户投诉时无从查起。
 *
 * 几个刻意的设计：
 *
 * 1. **只读，没有清理入口**。与操作审计同一个理由：能在界面上删掉的审计日志
 *    不算审计，归档应当由 DBA 在库上做。
 *
 * 2. **URL 是筛选条件的唯一来源**。从用户详情页 `/admin/ai-chats?userId=xxx` 钻取过来时
 *    直接生效，且筛选条件支持刷新与分享。
 *
 * 3. **问答全文放在展开行**里：列表里只摊问题前 60 字，一屏能扫完；
 *    展开行提供复制提问、复制回答与按该用户过滤。
 */

import { Suspense, useCallback, useMemo } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import Link from "next/link"
import {
  Alert,
  Button,
  Card,
  Col,
  Descriptions,
  Empty,
  Input,
  Row,
  Select,
  Space,
  Spin,
  Statistic,
  Table,
  Tag,
  Typography,
  message,
} from "antd"
import { CopyOutlined, FilterOutlined, ReloadOutlined } from "@ant-design/icons"
import { useAdminFetch } from "@/lib/admin-fetch"
import { AdminRangePicker } from "@/components/admin/AdminRangePicker"
import { formatAdminTime } from "@/lib/admin-time"
import { DEFAULT_RANGE, RANGE_OPTIONS, rangeLabel, type StatsRange } from "@/lib/admin-range"

const { Title, Text, Paragraph } = Typography

interface Row {
  id: string
  createdAt: string
  userId: string
  userName: string | null
  userPhone: string | null
  question: string
  answer: string | null
  model: string | null
  historyCount: number
  diamondsCost: number
  usedFreeQuota: number
  status: "ok" | "error"
  errorMessage: string | null
  latencyMs: number | null
}

interface Summary {
  total: number
  errors: number
  freeQuota: number
  diamonds: number
  avgLatency: number | null
}

interface Resp {
  data: Row[]
  total: number
  summary: Summary
  applied: {
    q: string
    userId?: string | null
    status: string | null
    range: string | null
    rangeLabel: string | null
  }
}

/** 列表里问题只显示这么多字，全文在展开行里 */
const QUESTION_PREVIEW = 60

export default function AiChatLogsPage() {
  return (
    <Suspense
      fallback={
        <div style={{ display: "flex", justifyContent: "center", padding: 80 }}>
          <Spin />
        </div>
      }
    >
      <AiChatLogsContent />
    </Suspense>
  )
}

function AiChatLogsContent() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const [messageApi, contextHolder] = message.useMessage()

  const rawStatus = searchParams.get("status") ?? ""
  const status: "" | "ok" | "error" =
    rawStatus === "ok" || rawStatus === "error" ? rawStatus : ""

  const rawRange = searchParams.get("range")
  const range: StatsRange = RANGE_OPTIONS.some((o) => o.value === rawRange)
    ? (rawRange as StatsRange)
    : DEFAULT_RANGE
  const rangeFrom = searchParams.get("from")
  const rangeTo = searchParams.get("to")
  const q = searchParams.get("q") ?? ""
  const userId = searchParams.get("userId") ?? ""
  const page = Number(searchParams.get("current") ?? "1") || 1
  const pageSize = Number(searchParams.get("pageSize") ?? "20") || 20

  const setParams = useCallback(
    (patch: Record<string, string | null>, resetPage = true) => {
      const p = new URLSearchParams(searchParams.toString())
      for (const [k, v] of Object.entries(patch)) {
        if (!v) p.delete(k)
        else p.set(k, v)
      }
      if (resetPage) p.delete("current")
      const qs = p.toString()
      router.replace(qs ? `/admin/ai-chats?${qs}` : "/admin/ai-chats", { scroll: false })
    },
    [router, searchParams],
  )

  const query = useMemo(() => {
    const p = new URLSearchParams()
    if (userId) p.set("userId", userId)
    if (status) p.set("status", status)
    if (range !== "all") p.set("range", range)
    if (range === "custom") {
      if (rangeFrom) p.set("from", rangeFrom)
      if (rangeTo) p.set("to", rangeTo)
    }
    if (q.trim()) p.set("q", q.trim())
    p.set("current", String(page))
    p.set("pageSize", String(pageSize))
    return p.toString()
  }, [userId, status, range, rangeFrom, rangeTo, q, page, pageSize])

  const { data, loading, refetch } = useAdminFetch<Resp>(`/api/admin/ai-chats?${query}`)
  const summary = data?.summary

  // 选「不限」（range === "all"）时后端不套时间过滤，兜底显示「全部时间」而非破折号
  const displayRangeLabel =
    range === "all" ? "全部时间" : (data?.applied.rangeLabel || rangeLabel(range) || "全部时间")

  const copyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text)
      messageApi.success(`已复制${label}`)
    } catch {
      messageApi.error("复制失败，请手动选中复制")
    }
  }

  const expandableConfig = {
    expandedRowRender: (r: Row) => (
      <div>
        <Space wrap style={{ marginBottom: 8 }}>
          <Button
            size="small"
            icon={<CopyOutlined />}
            onClick={() => copyText(r.question, "提问")}
          >
            复制提问
          </Button>
          {r.answer ? (
            <Button
              size="small"
              icon={<CopyOutlined />}
              onClick={() => copyText(r.answer ?? "", "回答")}
            >
              复制回答
            </Button>
          ) : null}
          {userId !== r.userId ? (
            <Button
              size="small"
              icon={<FilterOutlined />}
              onClick={() => setParams({ userId: r.userId })}
            >
              只看该用户对话
            </Button>
          ) : null}
        </Space>
        <Descriptions size="small" column={1} bordered>
          <Descriptions.Item label="提问">
            <Paragraph style={{ margin: 0, whiteSpace: "pre-wrap" }}>{r.question}</Paragraph>
          </Descriptions.Item>
          <Descriptions.Item label="AI 回答">
            {r.answer ? (
              <Paragraph style={{ margin: 0, whiteSpace: "pre-wrap" }}>{r.answer}</Paragraph>
            ) : (
              <Text type="secondary">（本轮失败，没有回答）</Text>
            )}
          </Descriptions.Item>
          <Descriptions.Item label="用户 ID">{r.userId}</Descriptions.Item>
          <Descriptions.Item label="模型">{r.model ?? "—"}</Descriptions.Item>
          {r.status === "error" || r.errorMessage ? (
            <Descriptions.Item label="失败原因">
              <Text type="danger">{r.errorMessage ?? "未知错误"}</Text>
            </Descriptions.Item>
          ) : null}
        </Descriptions>
      </div>
    ),
  }

  const emptyLocale = {
    emptyText: (
      <Empty
        description={
          data?.applied.q
            ? "没有匹配的对话记录（试试换关键词或放宽时间范围）"
            : `这段时间没有 AI 对话记录（${displayRangeLabel}）`
        }
      />
    ),
  }

  const paginationConfig = {
    current: page,
    pageSize,
    total: data?.total ?? 0,
    showSizeChanger: true,
    pageSizeOptions: ["20", "50", "100"],
    showTotal: (t: number, r: [number, number]) => `第 ${r[0]}-${r[1]} 条 / 共 ${t} 条`,
    onChange: (p: number, s: number) => {
      setParams({ current: String(p), pageSize: String(s) }, false)
    },
  }

  const columns = [
    {
      dataIndex: "createdAt",
      title: "时间",
      width: 170,
      render: (v: string) => formatAdminTime(v),
    },
    {
      dataIndex: "userName",
      title: "用户",
      width: 180,
      render: (_: unknown, r: Row) => (
        <Link href={`/admin/users/${r.userId}`}>
          {r.userName ?? "（未命名）"}
          {r.userPhone ? <Text type="secondary"> {r.userPhone}</Text> : null}
        </Link>
      ),
    },
    {
      dataIndex: "question",
      title: "提问",
      render: (v: string) => (
        <span title={v}>
          {v.length > QUESTION_PREVIEW ? `${v.slice(0, QUESTION_PREVIEW)}…` : v}
        </span>
      ),
    },
    {
      dataIndex: "historyCount",
      title: "上下文",
      width: 90,
      render: (v: number) => <Text type="secondary">{v > 0 ? `${v} 条` : "首问"}</Text>,
    },
    {
      dataIndex: "status",
      title: "状态",
      width: 90,
      render: (v: string, r: Row) =>
        v === "ok" ? (
          <Tag color="green">成功</Tag>
        ) : (
          <Tag color="red" title={r.errorMessage ?? undefined}>
            失败
          </Tag>
        ),
    },
    {
      dataIndex: "usedFreeQuota",
      title: "消耗",
      width: 110,
      render: (v: number, r: Row) =>
        v === 1 ? <Tag color="blue">免费额度</Tag> : <span>{r.diamondsCost} 钻石</span>,
    },
    {
      dataIndex: "latencyMs",
      title: "耗时",
      width: 90,
      render: (v: number | null) => (v === null ? "—" : `${v} ms`),
    },
  ]

  const hasFilter = Boolean(userId || status || q || range !== DEFAULT_RANGE)

  return (
    <div>
      {contextHolder}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 12 }}>
        <Title level={3} style={{ margin: 0 }}>AI 对话日志</Title>
        <Button icon={<ReloadOutlined />} onClick={refetch} loading={loading}>
          刷新
        </Button>
      </div>
      <Paragraph type="secondary" style={{ marginTop: 4, marginBottom: 16 }}>
        每次进入 AI 私教的提问都会记一行（失败也记）。问答全文在展开行里；本页只读，不做清理。
      </Paragraph>

      {userId ? (
        <Alert
          style={{ marginBottom: 16 }}
          type="info"
          showIcon
          message={
            <Space wrap>
              <span>
                当前筛选用户：<Link href={`/admin/users/${userId}`}><Text code>{userId}</Text></Link>
              </span>
              <a onClick={() => setParams({ userId: null })}>清除</a>
            </Space>
          }
        />
      ) : null}

      <Row gutter={[16, 16]} style={{ marginBottom: 16 }}>
        <Col xs={12} sm={8} lg={{ flex: "20%" }}>
          <Card size="small">
            <Statistic
              title={`问答数（${displayRangeLabel}）`}
              value={summary?.total ?? 0}
            />
          </Card>
        </Col>
        <Col xs={12} sm={8} lg={{ flex: "20%" }}>
          <Card size="small">
            <Statistic
              title="失败数"
              value={summary?.errors ?? 0}
              valueStyle={(summary?.errors ?? 0) > 0 ? { color: "#cf1322" } : undefined}
            />
          </Card>
        </Col>
        <Col xs={12} sm={8} lg={{ flex: "20%" }}>
          <Card size="small">
            <Statistic title="走免费额度" value={summary?.freeQuota ?? 0} suffix="次" />
          </Card>
        </Col>
        <Col xs={12} sm={12} lg={{ flex: "20%" }}>
          <Card size="small">
            <Statistic title="消耗钻石" value={summary?.diamonds ?? 0} suffix="颗" />
          </Card>
        </Col>
        <Col xs={24} sm={12} lg={{ flex: "20%" }}>
          <Card size="small">
            <Statistic
              title="平均耗时"
              value={summary?.avgLatency != null ? `${summary.avgLatency} ms` : "—"}
            />
          </Card>
        </Col>
      </Row>

      <div style={{ marginBottom: 16 }}>
        <Space wrap>
          <Select
            allowClear
            style={{ width: 120 }}
            placeholder="状态"
            value={status || undefined}
            onChange={(v) => setParams({ status: (v as "ok" | "error" | undefined) ?? null })}
            options={[
              { label: "成功", value: "ok" },
              { label: "失败", value: "error" },
            ]}
          />
          <AdminRangePicker
            value={{ range, from: rangeFrom, to: rangeTo }}
            onChange={(next) =>
              setParams({
                range: next.range === DEFAULT_RANGE ? null : next.range,
                from: next.from ?? null,
                to: next.to ?? null,
              })
            }
          />
          <Input.Search
            key={q}
            allowClear
            defaultValue={q}
            placeholder="搜用户昵称 / 手机号 / 提问 / 回答 / 报错"
            style={{ width: 320 }}
            onSearch={(v) => setParams({ q: v.trim() || null })}
          />
          {hasFilter ? (
            <a onClick={() => router.replace("/admin/ai-chats", { scroll: false })}>清空筛选</a>
          ) : null}
        </Space>
      </div>

      <Table<Row>
        rowKey="id"
        size="small"
        loading={loading}
        dataSource={data?.data ?? []}
        expandable={expandableConfig}
        locale={emptyLocale}
        pagination={paginationConfig}
        scroll={{ x: "max-content" }}
        columns={columns}
      />
    </div>
  )
}
