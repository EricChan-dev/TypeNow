"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import {
  Alert,
  App,
  Avatar,
  Badge,
  Button,
  Card,
  Col,
  Descriptions,
  Empty,
  Input,
  InputNumber,
  Modal,
  Pagination,
  Popconfirm,
  Popover,
  Row,
  Segmented,
  Select,
  Space,
  Spin,
  Statistic,
  Table,
  Tag,
  Timeline,
  Tooltip,
  Typography,
} from "antd"
import { useParams } from "next/navigation"
import Link from "next/link"
import {
  EVENT_CATEGORIES,
  EVENT_CATEGORY_LABELS,
  eventLabel,
  type EventCategory,
} from "@/lib/analytics-events"
import { describeSignupSource } from "@/lib/signup-source"
import { useAdminFetch } from "@/lib/admin-fetch"
import { listUrl } from "@/lib/admin-links"
import { formatAdminTime } from "@/lib/admin-time"
import {
  EVENT_CATEGORY_COLORS,
  buildUserJourney,
  formatDurationMs,
  formatEventPage,
  formatEventProperties,
  formatRelativeTime,
  getEventCategory,
  getEventCategoryLabel,
  getEventDescription,
  getUserStageBadge,
} from "@/lib/admin-event-format"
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

interface ResolvedEventEntities {
  course?: { id: string; title: string }
  lesson?: { id: string; courseId: string; title: string; sortOrder: number }
  sentence?: { id: string; lessonId: string; sortOrder: number; english: string; chinese: string }
}

interface EventRow {
  id: number
  eventType: string
  pageUrl: string | null
  sessionId: string | null
  properties: Record<string, unknown> | null
  createdAt: string
  resolved?: ResolvedEventEntities
}

function truncateText(s: string, max = 32): string {
  const clean = s.trim()
  return clean.length > max ? `${clean.slice(0, max)}…` : clean
}

/** 渲染埋点关联的课程 / 课时 / 句子可点击跳转胶囊（明细表与时间轴共用）。 */
function EventEntityLinks({ resolved }: { resolved?: ResolvedEventEntities }) {
  if (!resolved || (!resolved.course && !resolved.lesson && !resolved.sentence)) return null
  return (
    <Space size={[4, 4]} wrap>
      {resolved.course ? (
        <Tooltip title={`点击进入课程详情：${resolved.course.title}`}>
          <Link href={`/admin/courses/${resolved.course.id}`} style={{ textDecoration: "none" }}>
            <Tag
              color="blue"
              style={{ marginInlineEnd: 0, fontSize: 11.5, lineHeight: "18px", cursor: "pointer" }}
            >
              课程：{truncateText(resolved.course.title, 22)} ↗
            </Tag>
          </Link>
        </Tooltip>
      ) : null}
      {resolved.lesson ? (
        <Tooltip title={`点击编辑课时：第 ${resolved.lesson.sortOrder + 1} 课 · ${resolved.lesson.title}`}>
          <Link href={`/admin/lessons/${resolved.lesson.id}/edit`} style={{ textDecoration: "none" }}>
            <Tag
              color="purple"
              style={{ marginInlineEnd: 0, fontSize: 11.5, lineHeight: "18px", cursor: "pointer" }}
            >
              课时：第{resolved.lesson.sortOrder + 1}课 {truncateText(resolved.lesson.title, 18)} ↗
            </Tag>
          </Link>
        </Tooltip>
      ) : null}
      {resolved.sentence ? (
        <Tooltip
          title={
            <div style={{ maxWidth: 320 }}>
              <div style={{ fontWeight: 600 }}>点击编辑第 {resolved.sentence.sortOrder + 1} 句</div>
              <div style={{ marginTop: 4 }}>{resolved.sentence.english}</div>
              {resolved.sentence.chinese ? (
                <div style={{ marginTop: 2, opacity: 0.85 }}>{resolved.sentence.chinese}</div>
              ) : null}
            </div>
          }
        >
          <Link href={`/admin/sentences/${resolved.sentence.id}/edit`} style={{ textDecoration: "none" }}>
            <Tag
              color="cyan"
              style={{ marginInlineEnd: 0, fontSize: 11.5, lineHeight: "18px", cursor: "pointer" }}
            >
              句子：#{resolved.sentence.sortOrder + 1} {truncateText(resolved.sentence.english, 26)} ↗
            </Tag>
          </Link>
        </Tooltip>
      ) : null}
    </Space>
  )
}

