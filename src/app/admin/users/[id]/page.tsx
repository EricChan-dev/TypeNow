"use client"

import { useEffect, useRef, useState } from "react"
import { Button, Card, Descriptions, Input, Space, Spin, Table, Tag, Typography, message } from "antd"
import { useParams } from "next/navigation"
import Link from "next/link"
import { eventLabel } from "@/lib/analytics-events"
import { describeSignupSource } from "@/lib/signup-source"
import { useAdminFetch } from "@/lib/admin-fetch"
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

/** 事件名的中文说明。埋点是自由字符串，不翻译的话运营看不懂。 */
/**
 * 事件名的中文说明与配色。
 *
 * 中文名一律取自 src/lib/analytics-events 的 EVENT_META（单一来源）——
 * 这里以前自己维护了一份 map，结果新增 pricing_view 时漏了，页面上就直接
 * 显示原始事件名。配色只有后台用得上，留在本地。
 */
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

/**
 * 用户详情。
 *
 * 除了基础资料，重点是「这个人到底干了什么」：
 *   - 关键指标（练习句数 / 埋点数 / 已付订单 / 收入 / 首次与最后一次埋点时间）
 *   - 埋点时间线（倒序，可按事件类型过滤）
 *
 * firstEventAt / lastEventAt 是判断"注册完就没来过"最快的两个数：
 * 两者都为空 = 注册后一次都没上报过。
 *
 * ⚠️ 2026-11 修的两个坑（用户原话：「我主要看不到 27 日的埋点，我想要点进来后
 * 他的埋点都能看到，可以分页」）：
 *   1. **不能靠「点行」筛选**：表格原来是 `onRow.onClick → setEventFilter`，
 *      鼠标随手点一行就把整张表过滤成那一个事件类型。而 register_success /
 *      login_success / paywall_shown 这三种只在注册当天出现过 —— 点到它们，
 *      页面上就只剩那一天，看起来像「他的埋点丢了」。现在筛选只由事件标签上
 *      那个明确的「只看」触发。
 *   2. **分页必须在服务端做**：原来固定 `pageSize=30` 且表格自己在客户端分页，
 *      接口只给最新 30 条 —— 翻页翻不出第 31 条以后的东西。现在页码/页长都进
 *      请求参数，total 用接口返回的真值。
 */
