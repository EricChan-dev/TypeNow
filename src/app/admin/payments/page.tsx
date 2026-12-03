"use client"

import { List, useTable } from "@refinedev/antd"
import { PLANS, memberTierLabel } from "@/lib/pricing"
import { Input, Select, Space, Table, Tag, Tooltip, Typography } from "antd"
import Link from "next/link"
import { useEffect, useState } from "react"
import { PROVIDER_META, PROVIDER_PROVIDERS, providerColor, providerLabel } from "@/lib/payout-channel"
import DrilldownBanner from "@/components/admin/DrilldownBanner"
import { CopyPhoneButton } from "@/components/admin/CopyPhoneButton"
import { drilldownBadges, withFilter, withoutDrilldown } from "@/lib/admin-drilldown"
import { formatAdminTime } from "@/lib/admin-time"
import { AdminRangePicker } from "@/components/admin/AdminRangePicker"
import { readRangeSelection } from "@/lib/admin-range-filters"
import type { RangeSelection } from "@/lib/admin-range"

interface PaymentOrderRow {
  id: string
  userId: string
  userName?: string | null
  userPhoneMasked?: string | null
  provider?: string | null
  paymentChannel?: string | null
  outTradeNo: string
  transactionId?: string | null
  plan: string
  amount: number
  status: string
  paidAt?: string | null
  createdAt: string
}