interface EventsResponse {
  data: EventRow[]
  total: number
  eventCounts?: Record<string, number>
  categoryCounts?: Record<EventCategory, number>
}

const EVENT_COLORS: Record<string, string> = {
  login_success: "green",
  register_success: "green",
  course_open: "blue",
  lesson_start: "blue",
  lesson_exit: "cyan",
  practice_complete: "purple",
  trial_claimed: "gold",
  paywall_shown: "orange",
  click_subscribe: "orange",
  subscribe_pay_success: "green",
}

const TIMELINE_DOT_COLORS: Record<EventCategory | "other", string> = {
  traffic: "#0891b2",
  account: "#2563eb",
  learning: "#7c3aed",
  payment: "#d97706",
  other: "#64748b",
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

function formatGapBetween(newerIso: string, olderIso: string): string | null {
  const diff = new Date(newerIso).getTime() - new Date(olderIso).getTime()
  if (!Number.isFinite(diff) || diff < 30 * 60 * 1000) return null
  return formatDurationMs(diff)
}

export default function UserShow() {
  const { message, modal } = App.useApp()
  const params = useParams()
  const id = params?.id as string
  const [eventFilter, setEventFilter] = useState<string>("")
  const [categoryFilter, setCategoryFilter] = useState<EventCategory | "">("")
  const [eventViewMode, setEventViewMode] = useState<"table" | "timeline">("table")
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

  const eventsUrl = id
    ? `/api/admin/users/${id}/events?page=${eventPage}&pageSize=${eventPageSize}${
        eventFilter
          ? `&event=${encodeURIComponent(eventFilter)}`
          : categoryFilter
            ? `&category=${encodeURIComponent(categoryFilter)}`
            : ""
      }`
    : null

  const {
    data: eventData,
    loading: eventsLoading,
    refetch: refetchEvents,
  } = useAdminFetch<EventsResponse>(eventsUrl)

  const record = userData?.data ?? null
  const stats = (record?.stats ?? null) as UserStats | null
  const events = eventData?.data ?? []
  const eventsTotal = eventData?.total ?? 0
  const eventCounts = useMemo(() => eventData?.eventCounts ?? {}, [eventData?.eventCounts])
  const categoryCounts = eventData?.categoryCounts
  const serverNote = (record?.adminNote as string | null) ?? ""
  const noteValue = noteEdit ?? serverNote

  const topEventTypes = useMemo(
    () =>
      Object.entries(eventCounts)
        .filter(([, count]) => count > 0)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 10),
    [eventCounts],
  )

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
  const displayName = (record.name as string) || "（未命名）"
  const stage = getUserStageBadge({
    paidOrderCount: stats?.paidOrderCount ?? 0,
    isPro: Boolean(record.isPro),
    practiceCount: stats?.practiceCount ?? 0,
    eventCount: stats?.eventCount ?? 0,
  })
  const journey = buildUserJourney({
    createdAt: record.createdAt as string | null,
    practiceCount: stats?.practiceCount ?? 0,
    paidOrderCount: stats?.paidOrderCount ?? 0,
    revenueFen: stats?.revenueFen ?? 0,
    trialClaimedAt: record.trialClaimedAt as string | null,
    eventCounts,
  })
  const totalAllEvents = stats?.eventCount ?? eventsTotal

  const eventColumns = [
    {
      title: "事件",
      dataIndex: "eventType",
      key: "eventType",
      width: 225,
      render: (t: string) => {
        const cat = getEventCategory(t)
        const desc = getEventDescription(t)
        return (
          <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
            <Space size={4} wrap>
              <Tooltip title={desc ?? t}>
                <Tag color={EVENT_COLORS[t] ?? EVENT_CATEGORY_COLORS[cat]} style={{ marginInlineEnd: 0 }}>
                  {eventLabel(t)}
                </Tag>
              </Tooltip>
              {eventFilter === t ? null : (
                <a
                  style={{ fontSize: 12 }}
                  title={`只看「${eventLabel(t)}」`}
                  onClick={() => {
                    setCategoryFilter("")
                    setEventFilter(t)
                    setEventPage(1)
                  }}
                >
                  只看
                </a>
              )}
            </Space>
            <Text type="secondary" style={{ fontSize: 11 }}>
              {getEventCategoryLabel(t)} · <span style={{ fontFamily: "monospace" }}>{t}</span>
            </Text>
          </div>
        )
      },
    },
    {
      title: "页面",
      dataIndex: "pageUrl",
      key: "pageUrl",
      width: 210,
      render: (u: string | null) => {
        const pg = formatEventPage(u)
        return (
          <Tooltip title={pg.raw ?? "无页面 URL"}>
            <div style={{ display: "flex", flexDirection: "column", gap: 1 }}>
              <Text style={{ fontSize: 13, fontWeight: 500 }}>{pg.label}</Text>
              {pg.path ? (
                <Text
                  type="secondary"
                  style={{
                    fontSize: 11,
                    fontFamily: "monospace",
                    maxWidth: 185,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                >
                  {pg.path}
                </Text>
              ) : null}
            </div>
          </Tooltip>
        )
      },
    },
    {
      title: "属性 / 关联内容",
      dataIndex: "properties",
      key: "properties",
      width: 420,
      render: (p: Record<string, unknown> | null, row: EventRow) => {
        const hasProps = Boolean(p && Object.keys(p).length > 0)
        const hasEntities = Boolean(
          row.resolved?.course || row.resolved?.lesson || row.resolved?.sentence,
        )
        if (!hasProps && !hasEntities) return <Text type="secondary">无附加属性</Text>
        const formatted = hasProps ? formatEventProperties(row.eventType, p) : null
        return (
          <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
            <EventEntityLinks resolved={row.resolved} />
            {formatted ? (
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                <Text style={{ fontSize: 12.5 }}>{formatted.summary}</Text>
                <Popover
                  trigger="click"
                  title={`原始属性 · ${eventLabel(row.eventType)}`}
                  content={
                    <pre
                      style={{
                        margin: 0,
                        maxWidth: 420,
                        maxHeight: 280,
                        overflow: "auto",
                        fontSize: 12,
                        background: "#f8fafc",
                        padding: 10,
                        borderRadius: 6,
                      }}
                    >
                      {JSON.stringify(p, null, 2)}
                    </pre>
                  }
                >
                  <a style={{ fontSize: 11.5, flexShrink: 0 }}>JSON</a>
                </Popover>
              </div>
            ) : null}
            {formatted && formatted.tags.length > 0 ? (
              <Space size={[4, 4]} wrap>
                {formatted.tags.map((tag, idx) => (
                  <Tag
                    key={`${row.id}-tag-${idx}`}
                    color={tag.color}
                    style={{ marginInlineEnd: 0, fontSize: 11, lineHeight: "18px" }}
                  >
                    {tag.label}
                  </Tag>
                ))}
              </Space>
            ) : null}
          </div>
        )
      },
    },
    {
      title: "时间",
      dataIndex: "createdAt",
      key: "createdAt",
      width: 170,
      fixed: "right" as const,
      render: (d: string) =>
        d ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 1 }}>
            <span style={{ fontSize: 12.5 }}>{formatAdminTime(d)}</span>
            <Text type="secondary" style={{ fontSize: 11.5 }}>
              {formatRelativeTime(d)}
            </Text>
          </div>
        ) : (
          "—"
        ),
    },
  ]

  const hasActiveFilter = Boolean(eventFilter || categoryFilter)

  return (
    <div>
      {/* ── 顶部面包屑快捷操作栏 ─────────────────────────────────────────────── */}
      <Space
        wrap
        style={{ width: "100%", justifyContent: "space-between", marginBottom: 14 }}
      >
        <Space size={10} align="center">
          <Link href="/admin/users">
            <Button size="small">← 返回列表</Button>
          </Link>
          <Title level={4} style={{ margin: 0 }}>
            用户详情
          </Title>
        </Space>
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

      {/* ── 顶部用户档案 Hero 卡（身份、权限动作、备注一屏收拢） ──────────────── */}
      <Card style={{ marginBottom: 16 }}>
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            justifyContent: "space-between",
            alignItems: "flex-start",
            gap: 16,
          }}
        >
          <div style={{ display: "flex", alignItems: "flex-start", gap: 14, minWidth: 0, flex: 1 }}>
            <Avatar
              size={52}
              style={{
                background: "linear-gradient(135deg, #6366f1 0%, #4f46e5 100%)",
                fontSize: 20,
                fontWeight: 700,
                flexShrink: 0,
              }}
            >
              {displayName.slice(0, 1).toUpperCase()}
            </Avatar>
            <div style={{ minWidth: 0, flex: 1 }}>
              <Space wrap size={6} align="center">
                <Title level={4} style={{ margin: 0 }}>
                  {displayName}
                </Title>
                <Tooltip title={stage.hint}>
                  <Tag color={stage.color}>{stage.label}</Tag>
                </Tooltip>
                {record.isPro ? (
                  <Tag color="blue">
                    PRO（至 {record.proExpires ? formatAdminTime(record.proExpires).slice(0, 10) : "永久"}）
                  </Tag>
                ) : record.isProFlagged ? (
                  <Tag color="default">已过期（标记未回收）</Tag>
                ) : (
                  <Tag>免费用户</Tag>
                )}
                {record.isPartner ? <Tag color="gold">合伙人</Tag> : null}
                {record.role === "admin" ? <Tag color="purple">管理员</Tag> : null}
                {record.wechatOpenid ? <Tag color="green">已绑微信</Tag> : null}
              </Space>

              <Space
                wrap
                size={[16, 4]}
                style={{ marginTop: 6, fontSize: 12.5, color: "#475569" }}
              >
                <span>
                  手机：
                  {record.phoneMasked ? (
                    <Space size={0}>
                      <span style={{ fontFamily: "monospace", color: "#0f172a" }}>
                        {record.phoneMasked as string}
                      </span>
                      <CopyPhoneButton userId={id} />
                    </Space>
                  ) : (
                    "未绑定"
                  )}
                </span>
                <span>
                  注册：{record.createdAt ? formatAdminTime(record.createdAt as string) : "—"}
                  {record.createdAt ? `（${formatRelativeTime(record.createdAt as string)}）` : ""}
                </span>
                <span>
                  来源：{describeSignupSource(record.signupChannel as string, record.signupSource)}
                </span>
              </Space>
            </div>
          </div>

          <Space wrap size={8}>
            <Button type="primary" size="small" onClick={openPermModal}>
              会员与权限管理
            </Button>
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
          </Space>
        </div>

        {/* 内联内部备注区 */}
        <div
          style={{
            marginTop: 14,
            paddingTop: 12,
            borderTop: "1px dashed #e2e8f0",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 6 }}>
            <Text strong style={{ fontSize: 12.5 }}>
              内部备注
            </Text>
            <Text type="secondary" style={{ fontSize: 11.5 }}>
              仅后台可见，用户端不展示
            </Text>
          </div>
          <Input.TextArea
            value={noteValue}
            onChange={(e) => setNoteEdit(e.target.value)}
            placeholder="记录跟进情况、渠道来源或特殊需求，例如：2026-12-01 小红书咨询后转化，到期前回访"
            autoSize={{ minRows: 1, maxRows: 4 }}
            maxLength={500}
            showCount
            disabled={noteBusy}
          />
          {noteEdit !== null ? (
            <Space style={{ marginTop: 8 }} wrap>
              <Button
                type="primary"
                size="small"
                loading={noteBusy}
                disabled={noteEdit.trim() === serverNote}
                onClick={() => void saveNote()}
              >
                保存备注
              </Button>
              <Button size="small" disabled={noteBusy} onClick={() => setNoteEdit(null)}>
                取消
              </Button>
              {noteEdit.trim() !== serverNote ? (
                <Text type="warning" style={{ fontSize: 12 }}>
                  有未保存的修改
                </Text>
              ) : null}
            </Space>
          ) : null}
        </div>
      </Card>

      {/* ── 行为与价值核心 KPI 卡片条 ─────────────────────────────────────────── */}
      <Row gutter={[12, 12]} style={{ marginBottom: 16 }}>
        <Col xs={12} sm={8} lg={4}>
          <Card size="small" className="admin-metric-card">
            <Statistic title="练习句数" value={stats?.practiceCount ?? 0} suffix="句" />
          </Card>
        </Col>
        <Col xs={12} sm={8} lg={4}>
          <Card size="small" className="admin-metric-card">
            <Statistic title="埋点轨迹" value={stats?.eventCount ?? 0} suffix="条" />
          </Card>
        </Col>
        <Col xs={12} sm={8} lg={4}>
          <Card size="small" className="admin-metric-card">
            <Statistic
              title="累计支付"
              value={((stats?.revenueFen ?? 0) / 100).toFixed(2)}
              prefix="¥"
              valueStyle={{ color: (stats?.revenueFen ?? 0) > 0 ? "#059669" : undefined }}
            />
            <Text type="secondary" style={{ fontSize: 11.5 }}>
              已付 {stats?.paidOrderCount ?? 0} 单 · 有效订阅 {stats?.activeSubscriptions ?? 0}
            </Text>
          </Card>
        </Col>
        <Col xs={12} sm={8} lg={4}>
          <Card size="small" className="admin-metric-card">
            <Statistic title="等级与资产" value={`Lv.${(record.level as number) || 1}`} />
            <Text type="secondary" style={{ fontSize: 11.5 }}>
              💎 {(record.diamonds as number) || 0} · 🪙 {(record.coins as number) || 0}
            </Text>
          </Card>
        </Col>
        <Col xs={12} sm={8} lg={4}>
          <Card size="small" className="admin-metric-card">
            <Text type="secondary" style={{ fontSize: 12 }}>首次埋点</Text>
            <div style={{ fontWeight: 600, fontSize: 14, marginTop: 4 }}>
              {stats?.firstEventAt ? formatRelativeTime(stats.firstEventAt) : "从未上报"}
            </div>
            <Text type="secondary" style={{ fontSize: 11.5 }}>
              {stats?.firstEventAt ? formatAdminTime(stats.firstEventAt) : "—"}
            </Text>
          </Card>
        </Col>
        <Col xs={12} sm={8} lg={4}>
          <Card size="small" className="admin-metric-card">
            <Text type="secondary" style={{ fontSize: 12 }}>最后埋点</Text>
            <div style={{ fontWeight: 600, fontSize: 14, marginTop: 4 }}>
              {stats?.lastEventAt ? formatRelativeTime(stats.lastEventAt) : "从未上报"}
            </div>
            <Text type="secondary" style={{ fontSize: 11.5 }}>
              {stats?.lastEventAt ? formatAdminTime(stats.lastEventAt) : "—"}
            </Text>
          </Card>
        </Col>
      </Row>

      {/* ── 单用户转化漏斗（一眼看清走到哪一步） ──────────────────────────────── */}
      <Card
        size="small"
        title="用户行为旅程（转化漏斗）"
        style={{ marginBottom: 16 }}
        extra={
          <Text type="secondary" style={{ fontSize: 12 }}>
            结合数据库权威记录与全量埋点计算
          </Text>
        }
      >
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(145px, 1fr))",
            gap: 10,
          }}
        >
          {journey.map((step, idx) => (
            <div
              key={step.key}
              style={{
                padding: "10px 12px",
                borderRadius: 10,
                border: `1px solid ${step.done ? "#bbf7d0" : "#e2e8f0"}`,
                background: step.done ? "#f0fdf4" : "#f8fafc",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 4 }}>
                <Text style={{ fontSize: 11.5, color: step.done ? "#15803d" : "#94a3b8", fontWeight: 600 }}>
                  STEP {idx + 1}
                </Text>
                <Badge status={step.done ? "success" : "default"} />
              </div>
              <div style={{ fontWeight: 600, fontSize: 13.5, color: step.done ? "#0f172a" : "#64748b" }}>
                {step.title}
              </div>
              <div style={{ fontSize: 12, color: step.done ? "#166534" : "#94a3b8", marginTop: 2 }}>
                {step.detail}
              </div>
            </div>
          ))}
        </div>
      </Card>

      {/* ── 核心埋点分析区（分类分布 + 高频事件快筛 + 明细表/时间轴双视图） ────── */}
      <Card
        id="user-events"
        style={{ marginBottom: 16 }}
        title={
          <Space size={8} wrap>
            <span>埋点行为分析</span>
            <Text type="secondary" style={{ fontSize: 12, fontWeight: 400 }}>
              共 {eventFilter ? eventsTotal : (eventsTotal || stats?.eventCount || 0)} 条
              {eventFilter
                ? ` · 仅「${eventLabel(eventFilter)}」`
                : categoryFilter
                  ? ` · 仅「${EVENT_CATEGORY_LABELS[categoryFilter]}」类`
                  : ""}
            </Text>
          </Space>
        }
        extra={
          <Space size={10} wrap>
            <Segmented
              size="small"
              value={eventViewMode}
              onChange={(v) => setEventViewMode(v as "table" | "timeline")}
              options={[
                { label: "明细表", value: "table" },
                { label: "时间轴", value: "timeline" },
              ]}
            />
            {hasActiveFilter ? (
              <a
                onClick={() => {
                  setEventFilter("")
                  setCategoryFilter("")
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
        {/* 分类筛选条 + 高频事件快筛 */}
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 10,
            marginBottom: 14,
            padding: "10px 12px",
            borderRadius: 10,
            background: "#f8fafc",
            border: "1px solid #eef0f5",
          }}
        >
          <Space wrap size={6} align="center">
            <Text type="secondary" style={{ fontSize: 12 }}>
              事件分类：
            </Text>
            <Button
              size="small"
              type={!categoryFilter && !eventFilter ? "primary" : "default"}
              onClick={() => {
                setCategoryFilter("")
                setEventFilter("")
                setEventPage(1)
              }}
            >
              全部 ({totalAllEvents})
            </Button>
            {EVENT_CATEGORIES.map((cat) => (
              <Button
                key={cat}
                size="small"
                type={categoryFilter === cat && !eventFilter ? "primary" : "default"}
                onClick={() => {
                  setEventFilter("")
                  setCategoryFilter(categoryFilter === cat ? "" : cat)
                  setEventPage(1)
                }}
              >
                {EVENT_CATEGORY_LABELS[cat]} ({categoryCounts?.[cat] ?? 0})
              </Button>
            ))}
          </Space>

          {topEventTypes.length > 0 ? (
            <Space wrap size={[6, 6]} align="center">
              <Text type="secondary" style={{ fontSize: 12 }}>
                高频行为：
              </Text>
              {topEventTypes.map(([evType, cnt]) => {
                const selected = eventFilter === evType
                return (
                  <Tooltip key={evType} title={getEventDescription(evType) ?? evType}>
                    <Tag
                      color={selected ? "blue" : EVENT_CATEGORY_COLORS[getEventCategory(evType)]}
                      style={{
                        cursor: "pointer",
                        marginInlineEnd: 0,
                        fontWeight: selected ? 700 : 500,
                        outline: selected ? "1.5px solid #2563eb" : undefined,
                      }}
                      onClick={() => {
                        setCategoryFilter("")
                        setEventFilter(selected ? "" : evType)
                        setEventPage(1)
                      }}
                    >
                      {eventLabel(evType)} ×{cnt}
                    </Tag>
                  </Tooltip>
                )
              })}
            </Space>
          ) : null}
        </div>

        {/* 清晰明细表（默认视图；时间轴模式时隐藏但保留 DOM 结构简洁） */}
        <div style={{ display: eventViewMode === "table" ? "block" : "none" }}>
          <Table
            columns={eventColumns}
            dataSource={events}
            loading={eventsLoading}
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
            locale={{ emptyText: hasActiveFilter ? "当前筛选条件下没有埋点记录" : "该用户还没有埋点记录" }}
            scroll={{ x: "max-content" }}
          />
        </div>

        {/* 行为时间轴视图（按会话间隔直观串起操作路径） */}
        {eventViewMode === "timeline" ? (
          eventsLoading ? (
            <div style={{ textAlign: "center", padding: 32 }}>
              <Spin />
            </div>
          ) : events.length === 0 ? (
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description={hasActiveFilter ? "当前筛选条件下没有埋点记录" : "该用户还没有埋点记录"}
            />
          ) : (
            <>
              <Timeline
                items={events.map((row, idx) => {
                  const cat = getEventCategory(row.eventType)
                  const pg = formatEventPage(row.pageUrl)
                  const formatted = formatEventProperties(row.eventType, row.properties)
                  const nextOlder = events[idx + 1]
                  const gap = nextOlder ? formatGapBetween(row.createdAt, nextOlder.createdAt) : null
                  return {
                    key: row.id,
                    color: TIMELINE_DOT_COLORS[cat],
                    children: (
                      <div style={{ paddingBottom: 4 }}>
                        <div
                          style={{
                            display: "flex",
                            flexWrap: "wrap",
                            alignItems: "center",
                            justifyContent: "space-between",
                            gap: 8,
                          }}
                        >
                          <Space size={6} wrap>
                            <Tag
                              color={EVENT_COLORS[row.eventType] ?? EVENT_CATEGORY_COLORS[cat]}
                              style={{ marginInlineEnd: 0 }}
                            >
                              {eventLabel(row.eventType)}
                            </Tag>
                            <Text strong style={{ fontSize: 13 }}>
                              {pg.label}
                            </Text>
                            {pg.path ? (
                              <Text type="secondary" style={{ fontSize: 11.5, fontFamily: "monospace" }}>
                                {pg.path}
                              </Text>
                            ) : null}
                          </Space>
                          <Text type="secondary" style={{ fontSize: 12 }}>
                            {formatAdminTime(row.createdAt)} · {formatRelativeTime(row.createdAt)}
                          </Text>
                        </div>
                        <div style={{ marginTop: 6, display: "flex", flexDirection: "column", gap: 5 }}>
                          <EventEntityLinks resolved={row.resolved} />
                          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
                            <Text style={{ fontSize: 12.5, color: "#334155" }}>{formatted.summary}</Text>
                            {formatted.tags.map((tag, tidx) => (
                              <Tag
                                key={`${row.id}-tl-${tidx}`}
                                color={tag.color}
                                style={{ marginInlineEnd: 0, fontSize: 11 }}
                              >
                                {tag.label}
                              </Tag>
                            ))}
                            {row.properties && Object.keys(row.properties).length > 0 ? (
                              <Popover
                                trigger="click"
                                title={`原始属性 · ${eventLabel(row.eventType)}`}
                                content={
                                  <pre
                                    style={{
                                      margin: 0,
                                      maxWidth: 420,
                                      maxHeight: 280,
                                      overflow: "auto",
                                      fontSize: 12,
                                      background: "#f8fafc",
                                      padding: 10,
                                      borderRadius: 6,
                                    }}
                                  >
                                    {JSON.stringify(row.properties, null, 2)}
                                  </pre>
                                }
                              >
                                <a style={{ fontSize: 11.5 }}>查看 JSON</a>
                              </Popover>
                            ) : null}
                          </div>
                        </div>
                        {gap ? (
                          <div
                            style={{
                              marginTop: 10,
                              fontSize: 11.5,
                              color: "#94a3b8",
                              borderTop: "1px dashed #e2e8f0",
                              paddingTop: 6,
                            }}
                          >
                            ↑ 与前一条记录间隔 {gap}
                          </div>
                        ) : null}
                      </div>
                    ),
                  }
                })}
              />
              <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 12 }}>
                <Pagination
                  size="small"
                  current={eventPage}
                  pageSize={eventPageSize}
                  total={eventsTotal}
                  showSizeChanger
                  pageSizeOptions={[20, 30, 50, 100]}
                  onChange={(p, ps) => {
                    setEventPage(ps !== eventPageSize ? 1 : p)
                    setEventPageSize(ps)
                  }}
                />
              </div>
            </>
          )
        ) : null}
      </Card>

      {/* ── 学习概况（热力图 + 学习课程） ─────────────────────────────────────── */}
      <UserLearningOverview userId={id} />

      {/* ── 基础资料与归因详情（去重后聚焦裂变关系与来源明细） ────────────────── */}
      <Card size="small" title="账号档案与归因明细" style={{ marginBottom: 16 }}>
        <Descriptions bordered size="small" column={{ xs: 1, sm: 2 }}>
          <Descriptions.Item label="用户 ID">
            <Text copyable style={{ fontFamily: "monospace", fontSize: 12 }}>
              {userIdStr}
            </Text>
          </Descriptions.Item>
          <Descriptions.Item label="邀请码">
            {record.inviteCode ? (
              <Text copyable style={{ fontFamily: "monospace" }}>
                {record.inviteCode as string}
              </Text>
            ) : (
              "—"
            )}
          </Descriptions.Item>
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
            {record.referredAt ? formatAdminTime(record.referredAt as string) : "—"}
          </Descriptions.Item>
          <Descriptions.Item label="直属下级">
            {(() => {
              const n = Number(record.downlineCount ?? 0)
              return n ? <Text strong>{n} 人</Text> : <Text type="secondary">0 人</Text>
            })()}
          </Descriptions.Item>
          <Descriptions.Item label="总分">{(record.totalScore as number) || 0}</Descriptions.Item>
          <Descriptions.Item label="会员到期">
            {record.proExpires ? formatAdminTime(record.proExpires as string) : "—"}
          </Descriptions.Item>
          <Descriptions.Item label="体验会员领取">
            {record.trialClaimedAt ? formatAdminTime(record.trialClaimedAt as string) : "未领取"}
          </Descriptions.Item>
          <Descriptions.Item label="注册来源归因" span={2}>
            <Space direction="vertical" size={2} style={{ width: "100%" }}>
              <span>{describeSignupSource(record.signupChannel as string, record.signupSource)}</span>
              {record.signupSource ? (
                <Text type="secondary" style={{ fontSize: 12, fontFamily: "monospace" }}>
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
