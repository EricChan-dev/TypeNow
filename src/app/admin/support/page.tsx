"use client"

/**
 * 后台「客服工作台」。
 *
 * 左边会话列表、右边对话流，底部人工回复。数据来自 wecom_kf_messages
 * （微信客服回调拉取后落库），不是实时从企业微信拉的 —— 后台要的是
 * "能翻历史、能按未读排序"，实时性由回调 + 手动刷新保证。
 *
 * 未读数口径见 conversations 接口：最后一条客服侧消息之后用户又发了几条。
 * 自动应答也算客服侧，因为用户回一句就说明那个自动答案没解决问题。
 */

import { useEffect, useMemo, useRef, useState } from "react"
import { Alert, App, Badge, Button, Card, Col, Empty, Input, List, Row, Space, Tag, Tooltip, Typography } from "antd"
import { CustomerServiceOutlined, ReloadOutlined, SendOutlined, SyncOutlined } from "@ant-design/icons"
import { useAdminFetch } from "@/lib/admin-fetch"
import { formatAdminTime } from "@/lib/admin-time"

const { Title, Text } = Typography
const { TextArea } = Input

interface Conversation {
  openKfid: string
  externalUserid: string
  lastAt: string | null
  lastContent: string
  lastSender: string
  lastMsgType: string
  total: number
  userTotal: number
  unread: number
}

interface Message {
  id: string
  msgid: string
  sender: "user" | "auto_reply" | "agent"
  msgtype: string
  content: string
  operatorId: string | null
  createdAt: string
  sendTime: string | null
}

const SENDER_LABEL: Record<string, { text: string; color: string }> = {
  user: { text: "用户", color: "default" },
  auto_reply: { text: "自动应答", color: "blue" },
  agent: { text: "人工回复", color: "green" },
}

