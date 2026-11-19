"use client"

import { List, useTable } from "@refinedev/antd"
import { memberTierLabel } from "@/lib/pricing"
import { Input, Select, Space, Table, Tag, Tooltip } from "antd"
import Link from "next/link"
import { useEffect, useState } from "react"
import { PROVIDER_META, PROVIDER_PROVIDERS, providerColor, providerLabel } from "@/lib/payout-channel"
import DrilldownBanner from "@/components/admin/DrilldownBanner"
import { drilldownBadges, withFilter, withoutDrilldown } from "@/lib/admin-drilldown"
import { formatAdminTime } from "@/lib/admin-time"
import { AdminRangePicker } from "@/components/admin/AdminRangePicker"
import { readRangeSelection } from "@/lib/admin-range-filters"
import type { RangeSelection } from "@/lib/admin-range"

/**
 * 支付订单列表。
 *
 * 增强点（让订单「能追溯到人」）：
 *   - 新增「用户」列：显示姓名 + 脱敏手机号，点击进入该用户详情
 *   - 顶部搜索：订单号 / 姓名 / 手机号（后端 `q` 参数）
 *
 * 搜索用的是 refine 的 setFilters：dataProvider 会把 filter 的 field 直接当作
 * query 参数名发出去，所以这里 field 必须与后端读的参数名一致（q）。
 *
 * 渠道（2026-11）：列表加「渠道」列 + 筛选，并在工具条下方给出
 * 「微信收了多少 / 支付宝收了多少」。两个渠道的到账账户与对账文件都不一样，
 * 只看一个混在一起的总额，月底对账要手工拆。
 */
export default function PaymentsList() {
  const { tableProps, filters, setFilters } = useTable({
    pagination: { pageSize: 20 },
    syncWithLocation: true,
  })

  /**
   * 时间范围走 refine 的 filters（会进 URL）。此前列表页**没有任何时间控件**，
   * 只能靠从仪表盘钻取带过来的 range —— 想自己换个区间是做不到的。
   */
  /** 读某个 filter 的当前值（与提现页同一写法，别在 JSX 里现写 find）。 */
  const readFilter = (field: string) => {
    const hit = (filters ?? []).find((f) => "field" in f && f.field === field)
    return hit && "value" in hit && hit.value != null ? String(hit.value) : ""
  }

  const rangeSelection = readRangeSelection(filters)
  const applyRange = (next: RangeSelection) => {
    // 先写 range，再把 from/to 落成空串（withFilter 约定：空值 = 取消该条件），
    // 这样从"自定义"切回预设时不会残留旧的日期条件
    let nextFilters = withFilter(filters as never, "range", next.range)
    nextFilters = withFilter(nextFilters, "from", next.from ?? "")
    nextFilters = withFilter(nextFilters, "to", next.to ?? "")
    setFilters(nextFilters, "replace")
  }

  /**
   * 分渠道合计。
   *
   * 与提现页同一做法：refine 的 getList 只透传 `{ data, total }`，
   * 接口里算好的 `byProvider` 会被丢掉，所以单独取一次 pageSize=1。
   * 查询参数从当前 filters 原样拼（field → query 参数名，与 dataProvider 一致），
   * 保证「合计」与「表格」是同一套筛选条件 —— 否则两个数字会永远对不上。
   */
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
        onClear={() => setFilters(withoutDrilldown(filters as never), "replace")}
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
          <Input.Search
            allowClear
            placeholder="搜索订单号 / 用户姓名 / 手机号"
            style={{ width: 320 }}
            onSearch={(value) =>
              // 只替换 q，保留钻取条件（从仪表盘带进来的时间范围/状态）
              setFilters(withFilter(filters as never, "q", value.trim()), "replace")
            }
          />
        </Space>
      </div>

      {/* 分渠道合计：与表格同一套筛选，两个数字永远对得上。
          缺数据（接口旧/失败）时不渲染，而不是显示一排 0  pretending 统计过。 */}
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
                  <span style={{ fontSize: 12, color: "rgba(0,0,0,0.65)" }}>笔 · ¥{(b.paidFen / 100).toFixed(2)}</span>
                </Space>
                <div style={{ fontSize: 12, color: "rgba(0,0,0,0.45)", marginTop: 4 }}>
                  全部订单 {b.orders} 笔
                </div>
              </div>
            )
          })}
        </div>
      ) : null}

      <Table {...tableProps} rowKey="id"
        scroll={{ x: "max-content" }}
      >
        <Table.Column
          title="用户"
          key="user"
          width={200}
          render={(_: unknown, r: { userId: string; userName?: string | null; userPhone?: string | null }) => (
            <Link href={`/admin/users/${r.userId}`} style={{ color: "#1677ff" }}>
              {r.userName || "（无名）"}
              {r.userPhone ? ` · ${r.userPhone.slice(0, 3)}****${r.userPhone.slice(-4)}` : ""}
            </Link>
          )}
        />
        <Table.Column
          dataIndex="provider"
          title="渠道"
          width={100}
          // provider 只到「微信/支付宝」；paymentChannel 还能说明具体怎么付的
          // （native/jsapi/h5/alipay_qr/…），排查「这单为什么没回调」时要用，
          // 所以塞进 tooltip 而不是再加一列。
          //
          // 位置：紧跟「用户」。订单号是 200px 的长串，排在它后面时
          // 390px 屏上渠道会被挤出首屏 —— 而「这单走哪个渠道」正是这页最常问的。
          render={(v: string | null, r: { paymentChannel?: string | null }) => {
            const tag = <Tag color={providerColor(v)}>{providerLabel(v)}</Tag>
            return r.paymentChannel ? (
              <Tooltip title={`支付方式：${r.paymentChannel}`}>{tag}</Tooltip>
            ) : (
              tag
            )
          }}
        />
        <Table.Column dataIndex="outTradeNo" title="订单号" ellipsis width={200} />
        <Table.Column
          dataIndex="plan"
          title="方案"
          width={100}
          // 档位名走 lib/pricing 的唯一事实源：原先这里手写了三个分支，
          // 加季度档时会静默漏掉（显示成"合伙人"），而终端用户看不到这个页面，
          // 所以这种漂移不会被发现。终身档现在叫「终身会员」。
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
          width={180}
          render={(d: string) => (d ? formatAdminTime(d) : "-")}
        />
        <Table.Column
          dataIndex="createdAt"
          title="创建时间"
          width={180}
          render={(d: string) => (d ? formatAdminTime(d) : "-")}
        />
      </Table>
    </List>
  )
}
