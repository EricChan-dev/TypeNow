"use client"

/**
 * 后台「知识库文章」列表。
 *
 * 这一页的存在理由：知识库内容由脚本批量生成草稿，**草稿必须有人审过才能
 * 发布**。没有这个列表，运营只能连数据库改 status，等于放弃审核这一环。
 *
 * 默认落在「草稿」档：待办就是那些还没发布的，进来先看见要做的事。
 */
import { useMemo, useState } from "react"
import Link from "next/link"
import { App, Button, Card, Input, Select, Space, Table, Tag, Typography } from "antd"
import type { ColumnsType } from "antd/es/table"
import { PlusOutlined, ReloadOutlined } from "@ant-design/icons"
import { useAdminFetch } from "@/lib/admin-fetch"
import { DB_CHANNELS } from "@/lib/knowledge-channels"
import { formatAdminTime } from "@/lib/admin-time"

const { Title, Text } = Typography

interface Row {
  id: string
  channelKey: string
  slug: string
  title: string
  summary: string | null
  tags: string[] | null
  minutes: number
  sortOrder: number
  status: "draft" | "published"
  model: string | null
  createdAt: string
  updatedAt: string
}

interface ListBody {
  data: Row[]
  total: number
}

const CHANNEL_LABEL: Record<string, string> = Object.fromEntries(
  DB_CHANNELS.map((c) => [c.key, c.name])
)