export default function UserShow() {
  const params = useParams()
  const id = params?.id as string
  const [eventFilter, setEventFilter] = useState<string>("")
  // 服务端分页：页码与页长都进请求参数（接口的 pageSize 上限是 100，见 lib/pagination）
  const [eventPage, setEventPage] = useState(1)
  const [eventPageSize, setEventPageSize] = useState(30)
  const [partnerBusy, setPartnerBusy] = useState(false)
  /**
   * 内部备注的草稿。`null` = 没在编辑，输入框显示服务端值；非 null = 用户改过，
   * 显示草稿。这样**不需要** effect 去同步服务端值（那会多一轮渲染，也被 lint 的
   * set-state-in-effect 规则拦下），而且保存后不会先闪一下旧内容。
   */
  const [noteEdit, setNoteEdit] = useState<string | null>(null)
  const [noteBusy, setNoteBusy] = useState(false)

  // 两个接口各自取数（原本是 effect 里手动 fetch + 同步 setLoading，
  // 那会多一轮渲染，也被 lint 的 set-state-in-effect 规则拦住）
  const { data: userData, loading, refetch: refetchUser } = useAdminFetch<{ data: Record<string, unknown> | null }>(
    id ? `/api/admin/users/${id}` : null,
  )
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
  /** 服务端已保存的备注；输入框在「没在编辑」时显示它，保存成功后草稿与它对齐。 */
  const serverNote = (record?.adminNote as string | null) ?? ""
  /** 输入框当前值：正在编辑就显示草稿，否则显示服务端值。 */
  const noteValue = noteEdit ?? serverNote

  /*
    切回这个标签页就把两个接口都重取一次。

    为什么需要：后台常开一整天，而这一页只在挂载 / 筛选变化时取数，没有轮询。
    2026-11 的误判正是这么来的 —— 昨天开着的标签，今天回来看还是昨天的埋点。

    用 ref 存最新的 refetch：hook 每次渲染都返回新的箭头函数，直接写进 deps 会
    让这个监听在每次渲染时拆装一遍（无害但没必要）。
  */
  const refetchAllRef = useRef<() => void>(() => {})
  // 只在 effect 里写 ref（渲染期写 ref 会被 react-hooks/refs 拦下）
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

  /**
   * 改推广资格（免费开通通道的出口，2026-10-24）。
   *
   * 入口在推广中心：`POST /api/partner/apply` 往 user_feedback 写一条
   * `source='partner-apply'` 的申请，运营在「用户反馈」里看到后到这里开通。
   * 没有这个按钮，免费通道就只有入口没有出口 —— 而「存在不付费也能拿到资格的路」
   * 正是让 ¥699 不构成《禁止传销条例》七条(二)「变相入门费」的关键。
   *
   * 走同一个 PATCH 接口（它也管 role / isPro），服务端会顺带写 partner_agreed_at
   * 并落一条审计日志。
   */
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
      // 整页刷新：统计与事件是另一路请求，本地改一个 tag 会和真实状态脱节。
      window.location.reload()
    } catch {
      message.error("网络异常，请重试")
    } finally {
      setPartnerBusy(false)
    }
  }

  /**
   * 保存内部备注。
   *
   * 走同一个 PATCH 接口（它只管"写请求里给了的字段"，备注是其中之一），
   * 服务端会 trim、长度截断校验，并落一条审计日志。
   *
   * 保存后**不**整页刷新（与推广资格不同）：备注是孤立的展示字段，不会改变
   * 页面上任何别的数据，刷新只会让用户丢失滚动位置。改为把草稿对齐成服务端的
   * 形态（trim 过），再 refetch 一次把服务端值取回来。
   */
  const saveNote = async () => {
    if (noteEdit === null) return
    const trimmed = noteEdit.trim()
    setNoteBusy(true)
    try {
      const res = await fetch(`/api/admin/users/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        // 空串按「清空」处理：服务端把 "" 与 null 都归一成 NULL，
        // 这样「备注写错了要删掉」不需要单独的删除接口
        body: JSON.stringify({ adminNote: trimmed === "" ? null : trimmed }),
      })
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null
        message.error(body?.error || "保存失败")
        return
      }
      message.success(trimmed === "" ? "备注已清空" : "备注已保存")
      // 对齐成服务端最终存的值（trim 过），这样 refetch 前后显示一致，不会闪
      setNoteEdit(trimmed)
      refetchUser()
    } catch {
      message.error("网络异常，请重试")
    } finally {
      setNoteBusy(false)
    }
  }

  if (loading) return <Spin size="large" style={{ display: "block", margin: "100px auto" }} />
  if (!record) return <Title level={4}>用户不存在</Title>

  const eventColumns = [
    {
      title: "事件",
      dataIndex: "eventType",
      key: "eventType",
      width: 190,
      render: (t: string) => (
        <Space size={4}>
          <Tag color={EVENT_COLORS[t] ?? "default"}>{eventLabel(t)}</Tag>
          {/*
            筛选**只能**从这里触发（不能点整行）：点一下就只剩这一类事件，
            而「注册 / 登录 / 付费墙」这几类只在注册当天有 —— 用户点到它们后
            会以为后面的埋点丢了（2026-11 就是这么被误判的）。
          */}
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
      // 收窄 + 省略：原来它是自适应宽度，`scroll: x max-content` 会把「时间」列
      // 挤出可视区（要横向滚动才看得到日期）—— 而看这一页的目的就是看时间。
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
      // 右固定：窄屏横向滚动时时间列不跟着跑出去
      fixed: "right" as const,
      render: (d: string) => (d ? formatAdminTime(d) : "—"),
    },
  ]

  return (
    <div>
      <Title level={4} style={{ marginBottom: 16 }}>用户详情</Title>

      {/* 关键指标 */}
      <Card size="small" style={{ marginBottom: 16 }}>
        <Text type="secondary">行为概览</Text>
        {/* 列数走断点对象（antd 5 的 column 支持）：窄屏单列，够宽再铺成 4 列。
            写死 4 列时 390px 下每列约 45px，「有效订阅」这种 4 字 label 会竖排。 */}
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
          <Descriptions.Item label="订单">
            <Link href={`/admin/payments?q=${encodeURIComponent(String(record.name ?? ""))}`}>
              按姓名查订单
            </Link>
          </Descriptions.Item>
        </Descriptions>
      </Card>

      {/* 内部备注（2026-11 用户要求「用户管理增加一个备注」）。
          放在最上面：它是运营最常回来改的一格，藏在页面底部等于没有。
          用户端完全看不到（接口只下发给管理端），也不参与任何权限/计费判定。 */}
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
          // 与服务端上限一致（见 api/admin/users/[id] 的 500 字校验）
          maxLength={500}
          showCount
          disabled={noteBusy}
        />
        <Space style={{ marginTop: 8 }} wrap>
          <Button
            type="primary"
            size="small"
            loading={noteBusy}
            // 没改动就不让点：避免误触把备注原样再写一遍（并多一条无意义的审计）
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

      <UserLearningOverview userId={id} />

      {/* 基础资料 */}
      <Card style={{ marginBottom: 16 }}>
        <Descriptions bordered column={{ xs: 1, sm: 2 }}>
          <Descriptions.Item label="推广资格" span={2}>
            {/* wrap：不换行时末尾那句说明会被挤成一条 12px 的竖排（390px 实测 33 行） */}
            <Space wrap>
              {record.isPartner ? <Tag color="gold">合伙人</Tag> : <Tag>非合伙人</Tag>}
              <Button
                size="small"
                loading={partnerBusy}
                onClick={() => void togglePartner(String(record.id), !record.isPartner)}
              >
                {record.isPartner ? "取消推广资格" : "免费开通推广资格"}
              </Button>
              <Text type="secondary" style={{ fontSize: 12 }}>
                免费通道的申请在「用户反馈」里按来源 partner-apply 查看
              </Text>
            </Space>
          </Descriptions.Item>
          <Descriptions.Item label="昵称">{(record.name as string) || "-"}</Descriptions.Item>
          <Descriptions.Item label="手机">
            {/* 脱敏号 + 按需复制（取完整号码会写 reveal 审计，见 CopyPhoneButton） */}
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
          {/* 邀请关系：往上是谁带进来的、往下他自己带了几个人。
              原先详情页只有邀请码，看不到归属 —— 排查返佣争议时必须在两个
              用户之间来回跳。 */}
          <Descriptions.Item label="上级（邀请人）">
            {(() => {
              const up = record.upline as
                | { id: string; name: string; phoneMasked: string | null; isPartner: boolean }
                | null
              if (!up) return <Text type="secondary">无（自然注册 / 扫码进入）</Text>
              return (
                <Space size={6} wrap>
                  <Link href={`/admin/users/${up.id}`} style={{ color: "#1677ff" }}>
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
            {record.trialClaimedAt
              ? formatAdminTime(record.trialClaimedAt)
              : "未领取"}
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
          {/* 注册来源：摘要是接口算好的（describeSignupSource），
              这里只把原始 JSON 折叠在下面，排查时用得上 */}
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
            {/*
              条数用**接口返回的 total**（当前筛选下的真值），不是 stats.eventCount
              （那是全量）—— 筛选时两个数不一样，标题写全量会让人以为筛选没生效。
              数据还没回来时退回全量，避免闪一下「共 0 条」。
            */}
            <Text type="secondary" style={{ fontSize: 12, fontWeight: 400 }}>
              共 {eventsTotal || stats?.eventCount || 0} 条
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
            {/*
              手动刷新：这页只在挂载时取一次数，标签开一整天不刷新看到的就是
              昨天的快照（2026-11 误判「看不到今天的埋点」的另一半原因）。
              下面还有一个「切回标签自动刷新」，这个是显式兜底。
            */}
            <a onClick={refetchEvents}>刷新</a>
          </Space>
        }
      >
        <Table
          columns={eventColumns}
          dataSource={events}
          rowKey="id"
          size="small"
          /* 服务端分页：total 用接口的真值，页码/页长变化都重新请求 */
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
    </div>
  )
}