export default function SupportPage() {
  const { message } = App.useApp()
  const [selected, setSelected] = useState<{ openKfid: string; externalUserid: string } | null>(null)
  const [draft, setDraft] = useState("")
  const [sending, setSending] = useState(false)
  const [pulling, setPulling] = useState(false)
  const bottomRef = useRef<HTMLDivElement | null>(null)

  const conversations = useAdminFetch<{ data: Conversation[]; unreadTotal: number }>(
    "/api/admin/support/conversations",
  )

  // 稳定引用：下面的 useMemo（active / current）拿它当依赖，
  // 直接写 `?? []` 会让每次渲染都生成新数组，那两个 memo 等于白做
  const list = useMemo(() => conversations.data?.data ?? [], [conversations.data])

  /**
   * 当前会话用**派生值**而不是「effect 里补默认选中」。
   *
   * 后者会在首帧之后再来一次 setState，React 的 set-state-in-effect 规则会报错，
   * 而且会多渲染一轮（列表先空、再选中）。这里把「没点过就用第一条」写成纯计算：
   * 用户一旦点过，selected 就覆盖默认值。
   */
  const active = useMemo(() => {
    if (selected) return selected
    const first = list[0]
    return first ? { openKfid: first.openKfid, externalUserid: first.externalUserid } : null
  }, [selected, list])

  const messagesUrl = active
    ? `/api/admin/support/messages?openKfid=${encodeURIComponent(active.openKfid)}&externalUserid=${encodeURIComponent(
        active.externalUserid,
      )}`
    : null
  const messages = useAdminFetch<{ data: Message[] }>(messagesUrl)

  // 新消息进来滚到底
  const messageCount = messages.data?.data?.length ?? 0
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: "end" })
  }, [messageCount, active?.externalUserid])

  const current = useMemo(() => {
    if (!active) return null
    return (
      list.find(
        (c) => c.openKfid === active.openKfid && c.externalUserid === active.externalUserid,
      ) ?? null
    )
  }, [list, active])

  async function handlePull() {
    setPulling(true)
    try {
      const res = await fetch("/api/admin/support/pull", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(active ? { openKfid: active.openKfid } : {}),
      })
      const body = (await res.json().catch(() => ({}))) as {
        data?: Array<{ saved?: number; error?: string }>
        error?: string
      }
      if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`)
      const saved = (body.data ?? []).reduce((n, r) => n + (r.saved ?? 0), 0)
      const failed = (body.data ?? []).filter((r) => r.error)
      if (failed.length > 0) {
        message.warning(`拉取部分失败：${failed[0].error ?? ""}`)
      } else {
        message.success(saved > 0 ? `拉到 ${saved} 条新消息` : "没有新消息")
      }
      conversations.refetch()
      messages.refetch()
    } catch (err) {
      message.error(err instanceof Error ? err.message : "拉取失败")
    } finally {
      setPulling(false)
    }
  }

  async function handleSend() {
    if (!active) return
    const content = draft.trim()
    if (!content) return
    setSending(true)
    try {
      const res = await fetch("/api/admin/support/messages", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...active, content }),
      })
      const body = (await res.json().catch(() => ({}))) as { error?: string }
      if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`)
      setDraft("")
      messages.refetch()
      conversations.refetch()
    } catch (err) {
      message.error(err instanceof Error ? err.message : "发送失败")
    } finally {
      setSending(false)
    }
  }

  const unreadTotal = conversations.data?.unreadTotal ?? 0

  return (
    <div>
      {/* wrap：390px 下不换行会把「客服工作台」压成一列竖排（实测每字一行） */}
      <Space wrap align="center" style={{ marginBottom: 16, width: "100%", justifyContent: "space-between" }}>
        <Space wrap align="center">
          <Title level={4} style={{ margin: 0 }}>
            客服工作台
          </Title>
          <Badge count={unreadTotal} size="small" />
          <Text type="secondary" style={{ fontSize: 12 }}>
            微信客服消息，落库后在这里处理
          </Text>
        </Space>
        <Space>
          <Button icon={<SyncOutlined />} loading={pulling} onClick={handlePull}>
            拉取新消息
          </Button>
          <Button
            icon={<ReloadOutlined />}
            onClick={() => {
              conversations.refetch()
              messages.refetch()
            }}
          >
            刷新
          </Button>
        </Space>
      </Space>

      {conversations.error ? (
        <Alert type="error" showIcon style={{ marginBottom: 16 }} message={conversations.error} />
      ) : null}

      {!conversations.loading && list.length === 0 ? (
        <Alert
          type="info"
          showIcon
          message="还没有客服消息"
          description={
            <div style={{ fontSize: 13, lineHeight: 1.9 }}>
              企业微信后台把「API 接收消息」指向{" "}
              <Text code>https://miaoxueshe.cn/api/wecom/kf/callback</Text>{" "}
              之后，用户发来的消息会由回调自动拉取并落在下面。需要的四个环境变量：
              <Text code>WECOM_CORP_ID</Text>、<Text code>WECOM_KF_SECRET</Text>、
              <Text code>WECOM_KF_TOKEN</Text>、<Text code>WECOM_KF_ENCODING_AES_KEY</Text>
              （可选 <Text code>WECOM_KF_OPEN_KFID</Text>）。
              <br />
              回调还没配好也可以先点「拉取新消息」手工同步，或直接看{" "}
              <Text code>docs/ops-miaoxueshe.md</Text> 的企业微信一节。
            </div>
          }
        />
      ) : null}

      <Row gutter={16}>
        <Col xs={24} md={9} lg={8}>
          <Card
            size="small"
            title={
              <Space>
                <CustomerServiceOutlined />
                <span>会话</span>
                <Text type="secondary" style={{ fontSize: 12 }}>
                  {list.length}
                </Text>
              </Space>
            }
            styles={{ body: { padding: 0, maxHeight: "calc(100vh - 240px)", overflowY: "auto" } }}
          >
            <List
              dataSource={list}
              locale={{ emptyText: <Empty description="暂无会话" image={Empty.PRESENTED_IMAGE_SIMPLE} /> }}
              renderItem={(c) => {
                const isActive =
                  active?.openKfid === c.openKfid && active?.externalUserid === c.externalUserid
                return (
                  <List.Item
                    key={`${c.openKfid}:${c.externalUserid}`}
                    onClick={() => setSelected({ openKfid: c.openKfid, externalUserid: c.externalUserid })}
                    style={{
                      cursor: "pointer",
                      padding: "10px 12px",
                      background: isActive ? "rgba(99,102,241,0.08)" : undefined,
                      borderLeft: isActive ? "3px solid #6366F1" : "3px solid transparent",
                    }}
                  >
                    <List.Item.Meta
                      title={
                        <Space size={6}>
                          <Text ellipsis style={{ maxWidth: 180 }}>
                            {c.externalUserid}
                          </Text>
                          {c.unread > 0 ? <Badge count={c.unread} size="small" /> : null}
                        </Space>
                      }
                      description={
                        <Tooltip title={c.lastContent}>
                          <Text type="secondary" ellipsis style={{ fontSize: 12 }}>
                            {c.lastSender === "user" ? "" : "[已回复] "}
                            {c.lastContent || "（非文本消息）"}
                          </Text>
                        </Tooltip>
                      }
                    />
                    <Text type="secondary" style={{ fontSize: 11 }}>
                      {c.lastAt ? formatAdminTime(c.lastAt) : ""}
                    </Text>
                  </List.Item>
                )
              }}
            />
          </Card>
        </Col>

        <Col xs={24} md={15} lg={16}>
          <Card
            size="small"
            title={
              active ? (
                <Space size={8}>
                  <span>会话</span>
                  <Text code style={{ fontSize: 12 }}>
                    {active.externalUserid}
                  </Text>
                  <Tag color="default" style={{ fontSize: 11 }}>
                    {active.openKfid}
                  </Tag>
                  {current ? (
                    <Text type="secondary" style={{ fontSize: 12 }}>
                      共 {current.total} 条 / 用户 {current.userTotal} 条
                    </Text>
                  ) : null}
                </Space>
              ) : (
                "对话"
              )
            }
            styles={{ body: { padding: 0 } }}
          >
            <div
              style={{
                height: "calc(100vh - 400px)",
                minHeight: 280,
                overflowY: "auto",
                padding: 12,
                background: "#fafafa",
              }}
            >
              {messages.loading ? (
                <Empty description="加载中…" image={Empty.PRESENTED_IMAGE_SIMPLE} />
              ) : (messages.data?.data?.length ?? 0) === 0 ? (
                <Empty description="选一个会话，或等第一条消息进来" image={Empty.PRESENTED_IMAGE_SIMPLE} />
              ) : (
                (messages.data?.data ?? []).map((m) => {
                  const mine = m.sender === "agent"
                  const label = SENDER_LABEL[m.sender] ?? { text: m.sender, color: "default" }
                  return (
                    <div
                      key={m.id}
                      style={{
                        display: "flex",
                        justifyContent: mine ? "flex-end" : "flex-start",
                        marginBottom: 10,
                      }}
                    >
                      <div style={{ maxWidth: "76%" }}>
                        <div
                          style={{
                            fontSize: 11,
                            color: "#8c8c8c",
                            textAlign: mine ? "right" : "left",
                            marginBottom: 2,
                          }}
                        >
                          <Tag color={label.color} style={{ fontSize: 10, lineHeight: "16px", marginInlineEnd: 6 }}>
                            {label.text}
                          </Tag>
                          {formatAdminTime(m.createdAt)}
                        </div>
                        <div
                          style={{
                            whiteSpace: "pre-wrap",
                            wordBreak: "break-word",
                            padding: "8px 12px",
                            borderRadius: 8,
                            fontSize: 13,
                            lineHeight: 1.7,
                            background: mine ? "#6366F1" : "#fff",
                            color: mine ? "#fff" : "#262626",
                            border: mine ? "none" : "1px solid #f0f0f0",
                          }}
                        >
                          {m.content}
                        </div>
                      </div>
                    </div>
                  )
                })
              )}
              <div ref={bottomRef} />
            </div>

            <div style={{ borderTop: "1px solid #f0f0f0", padding: 12 }}>
              <TextArea
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder={active ? "回复这条会话（Enter 发送，Shift+Enter 换行）" : "先选一个会话"}
                disabled={!active}
                autoSize={{ minRows: 2, maxRows: 6 }}
                maxLength={2000}
                onPressEnter={(e) => {
                  if (!e.shiftKey) {
                    e.preventDefault()
                    void handleSend()
                  }
                }}
              />
              <div style={{ display: "flex", justifyContent: "space-between", marginTop: 8 }}>
                <Text type="secondary" style={{ fontSize: 12 }}>
                  {draft.length}/2000
                </Text>
                <Button
                  type="primary"
                  icon={<SendOutlined />}
                  loading={sending}
                  disabled={!active || !draft.trim()}
                  onClick={() => void handleSend()}
                >
                  发送
                </Button>
              </div>
            </div>
          </Card>
        </Col>
      </Row>
    </div>
  )
}
