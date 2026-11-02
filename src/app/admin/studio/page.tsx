"use client"

/**
 * 后台「课程审核管理」—— 孵化间（会员投稿课）的审核队列。
 *
 * 为什么这里能通过/驳回、而修改内容必须回到用户端：审核员看到的就是用户提交的
 * 内容，改一个字都会让"审核通过的内容"和"用户提交的内容"不一致。要改就驳回，
 * 让作者改完再提交 —— 这条规则也写在接口里（草稿只能由 owner 改）。
 *
 * 通过 = 立刻落库上架（course + lesson + sentences），驳回 = 只改状态并留言。
 * 队列默认把「待审核」排在最前：审核员打开就想知道有没有新东西。
 */

import { useCallback, useState } from "react"
import { Alert, Button, Card, Input, Space, Table, Tag, Tooltip, Typography, message, Modal } from "antd"
import { useAdminFetch } from "@/lib/admin-fetch"
import { formatAdminTime } from "@/lib/admin-time"

const { Title, Text } = Typography

interface StudioRow {
  id: string
  title: string
  status: "draft" | "review" | "approved" | "rejected" | "failed"
  sentenceCount: number
  sourceName: string | null
  reviewNote: string | null
  courseId: string | null
  llmCalls: number
  cacheHit: number
  createdAt: string
  reviewedAt: string | null
  ownerName: string | null
  ownerPhone: string | null
}

const STATUS_META: Record<StudioRow["status"], { label: string; color: string }> = {
  draft: { label: "草稿", color: "default" },
  review: { label: "待审核", color: "gold" },
  approved: { label: "已上架", color: "green" },
  rejected: { label: "已驳回", color: "red" },
  failed: { label: "解析失败", color: "red" },
}

export default function AdminStudioPage() {
  const [filter, setFilter] = useState<string>("review")
  const url = filter ? `/api/admin/studio?status=${filter}` : "/api/admin/studio"
  const { data, loading, refetch } = useAdminFetch<{ projects: StudioRow[] }>(url)
  const [acting, setActing] = useState<string | null>(null)
  const [rejecting, setRejecting] = useState<StudioRow | null>(null)
  const [note, setNote] = useState("")

  const review = useCallback(
    async (row: StudioRow, action: "approve" | "reject", reason = "") => {
      setActing(row.id)
      try {
        const res = await fetch(`/api/admin/studio/${row.id}/review`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action, note: reason }),
        })
        const body = (await res.json()) as { error?: string }
        if (!res.ok) {
          message.error(body.error ?? "操作失败")
          return
        }
        message.success(action === "approve" ? "已通过并上架" : "已驳回")
        setRejecting(null)
        setNote("")
        refetch()
      } finally {
        setActing(null)
      }
    },
    [refetch],
  )

  const rows = data?.projects ?? []

  return (
    <div style={{ padding: 24 }}>
      <Space direction="vertical" size={16} style={{ width: "100%" }}>
        <div>
          <Title level={4} style={{ marginBottom: 4 }}>
            课程审核管理
          </Title>
          <Text type="secondary">
            会员在「课程孵化间」提交的投稿课。通过后立刻上架（课程来源标注为会员投稿），
            驳回请写清原因 —— 作者会在自己的页面里看到。
          </Text>
        </div>

        <Space wrap>
          {[
            { key: "review", label: "待审核" },
            { key: "approved", label: "已上架" },
            { key: "rejected", label: "已驳回" },
            { key: "draft", label: "草稿（作者未提交）" },
            { key: "", label: "全部" },
          ].map((f) => (
            <Button
              key={f.key}
              type={filter === f.key ? "primary" : "default"}
              onClick={() => setFilter(f.key)}
            >
              {f.label}
            </Button>
          ))}
        </Space>

        {rows.length === 0 && !loading && (
          <Alert type="info" showIcon message="这个队列里暂时没有项目" />
        )}

        <Card styles={{ body: { padding: 0 } }}>
          <Table<StudioRow>
            rowKey="id"
            loading={loading}
            dataSource={rows}
            pagination={{ pageSize: 20, hideOnSinglePage: true }}
            columns={[
              {
                title: "课程",
                dataIndex: "title",
                render: (_v, row) => (
                  <Space direction="vertical" size={0}>
                    <Text strong>{row.title}</Text>
                    <Text type="secondary" style={{ fontSize: 12 }}>
                      {row.sentenceCount} 句
                      {row.sourceName ? ` · 素材：${row.sourceName}` : ""}
                      {row.cacheHit ? " · 缓存命中" : ` · AI ${row.llmCalls} 次`}
                    </Text>
                  </Space>
                ),
              },
              {
                title: "作者",
                dataIndex: "ownerName",
                width: 180,
                render: (_v, row) => (
                  <Space direction="vertical" size={0}>
                    <Text>{row.ownerName ?? "—"}</Text>
                    <Text type="secondary" style={{ fontSize: 12 }}>
                      {row.ownerPhone ?? ""}
                    </Text>
                  </Space>
                ),
              },
              {
                title: "状态",
                dataIndex: "status",
                width: 110,
                render: (v: StudioRow["status"]) => (
                  <Tag color={STATUS_META[v].color}>{STATUS_META[v].label}</Tag>
                ),
              },
              {
                title: "提交时间",
                dataIndex: "createdAt",
                width: 170,
                render: (v: string) => <Text type="secondary">{formatAdminTime(v)}</Text>,
              },
              {
                title: "审核意见",
                dataIndex: "reviewNote",
                render: (v: string | null) =>
                  v ? <Text type="secondary">{v}</Text> : <Text type="secondary">—</Text>,
              },
              {
                title: "操作",
                width: 220,
                // 后台表格约定：操作列固定在右侧，横向滚动时按钮不会滑出视野
                fixed: "right",
                render: (_v, row) => (
                  <Space>
                    {row.status !== "approved" && (
                      <Button
                        type="primary"
                        size="small"
                        loading={acting === row.id}
                        onClick={() => void review(row, "approve")}
                      >
                        通过并上架
                      </Button>
                    )}
                    {row.status !== "rejected" && row.status !== "approved" && (
                      <Button
                        danger
                        size="small"
                        onClick={() => {
                          setRejecting(row)
                          setNote("")
                        }}
                      >
                        驳回
                      </Button>
                    )}
                    {row.courseId && (
                      <Tooltip title="已上架的课程 id">
                        <Text type="secondary" style={{ fontSize: 12 }}>
                          {row.courseId.slice(0, 8)}
                        </Text>
                      </Tooltip>
                    )}
                  </Space>
                ),
              },
            ]}
          />
        </Card>
      </Space>

      <Modal
        open={rejecting !== null}
        title={`驳回「${rejecting?.title ?? ""}」`}
        okText="确认驳回"
        okButtonProps={{ danger: true, loading: acting === rejecting?.id }}
        onOk={() => rejecting && void review(rejecting, "reject", note)}
        onCancel={() => setRejecting(null)}
      >
        <Input.TextArea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          rows={3}
          placeholder="写清原因（例如：第 7 句中英不对应；整体不适合上架）"
        />
      </Modal>
    </div>
  )
}