export default function PaymentsList() {
  const { tableProps, filters, setFilters } = useTable({
    pagination: { pageSize: 20 },
    syncWithLocation: true,
  })
  const [qDraft, setQDraft] = useState<string | null>(null)

  const readFilter = (field: string) => {
    const hit = (filters ?? []).find((f) => "field" in f && f.field === field)
    return hit && "value" in hit && hit.value != null ? String(hit.value) : ""
  }

  const filterQ = readFilter("q")
  const searchValue = qDraft ?? filterQ

  const rangeSelection = readRangeSelection(filters, "all")
  const applyRange = (next: RangeSelection) => {
    let nextFilters = withFilter(filters as never, "range", next.range === "all" ? "" : next.range)
    nextFilters = withFilter(nextFilters, "from", next.from ?? "")
    nextFilters = withFilter(nextFilters, "to", next.to ?? "")
    setFilters(nextFilters, "replace")
  }

  const [byProvider, setByProvider] = useState<
    Record<string, { orders: number; paidOrders: number; paidFen: number }> | null
  >(null)
  useEffect(() => {
    const params = new URLSearchParams({ pageSize: "1" })
    for (const f of filters ?? []) {
      if ("field" in f && f.field && "value" in f && f.value != null && f.value !== "") {
        params.set(String(f.field), String(f.value))
      }
    }
    let alive = true
    fetch(`/api/admin/payment-orders?${params.toString()}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (alive && j?.byProvider) setByProvider(j.byProvider)
      })
      .catch(() => null)
    return () => {
      alive = false
    }
  }, [filters])

  return (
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
            placeholder="渠道"
            style={{ width: 110 }}
            value={readFilter("provider") || undefined}
            onChange={(v) => setFilters(withFilter(filters as never, "provider", v ?? ""), "replace")}
            options={PROVIDER_PROVIDERS.map((p) => ({ value: p, label: PROVIDER_META[p].label }))}
          />
          <Select
            allowClear
            placeholder="订单状态"
            style={{ width: 120 }}
            value={readFilter("status") || undefined}
            onChange={(v) => setFilters(withFilter(filters as never, "status", v ?? ""), "replace")}
            options={[
              { value: "paid", label: "已支付" },
              { value: "pending", label: "待支付" },
              { value: "cancelled", label: "已取消" },
              { value: "expired", label: "已过期" },
            ]}
          />
          <Select
            allowClear
            placeholder="方案档位"
            style={{ width: 130 }}
            value={readFilter("plan") || undefined}
            onChange={(v) => setFilters(withFilter(filters as never, "plan", v ?? ""), "replace")}
            options={PLANS.map((p) => ({ value: p.key, label: p.label }))}
          />
          <Input.Search
            allowClear
            placeholder="搜订单号 / 渠道流水号 / 姓名 / 手机号"
            style={{ width: 320 }}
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

      {byProvider ? (
        <div
          style={{
            display: "flex",
            gap: 12,
            flexWrap: "wrap",
            marginBottom: 12,
          }}
        >
          {PROVIDER_PROVIDERS.map((p) => {
            const b = byProvider[p] ?? { orders: 0, paidOrders: 0, paidFen: 0 }
            return (
              <div
                key={p}
                style={{
                  flex: "1 1 200px",
                  minWidth: 180,
                  border: "1px solid #f0f0f0",
                  borderRadius: 8,
                  padding: "10px 12px",
                }}
              >
                <Space size={6}>
                  <Tag color={PROVIDER_META[p].color} style={{ marginInlineEnd: 0 }}>
                    {PROVIDER_META[p].label}
                  </Tag>
                  <span style={{ fontSize: 12, color: "rgba(0,0,0,0.45)" }}>已支付</span>
                  <b>{b.paidOrders}</b>
                  <span style={{ fontSize: 12, color: "rgba(0,0,0,0.65)" }}>
                    笔 · ¥{(b.paidFen / 100).toFixed(2)}
                  </span>
                </Space>
                <div style={{ fontSize: 12, color: "rgba(0,0,0,0.45)", marginTop: 4 }}>
                  全部订单 {b.orders} 笔
                </div>
              </div>
            )
          })}
        </div>
      ) : null}

      <Table {...tableProps} rowKey="id" scroll={{ x: "max-content" }}>
        <Table.Column
          title="用户"
          key="user"
          width={210}
          render={(_: unknown, r: PaymentOrderRow) => (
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
          dataIndex="provider"
          title="渠道"
          width={100}
          render={(v: string | null, r: { paymentChannel?: string | null }) => {
            const tag = <Tag color={providerColor(v)}>{providerLabel(v)}</Tag>
            return r.paymentChannel ? (
              <Tooltip title={`支付方式：${r.paymentChannel}`}>{tag}</Tooltip>
            ) : (
              tag
            )
          }}
        />
        <Table.Column
          dataIndex="outTradeNo"
          title="商户订单号"
          ellipsis
          width={210}
          render={(v: string) =>
            v ? (
              <Typography.Text copyable={{ text: v }} style={{ fontSize: 12, fontFamily: "monospace" }}>
                {v}
              </Typography.Text>
            ) : (
              "—"
            )
          }
        />
        <Table.Column
          dataIndex="transactionId"
          title="渠道流水号"
          ellipsis
          width={220}
          render={(v: string | null | undefined) =>
            v ? (
              <Typography.Text copyable={{ text: v }} style={{ fontSize: 12, fontFamily: "monospace" }}>
                {v}
              </Typography.Text>
            ) : (
              <Typography.Text type="secondary">—</Typography.Text>
            )
          }
        />
        <Table.Column
          dataIndex="plan"
          title="方案"
          width={100}
          render={(p: string) => memberTierLabel(p)}
        />
        <Table.Column
          dataIndex="amount"
          title="金额"
          width={100}
          render={(a: number) => `¥${(a / 100).toFixed(2)}`}
        />
        <Table.Column
          dataIndex="status"
          title="状态"
          width={100}
          render={(s: string) => {
            const colors: Record<string, string> = {
              pending: "orange",
              paid: "green",
              expired: "default",
              cancelled: "red",
            }
            const labels: Record<string, string> = {
              pending: "待支付",
              paid: "已支付",
              expired: "已过期",
              cancelled: "已取消",
            }
            return <Tag color={colors[s] || "default"}>{labels[s] || s}</Tag>
          }}
        />
        <Table.Column
          dataIndex="paidAt"
          title="支付时间"
          width={175}
          render={(d: string) => (d ? formatAdminTime(d) : "-")}
        />
        <Table.Column
          dataIndex="createdAt"
          title="创建时间"
          width={175}
          render={(d: string) => (d ? formatAdminTime(d) : "-")}
        />
      </Table>
    </List>
  )
}
