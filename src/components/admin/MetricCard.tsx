"use client"

import { Card, Statistic } from "antd"
import Link from "next/link"
import type { CSSProperties, ReactNode } from "react"

interface Props {
  title: string
  value: string | number
  prefix?: ReactNode
  suffix?: ReactNode
  valueStyle?: CSSProperties
  loading?: boolean
  /** 有值时可点；不传则是纯展示卡片 */
  href?: string
  /** 落点说明或辅助副指标（例如"这段时间练过的用户"或"占净收入 72.5%"） */
  drillHint?: string
}

export default function MetricCard({
  title,
  value,
  prefix,
  suffix,
  valueStyle,
  loading,
  href,
  drillHint,
}: Props) {
  const card = (
    <Card
      loading={loading}
      hoverable={Boolean(href)}
      size="small"
      className={href ? "admin-metric-card admin-metric-card-clickable" : "admin-metric-card"}
    >
      <Statistic
        title={title}
        value={value}
        prefix={prefix}
        suffix={suffix}
        valueStyle={valueStyle}
      />
      {drillHint ? (
        <div
          style={{
            fontSize: 12,
            color: href ? "#4F46E5" : "#64748B",
            marginTop: 6,
            lineHeight: 1.4,
            fontWeight: href ? 500 : 400,
          }}
        >
          {href ? `${drillHint} →` : drillHint}
        </div>
      ) : null}
    </Card>
  )

  return href ? (
    <Link href={href} style={{ display: "block", height: "100%" }}>
      {card}
    </Link>
  ) : (
    card
  )
}
