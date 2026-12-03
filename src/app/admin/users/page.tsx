"use client"

import { useMemo, useState } from "react"
import { List, useTable } from "@refinedev/antd"
import {
  Avatar,
  Button,
  Card,
  Col,
  Input,
  Row,
  Select,
  Space,
  Statistic,
  Table,
  Tag,
  Tooltip,
  Typography,
} from "antd"
import Link from "next/link"
import DrilldownBanner from "@/components/admin/DrilldownBanner"
import { CopyPhoneButton } from "@/components/admin/CopyPhoneButton"
import { drilldownBadges, withFilter, withoutDrilldown } from "@/lib/admin-drilldown"
import { formatAdminTime } from "@/lib/admin-time"
import { AdminRangePicker } from "@/components/admin/AdminRangePicker"
import { readRangeSelection } from "@/lib/admin-range-filters"
import type { RangeSelection } from "@/lib/admin-range"
import { SIGNUP_CHANNELS, signupChannelLabel } from "@/lib/signup-source"
import { useAdminFetch } from "@/lib/admin-fetch"
import { formatRelativeTime, getUserStageBadge } from "@/lib/admin-event-format"

const { Text } = Typography

const CHANNEL_OPTIONS = SIGNUP_CHANNELS.map((v) => ({ value: v, label: signupChannelLabel(v) }))
const YES_NO = (onLabel: string, offLabel: string) => [
  { value: "", label: "不限" },
  { value: "1", label: onLabel },
  { value: "0", label: offLabel },
]

interface UserRow {
  id: string
  name: string | null
  phoneMasked: string | null
  inviteCode: string | null
  isPro: boolean
  isProFlagged?: boolean
  proExpires: string | null
  isPartner: number | boolean
  role: string
  level: number | null
  diamonds: number | null
  coins: number | null
  hasWechat: boolean
  signupLabel: string | null
  adminNote: string | null
  referredBy: string | null
  practiceCount: number
  lastPracticedAt: string | null
  eventCount: number
  lastEventAt: string | null
  paidOrderCount: number
  revenueFen: number
  createdAt: string
}

interface UserSummary {
  total: number
  proCount: number
  partnerCount: number
  notedCount: number
  paidUserCount: number
  practicedUserCount: number
}

function readFilter(filters: unknown, field: string): string | undefined {
  if (!Array.isArray(filters)) return undefined
  const hit = (filters as Array<{ field?: string; value?: unknown }>).find(
    (f) => f?.field === field,
  )
  const v = hit?.value
  return v == null || v === "" ? undefined : String(v)
}

function buildSummaryUrl(filters: unknown): string {
  const params = new URLSearchParams({ summaryOnly: "1" })
  if (Array.isArray(filters)) {
    for (const f of filters as Array<{ field?: string; value?: unknown }>) {
      if (f?.field && f.value != null && f.value !== "") {
        params.set(f.field, String(f.value))
      }
    }
  }
  return `/api/admin/users?${params.toString()}`
}

function pickLatestIso(a: string | null | undefined, b: string | null | undefined): string | null {
  if (!a) return b ?? null
  if (!b) return a
  return new Date(a).getTime() >= new Date(b).getTime() ? a : b
}

function pct(part: number, total: number): string {
  if (!total) return "0%"
  return `${((part / total) * 100).toFixed(1)}%`
}

const AVATAR_BG = ["#4f46e5", "#0284c7", "#059669", "#d97706", "#7c3aed", "#db2777"]
function avatarColor(id: string): string {
  let hash = 0
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) >>> 0
  return AVATAR_BG[hash % AVATAR_BG.length]
}

