"use client"

import { useState } from "react"
import { List, useTable } from "@refinedev/antd"
import { useInvalidate } from "@refinedev/core"
import { PLANS, memberTierLabel } from "@/lib/pricing"
import { Alert, Button, Input, Modal, Select, Space, Table, Tag, Tooltip, message } from "antd"
import Link from "next/link"
import DrilldownBanner from "@/components/admin/DrilldownBanner"
import { PartnerApprovalSection } from "@/components/admin/PartnerApprovalSection"
import { CopyPhoneButton } from "@/components/admin/CopyPhoneButton"
import { drilldownBadges, withFilter, withoutDrilldown } from "@/lib/admin-drilldown"
import { formatAdminTime } from "@/lib/admin-time"
import { AdminRangePicker } from "@/components/admin/AdminRangePicker"
import { readRangeSelection } from "@/lib/admin-range-filters"
import type { RangeSelection } from "@/lib/admin-range"
import { providerColor, providerLabel } from "@/lib/payout-channel"

interface SubscriptionRow {
  id: string
  userId: string
  plan: string
  status: "active" | "cancelled" | "expired"
  effectiveStatus: string
  paymentOrderId: string | null
  expiresAt: string | null
  userName?: string | null
  userPhoneMasked?: string | null
  provider?: string | null
  paymentChannel?: string | null
  orderAmount?: number | null
  orderStatus?: string | null
  outTradeNo?: string | null
  refundStatus?: "processing" | "success" | "failed" | null
}

function readFilterValue(filters: unknown, field: string): string {
  if (!Array.isArray(filters)) return ""
  const hit = (filters as Array<{ field?: unknown; value?: unknown }>).find(
    (f) => f && String(f.field) === field,
  )
  return hit?.value == null ? "" : String(hit.value)
}

const REFUND_STATUS_META: Record<string, { label: string; color: string }> = {
  success: { label: "已退款", color: "red" },
  processing: { label: "退款中", color: "processing" },
  failed: { label: "退款失败(可重试)", color: "orange" },
}