export default function KnowledgeAdminPage() {
  const { message, modal } = App.useApp()

  const [channel, setChannel] = useState<string>("")
  const [status, setStatus] = useState<string>("draft")
  const [q, setQ] = useState("")
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)

  const query = useMemo(() => {
    const p = new URLSearchParams()
    if (channel) p.set("channel", channel)
    if (status) p.set("status", status)
    if (q.trim()) p.set("q", q.trim())
    p.set("current", String(page))
    p.set("pageSize", String(pageSize))
    return p.toString()
  }, [channel, status, q, page, pageSize])

  const { data, loading, error, refetch } = useAdminFetch<ListBody>(`/api/admin/knowledge?${query}`)

  async function remove(row: Row) {
    modal.confirm({
      title: "删除这篇文章？",
      content: `${CHANNEL_LABEL[row.channelKey] ?? row.channelKey} / ${row.slug}`,
      okButtonProps: { danger: true },
      okText: "删除",
      cancelText: "取消",
      onOk: async () => {
        const res = await fetch(`/api/admin/knowledge/${row.id}`, { method: "DELETE" })
        const json = await res.json().catch(() => ({}))
        if (!res.ok) {
          message.error(json?.error ?? "删除失败")
          return
        }
        message.success("已删除")
        refetch()
      },
    })
  }

  async function togglePublish(row: Row) {
    const next = row.status === "published" ? "draft" : "published"
    const res = await fetch(`/api/admin/knowledge/${row.id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      // PUT 是全量覆盖：必须把现有正文原样回传，否则会被清空
      body: JSON.stringify({
        channelKey: row.channelKey,
        slug: row.slug,
        title: row.title,
        summary: row.summary ?? "",
        tags: row.tags ?? [],
        minutes: row.minutes,
        sortOrder: row.sortOrder,
        status: next,
        content: null,
      }),
    })
    if (res.status === 422) {
      message.error("正文为空或不合法，请先打开编辑补齐正文再发布")
      return
    }
    const json = await res.json().catch(() => ({}))
    if (!res.ok) {
      message.error(json?.error ?? "操作失败")
      return
    }
    message.success(next === "published" ? "已发布" : "已下架")
    refetch()
  }

  const columns: ColumnsType<Row> = [
    {
      title: "频道",
      dataIndex: "channelKey",
      width: 110,
      render: (v: string) => CHANNEL_LABEL[v] ?? v,
    },
    {
      title: "标题",
      dataIndex: "title",
      render: (title: string, row) => (
        <div style={{ minWidth: 0 }}>
          <Link href={`/admin/knowledge/${row.id}`} style={{ fontWeight: 500 }}>
            {title}
          </Link>
          <div style={{ fontSize: 12, color: "#94a3b8" }}>
            /{row.slug}
            {row.tags && row.tags.length > 0 && ` · ${row.tags.join(" · ")}`}
          </div>
        </div>
      ),
    },
    {
      title: "状态",
      dataIndex: "status",
      width: 90,
      render: (v: Row["status"]) =>
        v === "published" ? <Tag color="green">已发布</Tag> : <Tag>草稿</Tag>,
    },
    {
      title: "来源",
      dataIndex: "model",
      width: 110,
      render: (v: string | null) =>
        v === "human" ? <Text type="secondary">人工</Text> : <Text type="secondary">{v ?? "-"}</Text>,
    },
    { title: "分钟", dataIndex: "minutes", width: 70 },
    { title: "排序", dataIndex: "sortOrder", width: 70 },
    {
      title: "更新时间",
      dataIndex: "updatedAt",
      width: 160,
      render: (v: string) => <Text type="secondary">{formatAdminTime(v)}</Text>,
    },
    {
      title: "操作",
      // 列多时要横向滚动，操作列不固定住就会滑出视野（后台表格统一约定，
      // 见 src/__tests__/admin-table-scroll.test.ts）
      fixed: "right" as const,
      key: "actions",
      width: 200,
      render: (_: unknown, row) => (
        <Space size={4}>
          <Link href={`/admin/knowledge/${row.id}`}>
            <Button size="small" type="link">
              编辑
            </Button>
          </Link>
          <Button size="small" type="link" onClick={() => void togglePublish(row)}>
            {row.status === "published" ? "下架" : "发布"}
          </Button>
          <Button size="small" type="link" danger onClick={() => void remove(row)}>
            删除
          </Button>
        </Space>
      ),
    },
  ]

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
        <div>
          <Title level={4} style={{ margin: 0 }}>
            知识库文章
          </Title>
          <Text type="secondary" style={{ fontSize: 12 }}>
            脚本生成的草稿在这里审核，改成已发布才会出现在 /home/knowledge
          </Text>
        </div>
        <Link href="/admin/knowledge/new">
          <Button type="primary" icon={<PlusOutlined />}>
            新建文章
          </Button>
        </Link>
      </div>

      <Card size="small" style={{ marginBottom: 16 }}>
        <Space wrap>
          <Select
            allowClear
            placeholder="全部频道"
            style={{ width: 160 }}
            value={channel || undefined}
            onChange={(v) => {
              setChannel(v ?? "")
              setPage(1)
            }}
            options={DB_CHANNELS.map((c) => ({ label: c.name, value: c.key }))}
          />
          <Select
            style={{ width: 140 }}
            value={status}
            onChange={(v) => {
              setStatus(v)
              setPage(1)
            }}
            options={[
              { label: "草稿", value: "draft" },
              { label: "已发布", value: "published" },
              { label: "全部状态", value: "" },
            ]}
          />
          <Input.Search
            allowClear
            placeholder="搜标题或 slug"
            style={{ width: 240 }}
            onSearch={(v) => {
              setQ(v)
              setPage(1)
            }}
          />
          <Button icon={<ReloadOutlined />} onClick={refetch}>
            刷新
          </Button>
        </Space>
      </Card>

      {error && (
        <Card size="small" style={{ marginBottom: 16 }}>
          <Text type="danger">{error}</Text>
        </Card>
      )}

      <Table<Row>
        rowKey="id"
        size="small"
        loading={loading}
        columns={columns}
        dataSource={data?.data ?? []}
        pagination={{
          current: page,
          pageSize,
          total: data?.total ?? 0,
          showSizeChanger: true,
          showTotal: (t) => `共 ${t} 篇`,
          onChange: (p, s) => {
            setPage(p)
            setPageSize(s)
          },
        }}
        scroll={{ x: "max-content" }}
      />
    </div>
  )
}
