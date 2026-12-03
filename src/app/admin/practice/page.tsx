"use client"

import { useState } from "react"
import { Input, Table, Space, Tag, Tooltip, Typography } from "antd"
import { List, useTable } from "@refinedev/antd"
import Link from "next/link"
import DrilldownBanner from "@/components/admin/DrilldownBanner"
import { drilldownBadges, withFilter, withoutDrilldown } from "@/lib/admin-drilldown"
import { formatAdminTime } from "@/lib/admin-time"
import { AdminRangePicker } from "@/components/admin/AdminRangePicker"
import { readRangeSelection } from "@/lib/admin-range-filters"
import type { RangeSelection } from "@/lib/admin-range"

const { Text } = Typography

interface PracticeRow {
  id: string
  userId: string
  sentenceId: string
  score: number | null
  mistakes: number
  isReview: number
  userInput: string | null
  createdAt: string
  userName: string | null
  userPhone: string | null
  chinese: string | null
  english: string | null
  sentenceDeleted?: boolean
}

function fmtTime(v: string | null): string {
  return formatAdminTime(v)
}

function readFilterValue(filters: unknown, field: string): string {
  if (!Array.isArray(filters)) return ""
  const hit = (filters as Array<{ field?: unknown; value?: unknown }>).find(
    (f) => f && String(f.field) === field,
  )
  return hit?.value == null ? "" : String(hit.value)
}

export default function PracticeRecordsList() {
  const { tableProps, filters, setFilters } = useTable({
    pagination: { pageSize: 20 },
    syncWithLocation: true,
  })
  const [qDraft, setQDraft] = useState<string | null>(null)
  const filterQ = readFilterValue(filters, "q")
  const searchValue = qDraft ?? filterQ

  const rangeSelection = readRangeSelection(filters, "all")
  const applyRange = (next: RangeSelection) => {
    let nextFilters = withFilter(filters as never, "range", next.range === "all" ? "" : next.range)
    nextFilters = withFilter(nextFilters, "from", next.from ?? "")
    nextFilters = withFilter(nextFilters, "to", next.to ?? "")
    setFilters(nextFilters, "replace")
  }

  return (
    <List title="练习记录" headerButtons={null}>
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
            placeholder="搜索用户昵称 / 手机号 / 句子内容"
            style={{ width: 360 }}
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
          dataIndex="createdAt"
          title="练习时间"
          width={170}
          render={(v: string) => fmtTime(v)}
        />
        <Table.Column
          dataIndex="userId"
          title="用户"
          width={180}
          render={(_: string, row: PracticeRow) => (
            <Space size={4}>
              <Link href={`/admin/users/${row.userId}`} style={{ color: "#4F46E5" }}>
                {row.userName || "(未命名)"}
              </Link>
              {row.userPhone ? (
                <Text type="secondary" style={{ fontSize: 12 }}>
                  {row.userPhone}
                </Text>
              ) : null}
            </Space>
          )}
        />
        <Table.Column
          dataIndex="chinese"
          title="句子"
          ellipsis
          render={(_: string | null, row: PracticeRow) => {
            if (!row.chinese && !row.english) {
              return (
                <Space size={6}>
                  <Text type="secondary">（句子已删除）</Text>
                  <Tag>课程/句子已下架</Tag>
                </Space>
              )
            }
            return (
              <Space size={6}>
                <Tooltip title={row.english ?? ""}>
                  <span>{row.chinese ?? row.english}</span>
                </Tooltip>
                {row.sentenceDeleted ? <Tag>课程/句子已下架</Tag> : null}
              </Space>
            )
          }}
        />
        <Table.Column
          dataIndex="score"
          title="得分"
          width={90}
          render={(v: number | null) =>
            v == null ? (
              <Text type="secondary">—</Text>
            ) : (
              <Tag color={v >= 90 ? "green" : v >= 60 ? "orange" : "red"}>{v}</Tag>
            )
          }
        />
        <Table.Column dataIndex="mistakes" title="错字" width={70} />
        <Table.Column
          dataIndex="isReview"
          title="类型"
          width={80}
          render={(v: number) => (v ? <Tag color="purple">复习</Tag> : <Tag>新学</Tag>)}
        />
        <Table.Column
          dataIndex="userInput"
          title="用户输入"
          ellipsis
          render={(v: string | null) => v || <Text type="secondary">—</Text>}
        />
      </Table>
    </List>
  )
}
