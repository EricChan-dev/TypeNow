"use client"

import { useEffect, useRef, useState } from "react"
import {
  Alert,
  App,
  Button,
  Card,
  Descriptions,
  Input,
  InputNumber,
  Modal,
  Popconfirm,
  Select,
  Space,
  Spin,
  Table,
  Tag,
  Typography,
} from "antd"
import { useParams } from "next/navigation"
import Link from "next/link"
import { eventLabel } from "@/lib/analytics-events"
import { describeSignupSource } from "@/lib/signup-source"
import { useAdminFetch } from "@/lib/admin-fetch"
import { listUrl } from "@/lib/admin-links"
import { formatAdminTime } from "@/lib/admin-time"
import { UserLearningOverview } from "@/components/admin/UserLearningOverview"
import { CopyPhoneButton } from "@/components/admin/CopyPhoneButton"

const { Title, Text } = Typography

interface UserStats {
  practiceCount: number
  eventCount: number
  paidOrderCount: number
  revenueFen: number
  activeSubscriptions: number
  firstEventAt: string | null
  lastEventAt: string | null
}

interface EventRow {
  id: number
  eventType: string
  pageUrl: string | null
  sessionId: string | null
  properties: Record<string, unknown> | null
  createdAt: string
}

const EVENT_COLORS: Record<string, string> = {
  login_success: "green",
  course_open: "blue",
  lesson_start: "blue",
  practice_complete: "purple",
  trial_claimed: "gold",
  paywall_shown: "orange",
  click_subscribe: "orange",
  subscribe_pay_success: "green",
}

function addDaysFromNowOrExpiry(currentExpires: unknown, days: number): string {
  const now = Date.now()
  const existingMs =
    typeof currentExpires === "string" || currentExpires instanceof Date
      ? new Date(currentExpires).getTime()
      : NaN
  const baseMs = Number.isFinite(existingMs) && existingMs > now ? existingMs : now
  const next = new Date(baseMs + days * 24 * 60 * 60 * 1000)
  return formatAdminTime(next)
}