export default function SubscriptionsList() {
  const { tableProps, tableQuery, filters, setFilters } = useTable({
    pagination: { pageSize: 20 },
    syncWithLocation: true,
  })
  const invalidate = useInvalidate()
  const [messageApi, contextHolder] = message.useMessage()
  const [refundTarget, setRefundTarget] = useState<SubscriptionRow | null>(null)
  const [refundReason, setRefundReason] = useState("")
  const [refunding, setRefunding] = useState(false)
  const [qDraft, setQDraft] = useState<string | null>(null)

  const filterQ = readFilterValue(filters, "q")
  const searchValue = qDraft ?? filterQ

  const submitRefund = async () => {
    if (!refundTarget) return
    setRefunding(true)
    try {
      const res = await fetch(`/api/admin/subscriptions/${refundTarget.id}/refund`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: refundReason.trim() }),
      })
      const json = (await res.json()) as { success?: boolean; message?: string; error?: string }
      if (!res.ok || !json.success) {
        messageApi.error(json.error || "退款失败")
        return
      }
      messageApi.success(json.message || "退款已提交")
      setRefundTarget(null)
      setRefundReason("")
      await invalidate({ resource: "subscriptions", invalidates: ["list"] })
      void tableQuery.refetch()
    } catch (e) {
      messageApi.error(e instanceof Error ? e.message : "网络错误")
    } finally {
      setRefunding(false)
    }
  }

  const rangeSelection = readRangeSelection(filters, "all")
  const applyRange = (next: RangeSelection) => {
    let nextFilters = withFilter(filters as never, "range", next.range === "all" ? "" : next.range)
    nextFilters = withFilter(nextFilters, "from", next.from ?? "")
    nextFilters = withFilter(nextFilters, "to", next.to ?? "")
    setFilters(nextFilters, "replace")
  }

  const isAlipayTarget = (refundTarget?.provider ?? "").startsWith("alipay")
  const refundChannelText = isAlipayTarget ? "支付宝原路退回" : "微信支付原路退回"

  return (
    <>
      {contextHolder}
      <PartnerApprovalSection />

      <List>
        <DrilldownBanner
          badges={drilldownBadges(filters as never)}
          onClear={() => {
            setQDraft(null)
            setFilters(withoutDrilldown(filters as never), "replace")
          }}
        />

        <div style={{ marginBottom: 16 }}>
          <Space wrap>
            <AdminRangePicker value={rangeSelection} onChange={applyRange} />
            <Select
              allowClear
              placeholder="订阅状态"
              style={{ width: 130 }}
              value={readFilterValue(filters, "status") || undefined}
              onChange={(v) => setFilters(withFilter(filters as never, "status", v ?? ""), "replace")}
              options={[
                { value: "active", label: "生效中" },
                { value: "cancelled", label: "已取消" },
                { value: "expired", label: "已过期" },
              ]}
            />
            <Select
              allowClear
              placeholder="方案档位"
              style={{ width: 130 }}
              value={readFilterValue(filters, "plan") || undefined}
              onChange={(v) => setFilters(withFilter(filters as never, "plan", v ?? ""), "replace")}
              options={PLANS.map((p) => ({ value: p.key, label: p.label }))}
            />
            <Input.Search
              allowClear
              placeholder="搜索用户姓名 / 手机号 / 订单号"
              style={{ width: 300 }}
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
          </Space>
        </div>

        <Table {...tableProps} rowKey="id" scroll={{ x: "max-content" }}>
          <Table.Column
            title="用户"
            key="user"
            width={210}
            render={(_: unknown, r: SubscriptionRow) => (
              <Space direction="vertical" size={0}>
                <Link href={`/admin/users/${r.userId}`} style={{ color: "#4F46E5" }}>
                  {r.userName || "（无名）"}
                </Link>
                {r.userPhoneMasked ? (
                  <Space size={0}>
                    <span style={{ fontFamily: "monospace", fontSize: 12, color: "#8c8c8c" }}>
                      {r.userPhoneMasked}
                    </span>
                    <CopyPhoneButton userId={r.userId} />
                  </Space>
                ) : null}
              </Space>
            )}
          />
          <Table.Column
            dataIndex="plan"
            title="方案"
            width={110}
            render={(p: string) => memberTierLabel(p)}
          />
          <Table.Column
            dataIndex="provider"
            title="支付渠道"
            width={100}
            render={(v: string | null | undefined, r: SubscriptionRow) => {
              if (!r.paymentOrderId) return <Tag>赠送/体验</Tag>
              return <Tag color={providerColor(v ?? null)}>{providerLabel(v ?? null)}</Tag>
            }}
          />
          <Table.Column
            dataIndex="orderAmount"
            title="实付金额"
            width={100}
            render={(fen: number | null | undefined) =>
              fen != null ? `¥${(fen / 100).toFixed(2)}` : "—"
            }
          />
          <Table.Column
            dataIndex="effectiveStatus"
            title="状态"
            width={130}
            render={(s: string) => {
              const colors: Record<string, string> = {
                active: "green",
                cancelled: "orange",
                expired: "default",
                expired_stale: "default",
              }
              const labels: Record<string, string> = {
                active: "有效",
                cancelled: "已取消",
                expired: "已过期",
                expired_stale: "已过期(未清理)",
              }
              return <Tag color={colors[s] || "default"}>{labels[s] || s}</Tag>
            }}
          />
          <Table.Column
            dataIndex="refundStatus"
            title="退款状态"
            width={130}
            render={(s: string | null | undefined) => {
              if (!s) return <span style={{ color: "#bbb" }}>—</span>
              const meta = REFUND_STATUS_META[s] ?? { label: s, color: "default" }
              return <Tag color={meta.color}>{meta.label}</Tag>
            }}
          />
          <Table.Column
            dataIndex="startsAt"
            title="开始时间"
            width={175}
            render={(d: string) => (d ? formatAdminTime(d) : "-")}
          />
          <Table.Column
            dataIndex="expiresAt"
            title="到期时间"
            width={175}
            render={(d: string) => (d ? formatAdminTime(d) : "-")}
          />
          <Table.Column
            dataIndex="createdAt"
            title="创建时间"
            width={175}
            render={(d: string) => (d ? formatAdminTime(d) : "-")}
          />
          <Table.Column
            title="操作"
            key="actions"
            fixed="right"
            width={110}
            render={(_: unknown, r: SubscriptionRow) => {
              const disabledReason = !r.paymentOrderId
                ? "该订阅没有关联支付订单（赠送/体验），无法退款"
                : r.refundStatus === "success" || r.refundStatus === "processing"
                  ? "该关联订单已发起或完成退款"
                  : null
              const button = (
                <Button
                  size="small"
                  danger
                  disabled={Boolean(disabledReason)}
                  onClick={() => {
                    setRefundReason("")
                    setRefundTarget(r)
                  }}
                >
                  {r.refundStatus === "failed" ? "重试退款" : "退款"}
                </Button>
              )
              return disabledReason ? <Tooltip title={disabledReason}>{button}</Tooltip> : button
            }}
          />
        </Table>
      </List>

      <Modal
        open={Boolean(refundTarget)}
        title="确认全额退款"
        okText="确认退款"
        cancelText="取消"
        okButtonProps={{ danger: true, loading: refunding }}
        onOk={submitRefund}
        onCancel={() => {
          if (!refunding) setRefundTarget(null)
        }}
      >
        <Alert
          type="warning"
          showIcon
          message="退款不可撤销，且会立刻收回会员权益"
          description={
            <ul style={{ margin: 0, paddingLeft: 18 }}>
              <li>按订单全额通过{refundChannelText}（金额由订单决定，不能改）</li>
              <li>该订阅会被取消，用户会员权益按剩余有效订阅重算</li>
              <li>该订单产生的分销佣金会回扣（已提现的转为待抵扣欠款）</li>
              <li>用户会收到一条「订单已退款」站内通知</li>
            </ul>
          }
          style={{ marginBottom: 12 }}
        />
        <div style={{ marginBottom: 16, fontSize: 13, color: "rgba(0,0,0,0.65)" }}>
          {refundTarget
            ? `用户：${refundTarget.userName || "（无名）"}${
                refundTarget.userPhoneMasked ? ` · ${refundTarget.userPhoneMasked}` : ""
              }　方案：${memberTierLabel(refundTarget.plan)}${
                refundTarget.orderAmount != null
                  ? `　实付：¥${(refundTarget.orderAmount / 100).toFixed(2)}`
                  : ""
              }　渠道：${providerLabel(refundTarget.provider ?? null)}　到期：${
                refundTarget.expiresAt ? formatAdminTime(refundTarget.expiresAt) : "-"
              }`
            : ""}
        </div>
        <Input.TextArea
          rows={3}
          maxLength={80}
          showCount
          value={refundReason}
          onChange={(e) => setRefundReason(e.target.value)}
          placeholder={`退款原因（可选，会记入退款流水；正式原因请以${
            isAlipayTarget ? "支付宝商家中心" : "微信商户平台"
          }为准）`}
        />
      </Modal>
    </>
  )
}
