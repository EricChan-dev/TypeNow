"use client"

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

/**
 * 用户管理列表。
 *
 * 列比原先丰富得多：除昵称/手机/会员/角色/注册时间外，把「这个人都干了什么」
 * 直接铺在列表里 —— 练习句数、埋点数、付费订单数、微信绑定、是否合伙人。
 * 这些原先都要点进详情才能看到，导致列表页无法一眼分辨"真在用的用户"和"注册完就没来过的"。
 *
 * 两件事在 2026-11-19 修掉：
 *   1. 排序。原先只有「练习句数」一列在**当页**里排，翻页就乱；接口现在接受
 *      sort/order 并在 SQL 里排（计数字段先聚合再排），所以列头统一用 `sorter: true`
 *      交给服务端。`sorter` 不能传函数 —— 那是客户端排序，与分页互斥。
 *   2. 手机号。原先直接渲染原始号码，现在接口只下发 phoneMasked，
 *      搜索仍按库里的原值匹配（否则搜"138"会搜不到任何东西）。
 */
const CHANNEL_OPTIONS = SIGNUP_CHANNELS.map((v) => ({ value: v, label: signupChannelLabel(v) }))
const YES_NO = (onLabel: string, offLabel: string) => [
  { value: "", label: "不限" },
  { value: "1", label: onLabel },
  { value: "0", label: offLabel },
]

/**
 * 从 refine 的 filters 里读单个字段的当前值（受控 Select 用）。
 * filters 的形状是 `{ field, operator, value }[]`，空串/undefined 视为未设置。
 */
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

  /**
   * 时间范围走 refine 的 filters（会进 URL）。此前列表页**没有任何时间控件**，
   * 只能靠从仪表盘钻取带过来的 range —— 想自己换个区间是做不到的。
   */
  const rangeSelection = readRangeSelection(filters)
  const setOne = (field: string, value: string) => {
    setFilters(withFilter(filters as never, field, value), "replace")
  }
  const applyRange = (next: RangeSelection) => {
    // 先写 range，再把 from/to 落成空串（withFilter 约定：空值 = 取消该条件），
    // 这样从"自定义"切回预设时不会残留旧的日期条件
    let nextFilters = withFilter(filters as never, "range", next.range)
    nextFilters = withFilter(nextFilters, "from", next.from ?? "")
    nextFilters = withFilter(nextFilters, "to", next.to ?? "")
    setFilters(nextFilters, "replace")
  }

  return (
    <List>
      {/* 从仪表盘钻进来时说明口径：不说的话用户只看到"人数比指标多"，
          会以为仪表盘算错了 */}
      <DrilldownBanner
        badges={drilldownBadges(filters as never)}
        onClear={() => setFilters(withoutDrilldown(filters as never), "replace")}
      />

      <div style={{ marginBottom: 16 }}>
        <Space wrap>
          <AdminRangePicker value={rangeSelection} onChange={applyRange} />
          <Input.Search
            allowClear
            placeholder="搜索昵称 / 手机号 / 邀请码"
            style={{ width: 320 }}
            onSearch={(value) =>
              // 只替换 q，保留钻取条件 —— 直接 setFilters([q]) 会把时间范围清掉
              setFilters(withFilter(filters as never, "q", value.trim()), "replace")
            }
          />
          <Select
            style={{ width: 150 }}
            placeholder="渠道"
            allowClear
            options={CHANNEL_OPTIONS.filter((o) => o.value)}
            onChange={(v) => setOne("channel", v ?? "")}
            defaultValue={readFilter(filters, "channel")}
          />
          <Select
            style={{ width: 130 }}
            placeholder="合伙人"
            allowClear
            options={YES_NO("合伙人版", "非合伙人")}
            onChange={(v) => setOne("partner", v ?? "")}
            defaultValue={readFilter(filters, "partner")}
          />
          <Select
            style={{ width: 140 }}
            placeholder="邀请关系"
            allowClear
            options={YES_NO("已绑定上级", "未绑定上级")}
            onChange={(v) => setOne("rank", v ?? "")}
            defaultValue={readFilter(filters, "rank")}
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
            defaultValue={readFilter(filters, "role")}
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
            <Link href={`/admin/users/${r.id}`} style={{ color: "#1677ff" }}>
              {n || "（无名）"}
            </Link>
          )}
        />
        {/* 内部备注：列表里能一眼看出「这个人被标注过」，点进详情才能改。
            不做行内编辑 —— 这一列宽 200，输入框一误触就会把别人的便签改掉，
            而备注往往写着「欠款 / 投诉过」这类不能丢的信息。 */}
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
        {/* 脱敏值来自接口；库里仍是完整号码，只是不再下发到前端。
            「复制」按需向 /api/admin/users/[id]/phone 取一次完整号码
            （并留 reveal 审计），不把整页号码摊在页面源码里 */}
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
        {/* 来源摘要由接口算好（describeSignupSource）—— 渠道、微信 scene 与
            首触来源的优先级只该有一份实现，前端只负责渲染 */}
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
        {/* isPro 是接口按"此刻是否真的还是会员"算好的（见 lib/subscription）：
            直接读标记会把过期未回收的体验会员显示成 PRO。
            标记还在、但已经过期的行标出来 —— 那说明回收没跑到这个用户身上 */}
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
        {/* 计数字段的排序在服务端完成（接口先聚合再排），不能写成 sorter 函数 */}
        <Table.Column dataIndex="practiceCount" title="练习句数" width={100} sorter />
        <Table.Column dataIndex="eventCount" title="埋点数" width={90} />
        <Table.Column dataIndex="paidOrderCount" title="已付订单" width={90} sorter />
        <Table.Column dataIndex="diamonds" title="钻石" width={80} sorter />
        {/* 金币是 2026-09-29 引入的免费货币，后台必须能看到 —— 它是准现金
            （1000 金币 = 1 天会员），客服排查"为什么兑换不了"时要看它 */}
        <Table.Column dataIndex="coins" title="金币" width={80} sorter />
        <Table.Column
          dataIndex="referredBy"
          title="邀请人"
          width={100}
          ellipsis
          render={(v: string | null) =>
            v ? (
              <Link href={`/admin/users/${v}`} style={{ color: "#1677ff" }}>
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