export default function UserShow() {
  const { message, modal } = App.useApp()
  const params = useParams()
  const id = params?.id as string
  const [eventFilter, setEventFilter] = useState<string>("")
  const [eventPage, setEventPage] = useState(1)
  const [eventPageSize, setEventPageSize] = useState(30)
  const [partnerBusy, setPartnerBusy] = useState(false)
  const [noteEdit, setNoteEdit] = useState<string | null>(null)
  const [noteBusy, setNoteBusy] = useState(false)

  // 会员与权限管理弹窗
  const [permOpen, setPermOpen] = useState(false)
  const [permBusy, setPermBusy] = useState(false)
  const [proDraft, setProDraft] = useState<0 | 1>(0)
  const [expiresDraft, setExpiresDraft] = useState("")
  const [levelDraft, setLevelDraft] = useState<number>(1)
  const [roleDraft, setRoleDraft] = useState<"user" | "admin">("user")

  const {
    data: userData,
    error: userError,
    loading,
    refetch: refetchUser,
  } = useAdminFetch<{ data: Record<string, unknown> | null }>(id ? `/api/admin/users/${id}` : null)

  const { data: eventData, refetch: refetchEvents } = useAdminFetch<{
    data: EventRow[]
    total: number
  }>(
    id
      ? `/api/admin/users/${id}/events?page=${eventPage}&pageSize=${eventPageSize}${
          eventFilter ? `&event=${encodeURIComponent(eventFilter)}` : ""
        }`
      : null,
  )

  const record = userData?.data ?? null
  const stats = (record?.stats ?? null) as UserStats | null
  const events = eventData?.data ?? []
  const eventsTotal = eventData?.total ?? 0
  const serverNote = (record?.adminNote as string | null) ?? ""
  const noteValue = noteEdit ?? serverNote

  const refetchAllRef = useRef<() => void>(() => {})
  useEffect(() => {
    refetchAllRef.current = () => {
      refetchUser()
      refetchEvents()
    }
  }, [refetchUser, refetchEvents])

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === "visible") refetchAllRef.current()
    }
    document.addEventListener("visibilitychange", onVisibility)
    return () => document.removeEventListener("visibilitychange", onVisibility)
  }, [])

  const togglePartner = async (userId: string, next: boolean) => {
    setPartnerBusy(true)
    try {
      const res = await fetch(`/api/admin/users/${userId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isPartner: next }),
      })
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null
        message.error(body?.error || "操作失败")
        return
      }
      message.success(next ? "已开通推广资格" : "已取消推广资格")
      refetchUser()
    } catch {
      message.error("网络异常，请重试")
    } finally {
      setPartnerBusy(false)
    }
  }

  const saveNote = async () => {
    if (noteEdit === null) return
    const trimmed = noteEdit.trim()
    setNoteBusy(true)
    try {
      const res = await fetch(`/api/admin/users/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ adminNote: trimmed === "" ? null : trimmed }),
      })
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null
        message.error(body?.error || "保存失败")
        return
      }
      message.success(trimmed === "" ? "备注已清空" : "备注已保存")
      setNoteEdit(trimmed)
      refetchUser()
    } catch {
      message.error("网络异常，请重试")
    } finally {
      setNoteBusy(false)
    }
  }

  const openPermModal = () => {
    if (!record) return
    setProDraft(record.isPro ? 1 : 0)
    setExpiresDraft(record.proExpires ? formatAdminTime(record.proExpires) : "")
    setLevelDraft(Number(record.level ?? 1))
    setRoleDraft(record.role === "admin" ? "admin" : "user")
    setPermOpen(true)
  }

  const applyPresetDays = (days: number) => {
    setProDraft(1)
    setExpiresDraft(addDaysFromNowOrExpiry(record?.proExpires, days))
  }

  const submitPermChanges = () => {
    if (!record) return
    let parsedExpires: string | null = null
    if (proDraft === 1) {
      const raw = expiresDraft.trim()
      if (!raw) {
        message.warning("开通或顺延会员时必须填写到期时间")
        return
      }
      // 无时区的墙上时间按上海时间解析，统一转 ISO 提交给后端
      const normalized = /[zZ]|[+-]\d{2}:?\d{2}$/.test(raw)
        ? raw
        : `${raw.replace(" ", "T")}+08:00`
      const d = new Date(normalized)
      if (Number.isNaN(d.getTime())) {
        message.warning("到期时间格式无效，请按 YYYY-MM-DD HH:MM:SS 输入")
        return
      }
      parsedExpires = d.toISOString()
    }

    const roleChanging = roleDraft !== (record.role === "admin" ? "admin" : "user")
    modal.confirm({
      title: roleChanging ? "确认变更用户权限与角色？" : "确认保存会员与等级设置？",
      content: roleChanging
        ? `即将把该用户角色调整为「${roleDraft === "admin" ? "管理员" : "普通用户"}」，并同步更新会员与等级设置。`
        : proDraft === 1
          ? `会员将设为有效，到期时间：${expiresDraft.trim()}，等级：Lv.${levelDraft}`
          : `将取消该用户的会员状态（proExpires 清空），等级：Lv.${levelDraft}`,
      okButtonProps: roleChanging || proDraft === 0 ? { danger: true } : undefined,
      onOk: async () => {
        setPermBusy(true)
        try {
          const res = await fetch(`/api/admin/users/${id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              isPro: proDraft,
              proExpires: proDraft === 1 ? parsedExpires : null,
              level: levelDraft,
              role: roleDraft,
            }),
          })
          const body = (await res.json().catch(() => null)) as { error?: string } | null
          if (!res.ok) {
            message.error(body?.error || "保存失败")
            throw new Error("perm_update_failed")
          }
          message.success("会员与权限设置已更新")
          setPermOpen(false)
          refetchUser()
        } finally {
          setPermBusy(false)
        }
      },
    })
  }

  if (loading) return <Spin size="large" style={{ display: "block", margin: "100px auto" }} />
  if (userError) {
    return (
      <Alert
        type="error"
        showIcon
        message="加载用户详情失败"
        description={userError}
        action={
          <Button size="small" onClick={refetchUser}>
            重试
          </Button>
        }
      />
    )
  }
  if (!record) return <Title level={4}>用户不存在</Title>

  const userIdStr = String(record.id)

  const eventColumns = [
    {
      title: "事件",
      dataIndex: "eventType",
      key: "eventType",
      width: 190,
      render: (t: string) => (
        <Space size={4}>
          <Tag color={EVENT_COLORS[t] ?? "default"}>{eventLabel(t)}</Tag>
          {eventFilter === t ? null : (
            <a
              style={{ fontSize: 12 }}
              title={`只看「${eventLabel(t)}」`}
              onClick={() => {
                setEventFilter(t)
                setEventPage(1)
              }}
            >
              只看
            </a>
          )}
        </Space>
      ),
    },
    {
      title: "页面",
      dataIndex: "pageUrl",
      key: "pageUrl",
      width: 240,
      ellipsis: true,
      render: (u: string | null) => u || "—",
    },
    {
      title: "属性",
      dataIndex: "properties",
      key: "properties",
      width: 420,
      ellipsis: true,
      render: (p: Record<string, unknown> | null) => {
        if (!p || Object.keys(p).length === 0) return <Text type="secondary">—</Text>
        const s = JSON.stringify(p)
        return <Text code style={{ fontSize: 12 }}>{s.length > 90 ? s.slice(0, 90) + "…" : s}</Text>
      },
    },
    {
      title: "时间",
      dataIndex: "createdAt",
      key: "createdAt",
      width: 170,
      fixed: "right" as const,
      render: (d: string) => (d ? formatAdminTime(d) : "—"),
    },
  ]

  return (
    <div>
      <Space
        wrap
        style={{ width: "100%", justifyContent: "space-between", marginBottom: 16 }}
      >
        <Title level={4} style={{ margin: 0 }}>
          用户详情
        </Title>
        <Space wrap size={8}>
          <Link href={listUrl("/admin/practice", [{ field: "userId", value: userIdStr }])}>
            <Button size="small">查看练习记录</Button>
          </Link>
          <Link href={listUrl("/admin/payments", [{ field: "userId", value: userIdStr }])}>
            <Button size="small">查看支付订单</Button>
          </Link>
          <Link href={listUrl("/admin/subscriptions", [{ field: "userId", value: userIdStr }])}>
            <Button size="small">查看订阅记录</Button>
          </Link>
          <Link href={`/admin/ai-chats?userId=${encodeURIComponent(userIdStr)}`}>
            <Button size="small">查看 AI 对话</Button>
          </Link>
        </Space>
      </Space>

      {/* 关键指标 */}
      <Card size="small" style={{ marginBottom: 16 }}>
        <Text type="secondary">行为概览</Text>
        <Descriptions
          column={{ xs: 1, sm: 2, lg: 4 }}
          size="small"
          style={{ marginTop: 8 }}
        >
          <Descriptions.Item label="练习句数">{stats?.practiceCount ?? 0}</Descriptions.Item>
          <Descriptions.Item label="埋点记录">{stats?.eventCount ?? 0}</Descriptions.Item>
          <Descriptions.Item label="已付订单">{stats?.paidOrderCount ?? 0}</Descriptions.Item>
          <Descriptions.Item label="累计支付">
            ¥{((stats?.revenueFen ?? 0) / 100).toFixed(2)}
          </Descriptions.Item>
          <Descriptions.Item label="有效订阅">{stats?.activeSubscriptions ?? 0}</Descriptions.Item>
          <Descriptions.Item label="首次埋点">
            {stats?.firstEventAt ? formatAdminTime(stats.firstEventAt) : "从未上报"}
          </Descriptions.Item>
          <Descriptions.Item label="最后埋点">
            {stats?.lastEventAt ? formatAdminTime(stats.lastEventAt) : "从未上报"}
          </Descriptions.Item>
          <Descriptions.Item label="关联订单">
            <Link href={listUrl("/admin/payments", [{ field: "userId", value: userIdStr }])}>
              按用户 ID 查订单
            </Link>
          </Descriptions.Item>
        </Descriptions>
      </Card>

      {/* 内部备注 */}
      <Card
        size="small"
        title="内部备注"
        style={{ marginBottom: 16 }}
        extra={
          <Text type="secondary" style={{ fontSize: 12 }}>
            仅后台可见，用户端不展示
          </Text>
        }
      >
        <Input.TextArea
          value={noteValue}
          onChange={(e) => setNoteEdit(e.target.value)}
          placeholder="例如：2026-11-20 小红书渠道谈下来的，反馈过视频加载慢；到期前回访一次"
          autoSize={{ minRows: 2, maxRows: 6 }}
          maxLength={500}
          showCount
          disabled={noteBusy}
        />
        <Space style={{ marginTop: 8 }} wrap>
          <Button
            type="primary"
            size="small"
            loading={noteBusy}
            disabled={noteEdit === null || noteEdit.trim() === serverNote}
            onClick={() => void saveNote()}
          >
            保存备注
          </Button>
          {noteEdit !== null ? (
            <Button size="small" disabled={noteBusy} onClick={() => setNoteEdit(null)}>
              取消
            </Button>
          ) : null}
          {noteEdit !== null && noteEdit.trim() !== serverNote ? (
            <Text type="warning" style={{ fontSize: 12 }}>
              有未保存的修改
            </Text>
          ) : null}
        </Space>
      </Card>

      {/* 会员与权限管理 */}
      <Card
        size="small"
        title="会员与权限管理"
        style={{ marginBottom: 16 }}
        extra={
          <Button type="primary" size="small" onClick={openPermModal}>
            调整会员 / 等级 / 角色
          </Button>
        }
      >
        <Space wrap size={16}>
          <span>
            当前会员：
            {record.isPro ? (
              <Tag color="blue" style={{ marginLeft: 6 }}>
                PRO（至 {record.proExpires ? formatAdminTime(record.proExpires) : "永久"}）
              </Tag>
            ) : record.isProFlagged ? (
              <Tag color="default" style={{ marginLeft: 6 }}>
                已过期（标记未回收）
              </Tag>
            ) : (
              <Tag style={{ marginLeft: 6 }}>免费用户</Tag>
            )}
          </span>
          <span>
            等级：<b>Lv.{(record.level as number) || 1}</b>
          </span>
          <span>
            系统角色：
            {record.role === "admin" ? (
              <Tag color="purple" style={{ marginLeft: 6 }}>
                管理员
              </Tag>
            ) : (
              <Tag style={{ marginLeft: 6 }}>普通用户</Tag>
            )}
          </span>
        </Space>
      </Card>

      <UserLearningOverview userId={id} />

      {/* 基础资料 */}
      <Card style={{ marginBottom: 16 }}>
        <Descriptions bordered column={{ xs: 1, sm: 2 }}>
          <Descriptions.Item label="推广资格" span={2}>
            <Space wrap>
              {record.isPartner ? <Tag color="gold">合伙人</Tag> : <Tag>非合伙人</Tag>}
              <Popconfirm
                title={record.isPartner ? "确认取消该用户的推广资格？" : "确认免费开通该用户的推广资格？"}
                description={
                  record.isPartner
                    ? "取消后该用户后续邀请不再产生新佣金。"
                    : "开通后将自动补齐唯一邀请码并记录生效时间。"
                }
                okText="确认"
                cancelText="取消"
                onConfirm={() => void togglePartner(userIdStr, !record.isPartner)}
              >
                <Button size="small" loading={partnerBusy}>
                  {record.isPartner ? "取消推广资格" : "免费开通推广资格"}
                </Button>
              </Popconfirm>
              <Text type="secondary" style={{ fontSize: 12 }}>
                免费通道申请可在「订阅管理 → 推广资格申请」统一审批
              </Text>
            </Space>
          </Descriptions.Item>
          <Descriptions.Item label="昵称">{(record.name as string) || "-"}</Descriptions.Item>
          <Descriptions.Item label="手机">
            {record.phoneMasked ? (
              <Space size={0}>
                <span style={{ fontFamily: "monospace" }}>{record.phoneMasked as string}</span>
                <CopyPhoneButton userId={id} />
              </Space>
            ) : (
              "（未绑定）"
            )}
          </Descriptions.Item>
          <Descriptions.Item label="等级">{(record.level as number) || 1}</Descriptions.Item>
          <Descriptions.Item label="总分">{(record.totalScore as number) || 0}</Descriptions.Item>
          <Descriptions.Item label="钻石">{(record.diamonds as number) || 0}</Descriptions.Item>
          <Descriptions.Item label="金币">{(record.coins as number) || 0}</Descriptions.Item>
          <Descriptions.Item label="邀请码">{(record.inviteCode as string) || "-"}</Descriptions.Item>
          <Descriptions.Item label="上级（邀请人）">
            {(() => {
              const up = record.upline as
                | { id: string; name: string; phoneMasked: string | null; isPartner: boolean }
                | null
              if (!up) return <Text type="secondary">无（自然注册 / 扫码进入）</Text>
              return (
                <Space size={6} wrap>
                  <Link href={`/admin/users/${up.id}`} style={{ color: "#4F46E5" }}>
                    {up.name}
                  </Link>
                  {up.phoneMasked ? <Text type="secondary">{up.phoneMasked}</Text> : null}
                  {up.isPartner ? <Tag color="gold">合伙人</Tag> : null}
                </Space>
              )
            })()}
          </Descriptions.Item>
          <Descriptions.Item label="归属绑定时间">
            {record.referredAt ? formatAdminTime(record.referredAt as string) : "-"}
          </Descriptions.Item>
          <Descriptions.Item label="直属下级">
            {(() => {
              const n = Number(record.downlineCount ?? 0)
              return n ? <Text strong>{n} 人</Text> : <Text type="secondary">0 人</Text>
            })()}
          </Descriptions.Item>
          <Descriptions.Item label="会员状态">
            {record.isPro ? (
              <Tag color="blue">PRO</Tag>
            ) : record.isProFlagged ? (
              <Tag color="default">已过期（标记未回收）</Tag>
            ) : (
              <Tag>免费用户</Tag>
            )}
          </Descriptions.Item>
          <Descriptions.Item label="会员到期">
            {record.proExpires ? formatAdminTime(record.proExpires) : "-"}
          </Descriptions.Item>
          <Descriptions.Item label="体验会员领取">
            {record.trialClaimedAt ? formatAdminTime(record.trialClaimedAt) : "未领取"}
          </Descriptions.Item>
          <Descriptions.Item label="微信绑定">
            {record.wechatOpenid ? <Tag color="green">已绑定</Tag> : <Tag>未绑定</Tag>}
          </Descriptions.Item>
          <Descriptions.Item label="角色">
            {record.role === "admin" ? <Tag color="purple">管理员</Tag> : <Tag>用户</Tag>}
          </Descriptions.Item>
          <Descriptions.Item label="注册时间">
            {record.createdAt ? formatAdminTime(record.createdAt) : "-"}
          </Descriptions.Item>
          <Descriptions.Item label="注册来源" span={2}>
            <Space direction="vertical" size={2} style={{ width: "100%" }}>
              <span>{describeSignupSource(record.signupChannel as string, record.signupSource)}</span>
              {record.signupSource ? (
                <Text type="secondary" style={{ fontSize: 12 }}>
                  {JSON.stringify(record.signupSource)}
                </Text>
              ) : (
                <Text type="secondary" style={{ fontSize: 12 }}>
                  该用户注册于来源归因上线之前（迁移 00023），没有记录
                </Text>
              )}
            </Space>
          </Descriptions.Item>
        </Descriptions>
      </Card>

      {/* 埋点时间线 */}
      <Card
        title={
          <Space size={8}>
            <span>埋点记录</span>
            <Text type="secondary" style={{ fontSize: 12, fontWeight: 400 }}>
              共 {eventFilter ? eventsTotal : (eventsTotal || stats?.eventCount || 0)} 条
              {eventFilter ? ` · 仅「${eventLabel(eventFilter)}」` : ""}
            </Text>
          </Space>
        }
        extra={
          <Space size={12}>
            {eventFilter ? (
              <a
                onClick={() => {
                  setEventFilter("")
                  setEventPage(1)
                }}
              >
                清除筛选
              </a>
            ) : null}
            <a onClick={refetchEvents}>刷新</a>
          </Space>
        }
      >
        <Table
          columns={eventColumns}
          dataSource={events}
          rowKey="id"
          size="small"
          pagination={{
            current: eventPage,
            pageSize: eventPageSize,
            total: eventsTotal,
            showSizeChanger: true,
            pageSizeOptions: [20, 30, 50, 100],
            onChange: (p: number, ps: number) => {
              setEventPage(ps !== eventPageSize ? 1 : p)
              setEventPageSize(ps)
            },
          }}
          locale={{ emptyText: eventFilter ? "该事件没有记录" : "该用户还没有埋点记录" }}
          scroll={{ x: "max-content" }}
        />
      </Card>

      <Modal
        open={permOpen}
        title="会员与权限管理"
        okText="保存修改"
        cancelText="取消"
        confirmLoading={permBusy}
        onOk={submitPermChanges}
        onCancel={() => {
          if (!permBusy) setPermOpen(false)
        }}
        destroyOnHidden
      >
        <Space direction="vertical" size={14} style={{ width: "100%" }}>
          <div>
            <Text strong>快捷会员顺延预设</Text>
            <div style={{ marginTop: 8 }}>
              <Space wrap>
                <Button size="small" onClick={() => applyPresetDays(7)}>
                  +7天
                </Button>
                <Button size="small" onClick={() => applyPresetDays(30)}>
                  +30天
                </Button>
                <Button size="small" onClick={() => applyPresetDays(90)}>
                  +90天
                </Button>
                <Button size="small" onClick={() => applyPresetDays(365)}>
                  +365天
                </Button>
                <Button
                  size="small"
                  danger
                  onClick={() => {
                    setProDraft(0)
                    setExpiresDraft("")
                  }}
                >
                  取消会员
                </Button>
              </Space>
            </div>
          </div>

          <div>
            <Text strong>会员状态与自定义到期日（北京时间）</Text>
            <Space style={{ marginTop: 8, width: "100%" }} wrap>
              <Select
                style={{ width: 130 }}
                value={proDraft}
                onChange={(v) => setProDraft(v)}
                options={[
                  { value: 1, label: "PRO 会员" },
                  { value: 0, label: "免费用户" },
                ]}
              />
              <Input
                style={{ width: 240 }}
                disabled={proDraft === 0}
                value={expiresDraft}
                onChange={(e) => setExpiresDraft(e.target.value)}
                placeholder="YYYY-MM-DD HH:MM:SS"
              />
            </Space>
          </div>

          <div>
            <Text strong>学习等级（0 ~ 1000）</Text>
            <div style={{ marginTop: 8 }}>
              <InputNumber
                min={0}
                max={1000}
                precision={0}
                value={levelDraft}
                onChange={(v) => setLevelDraft(typeof v === "number" ? v : 1)}
              />
            </div>
          </div>

          <div>
            <Text strong>后台角色权限</Text>
            <div style={{ marginTop: 8 }}>
              <Select
                style={{ width: 180 }}
                value={roleDraft}
                onChange={(v) => setRoleDraft(v)}
                options={[
                  { value: "user", label: "普通用户" },
                  { value: "admin", label: "系统管理员" },
                ]}
              />
            </div>
          </div>
        </Space>
      </Modal>
    </div>
  )
}
