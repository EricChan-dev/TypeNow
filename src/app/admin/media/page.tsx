"use client"

/**
 * 后台「素材库」：登记外部图片 / 视频链接。
 *
 * 只维护外链目录（对象存储或第三方平台），本站不落素材文件本体。
 */

import { useCallback, useEffect, useRef, useState } from "react"
import {
  App,
  Button,
  Card,
  Form,
  Image,
  Input,
  InputNumber,
  Modal,
  Popconfirm,
  Select,
  Space,
  Table,
  Tag,
  Typography,
} from "antd"
import { DeleteOutlined, EditOutlined, PlusOutlined, ReloadOutlined } from "@ant-design/icons"
import {
  MEDIA_KINDS,
  MEDIA_KIND_LABELS,
  MEDIA_NOTE_MAX,
  MEDIA_TITLE_MAX,
  type MediaKind,
} from "@/lib/media-links"
import { formatAdminTime } from "@/lib/admin-time"
import { useAdminMobile } from "@/lib/hooks/useAdminMobile"

const { Title, Text, Paragraph } = Typography

interface MediaRow {
  id: string
  kind: MediaKind
  url: string
  title: string
  note: string | null
  sortOrder: number
  createdAt: string
}

interface FormValues {
  kind: MediaKind
  url: string
  title: string
  note?: string
  sortOrder?: number
}

