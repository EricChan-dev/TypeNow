"use client"

import { useState } from "react"
import { List, useTable, ShowButton } from "@refinedev/antd"
import { Input, Select, Space, Table, Tag, Tooltip } from "antd"
import Link from "next/link"
import DrilldownBanner from "@/components/admin/DrilldownBanner"
import { CopyPhoneButton } from "@/components/admin/CopyPhoneButton"
import { drilldownBadges, withFilter, withoutDrilldown } from "@/lib/admin-drilldown"
import { formatAdminTime } from "@/lib/admin-time"
import { AdminRangePicker } from "@/components/admin/AdminRangePicker"
import { readRangeSelection } from "@/lib/admin-range-filters"
import type { RangeSelection } from "@/lib/admin-range"
import { SIGNUP_CHANNELS, signupChannelLabel } from "@/lib/signup-source"

const CHANNEL_OPTIONS = SIGNUP_CHANNELS.map((v) => ({ value: v, label: signupChannelLabel(v) }))
const YES_NO = (onLabel: string, offLabel: string) => [
  { value: "", label: "不限" },
  { value: "1", label: onLabel },
  { value: "0", label: offLabel },
]

function readFilter(filters: unknown, field: string): string | undefined {
  if (!Array.isArray(filters)) return undefined
  const hit = (filters as Array<{ field?: string; value?: unknown }>).find(
    (f) => f?.field === field,
  )
  const v = hit?.value
  return v == null || v === "" ? undefined : String(v)
}

export default function UsersList() {
  const { tableProps, filters, setFilters } = useTable({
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
          <Input.Search
            allowClear
            placeholder="搜索昵称 / 手机号 / 邀请码"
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
          <Select
            style={{ width: 150 }}
            placeholder="渠道"
            allowClear
            options={CHANNEL_OPTIONS.filter((o) => o.value)}
            onChange={(v) => setOne("channel", v ?? "")}
            value={readFilter(filters, "channel")}
          />
          <Select
            style={{ width: 130 }}
            placeholder="合伙人"
            allowClear
            options={YES_NO("合伙人版", "非合伙人")}
            onChange={(v) => setOne("partner", v ?? "")}
            value={readFilter(filters, "partner")}
          />
          <Select
            style={{ width: 140 }}
            placeholder="邀请关系"
            allowClear
            options={YES_NO("已绑定上级", "未绑定上级")}
            onChange={(v) => setOne("rank", v ?? "")}
            value={readFilter(filters, "rank")}
          />
          <Select
            style={{ width: 130 }}
            placeholder="角色"
            allowClear
            options={[
              { value: "admin", label: "管理员" },
              { value: "user", label: "普通用户" },
            ]}
            onChange={(v) => setOne("role", v ?? "")}
            value={readFilter(filters, "role")}
          />
        </Space>
      </div>

      <Table {...tableProps} rowKey="id" scroll={{ x: "max-content" }}>
        <Table.Column
          dataIndex="name"
          title="昵称"
          ellipsis
          sorter
          render={(n: string | null, r: { id: string }) => (
            <Link href={`/admin/users/${r.id}`} style={{ color: "#4F46E5" }}>
              {n || "（无名）"}
            </Link>
          )}
        />
        <Table.Column
          dataIndex="adminNote"
          title="备注"
          width={200}
          ellipsis={{ showTitle: false }}
          render={(v: string | null) =>
            v ? (
              <Tooltip title={v} placement="topLeft">
                <span style={{ fontSize: 12, color: "#d48806" }}>{v}</span>
              </Tooltip>
            ) : (
              <span style={{ fontSize: 12, color: "#bbb" }}>—</span>
            )
          }
        />
        <Table.Column
          dataIndex="phoneMasked"
          title="手机"
          width={160}
          sorter
          render={(v: string | null, r: { id: string }) =>
            v ? (
              <Space size={0}>
                <span style={{ fontFamily: "monospace" }}>{v}</span>
                <CopyPhoneButton userId={r.id} />
              </Space>
            ) : (
              "—"
            )
          }
        />
        <Table.Column
          dataIndex="signupLabel"
          title="来源"
          width={190}
          ellipsis
          render={(v: string | null) => <span style={{ fontSize: 12 }}>{v || "—"}</span>}
        />
        <Table.Column
          dataIndex="inviteCode"
          title="邀请码"
          width={110}
          render={(v: string | null) => (v ? <span style={{ fontFamily: "monospace" }}>{v}</span> : "—")}
        />
        <Table.Column
          dataIndex="hasWechat"
          title="微信"
          width={70}
          render={(w: boolean) => (w ? <Tag color="green">已绑</Tag> : <Tag>—</Tag>)}
        />
        <Table.Column
          dataIndex="isPro"
          title="会员"
          width={110}
          render={(p: boolean, r: { isProFlagged?: boolean }) =>
            p ? (
              <Tag color="blue">PRO</Tag>
            ) : r.isProFlagged ? (
              <Tag color="default">已过期</Tag>
            ) : (
              <Tag>免费</Tag>
            )
          }
        />
        <Table.Column
          dataIndex="isPartner"
          title="合伙人版"
          width={80}
          render={(p: boolean) => (p ? <Tag color="gold">是</Tag> : <Tag>—</Tag>)}
        />
        <Table.Column
          dataIndex="role"
          title="角色"
          width={80}
          render={(r: string) =>
            r === "admin" ? <Tag color="purple">管理员</Tag> : <Tag>用户</Tag>
          }
        />
        <Table.Column dataIndex="practiceCount" title="练习句数" width={100} sorter />
        <Table.Column dataIndex="eventCount" title="埋点数" width={90} />
        <Table.Column dataIndex="paidOrderCount" title="已付订单" width={90} sorter />
        <Table.Column dataIndex="diamonds" title="钻石" width={80} sorter />
        <Table.Column dataIndex="coins" title="金币" width={80} sorter />
        <Table.Column
          dataIndex="referredBy"
          title="邀请人"
          width={100}
          ellipsis
          render={(v: string | null) =>
            v ? (
              <Link href={`/admin/users/${v}`} style={{ color: "#4F46E5" }}>
                查看
              </Link>
            ) : (
              "—"
            )
          }
        />
        <Table.Column
          dataIndex="createdAt"
          title="注册时间"
          width={170}
          sorter
          render={(d: string) => (d ? formatAdminTime(d) : "-")}
        />
        <Table.Column
          title="操作"
          width={70}
          fixed="right"
          render={(_: unknown, record: { id: string }) => (
            <Space>
              <ShowButton recordItemId={record.id} hideText size="small" />
            </Space>
          )}
        />
      </Table>
    </List>
  )
}
