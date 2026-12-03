"use client"

import { Segmented, Space } from "antd"
import {
  RANGE_OPTIONS,
  defaultCustomRange,
  isValidDateStr,
  type RangeSelection,
  type StatsRange,
} from "@/lib/admin-range"

interface AdminRangePickerProps {
  value: RangeSelection
  onChange: (next: RangeSelection) => void
  /** 裁剪选项（例如反馈页不需要「不限」） */
  allowed?: readonly StatsRange[]
}

export function AdminRangePicker({ value, onChange, allowed }: AdminRangePickerProps) {
  const options = RANGE_OPTIONS.filter((o) => !allowed || allowed.includes(o.value))
  const fallback = defaultCustomRange()
  const today = fallback.to

  return (
    <Space size={8} wrap align="center">
      <Segmented
        size="middle"
        value={value.range}
        options={options.map((o) => ({ label: o.label, value: o.value }))}
        onChange={(next) => {
          const range = next as StatsRange
          if (range === "custom") {
            onChange({
              range: "custom",
              from: isValidDateStr(value.from) ? value.from : fallback.from,
              to: isValidDateStr(value.to) ? value.to : fallback.to,
            })
            return
          }
          onChange({ range, from: null, to: null })
        }}
      />

      {value.range === "custom" ? (
        <Space size={6} align="center">
          <input
            type="date"
            aria-label="开始日期"
            value={value.from ?? fallback.from}
            max={value.to ?? today}
            onChange={(e) => {
              const nextFrom = e.target.value
              if (!isValidDateStr(nextFrom)) return
              const nextTo = isValidDateStr(value.to) ? value.to : fallback.to
              onChange({
                range: "custom",
                from: nextFrom <= nextTo ? nextFrom : nextTo,
                to: nextFrom <= nextTo ? nextTo : nextFrom,
              })
            }}
            className="admin-date-input"
          />
          <span style={{ color: "#94A3B8", fontSize: 12 }}>至</span>
          <input
            type="date"
            aria-label="结束日期"
            value={value.to ?? fallback.to}
            min={value.from ?? undefined}
            max={today}
            onChange={(e) => {
              const nextTo = e.target.value
              if (!isValidDateStr(nextTo)) return
              const nextFrom = isValidDateStr(value.from) ? value.from : fallback.from
              onChange({
                range: "custom",
                from: nextFrom <= nextTo ? nextFrom : nextTo,
                to: nextFrom <= nextTo ? nextTo : nextFrom,
              })
            }}
            className="admin-date-input"
          />
        </Space>
      ) : null}
    </Space>
  )
}
