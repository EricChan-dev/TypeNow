"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import {
  Alert,
  App,
  Badge,
  Button,
  Card,
  Col,
  Empty,
  Input,
  List,
  Row,
  Space,
  Switch,
  Tag,
  Tooltip,
  Typography,
} from "antd"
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
  sender: "user" | "auto_reply" | "agent" | "staff"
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
  staff: { text: "企微客服", color: "green" },
}

const QUICK_REPLIES = [
  "您好，已为您核实处理～",
  "请提供一下您的注册手机号或订单截图，方便为您查询～",
  "您好，会员权益已生效，请刷新页面或重新登录后查看～",
  "感谢您的反馈，我们已记录并转交技术团队跟进处理！",
] as const

function conversationKeyOf(pair: { openKfid: string; externalUserid: string } | null): string {
  return pair ? `${pair.openKfid}:${pair.externalUserid}` : ""
}

export default function SupportPage() {
  const { message } = App.useApp()
  const [selected, setSelected] = useState<{ openKfid: string; externalUserid: string } | null>(null)
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [convQuery, setConvQuery] = useState("")
  const [unreadOnly, setUnreadOnly] = useState(false)
  const [sending, setSending] = useState(false)
  const [pulling, setPulling] = useState(false)
  const bottomRef = useRef<HTMLDivElement | null>(null)

  const conversations = useAdminFetch<{ data: Conversation[]; unreadTotal: number }>(
    "/api/admin/support/conversations",
  )

  const list = useMemo(() => conversations.data?.data ?? [], [conversations.data])

  const filteredList = useMemo(() => {
    const keyword = convQuery.trim().toLowerCase()
    return list.filter((c) => {
      if (unreadOnly && c.unread <= 0) return false
      if (!keyword) return true
      return (
        c.externalUserid.toLowerCase().includes(keyword) ||
        (c.lastContent ?? "").toLowerCase().includes(keyword)
      )
    })
  }, [list, convQuery, unreadOnly])

  const active = useMemo(() => {
    if (selected) return selected
    const first = filteredList[0] ?? list[0]
    return first ? { openKfid: first.openKfid, externalUserid: first.externalUserid } : null
  }, [selected, filteredList, list])

  const activeKey = conversationKeyOf(active)
  const currentDraft = activeKey ? (drafts[activeKey] ?? "") : ""

  const updateCurrentDraft = (val: string) => {
    if (!activeKey) return
    setDrafts((prev) => ({ ...prev, [activeKey]: val }))
  }

  const messagesUrl = active
    ? `/api/admin/support/messages?openKfid=${encodeURIComponent(active.openKfid)}&externalUserid=${encodeURIComponent(
        active.externalUserid,
      )}`
    : null
  const messages = useAdminFetch<{ data: Message[] }>(messagesUrl)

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
    if (!active || !activeKey || sending) return
    const content = currentDraft.trim()
    if (!content) return
    const sendingKey = activeKey
    setSending(true)
    try {
      const res = await fetch("/api/admin/support/messages", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...active, content }),
      })
      const body = (await res.json().catch(() => ({}))) as { error?: string }
      if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`)
      setDrafts((prev) => ({ ...prev, [sendingKey]: "" }))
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
        <Space wrap>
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
        <Alert
          type="error"
          showIcon
          style={{ marginBottom: 16 }}
          message={conversations.error}
          action={
            <Button size="small" onClick={conversations.refetch}>
              重试
            </Button>
          }
        />
      ) : null}

      {!conversations.loading && list.length === 0 ? (
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 16 }}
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

      <Row gutter={[16, 16]}>
        <Col xs={24} md={9} lg={8}>
          <Card
            size="small"
            title={
              <Space wrap>
                <CustomerServiceOutlined />
                <span>会话</span>
                <Text type="secondary" style={{ fontSize: 12 }}>
                  {filteredList.length}/{list.length}
                </Text>
              </Space>
            }
            extra={
              <Space size={6}>
                <Text type="secondary" style={{ fontSize: 12 }}>
                  只看有未读
                </Text>
                <Switch size="small" checked={unreadOnly} onChange={setUnreadOnly} />
              </Space>
            }
            styles={{ body: { padding: 0 } }}
          >
            <div style={{ padding: "8px 10px", borderBottom: "1px solid #f0f0f0" }}>
              <Input
                allowClear
                size="small"
                placeholder="搜索客户 ID / 消息内容"
                value={convQuery}
                onChange={(e) => setConvQuery(e.target.value)}
              />
            </div>
            <div style={{ maxHeight: "calc(100vh - 280px)", overflowY: "auto" }}>
              <List
                dataSource={filteredList}
                locale={{
                  emptyText: (
                    <Empty
                      description={unreadOnly || convQuery ? "无匹配会话" : "暂无会话"}
                      image={Empty.PRESENTED_IMAGE_SIMPLE}
                    />
                  ),
                }}
                renderItem={(c) => {
                  const itemKey = `${c.openKfid}:${c.externalUserid}`
                  const isActive =
                    active?.openKfid === c.openKfid && active?.externalUserid === c.externalUserid
                  const hasDraft = Boolean(drafts[itemKey]?.trim())
                  return (
                    <List.Item
                      key={itemKey}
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
                            <Text ellipsis style={{ maxWidth: 165 }}>
                              {c.externalUserid}
                            </Text>
                            {c.unread > 0 ? <Badge count={c.unread} size="small" /> : null}
                            {hasDraft ? <Tag color="orange" style={{ fontSize: 10, marginInlineEnd: 0 }}>草稿</Tag> : null}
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
                      <Text type="secondary" style={{ fontSize: 11, whiteSpace: "nowrap", marginLeft: 8 }}>
                        {c.lastAt ? formatAdminTime(c.lastAt) : ""}
                      </Text>
                    </List.Item>
                  )
                }}
              />
            </div>
          </Card>
        </Col>

        <Col xs={24} md={15} lg={16}>
          <Card
            size="small"
            title={
              active ? (
                <Space size={8} wrap>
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
                height: "calc(100vh - 430px)",
                minHeight: 280,
                overflowY: "auto",
                padding: 12,
                background: "#fafafa",
              }}
            >
              {messages.error ? (
                <Alert
                  type="error"
                  showIcon
                  message="消息加载失败"
                  description={messages.error}
                  action={
                    <Button size="small" onClick={messages.refetch}>
                      重试
                    </Button>
                  }
                />
              ) : messages.loading ? (
                <Empty description="加载中…" image={Empty.PRESENTED_IMAGE_SIMPLE} />
              ) : (messages.data?.data?.length ?? 0) === 0 ? (
                <Empty description="选一个会话，或等第一条消息进来" image={Empty.PRESENTED_IMAGE_SIMPLE} />
              ) : (
                (messages.data?.data ?? []).map((m) => {
                  const mine = m.sender === "agent" || m.sender === "staff"
                  const isWecomClient = m.sender === "agent" && (m.operatorId ?? "").startsWith("wecom:")
                  const label = isWecomClient
                    ? { text: "企微客服", color: "cyan" }
                    : (SENDER_LABEL[m.sender] ?? { text: m.sender, color: "default" })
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
                            whiteSpace: "nowrap",
                          }}
                        >
                          <Tag color={label.color} style={{ fontSize: 10, lineHeight: "16px", marginInlineEnd: 6 }}>
                            {label.text}
                          </Tag>
                          <span>{formatAdminTime(m.createdAt)}</span>
                        </div>
                        <div
                          style={{
                            whiteSpace: "pre-wrap",
                            wordBreak: "break-word",
                            padding: "8px 12px",
                            borderRadius: 8,
                            fontSize: 13,
                            lineHeight: 1.7,
                            background: mine ? "#4F46E5" : "#fff",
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
              <Space wrap size={[6, 6]} style={{ marginBottom: 8 }}>
                <Text type="secondary" style={{ fontSize: 12 }}>
                  快捷回复：
                </Text>
                {QUICK_REPLIES.map((tpl) => (
                  <Tag
                    key={tpl}
                    style={{ cursor: active ? "pointer" : "not-allowed", marginInlineEnd: 0 }}
                    onClick={() => {
                      if (!active) return
                      updateCurrentDraft(currentDraft ? `${currentDraft}\n${tpl}` : tpl)
                    }}
                  >
                    {tpl.length > 18 ? `${tpl.slice(0, 18)}…` : tpl}
                  </Tag>
                ))}
              </Space>

              <TextArea
                value={currentDraft}
                onChange={(e) => updateCurrentDraft(e.target.value)}
                placeholder={active ? "回复这条会话（Enter 发送，Shift+Enter 换行）" : "先选一个会话"}
                disabled={!active}
                autoSize={{ minRows: 2, maxRows: 6 }}
                maxLength={2000}
                onPressEnter={(e) => {
                  if (e.nativeEvent.isComposing || sending) return
                  if (!e.shiftKey) {
                    e.preventDefault()
                    void handleSend()
                  }
                }}
              />
              <div style={{ display: "flex", justifyContent: "space-between", marginTop: 8 }}>
                <Text type="secondary" style={{ fontSize: 12 }}>
                  {currentDraft.length}/2000
                </Text>
                <Button
                  type="primary"
                  icon={<SendOutlined />}
                  loading={sending}
                  disabled={!active || !currentDraft.trim()}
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
