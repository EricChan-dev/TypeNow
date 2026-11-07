"use client"

import { useState } from "react"
import { List, useTable } from "@refinedev/antd"
import { memberTierLabel } from "@/lib/pricing"
import { Alert, Button, Input, Modal, Space, Table, Tag, Tooltip, message } from "antd"
import Link from "next/link"
import DrilldownBanner from "@/components/admin/DrilldownBanner"
import { PartnerApprovalSection } from "@/components/admin/PartnerApprovalSection"
import { drilldownBadges, withFilter, withoutDrilldown } from "@/lib/admin-drilldown"
import { formatAdminTime } from "@/lib/admin-time"
import { AdminRangePicker } from "@/components/admin/AdminRangePicker"
import { readRangeSelection } from "@/lib/admin-range-filters"
import type { RangeSelection } from "@/lib/admin-range"

/**
 * 订阅管理列表。
 *
 * 与支付订单一致：带出订阅人（可点击进用户详情）+ 姓名/手机号搜索。
 * 这个页面此前整体打不开 —— 对应的 /api/admin/subscriptions 接口根本不存在。
 */
interface SubscriptionRow {
  id: string
  userId: string
  plan: string
  status: "active" | "cancelled" | "expired"
  effectiveStatus: string
  paymentOrderId: string | null
  expiresAt: string | null
  userName?: string | null
  userPhone?: string | null
}

export default function SubscriptionsList() {
  const { tableProps, filters, setFilters } = useTable({
    pagination: { pageSize: 20 },
    syncWithLocation: true,
  })
  const [messageApi, contextHolder] = message.useMessage()
  const [refundTarget, setRefundTarget] = useState<SubscriptionRow | null>(null)
  const [refundReason, setRefundReason] = useState("")
  const [refunding, setRefunding] = useState(false)

  /**
   * 发起全额退款（走微信退款 API）。
   *
   * 产品约束（用户原话："只能我们后台在订阅管理里核实后再退，退款要把相应订阅退订"）：
   *   · 金额固定为订单全额，页面上不给输入框 —— 少退/多退都不该由前端决定；
   *   · 先核实再点：弹窗把"会发生什么"逐条列出来，避免误点；
   *   · 后端成功后会自动退订 + 收回权益 + 佣金回扣，这里只负责提示结果。
   */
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
    } catch (e) {
      messageApi.error(e instanceof Error ? e.message : "网络错误")
    } finally {
      setRefunding(false)
    }
  }

  /**
   * 时间范围走 refine 的 filters（会进 URL）。此前列表页**没有任何时间控件**，
   * 只能靠从仪表盘钻取带过来的 range —— 想自己换个区间是做不到的。
   */
  const rangeSelection = readRangeSelection(filters)
  const applyRange = (next: RangeSelection) => {
    // 先写 range，再把 from/to 落成空串（withFilter 约定：空值 = 取消该条件），
    // 这样从"自定义"切回预设时不会残留旧的日期条件
    let nextFilters = withFilter(filters as never, "range", next.range)
    nextFilters = withFilter(nextFilters, "from", next.from ?? "")
    nextFilters = withFilter(nextFilters, "to", next.to ?? "")
    setFilters(nextFilters, "replace")
  }

  return (
    <>
      {contextHolder}
      <PartnerApprovalSection />

      <List>
      <DrilldownBanner
        badges={drilldownBadges(filters as never)}
        onClear={() => setFilters(withoutDrilldown(filters as never), "replace")}
      />

      <div style={{ marginBottom: 16 }}>
        <Space wrap>
          <AdminRangePicker value={rangeSelection} onChange={applyRange} />
          <Input.Search
            allowClear
            placeholder="搜索用户姓名 / 手机号"
            style={{ width: 320 }}
            onSearch={(value) =>
              // 只替换 q，保留钻取条件（从仪表盘带进来的时间范围/状态）
              setFilters(withFilter(filters as never, "q", value.trim()), "replace")
            }
          />
        </Space>
      </div>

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
          dataIndex="plan"
          title="方案"
          width={100}
          // 档位名走 lib/pricing 的唯一事实源：原先这里手写了三个分支，
          // 加季度档时会静默漏掉（显示成"合伙人"），而终端用户看不到这个页面，
          // 所以这种漂移不会被发现。终身档现在叫「终身会员」。
          render={(p: string) => memberTierLabel(p)}
        />
        {/* 用接口算好的 effectiveStatus：status 列写着 active 但已经到期的行
            标成「已过期(未清理)」。只看 status 会把它们显示成"有效"，
            而仪表盘「活跃订阅」又不算它们 —— 同一行在两个地方两种说法 */}
        <Table.Column
          dataIndex="effectiveStatus"
          title="状态"
          width={130}
          render={(s: string) => {
            const colors: Record<string, string> = {
              active: "green",
              cancelled: "orange",
              expired: "default",
              expired_stale: "red",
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
          dataIndex="startsAt"
          title="开始时间"
          width={180}
          render={(d: string) => (d ? formatAdminTime(d) : "-")}
        />
        <Table.Column
          dataIndex="expiresAt"
          title="到期时间"
          width={180}
          render={(d: string) => (d ? formatAdminTime(d) : "-")}
        />
        <Table.Column
          dataIndex="createdAt"
          title="创建时间"
          width={180}
          render={(d: string) => (d ? formatAdminTime(d) : "-")}
        />
        {/* 退款入口只放在后台，且必须先核实（另一个账户/订单是否已处理等）。
            已取消/已过期的订阅不能再退；没有关联订单（赠送）的也不能退 —— 
            这些情况按钮直接禁用并说明原因，而不是让人点了才报错。 */}
        <Table.Column
          title="操作"
          key="actions"
          fixed="right"
          width={110}
          render={(_: unknown, r: SubscriptionRow) => {
            // 只有"没有关联订单"才禁用：已取消的订阅照样能退（钱在账上就该退，
            // 由服务端判定订单是否 paid / 是否已退过）。见 refund/route.ts 的注释。
            const disabledReason = !r.paymentOrderId
              ? "该订阅没有关联支付订单（赠送/体验），无法退款"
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
                退款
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
              <li>按订单全额原路退回微信（金额由订单决定，不能改）</li>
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
                refundTarget.userPhone
                  ? ` · ${refundTarget.userPhone.slice(0, 3)}****${refundTarget.userPhone.slice(-4)}`
                  : ""
              }　方案：${memberTierLabel(refundTarget.plan)}　到期：${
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
          placeholder="退款原因（可选，会记入退款流水；正式原因请以微信商户平台为准）"
        />
      </Modal>
    </>
  )
}