export default function MediaLibraryPage() {
  const { message } = App.useApp()
  const isMobile = useAdminMobile()

  const [rows, setRows] = useState<MediaRow[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(false)

  const [searchInput, setSearchInput] = useState("")
  const [q, setQ] = useState("")
  const [kind, setKind] = useState<MediaKind | "">("")
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)

  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState<MediaRow | null>(null)
  const [saving, setSaving] = useState(false)
  const [form] = Form.useForm<FormValues>()

  const debounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    if (debounceTimer.current) clearTimeout(debounceTimer.current)
    debounceTimer.current = setTimeout(() => {
      setQ((prev) => {
        const next = searchInput.trim()
        if (prev !== next) {
          setPage(1)
        }
        return next
      })
    }, 300)
    return () => {
      if (debounceTimer.current) clearTimeout(debounceTimer.current)
    }
  }, [searchInput])

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const params = new URLSearchParams()
      if (q) params.set("q", q)
      if (kind) params.set("kind", kind)
      params.set("current", String(page))
      params.set("pageSize", String(pageSize))
      const res = await fetch(`/api/admin/media-links?${params.toString()}`, {
        credentials: "same-origin",
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error ?? "加载失败")
      setRows(json.data ?? [])
      setTotal(Number(json.total ?? 0))
    } catch (err) {
      message.error(err instanceof Error ? err.message : "加载失败")
    } finally {
      setLoading(false)
    }
  }, [q, kind, page, pageSize, message])

  useEffect(() => {
    void load()
  }, [load])

  function openCreate() {
    setEditing(null)
    form.setFieldsValue({ kind: "image", url: "", title: "", note: "", sortOrder: 0 })
    setOpen(true)
  }

  function openEdit(row: MediaRow) {
    setEditing(row)
    form.setFieldsValue({
      kind: row.kind,
      url: row.url,
      title: row.title,
      note: row.note ?? "",
      sortOrder: row.sortOrder,
    })
    setOpen(true)
  }

  async function submit() {
    const values = await form.validateFields()
    setSaving(true)
    try {
      const res = await fetch(
        editing ? `/api/admin/media-links/${editing.id}` : "/api/admin/media-links",
        {
          method: editing ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify(values),
        },
      )
      const json = await res.json()
      if (!res.ok) throw new Error(json.error ?? "保存失败")
      message.success(editing ? "已更新" : "已添加")
      setOpen(false)
      await load()
    } catch (err) {
      message.error(err instanceof Error ? err.message : "保存失败")
    } finally {
      setSaving(false)
    }
  }

  async function remove(row: MediaRow) {
    try {
      const res = await fetch(`/api/admin/media-links/${row.id}`, {
        method: "DELETE",
        credentials: "same-origin",
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error ?? "删除失败")
      message.success("已删除")
      await load()
    } catch (err) {
      message.error(err instanceof Error ? err.message : "删除失败")
    }
  }

  const columns = [
    {
      title: "名称",
      dataIndex: "title",
      render: (title: string, row: MediaRow) => (
        <Space direction="vertical" size={0}>
          <Text strong>{title}</Text>
          {row.note ? (
            <Text type="secondary" style={{ fontSize: 12 }}>
              {row.note}
            </Text>
          ) : null}
        </Space>
      ),
    },
    {
      title: "类型",
      dataIndex: "kind",
      width: 90,
      render: (k: MediaKind) => (
        <Tag color={k === "image" ? "blue" : "purple"}>{MEDIA_KIND_LABELS[k]}</Tag>
      ),
    },
    {
      title: "预览",
      dataIndex: "url",
      width: 150,
      render: (url: string, row: MediaRow) =>
        row.kind === "image" ? (
          <Image
            src={url}
            alt={row.title}
            width={120}
            height={68}
            style={{ objectFit: "cover", borderRadius: 6 }}
          />
        ) : (
          <a href={url} target="_blank" rel="noreferrer noopener">
            打开视频
          </a>
        ),
    },
    {
      title: "链接",
      dataIndex: "url",
      ellipsis: true,
      render: (url: string) => (
        <Text copyable={{ text: url }} style={{ fontSize: 12 }}>
          {url}
        </Text>
      ),
    },
    {
      title: "排序",
      dataIndex: "sortOrder",
      width: 70,
    },
    {
      title: "添加时间",
      dataIndex: "createdAt",
      width: 170,
      render: (v: string) => formatAdminTime(v),
    },
    {
      title: "操作",
      width: 130,
      fixed: isMobile ? undefined : ("right" as const),
      render: (_: unknown, row: MediaRow) => (
        <Space>
          <Button size="small" icon={<EditOutlined />} onClick={() => openEdit(row)}>
            编辑
          </Button>
          <Popconfirm
            title="确定删除这条素材？"
            okText="删除"
            cancelText="取消"
            onConfirm={() => void remove(row)}
          >
            <Button size="small" danger icon={<DeleteOutlined />} />
          </Popconfirm>
        </Space>
      ),
    },
  ]

  return (
    <div style={{ padding: isMobile ? 12 : 24 }}>
      <Title level={4} style={{ marginTop: 0 }}>
        素材库
      </Title>
      <Paragraph type="secondary" style={{ marginBottom: 16 }}>
        这里只登记<strong>外部链接</strong>：文件放在对象存储、B 站或其他平台，本站不存文件本体。
        图片可直接预览，视频点「打开视频」跳转。
      </Paragraph>

      <Card size="small" style={{ marginBottom: 16 }}>
        <Space wrap>
          <Input.Search
            allowClear
            placeholder="搜索名称或链接（自动防抖）"
            style={{ width: 260 }}
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            onSearch={(val) => {
              if (debounceTimer.current) clearTimeout(debounceTimer.current)
              setQ(val.trim())
              setPage(1)
            }}
          />
          <Select
            allowClear
            placeholder="全部类型"
            style={{ width: 130 }}
            value={kind || undefined}
            onChange={(v) => {
              setKind((v as MediaKind) ?? "")
              setPage(1)
            }}
            options={MEDIA_KINDS.map((k) => ({ value: k, label: MEDIA_KIND_LABELS[k] }))}
          />
          <Button icon={<ReloadOutlined />} onClick={() => void load()}>
            刷新
          </Button>
          <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
            新增素材
          </Button>
          <Text type="secondary">共 {total} 条</Text>
        </Space>
      </Card>

      <Table<MediaRow>
        rowKey="id"
        size="small"
        loading={loading}
        dataSource={rows}
        columns={columns}
        scroll={{ x: "max-content" }}
        pagination={{
          current: page,
          pageSize,
          total,
          showSizeChanger: true,
          showTotal: (t) => `共 ${t} 条`,
          onChange: (p, s) => {
            setPage(p)
            setPageSize(s)
          },
        }}
      />

      <Modal
        open={open}
        title={editing ? "编辑素材" : "新增素材"}
        onCancel={() => setOpen(false)}
        onOk={() => void submit()}
        confirmLoading={saving}
        okText="保存"
        cancelText="取消"
        destroyOnHidden
      >
        <Form form={form} layout="vertical" style={{ marginTop: 12 }}>
          <Form.Item name="kind" label="类型" rules={[{ required: true, message: "请选择类型" }]}>
            <Select options={MEDIA_KINDS.map((k) => ({ value: k, label: MEDIA_KIND_LABELS[k] }))} />
          </Form.Item>
          <Form.Item
            name="title"
            label="名称"
            rules={[
              { required: true, message: "请填写名称" },
              { max: MEDIA_TITLE_MAX, message: `不超过 ${MEDIA_TITLE_MAX} 字` },
            ]}
          >
            <Input placeholder="例如：首页 Banner 图 / 第 3 集预告片" />
          </Form.Item>
          <Form.Item
            name="url"
            label="外链地址"
            rules={[
              { required: true, message: "请填写链接" },
              { pattern: /^https?:\/\//i, message: "必须以 http:// 或 https:// 开头" },
            ]}
          >
            <Input placeholder="https://..." />
          </Form.Item>
          <Form.Item
            name="note"
            label="备注"
            rules={[{ max: MEDIA_NOTE_MAX, message: `不超过 ${MEDIA_NOTE_MAX} 字` }]}
          >
            <Input.TextArea rows={2} placeholder="用途、来源、授权说明（可留空）" />
          </Form.Item>
          <Form.Item name="sortOrder" label="排序" tooltip="数字越小越靠前">
            <InputNumber style={{ width: 160 }} min={-9999} max={9999} />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  )
}
