"use client"

import { useState, useEffect } from "react"
import { Loader2 } from "lucide-react"
import { memberTierLabel } from "@/lib/pricing"

interface SubRecord {
  id: string
  plan: string
  status: string
  startsAt: string
  expiresAt: string
}

// 档位名走唯一事实源（lib/pricing）。此前这里自己写了一份映射，漏了季度档，
// 把 partner 写成了「永久会员」。该档现名「合伙人版」（2026-10-10 起
// 学习权益 + 推广权益，⚠️ 未经律师复核，见 docs/membership-alignment-risk-2026-10.md）。

const STATUS_LABELS: Record<string, { label: string; className: string }> = {
  active: { label: "生效中", className: "is-active" },
  expired: { label: "已到期", className: "is-expired" },
  cancelled: { label: "已取消", className: "is-cancelled" },
}

function formatDate(iso: string): string {
  if (!iso) return "—"
  const d = new Date(iso)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
}

export function MembershipHistory() {
  const [rows, setRows] = useState<SubRecord[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    fetch("/api/user/subscriptions")
      .then((r) => r.json())
      .then(({ data }) => setRows(data ?? []))
      .catch(() => setRows([]))
      .finally(() => setLoading(false))
  }, [])

  if (loading) {
    return (
      <div className="mh-loading">
        <Loader2 className="h-4 w-4 animate-spin" />
        <span>加载中…</span>
      </div>
    )
  }

  if (rows.length === 0) {
    return <p className="mh-empty">暂无订阅记录</p>
  }

  return (
    <div className="mh-list">
      {rows.map((row) => {
        const status = STATUS_LABELS[row.status] ?? { label: row.status, className: "is-expired" }
        return (
          <div key={row.id} className="mh-row">
            <span className="mh-plan">{memberTierLabel(row.plan)}</span>
            <span className="mh-range">
              {formatDate(row.startsAt)} → {row.expiresAt ? formatDate(row.expiresAt) : "永久"}
            </span>
            <span className={`mh-status ${status.className}`}>{status.label}</span>
          </div>
        )
      })}
    </div>
  )
}
