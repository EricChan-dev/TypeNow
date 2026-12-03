"use client"

/**
 * 后台「课程审核管理」—— 孵化间（会员投稿课）的审核队列。
 */

import { useCallback, useState } from "react"
import Link from "next/link"
import { useAdminMobile } from "@/lib/hooks/useAdminMobile"
import {
  Alert,
  App,
  Button,
  Card,
  Descriptions,
  Drawer,
  Input,
  Modal,
  Space,
  Spin,
  Table,
  Tag,
  Tooltip,
  Typography,
} from "antd"
import { useAdminFetch } from "@/lib/admin-fetch"
import { formatAdminTime } from "@/lib/admin-time"

const { Title, Text } = Typography

interface StudioRow {
  id: string
  title: string
  status: "draft" | "review" | "approved" | "rejected" | "failed" | "archived"
  sentenceCount: number
  sourceName: string | null
  rightsBasis: "self" | "licensed" | "public-domain" | null
  takenDownAt: string | null
  takedownReason: string | null
  reviewNote: string | null
  courseId: string | null
  publishedCourseId?: string | null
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
  archived: { label: "已下架", color: "default" },
}

const RIGHTS_TEXT: Record<NonNullable<StudioRow["rightsBasis"]>, string> = {
  self: "自制素材",
  licensed: "已获授权",
  "public-domain": "公版 / 教材原文",
}

interface StudioDetail {
  project: {
    id: string
    title: string
    status: StudioRow["status"]
    sourceName: string | null
    sentenceCount: number
    rightsBasis: StudioRow["rightsBasis"]
    reviewNote: string | null
    courseId: string | null
    publishedCourseId?: string | null
    coverUrl: string | null
    takenDownAt: string | null
    takedownReason: string | null
    llmCalls: number
    cacheHit: number
    createdAt: string
    reviewedAt: string | null
    ownerName: string | null
    ownerPhone: string | null
  }
  checks: { id: string; label: string; ok: boolean; detail: string }[]
  lessons: { index: number; title: string; start: number; end: number; count: number }[]
  sentences: { index: number; english: string; chinese: string; wordCount: number; flags: string[] }[]
}

function getCourseHref(courseId: string): string {
  return "/admin/courses/" + courseId
}

function canApproveStatus(status: string): boolean {
  return status === "review" || status === "pending_review" || status === "rejected"
}

function canRejectStatus(status: string): boolean {
  return status === "review" || status === "pending_review"
}