export default function UsersList() {
  const { tableProps, filters, setFilters } = useTable<UserRow>({
    pagination: { pageSize: 20 },
    syncWithLocation: true,
  })
  const [qDraft, setQDraft] = useState<string | null>(null)
  const filterQ = readFilter(filters, "q") ?? ""
  const searchValue = qDraft ?? filterQ

  const rangeSelection = readRangeSelection(filters, "all")
  const setOne = (field: string, value: string) => {
    setFilters(withFilter(filters as never, field, value), "replace")
  }
  const applyRange = (next: RangeSelection) => {
    let nextFilters = withFilter(filters as never, "range", next.range === "all" ? "" : next.range)
    nextFilters = withFilter(nextFilters, "from", next.from ?? "")
    nextFilters = withFilter(nextFilters, "to", next.to ?? "")
    setFilters(nextFilters, "replace")
  }

  const summaryUrl = useMemo(() => buildSummaryUrl(filters), [filters])
  const { data: summaryRes, loading: summaryLoading } = useAdminFetch<{ summary: UserSummary }>(
    summaryUrl,
  )
  const summary = summaryRes?.summary

  const activePro = readFilter(filters, "pro") === "1"
  const activePaid = readFilter(filters, "paid") === "1"
  const activePartner = readFilter(filters, "partner") === "1"
  const activeHasNote = readFilter(filters, "hasNote") === "1"
  const activeRole = readFilter(filters, "role")
  const hasAnyFilter =
    Boolean(filterQ) ||
    activePro ||
    activePaid ||
    activePartner ||
    activeHasNote ||
    Boolean(readFilter(filters, "channel")) ||
    Boolean(readFilter(filters, "rank")) ||
    Boolean(activeRole) ||
    Boolean(readFilter(filters, "active")) ||
    Boolean(readFilter(filters, "trial")) ||
    rangeSelection.range !== "all"

  const resetAllFilters = () => {
    setQDraft(null)
    setFilters([], "replace")
  }

  const toggleQuickChip = (field: "pro" | "paid" | "partner" | "hasNote") => {
    const isOn = readFilter(filters, field) === "1"
    setOne(field, isOn ? "" : "1")
  }

  const totalCount = summary?.total ?? 0

  return (
    <List title="用户管理">
      <DrilldownBanner
        badges={drilldownBadges(filters as never)}
        onClear={() => {
          setQDraft(null)
          setFilters(withoutDrilldown(filters as never), "replace")
        }}
      />

      {/* ── 顶部核心概览指标（随当前筛选口径实时联动） ─────────────────────── */}
      <Row gutter={[12, 12]} style={{ marginBottom: 14 }}>
        <Col xs={12} sm={12} lg={6}>
          <Card size="small" className="admin-metric-card">
            <Statistic
              title="匹配用户总数"
              value={totalCount}
              loading={summaryLoading && !summary}
              suffix={<Text type="secondary" style={{ fontSize: 12 }}>人</Text>}
            />
            <Text type="secondary" style={{ fontSize: 12 }}>
              其中已加备注 {summary?.notedCount ?? 0} 人
            </Text>
          </Card>
        </Col>
        <Col xs={12} sm={12} lg={6}>
          <Card
            size="small"
            className="admin-metric-card admin-metric-card-clickable"
            onClick={() => toggleQuickChip("pro")}
            style={{
              cursor: "pointer",
              borderColor: activePro ? "#4f46e5" : undefined,
              background: activePro ? "#f5f3ff" : undefined,
            }}
          >
            <Statistic
              title="有效 PRO 会员"
              value={summary?.proCount ?? 0}
              loading={summaryLoading && !summary}
              valueStyle={{ color: "#2563eb" }}
              suffix={
                <Text type="secondary" style={{ fontSize: 12 }}>
                  ({pct(summary?.proCount ?? 0, totalCount)})
                </Text>
              }
            />
            <Text type="secondary" style={{ fontSize: 12 }}>
              {activePro ? "已按 PRO 筛选 · 点击取消" : "点击只看有效 PRO"}
            </Text>
          </Card>
        </Col>
        <Col xs={12} sm={12} lg={6}>
          <Card
            size="small"
            className="admin-metric-card admin-metric-card-clickable"
            onClick={() => toggleQuickChip("paid")}
            style={{
              cursor: "pointer",
              borderColor: activePaid ? "#059669" : undefined,
              background: activePaid ? "#ecfdf5" : undefined,
            }}
          >
            <Statistic
              title="已付费用户"
              value={summary?.paidUserCount ?? 0}
              loading={summaryLoading && !summary}
              valueStyle={{ color: "#059669" }}
              suffix={
                <Text type="secondary" style={{ fontSize: 12 }}>
                  ({pct(summary?.paidUserCount ?? 0, totalCount)})
                </Text>
              }
            />
            <Text type="secondary" style={{ fontSize: 12 }}>
              {activePaid ? "已按付费筛选 · 点击取消" : "点击只看付费转化用户"}
            </Text>
          </Card>
        </Col>
        <Col xs={12} sm={12} lg={6}>
          <Card
            size="small"
            className="admin-metric-card admin-metric-card-clickable"
            onClick={() => toggleQuickChip("partner")}
            style={{
              cursor: "pointer",
              borderColor: activePartner ? "#d97706" : undefined,
              background: activePartner ? "#fffbeb" : undefined,
            }}
          >
            <Statistic
              title="已激活练习 / 合伙人"
              value={summary?.practicedUserCount ?? 0}
              loading={summaryLoading && !summary}
              valueStyle={{ color: "#7c3aed" }}
              suffix={
                <Text type="secondary" style={{ fontSize: 12 }}>
                  ({pct(summary?.practicedUserCount ?? 0, totalCount)})
                </Text>
              }
            />
            <Text type="secondary" style={{ fontSize: 12 }}>
              合伙人 {summary?.partnerCount ?? 0} 人 · 点击筛选合伙人
            </Text>
          </Card>
        </Col>
      </Row>

      {/* ── 筛选与快捷视图卡片 ─────────────────────────────────────────────── */}
      <Card size="small" style={{ marginBottom: 14 }}>
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
            marginBottom: 12,
            paddingBottom: 10,
            borderBottom: "1px solid #f1f5f9",
          }}
        >
          <Space wrap size={6}>
            <Text type="secondary" style={{ fontSize: 12, marginRight: 2 }}>
              快捷视图：
            </Text>
            <Button
              size="small"
              type={!activePro && !activePaid && !activePartner && !activeHasNote ? "primary" : "default"}
              onClick={() => {
                let next = withFilter(filters as never, "pro", "")
                next = withFilter(next, "paid", "")
                next = withFilter(next, "partner", "")
                next = withFilter(next, "hasNote", "")
                setFilters(next, "replace")
              }}
            >
              全部
            </Button>
            <Button
              size="small"
              type={activePro ? "primary" : "default"}
              onClick={() => toggleQuickChip("pro")}
            >
              有效 PRO{summary ? ` (${summary.proCount})` : ""}
            </Button>
            <Button
              size="small"
              type={activePaid ? "primary" : "default"}
              onClick={() => toggleQuickChip("paid")}
            >
              已付费{summary ? ` (${summary.paidUserCount})` : ""}
            </Button>
            <Button
              size="small"
              type={activePartner ? "primary" : "default"}
              onClick={() => toggleQuickChip("partner")}
            >
              合伙人{summary ? ` (${summary.partnerCount})` : ""}
            </Button>
            <Button
              size="small"
              type={activeHasNote ? "primary" : "default"}
              onClick={() => toggleQuickChip("hasNote")}
            >
              有备注{summary ? ` (${summary.notedCount})` : ""}
            </Button>
          </Space>
          {hasAnyFilter ? (
            <Button size="small" type="link" onClick={resetAllFilters}>
              重置全部筛选
            </Button>
          ) : null}
        </div>

        <Space wrap size={[8, 8]}>
          <AdminRangePicker value={rangeSelection} onChange={applyRange} />
          <Input.Search
            allowClear
            placeholder="搜索昵称 / 手机号 / 邀请码"
            style={{ width: 280 }}
            value={searchValue}
            onChange={(e) => {
              const val = e.target.value
              setQDraft(val)
              if (val === "") {
                setQDraft(null)
                setFilters(withFilter(filters as never, "q", ""), "replace")
              }
            }}
            onSearch={(value) => {
              setQDraft(null)
              setFilters(withFilter(filters as never, "q", value.trim()), "replace")
            }}
          />
          <Select
            style={{ width: 140 }}
            placeholder="注册渠道"
            allowClear
            options={CHANNEL_OPTIONS.filter((o) => o.value)}
            onChange={(v) => setOne("channel", v ?? "")}
            value={readFilter(filters, "channel")}
          />
          <Select
            style={{ width: 120 }}
            placeholder="合伙人"
            allowClear
            options={YES_NO("合伙人版", "非合伙人")}
            onChange={(v) => setOne("partner", v ?? "")}
            value={readFilter(filters, "partner")}
          />
          <Select
            style={{ width: 130 }}
            placeholder="邀请关系"
            allowClear
            options={YES_NO("已绑定上级", "未绑定上级")}
            onChange={(v) => setOne("rank", v ?? "")}
            value={readFilter(filters, "rank")}
          />
          <Select
            style={{ width: 115 }}
            placeholder="角色"
            allowClear
            options={[
              { value: "admin", label: "管理员" },
              { value: "user", label: "普通用户" },
            ]}
            onChange={(v) => setOne("role", v ?? "")}
            value={activeRole}
          />
        </Space>
      </Card>

      {/* ── 高可读性紧凑用户表（信息按维度聚合，减少无效横向滚动） ──────────── */}
      <Table {...tableProps} rowKey="id" size="middle" scroll={{ x: "max-content" }}>
        <Table.Column<UserRow>
          dataIndex="name"
          title="用户信息"
          width={260}
          sorter
          render={(_, r) => {
            const name = r.name || "（未命名）"
            return (
              <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
                <Avatar
                  size={34}
                  style={{
                    backgroundColor: avatarColor(r.id),
                    flexShrink: 0,
                    fontSize: 13,
                    fontWeight: 700,
                    marginTop: 2,
                  }}
                >
                  {name.slice(0, 1).toUpperCase()}
                </Avatar>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                    <Link
                      href={`/admin/users/${r.id}`}
                      style={{
                        color: "#4F46E5",
                        fontWeight: 600,
                        maxWidth: 140,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {name}
                    </Link>
                    {r.role === "admin" ? <Tag color="purple" style={{ marginInlineEnd: 0 }}>管理员</Tag> : null}
                    {r.hasWechat ? <Tag color="green" style={{ marginInlineEnd: 0 }}>微信</Tag> : null}
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 2, marginTop: 2 }}>
                    {r.phoneMasked ? (
                      <>
                        <Text type="secondary" style={{ fontSize: 12, fontFamily: "monospace" }}>
                          {r.phoneMasked}
                        </Text>
                        <CopyPhoneButton userId={r.id} />
                      </>
                    ) : (
                      <Text type="secondary" style={{ fontSize: 12 }}>未绑手机</Text>
                    )}
                  </div>
                  {r.adminNote ? (
                    <Tooltip title={r.adminNote} placement="topLeft">
                      <div
                        style={{
                          marginTop: 4,
                          padding: "2px 6px",
                          borderRadius: 4,
                          background: "#fffbeb",
                          border: "1px solid #fde68a",
                          color: "#b45309",
                          fontSize: 11.5,
                          maxWidth: 205,
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                        }}
                      >
                        备注：{r.adminNote}
                      </div>
                    </Tooltip>
                  ) : null}
                </div>
              </div>
            )
          }}
        />

        <Table.Column<UserRow>
          title="行为阶段"
          width={120}
          render={(_, r) => {
            const stage = getUserStageBadge(r)
            return (
              <Tooltip title={stage.hint}>
                <Tag color={stage.color} style={{ fontWeight: 500 }}>
                  {stage.label}
                </Tag>
              </Tooltip>
            )
          }}
        />

        <Table.Column<UserRow>
          dataIndex="isPro"
          title="身份与资产"
          width={175}
          render={(_, r) => (
            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <Space size={4} wrap>
                {r.isPro ? (
                  <Tag color="blue" style={{ marginInlineEnd: 0 }}>PRO</Tag>
                ) : r.isProFlagged ? (
                  <Tag color="default" style={{ marginInlineEnd: 0 }}>已过期</Tag>
                ) : (
                  <Tag style={{ marginInlineEnd: 0 }}>免费</Tag>
                )}
                {r.isPartner ? <Tag color="gold" style={{ marginInlineEnd: 0 }}>合伙人</Tag> : null}
              </Space>
              {r.isPro && r.proExpires ? (
                <Text type="secondary" style={{ fontSize: 11.5 }}>
                  至 {formatAdminTime(r.proExpires).slice(0, 10)}
                </Text>
              ) : null}
              <Text type="secondary" style={{ fontSize: 11.5 }}>
                Lv.{r.level ?? 1} · 💎{r.diamonds ?? 0} · 🪙{r.coins ?? 0}
              </Text>
            </div>
          )}
        />

        <Table.Column<UserRow>
          dataIndex="practiceCount"
          title="学习与活跃"
          width={150}
          sorter
          render={(_, r) => {
            const latest = pickLatestIso(r.lastPracticedAt, r.lastEventAt)
            return (
              <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                <span>
                  <Text strong style={{ color: r.practiceCount > 0 ? "#0f172a" : "#94a3b8" }}>
                    {r.practiceCount}
                  </Text>{" "}
                  <Text type="secondary" style={{ fontSize: 12 }}>句</Text>
                </span>
                <Tooltip title={latest ? `最近活跃：${formatAdminTime(latest)}` : "暂无活跃记录"}>
                  <Text type="secondary" style={{ fontSize: 11.5 }}>
                    {latest ? `活跃 ${formatRelativeTime(latest)}` : "暂无活跃"}
                  </Text>
                </Tooltip>
              </div>
            )
          }}
        />

        <Table.Column<UserRow>
          dataIndex="eventCount"
          title="埋点行为"
          width={130}
          render={(_, r) => (
            <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
              <Link
                href={`/admin/users/${r.id}#user-events`}
                style={{
                  color: r.eventCount > 0 ? "#4F46E5" : "#94a3b8",
                  fontWeight: r.eventCount > 0 ? 600 : 400,
                }}
              >
                {r.eventCount} 条轨迹
              </Link>
              <Tooltip title={r.lastEventAt ? `最后埋点：${formatAdminTime(r.lastEventAt)}` : "从未上报"}>
                <Text type="secondary" style={{ fontSize: 11.5 }}>
                  {r.lastEventAt ? formatRelativeTime(r.lastEventAt) : "从未上报"}
                </Text>
              </Tooltip>
            </div>
          )}
        />

        <Table.Column<UserRow>
          dataIndex="paidOrderCount"
          title="付费贡献"
          width={125}
          sorter
          render={(_, r) => (
            <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
              <Text
                strong={r.revenueFen > 0}
                style={{ color: r.revenueFen > 0 ? "#059669" : "#94a3b8" }}
              >
                ¥{(r.revenueFen / 100).toFixed(2)}
              </Text>
              <Text type="secondary" style={{ fontSize: 11.5 }}>
                {r.paidOrderCount > 0 ? `${r.paidOrderCount} 笔订单` : "未下单"}
              </Text>
            </div>
          )}
        />

        <Table.Column<UserRow>
          dataIndex="signupLabel"
          title="来源与邀请"
          width={185}
          render={(_, r) => (
            <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
              <Tooltip title={r.signupLabel || "无来源归因"}>
                <Text
                  style={{
                    fontSize: 12,
                    maxWidth: 165,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                    display: "inline-block",
                  }}
                >
                  {r.signupLabel || "—"}
                </Text>
              </Tooltip>
              <Space size={6} style={{ fontSize: 11.5 }}>
                {r.inviteCode ? (
                  <Text type="secondary" style={{ fontFamily: "monospace", fontSize: 11.5 }}>
                    码 {r.inviteCode}
                  </Text>
                ) : null}
                {r.referredBy ? (
                  <Link href={`/admin/users/${r.referredBy}`} style={{ color: "#4F46E5", fontSize: 11.5 }}>
                    看上级
                  </Link>
                ) : null}
              </Space>
            </div>
          )}
        />

        <Table.Column<UserRow>
          dataIndex="createdAt"
          title="注册时间"
          width={155}
          sorter
          render={(d: string) =>
            d ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                <span style={{ fontSize: 12.5 }}>{formatAdminTime(d)}</span>
                <Text type="secondary" style={{ fontSize: 11.5 }}>
                  {formatRelativeTime(d)}
                </Text>
              </div>
            ) : (
              "-"
            )
          }
        />

        <Table.Column<UserRow>
          title="操作"
          width={86}
          fixed="right"
          render={(_, record) => (
            <Link href={`/admin/users/${record.id}`}>
              <Button size="small" type="primary" ghost>
                查看详情
              </Button>
            </Link>
          )}
        />
      </Table>
    </List>
  )
}