export default function AdminStudioPage() {
  const { message } = App.useApp()
  const isMobile = useAdminMobile()
  const [filter, setFilter] = useState<string>("review")
  const url = filter ? `/api/admin/studio?status=${filter}` : "/api/admin/studio"
  const { data, loading, refetch } = useAdminFetch<{ projects: StudioRow[] }>(url)
  const [acting, setActing] = useState<string | null>(null)
  const [rejecting, setRejecting] = useState<StudioRow | null>(null)
  const [takedownRow, setTakedownRow] = useState<StudioRow | null>(null)
  const [note, setNote] = useState("")
  const [detailId, setDetailId] = useState<string | null>(null)
  const [detail, setDetail] = useState<StudioDetail | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)

  const openDetail = useCallback(
    async (projectId: string) => {
      setDetailId(projectId)
      setDetail(null)
      setDetailLoading(true)
      try {
        const res = await fetch(`/api/admin/studio/${projectId}`)
        const body = (await res.json()) as StudioDetail & { error?: string }
        if (!res.ok) {
          message.error(body.error ?? "加载失败")
          return
        }
        setDetail(body)
      } catch {
        message.error("网络异常，请重试")
      } finally {
        setDetailLoading(false)
      }
    },
    [message],
  )

  const review = useCallback(
    async (
      row: { id: string; title: string },
      action: "approve" | "reject" | "takedown",
      reason = "",
    ) => {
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
        message.success(
          action === "approve" ? "已通过并上架" : action === "reject" ? "已驳回" : "已下架",
        )
        setRejecting(null)
        setTakedownRow(null)
        setNote("")
        refetch()
        if (detailId === row.id) {
          void openDetail(row.id)
        }
      } finally {
        setActing(null)
      }
    },
    [refetch, message, detailId, openDetail],
  )

  const rows = data?.projects ?? []

  return (
    <div style={{ padding: isMobile ? 12 : 24 }}>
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
            { key: "archived", label: "已下架" },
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
            scroll={{ x: "max-content" }}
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
                title: "版权依据",
                dataIndex: "rightsBasis",
                width: 130,
                render: (v: StudioRow["rightsBasis"]) =>
                  v ? (
                    <Tag color={v === "licensed" ? "blue" : v === "self" ? "cyan" : "default"}>
                      {RIGHTS_TEXT[v]}
                    </Tag>
                  ) : (
                    <Text type="warning" style={{ fontSize: 12 }}>
                      未声明
                    </Text>
                  ),
              },
              {
                title: "状态",
                dataIndex: "status",
                width: 110,
                render: (v: StudioRow["status"]) => (
                  <Tag color={STATUS_META[v]?.color ?? "default"}>
                    {STATUS_META[v]?.label ?? v}
                  </Tag>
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
                width: 240,
                fixed: isMobile ? undefined : "right",
                render: (_v, row) => {
                  const targetCourseId = row.publishedCourseId ?? row.courseId
                  return (
                    <Space wrap>
                      <Button size="small" onClick={() => void openDetail(row.id)}>
                        查看
                      </Button>
                      {canApproveStatus(row.status) && (
                        <Button
                          type="primary"
                          size="small"
                          loading={acting === row.id}
                          onClick={() => void review(row, "approve")}
                        >
                          通过并上架
                        </Button>
                      )}
                      {canRejectStatus(row.status) && (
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
                      {row.status === "approved" && targetCourseId && (
                        <Button
                          danger
                          size="small"
                          loading={acting === row.id}
                          onClick={() => {
                            setTakedownRow(row)
                            setNote("")
                          }}
                        >
                          下架
                        </Button>
                      )}
                      {targetCourseId && (
                        <Tooltip title="点击查看已上架课程详情">
                          <Link href={getCourseHref(targetCourseId)} style={{ fontSize: 12 }}>
                            课程 #{targetCourseId.slice(0, 8)}
                          </Link>
                        </Tooltip>
                      )}
                    </Space>
                  )
                },
              },
            ]}
          />
        </Card>
      </Space>

      <Modal
        open={takedownRow !== null}
        title={`下架「${takedownRow?.title ?? ""}」`}
        okText="确认下架"
        okButtonProps={{ danger: true, loading: acting === takedownRow?.id }}
        onOk={() => takedownRow && void review(takedownRow, "takedown", note)}
        onCancel={() => setTakedownRow(null)}
      >
        <Space direction="vertical" size={8} style={{ width: "100%" }}>
          <Text type="secondary" style={{ fontSize: 12 }}>
            课程及其全部课时与句子会立刻从课程库撤下（级联软删，可在课程回收站整批恢复）；项目与审核记录保留，状态转为「已下架」。
          </Text>
          <Input.TextArea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={3}
            placeholder="写清下架原因（例如：权利人投诉；素材为他人作品）"
          />
        </Space>
      </Modal>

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

      <Drawer
        open={detailId !== null}
        onClose={() => {
          setDetailId(null)
          setDetail(null)
        }}
        width={isMobile ? "100%" : 780}
        title={detail ? `课程详情 · ${detail.project.title}` : "课程详情"}
        footer={
          detail ? (
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
              <div>
                {(detail.project.publishedCourseId ?? detail.project.courseId) && (
                  <Link
                    href={getCourseHref(
                      (detail.project.publishedCourseId ?? detail.project.courseId)!,
                    )}
                  >
                    跳转至课程管理详情
                  </Link>
                )}
              </div>
              <Space>
                <Button
                  onClick={() => {
                    setDetailId(null)
                    setDetail(null)
                  }}
                >
                  关闭
                </Button>
                {canRejectStatus(detail.project.status) && (
                  <Button
                    danger
                    onClick={() => {
                      setRejecting({
                        ...(detail.project as unknown as StudioRow),
                      })
                      setNote("")
                    }}
                  >
                    驳回
                  </Button>
                )}
                {canApproveStatus(detail.project.status) && (
                  <Button
                    type="primary"
                    loading={acting === detail.project.id}
                    onClick={() =>
                      void review(
                        { id: detail.project.id, title: detail.project.title },
                        "approve",
                      )
                    }
                  >
                    通过并上架
                  </Button>
                )}
                {detail.project.status === "approved" && detail.project.courseId && (
                  <Button
                    danger
                    loading={acting === detail.project.id}
                    onClick={() => {
                      setTakedownRow({
                        ...(detail.project as unknown as StudioRow),
                      })
                      setNote("")
                    }}
                  >
                    下架
                  </Button>
                )}
              </Space>
            </div>
          ) : null
        }
      >
        {detailLoading || !detail ? (
          <div style={{ padding: 48, textAlign: "center" }}>
            <Spin />
          </div>
        ) : (
          <Space direction="vertical" size={16} style={{ width: "100%" }}>
            <div
              style={{
                display: "flex",
                flexDirection: isMobile ? "column" : "row",
                gap: 16,
                alignItems: "flex-start",
              }}
            >
              <div style={{ flex: isMobile ? "none" : "0 0 200px", width: isMobile ? "100%" : 200 }}>
                {detail.project.coverUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={detail.project.coverUrl}
                    alt="课程封面"
                    style={{
                      width: "100%",
                      aspectRatio: "16 / 9",
                      objectFit: "cover",
                      borderRadius: 8,
                      border: "1px solid #f0f0f0",
                    }}
                  />
                ) : (
                  <div
                    style={{
                      width: "100%",
                      aspectRatio: "16 / 9",
                      display: "grid",
                      placeItems: "center",
                      borderRadius: 8,
                      border: "1px dashed #d9d9d9",
                      color: "#999",
                      fontSize: 12,
                    }}
                  >
                    默认封面
                  </div>
                )}
              </div>
              <Descriptions
                column={1}
                size="small"
                style={{ flex: 1, minWidth: 0, width: "100%" }}
                items={[
                  {
                    key: "status",
                    label: "状态",
                    children: (
                      <Tag color={STATUS_META[detail.project.status]?.color ?? "default"}>
                        {STATUS_META[detail.project.status]?.label ?? detail.project.status}
                      </Tag>
                    ),
                  },
                  {
                    key: "owner",
                    label: "作者",
                    children: `${detail.project.ownerName ?? "—"}${
                      detail.project.ownerPhone ? ` · ${detail.project.ownerPhone}` : ""
                    }`,
                  },
                  {
                    key: "rights",
                    label: "版权依据",
                    children: detail.project.rightsBasis ? (
                      RIGHTS_TEXT[detail.project.rightsBasis]
                    ) : (
                      <Text type="warning">未声明</Text>
                    ),
                  },
                  {
                    key: "size",
                    label: "篇幅",
                    children: `${detail.sentences.length} 句 · ${detail.lessons.length} 个课时`,
                  },
                  { key: "source", label: "素材来源", children: detail.project.sourceName ?? "—" },
                  {
                    key: "createdAt",
                    label: "提交时间",
                    children: formatAdminTime(detail.project.createdAt),
                  },
                  {
                    key: "reviewedAt",
                    label: "审核时间",
                    children: detail.project.reviewedAt
                      ? formatAdminTime(detail.project.reviewedAt)
                      : "—",
                  },
                  { key: "note", label: "审核意见", children: detail.project.reviewNote ?? "—" },
                  {
                    key: "takedown",
                    label: "下架记录",
                    children: detail.project.takenDownAt
                      ? `${formatAdminTime(detail.project.takenDownAt)}${
                          detail.project.takedownReason ? ` · ${detail.project.takedownReason}` : ""
                        }`
                      : "—",
                  },
                ]}
              />
            </div>

            <Card size="small" title="质量关卡（与作者提交时的判定一致）">
              <Space direction="vertical" size={4} style={{ width: "100%" }}>
                {detail.checks.map((c) => (
                  <div
                    key={c.id}
                    style={{ display: "flex", gap: 8, alignItems: "baseline", flexWrap: "wrap" }}
                  >
                    <Tag
                      color={c.ok ? "green" : "red"}
                      style={{ minWidth: 52, textAlign: "center", marginInlineEnd: 0 }}
                    >
                      {c.ok ? "通过" : "未过"}
                    </Tag>
                    <Text>{c.label}</Text>
                    <Text type="secondary" style={{ fontSize: 12 }}>
                      {c.detail}
                    </Text>
                  </div>
                ))}
              </Space>
            </Card>

            <Card size="small" title={`课时分组（${detail.lessons.length} 个课时）`}>
              <Table
                size="small"
                rowKey="index"
                pagination={false}
                scroll={{ x: "max-content" }}
                dataSource={detail.lessons}
                columns={[
                  {
                    title: "#",
                    dataIndex: "index",
                    width: 56,
                    render: (v: number) => <Text type="secondary">{v + 1}</Text>,
                  },
                  { title: "课时标题", dataIndex: "title" },
                  {
                    title: "句子范围",
                    width: 140,
                    render: (_v, r) => (
                      <Text type="secondary">
                        第 {r.start + 1}–{r.end + 1} 句
                      </Text>
                    ),
                  },
                  { title: "句数", dataIndex: "count", width: 80 },
                ]}
              />
            </Card>

            <Card size="small" title={`句子（${detail.sentences.length} 句）`}>
              <div style={{ maxHeight: 460, overflow: "auto", paddingRight: 8 }}>
                {detail.sentences.map((s) => (
                  <div
                    key={s.index}
                    style={{
                      display: "grid",
                      gridTemplateColumns: isMobile
                        ? "32px minmax(0,1fr)"
                        : "40px minmax(0,1fr) minmax(0,1fr)",
                      gap: 12,
                      padding: "8px 0",
                      borderBottom: "1px solid #f5f5f5",
                    }}
                  >
                    <Text type="secondary">{s.index + 1}</Text>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ wordBreak: "break-word" }}>{s.english}</div>
                      {isMobile && (
                        <div style={{ color: "#666", wordBreak: "break-word", marginTop: 4 }}>
                          {s.chinese}
                        </div>
                      )}
                      {s.flags.length > 0 && (
                        <Space size={4} wrap style={{ marginTop: 4 }}>
                          {s.flags.map((f) => (
                            <Tag key={f} color="orange" style={{ marginInlineEnd: 0 }}>
                              {f}
                            </Tag>
                          ))}
                        </Space>
                      )}
                    </div>
                    {!isMobile && (
                      <div style={{ color: "#666", wordBreak: "break-word" }}>{s.chinese}</div>
                    )}
                  </div>
                ))}
              </div>
            </Card>
          </Space>
        )}
      </Drawer>
    </div>
  )
}
