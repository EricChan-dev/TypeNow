"use client"

import { useEffect, useState } from "react"
import { List, useTable } from "@refinedev/antd"
import { useInvalidate, useUpdate } from "@refinedev/core"
import { Alert, Button, Input, Modal, Radio, Select, Space, Table, Tag, Tooltip, Typography, message } from "antd"
import { formatAdminTime } from "@/lib/admin-time"
import { useAdminMobile } from "@/lib/hooks/useAdminMobile"
import type { WithdrawBatchState } from "@/lib/withdraw-safety"
import { diagnoseWithdrawFailure, transferStateLabel } from "@/lib/withdraw-diagnostics"
import { PROVIDER_META, PROVIDER_PROVIDERS, providerLabel, providerColor } from "@/lib/payout-channel"

/**
 * 提现流水（只读 + 人工核对标记）。
 *
 * 场景：`processing` 表示"转账请求发出去了、结果未知"，必须有人去对应渠道后台
 * 查这笔批次到底有没有到账。以前这张表在后台没有任何入口，只能登库看。
 *
 * 两条产品约束（与 src/app/api/admin/withdrawals 的注释一一对应）：
 *   1. 列表只读：状态不能在这里改，只能标记"核对过了"；
 *   2. 待处理优先排序，并且顶部直接给出"还有几笔待核对"。
 */

interface WithdrawalRow {
  id: string
  partnerId: string
  amount: number
  /** 出款渠道：存量单多为 wechat，2026-11 起新单固定 alipay */
  payoutProvider: "wechat" | "alipay"
  status: "pending" | "processing" | "completed" | "failed"
  failReason: string | null
  partnerTradeNo: string | null
  wxTransferId: string | null
  createdAt: string
  completedAt: string | null
  handledAt: string | null
  handledNote: string | null
  partnerName: string | null
  partnerPhone: string | null
  needsReview: boolean
  batchState: WithdrawBatchState
  /**
   * 拆单后的每一笔（历史单笔提现为空数组）。
   * 运营核对失败笔时，需要的是**子单号**——父单号在渠道后台查不到。
   */
  transfers?: WithdrawalTransferRow[]
}

interface WithdrawalTransferRow {
  seq: number
  outBillNo: string
  amount: number
  state: string | null
  wxTransferId: string | null
  failReason: string | null
}

const STATUS_META: Record<
  WithdrawalRow["status"],
  { label: string; color: string; hint?: string }
> = {
  pending: { label: "待发起", color: "default" },
  processing: {
    label: "待核对",
    color: "gold",
    hint: "转账结果未知（超时/5xx/验签失败）。请按「渠道」列到对应后台（微信商家转账 / 支付宝转账）按批次号查单，核对后标记。",
  },
  completed: { label: "已到账", color: "green" },
  failed: {
    label: "已失败",
    color: "red",
    hint: "确定未打款，佣金已退回可提现。核对后标记即可。",
  },
}

const yuan = (fen: number) => `¥${(fen / 100).toFixed(2)}`

interface ProviderBucket {
  count: number
  fen: number
}

/** 分渠道累计快照（接口的 byProvider，键为 wechat / alipay） */
interface ProviderSummary {
  total: ProviderBucket
  completed: ProviderBucket
  pending: ProviderBucket
  processing: ProviderBucket
  failed: ProviderBucket
}

interface Summary {
  pendingReview: number
  failedUnhandled: number
  completed: number
  totalAmount: number
  awaitingConfirm: number
  uncertain: number
  /** 分渠道统计。可能缺键（旧接口/未知渠道），渲染处按缺省 0 处理 */
  byProvider?: Record<string, ProviderSummary>
}

export default function WithdrawalsList() {
  const isMobile = useAdminMobile()
  const { tableProps, filters, setFilters } = useTable({
    pagination: { pageSize: 20 },
    syncWithLocation: true,
  })
  /**
   * 待核对汇总。
   *
   * 为什么单独取一次：refine 的 `getList` 只透传 `{ data, total }`，接口里算好的
   * `summary` 会被丢掉。而"还有几笔转账结果未知"恰恰是管理员最该第一眼看到的 ——
   * 只给一张可筛选的表格，等于要求他每次自己设筛选条件去数。
   */
  const [summary, setSummary] = useState<Summary | null>(null)
  useEffect(() => {
    let alive = true
    fetch("/api/admin/withdrawals?pageSize=1")
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        // byProvider 是 summary 的**兄弟**字段（不在 summary 里面），
        // 这里合并成一份给渲染用 —— 只存 j.summary 会让分渠道卡片永远不出现。
        if (alive && j?.summary) setSummary({ ...(j.summary as Summary), byProvider: j.byProvider })
      })
      .catch(() => null)
    return () => {
      alive = false
    }
  }, [])
  const { mutateAsync: updateRow } = useUpdate()
  const [messageApi, contextHolder] = message.useMessage()
  /**
   * 批量审核/出款。
   *
   * 为什么是前端循环而不是新开一个批量接口：每一笔的放行都必须走**同一条**审核链路
   * （批次指针检查 → 通道检查 → 幂等 out_biz_no → 失败回滚），单独写一个 bulk 接口
   * 必然把其中某一步复制一遍，早晚和单笔行为分叉。这里并发 3 个依次发，既复用全部
   * 保护，又不会把网关打满。
   */
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [batchBusy, setBatchBusy] = useState(false)

  const readFilter = (field: string) => {
    const hit = (filters ?? []).find((f) => "field" in f && f.field === field)
    return hit && "value" in hit && hit.value != null ? String(hit.value) : ""
  }

  const applyFilter = (field: string, value: string) => {
    const next = (filters ?? []).filter((f) => !("field" in f && f.field === field))
    if (value) next.push({ field, operator: "eq", value } as never)
    setFilters(next, "replace")
  }

  const invalidate = useInvalidate()

  // 资金处置（批次 B）：processing 单子的人工收口入口
  const [disposeRow, setDisposeRow] = useState<WithdrawalRow | null>(null)
  const [disposeAction, setDisposeAction] = useState<"confirm_paid" | "confirm_unpaid">("confirm_paid")
  const [disposeNote, setDisposeNote] = useState("")
  const [disposing, setDisposing] = useState(false)

  const openDispose = (row: WithdrawalRow, action: "confirm_paid" | "confirm_unpaid") => {
    setDisposeRow(row)
    setDisposeAction(action)
    setDisposeNote(action === "confirm_paid" ? "已到账" : "")
  }

  const submitDispose = async () => {
    if (!disposeRow) return
    // 前端必填拦截（后端 canDispose 422 是第二重）
    if (disposeAction === "confirm_unpaid" && !disposeNote.trim()) {
      messageApi.warning("请填写未打款的处理依据（必填）")
      return
    }
    setDisposing(true)
    try {
      const res = await fetch(`/api/admin/withdrawals/${disposeRow.id}/dispose`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: disposeAction, note: disposeNote }),
      })
      const d = (await res.json().catch(() => ({}))) as { error?: string }
      if (!res.ok) {
        messageApi.error(d.error || "处置失败，请刷新后重试")
        return
      }
      messageApi.success(disposeAction === "confirm_paid" ? "已确认到账，单子已更新为已到账" : "已确认未打款，佣金已退回可提现")
      setDisposeRow(null)
      invalidate({ resource: "withdrawals", invalidates: ["list"] })
    } catch (e) {
      messageApi.error(e instanceof Error ? e.message : "处置失败，请刷新后重试")
    } finally {
      setDisposing(false)
    }
  }

  const mark = async (row: WithdrawalRow, handled: boolean, note?: string) => {
    try {
      await updateRow({
        resource: "withdrawals",
        id: row.id,
        values: { handled, note: note ?? "" },
      })
      messageApi.success(handled ? "已标记为人工核对完成" : "已撤销核对标记")
    } catch (e) {
      messageApi.error(e instanceof Error ? e.message : "操作失败")
    }
  }

  /**
   * pending 单的审核（2026-11 起额度内自动审核，这里的多是需要人工放行的单）。
   *
   *   approve    → 通过并当场发起转账（PAYOUT_MODE=wechat）；review 模式等运营手动打款
   *   mark_paid  → 已经手动转账给对方，直接结单（备注会作为审计依据）
   *   reject     → 驳回，佣金按 claimed_commission_ids 精确回滚
   */
  const decide = async (row: WithdrawalRow, action: "approve" | "reject" | "mark_paid") => {
    const defaultNote = action === "mark_paid" ? "已手动打款" : action === "reject" ? "" : "审核通过"
    const note = window.prompt(
      action === "reject" ? "驳回原因（会展示给推广员，必填）" : "备注（会记录在单据里）",
      defaultNote,
    )
    if (note === null) return
    if (action === "reject" && !note.trim()) {
      messageApi.warning("驳回必须填写原因")
      return
    }
    try {
      const res = await fetch(`/api/admin/withdrawals/${row.id}/decision`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, note }),
      })
      const d = (await res.json().catch(() => ({}))) as {
        error?: string
        payout?: { result?: string; provider?: string }
      }
      if (!res.ok) {
        messageApi.error(d.error || "操作失败，请刷新后重试")
        return
      }
      // 审核通过现在会在服务端**当场发起转账**，通道按单据自己绑定的账户走
      // （支付宝单笔转账 / 微信商家转账），所以成功提示必须按**实际通道与实际结果**说，
      // 不能一律「等待出款」，更不能写死「微信」——2026-11 切到支付宝后，
      // 后台还一直提示「微信转账已到账」，运营以为点错了。
      if (action === "approve") {
        const result = d.payout?.result
        const provider = d.payout?.provider === "alipay" ? "alipay" : "wechat"
        const label = provider === "alipay" ? "支付宝转账" : "微信转账"
        if (result === "paid") messageApi.success(`审核通过，${label}已到账`)
        else if (result === "partial") messageApi.warning("审核通过，但有子单失败：已部分到账，差额需人工核对")
        else if (result === "awaiting")
          messageApi.success(
            provider === "alipay"
              ? "审核通过，支付宝转账已发起，通常几秒到账"
              : "审核通过，已发起转账，等待对方在微信中确认收款",
          )
        else if (result === "failed") messageApi.error("审核通过但转账失败，金额已退回可提现，详见单据")
        else if (result === "uncertain") messageApi.warning("审核通过，转账结果待确认，单据已置为处理中，等查单收口")
        else if (result === "no_openid") messageApi.warning("审核通过，但该用户没有微信 openid，无法自动转账，请线下打款后点「标记已打款」")
        else if (result === "scheduled")
          messageApi.success(
            "已通过审核。当前是 T+1 结算模式：本单已进入批次队列，次日 :07 批次执行转账后才到账；要「审核通过立刻到账」，需在服务端设 PAYOUT_SETTLEMENT_MODE=instant",
          )
        else messageApi.success("已通过审核，等待出款")
      } else {
        messageApi.success(action === "mark_paid" ? "已标记为已打款" : "已驳回，佣金已退回")
      }
      invalidate({ resource: "withdrawals", invalidates: ["list"] })
    } catch (e) {
      messageApi.error(e instanceof Error ? e.message : "操作失败")
    }
  }

  const rows = ((tableProps.dataSource ?? []) as unknown as WithdrawalRow[])
  const selectedRows = rows.filter((r) => selectedIds.includes(r.id))
  const selectedPending = selectedRows.filter((r) => r.status === "pending")
  const selectedTotalFen = selectedPending.reduce((sum, r) => sum + r.amount, 0)

  const [batchOpen, setBatchOpen] = useState(false)

  /**
   * 批量出款。
   *
   * 用受控 Modal 而不是静态 `Modal.confirm`：静态方法脱离 antd 的 ConfigProvider，
   * 主题、暗色、国际化全都拿不到，确认框会长成另一套样子；而且它没法渲染 loading。
   */
  const runBatchApprove = async () => {
    const ids = selectedPending.map((r) => r.id)
    if (!ids.length) return
    setBatchBusy(true)
    const tally = { paid: 0, awaiting: 0, failed: 0, other: 0 }
    const errors: string[] = []
    const queue = [...ids]
    // 并发 3：复用单笔审核的全部保护（批次指针、通道、幂等单号、失败回滚），
    // 又不至于把网关打满。
    const worker = async () => {
      for (;;) {
        const id = queue.shift()
        if (!id) return
        try {
          const res = await fetch(`/api/admin/withdrawals/${id}/decision`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "approve" }),
          })
          const d = (await res.json().catch(() => ({}))) as {
            error?: string
            payout?: { result?: string }
          }
          if (!res.ok) {
            tally.failed += 1
            if (errors.length < 3) errors.push(d.error || "操作失败")
            continue
          }
          const result = d.payout?.result
          if (result === "paid") tally.paid += 1
          else if (result === "awaiting") tally.awaiting += 1
          else if (result === "manual" || result === "scheduled") tally.other += 1
          else {
            tally.failed += 1
            if (errors.length < 3) errors.push(result ?? "未知结果")
          }
        } catch (e) {
          tally.failed += 1
          if (errors.length < 3) errors.push(e instanceof Error ? e.message : "网络错误")
        }
      }
    }
    await Promise.all([worker(), worker(), worker()])
    setBatchBusy(false)
    setBatchOpen(false)
    setSelectedIds([])
    invalidate({ resource: "withdrawals", invalidates: ["list"] })
    const head = `批量出款完成：成功 ${tally.paid + tally.awaiting} 笔`
    const detail =
      (tally.awaiting ? `（其中 ${tally.awaiting} 笔等对方确认收款）` : "") +
      (tally.other ? `，${tally.other} 笔转人工/批次` : "") +
      (tally.failed ? `，失败 ${tally.failed} 笔：${errors.join("；")}` : "")
    if (tally.failed > 0) messageApi.warning(head + detail)
    else messageApi.success(head + detail)
  }

  const openBatch = () => {
    if (!selectedPending.length) {
      messageApi.warning("选中的记录里没有「待发起」的提现单")
      return
    }
    setBatchOpen(true)
  }

  return (
    <>
      {contextHolder}
      <List
        title="提现流水"
        headerButtons={() => (
          <Space wrap>
            <Select
              allowClear
              placeholder="状态"
              style={{ width: 120 }}
              value={readFilter("status") || undefined}
              onChange={(v) => applyFilter("status", v ?? "")}
              options={[
                { value: "processing", label: "待核对" },
                { value: "failed", label: "已失败" },
                { value: "completed", label: "已到账" },
                { value: "pending", label: "待发起" },
              ]}
            />
            <Select
              allowClear
              placeholder="渠道"
              style={{ width: 110 }}
              value={readFilter("provider") || undefined}
              onChange={(v) => applyFilter("provider", v ?? "")}
              options={PROVIDER_PROVIDERS.map((p) => ({
                value: p,
                label: PROVIDER_META[p].label,
              }))}
            />
            <Select
              allowClear
              placeholder="核对状态"
              style={{ width: 130 }}
              value={readFilter("handled") || undefined}
              onChange={(v) => applyFilter("handled", v ?? "")}
              options={[
                { value: "0", label: "未核对" },
                { value: "1", label: "已核对" },
              ]}
            />
            <Input.Search
              placeholder="批次号 / 手机号"
              allowClear
              style={{ width: 200 }}
              onSearch={(v) => applyFilter("q", v.trim())}
            />
          </Space>
        )}
      >
        {/* 分渠道汇总：微信与支付宝是两套出款后台、两套余额，
            混在一个总数里看不出「哪个渠道还压着钱」。数据是全局快照，
            不随上面的筛选变化（与「还有几笔待核对」同一语义）。
            缺 byProvider 时整块不渲染，而不是显示一排 0 假装统计过。 */}
        {summary?.byProvider ? (
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginBottom: 12 }}>
            {PROVIDER_PROVIDERS.map((p) => {
              const b = summary.byProvider?.[p]
              if (!b) return null
              const waiting = b.pending.count + b.processing.count
              const waitingFen = b.pending.fen + b.processing.fen
              return (
                <div
                  key={p}
                  style={{
                    flex: "1 1 220px",
                    minWidth: 200,
                    border: "1px solid #f0f0f0",
                    borderRadius: 8,
                    padding: "10px 12px",
                  }}
                >
                  <Space size={6} style={{ marginBottom: 6 }}>
                    <Tag color={PROVIDER_META[p].color} style={{ marginInlineEnd: 0 }}>
                      {PROVIDER_META[p].label}
                    </Tag>
                    <span style={{ fontSize: 12, color: "rgba(0,0,0,0.45)" }}>累计</span>
                    <b>{b.total.count}</b>
                    <span style={{ fontSize: 12, color: "rgba(0,0,0,0.65)" }}>笔 · {yuan(b.total.fen)}</span>
                  </Space>
                  <div style={{ fontSize: 12, lineHeight: 1.8 }}>
                    <div>
                      已到账 <b>{b.completed.count}</b> 笔 · {yuan(b.completed.fen)}
                    </div>
                    <div style={{ color: waiting > 0 ? "#d46b08" : "rgba(0,0,0,0.45)" }}>
                      待出款 <b>{waiting}</b> 笔 · {yuan(waitingFen)}
                    </div>
                    {b.failed.count > 0 ? (
                      <div style={{ color: "#cf1322" }}>
                        已失败 <b>{b.failed.count}</b> 笔 · {yuan(b.failed.fen)}
                      </div>
                    ) : null}
                  </div>
                </div>
              )
            })}
          </div>
        ) : null}

        {summary && summary.pendingReview + summary.failedUnhandled > 0 ? (
          <Alert
            type="warning"
            showIcon
            style={{ marginBottom: 12 }}
            message={`有 ${summary.pendingReview + summary.failedUnhandled} 笔提现需要人工核对`}
            description={
              <span>
                其中 {summary.awaitingConfirm} 笔「待渠道确认」（批次已受理，等打款结果）、
                {summary.uncertain} 笔「结果未知」（请按「渠道」列到微信商家转账 / 支付宝转账后台查单）、
                {summary.failedUnhandled} 笔「已失败」未处理。核对完在右侧点「标记已核对」，
                表格里会留下是谁、何时、结论是什么。
                <Button
                  type="link"
                  size="small"
                  onClick={() => {
                    applyFilter("status", "processing")
                    applyFilter("handled", "0")
                  }}
                >
                  只看待核对
                </Button>
              </span>
            }
          />
        ) : null}

        {/* 约定（见 src/__tests__/admin-table-scroll.test.ts）：列多必须能横向滚动，
            否则表头折行、按钮被裁 */}
        {selectedPending.length > 0 ? (
          <Alert
            type="info"
            showIcon
            style={{ marginBottom: 12 }}
            message={
              <Space wrap>
                <span>
                  已选 <b>{selectedPending.length}</b> 笔「待发起」，合计 <b>{yuan(selectedTotalFen)}</b>
                </span>
                <Button type="primary" size="small" loading={batchBusy} onClick={openBatch}>
                  批量出款
                </Button>
                <Button size="small" onClick={() => setSelectedIds([])}>
                  清空选择
                </Button>
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  审核通过即发起支付宝转账，请先确认账户余额充足
                </Typography.Text>
              </Space>
            }
          />
        ) : null}
        <Table
          {...tableProps}
          rowKey="id"
          size="small"
          scroll={{ x: "max-content" }}
          rowSelection={{
            selectedRowKeys: selectedIds,
            onChange: (keys) => setSelectedIds(keys as string[]),
            // 只有「待发起」能批量出款：其余状态点批量按钮要么被接口 409 拒绝，
            // 要么语义不成立（已到账的不能再"出款"）。
            getCheckboxProps: (record) => ({
              disabled: (record as unknown as WithdrawalRow).status !== "pending",
            }),
          }}
        >
          <Table.Column
            title="用户"
            render={(_, row: WithdrawalRow) => (
              <Space direction="vertical" size={0}>
                <span>{row.partnerName ?? "—"}</span>
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  {row.partnerPhone ?? "—"}
                </Typography.Text>
              </Space>
            )}
          />
          <Table.Column
            title="渠道"
            dataIndex="payoutProvider"
            // 微信和支付宝是两套出款后台（微信商家转账 / 支付宝转账）。
            // 没有这一列时，运营看到「待核对」根本不知道该登哪个后台查单。
            render={(v: string | null) => (
              <Tag color={providerColor(v)}>{providerLabel(v)}</Tag>
            )}
          />
          <Table.Column
            title="金额"
            dataIndex="amount"
            render={(v: number) => <b>{yuan(v)}</b>}
          />
          <Table.Column
            title="状态"
            dataIndex="status"
            render={(_, row: WithdrawalRow) => {
              // 子状态只影响展示：awaiting_confirm 是「微信已受理、大概率到账」，
              // 与 uncertain「结果未知、需登商户平台查单」的管理动作不同，得区分开；
              // 其余（含 uncertain）一律落回 STATUS_META 原渲染，不复制第二份金标。
              if (row.status === "processing" && row.batchState === "awaiting_confirm") {
                return (
                  <Tooltip title="渠道已受理该批次，等待打款结果；结果以对应渠道后台（微信商家转账 / 支付宝转账）查单为准。">
                    <Tag color="blue">待渠道确认</Tag>
                  </Tooltip>
                )
              }
              // pending + failReason：上一轮出款被渠道明确拒绝（4xx，未创建账单、
              // 用户端仍显示「审核中」）。这是平台侧问题（运营账户余额 / IP 白名单），
              // 修复后重新点「通过审核」即按原商户单号重试，不会重复出款；
              // 或等 payout-batch 定时任务自动重试（每小时 :07 扫 pending + 已审核）。
              if (row.status === "pending" && row.failReason) {
                return (
                  <Tooltip
                    title={
                      <span style={{ whiteSpace: "pre-wrap" }}>
                        {(() => {
                          const d = diagnoseWithdrawFailure(row.failReason)
                          return d ? `${d.title}\n${d.action}\n\n原始报文：${d.raw}` : String(row.failReason)
                        })()}
                      </span>
                    }
                  >
                    <Tag color="orange">审核中（上次出款失败）</Tag>
                  </Tooltip>
                )
              }
              const meta = STATUS_META[row.status]
              const tag = <Tag color={meta.color}>{meta.label}</Tag>
              return meta.hint ? <Tooltip title={meta.hint}>{tag}</Tooltip> : tag
            }}
          />
          <Table.Column
            title="批次号 / 渠道流水"
            render={(_, row: WithdrawalRow) => (
              <Typography.Text copyable style={{ fontSize: 12 }}>
                {row.partnerTradeNo ?? "—"}
                {row.wxTransferId ? ` / ${row.wxTransferId}` : ""}
              </Typography.Text>
            )}
          />
          <Table.Column
            title="分笔（子单）"
            render={(_, row: WithdrawalRow) => {
              const list = row.transfers ?? []
              if (list.length === 0) {
                return (
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                    未拆单
                  </Typography.Text>
                )
              }
              const failed = list.filter((t) => t.state === "FAIL" || t.state === "CANCELLED")
              // 一笔提现最多 10 笔，全铺开会把行高撑爆；超过 4 笔折叠，失败笔永远优先展示
              const shown = [
                ...failed,
                ...list.filter((t) => !failed.includes(t)),
              ].slice(0, 4)
              const hidden = list.length - shown.length
              return (
                <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                  <span style={{ fontSize: 12 }}>
                    共 {list.length} 笔
                    {failed.length > 0 && (
                      <Tag color="red" style={{ marginLeft: 6 }}>
                        {failed.length} 笔失败
                      </Tag>
                    )}
                  </span>
                  {shown.map((t) => (
                    <Typography.Text
                      key={t.seq}
                      copyable={{ text: t.outBillNo }}
                      type={t.state === "FAIL" || t.state === "CANCELLED" ? "danger" : undefined}
                      style={{ fontSize: 11 }}
                      title={t.failReason ?? undefined}
                    >
                      #{t.seq} ¥{(t.amount / 100).toFixed(2)} {transferStateLabel(t.state)} / {t.outBillNo}
                      {t.failReason ? ` · ${diagnoseWithdrawFailure(t.failReason)?.title ?? "失败"}` : ""}
                    </Typography.Text>
                  ))}
                  {hidden > 0 && (
                    <Typography.Text type="secondary" style={{ fontSize: 11 }}>
                      还有 {hidden} 笔…
                    </Typography.Text>
                  )}
                </div>
              )
            }}
          />
          <Table.Column
            title="失败原因 / 该做什么"
            dataIndex="failReason"
            render={(v: string | null, row: WithdrawalRow) => {
              /*
               * 这一列存在的唯一意义是告诉运营「现在该去干什么」。
               * 所以先给一句中文归因，再给一句具体动作，原始报文塞进 tooltip
               * （要复制给微信客服时还在）。认不出来时如实说"未归类"，
               * 不编一个像模像样的错原因 —— 那比空白更危险。
               */
              const diag = diagnoseWithdrawFailure(v)
              if (!diag) {
                return (
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                    —
                  </Typography.Text>
                )
              }
              return (
                <Tooltip title={<span style={{ whiteSpace: "pre-wrap" }}>{diag.raw}</span>}>
                  <Space direction="vertical" size={2} style={{ maxWidth: 320 }}>
                    <Space size={4} wrap>
                      <Typography.Text type="danger" style={{ fontSize: 12, fontWeight: 600 }}>
                        {diag.title}
                      </Typography.Text>
                      {diag.code ? (
                        <Tag color={diag.urgent ? "red" : "default"} style={{ fontSize: 11, marginInlineEnd: 0 }}>
                          {diag.code}
                        </Tag>
                      ) : null}
                      {diag.urgent ? null : (
                        <Tag style={{ fontSize: 11, marginInlineEnd: 0 }}>可等自动重试</Tag>
                      )}
                    </Space>
                    <Typography.Text type="secondary" style={{ fontSize: 11, lineHeight: 1.5 }}>
                      {diag.action}
                    </Typography.Text>
                    {row.status === "pending" ? (
                      <Typography.Text type="secondary" style={{ fontSize: 11 }}>
                        用户端仍显示「审核中」，不会看到这些报错。
                      </Typography.Text>
                    ) : null}
                  </Space>
                </Tooltip>
              )
            }}
          />
          <Table.Column
            title="申请时间"
            dataIndex="createdAt"
            render={(v: string) => formatAdminTime(v)}
          />
          <Table.Column
            title="核对"
            render={(_, row: WithdrawalRow) =>
              row.handledAt ? (
                <Tooltip title={row.handledNote ?? "已核对（未填结论）"}>
                  <Space direction="vertical" size={0}>
                    <Tag color="blue">已核对</Tag>
                    <Typography.Text type="secondary" style={{ fontSize: 11 }}>
                      {formatAdminTime(row.handledAt)}
                    </Typography.Text>
                  </Space>
                </Tooltip>
              ) : row.needsReview ? (
                <Tag color="orange">待核对</Tag>
              ) : (
                <Typography.Text type="secondary">—</Typography.Text>
              )
            }
          />
          <Table.Column
            title="操作"
            // 移动端不固定：280px 的固定列在 390px 屏上会盖住用户/渠道/金额，
            // 而这一页第一眼要看的恰恰是「谁、哪个渠道、多少钱」。
            fixed={isMobile ? undefined : "right"}
            width={280}
            render={(_, row: WithdrawalRow) => (
              <Space>
                {row.status === "pending" && (
                  <>
                    {/* 已经签过字的单子不再显示「通过审核」——它会让人以为点了没生效，
                        而且点了也只会把 handled_at 再刷一次。真要重试出款是「发起出款」。 */}
                    {row.handledAt ? (
                      <Button size="small" type="primary" onClick={() => decide(row, "approve")}>
                        发起出款
                      </Button>
                    ) : (
                      <Button size="small" type="primary" onClick={() => decide(row, "approve")}>
                        通过审核
                      </Button>
                    )}
                    <Button size="small" onClick={() => decide(row, "mark_paid")}>
                      标记已打款
                    </Button>
                    <Button size="small" danger onClick={() => decide(row, "reject")}>
                      驳回
                    </Button>
                  </>
                )}
                {row.status === "processing" && (
                  <>
                    <Button size="small" type="primary" onClick={() => openDispose(row, "confirm_paid")}>
                      确认到账
                    </Button>
                    <Button size="small" danger onClick={() => openDispose(row, "confirm_unpaid")}>
                      确认未打款
                    </Button>
                  </>
                )}
                {row.status !== "pending" && (row.handledAt ? (
                  <Button size="small" onClick={() => mark(row, false)}>
                    撤销标记
                  </Button>
                ) : (
                  <Button
                    size="small"
                    type="primary"
                    onClick={() => {
                      const note = window.prompt(
                        "核对结论（会记在备注里，方便日后对账；可留空）",
                        row.status === "processing" ? "已到账" : "未打款",
                      )
                      if (note === null) return
                      void mark(row, true, note)
                    }}
                  >
                    标记已核对
                  </Button>
                ))}
              </Space>
            )}
          />
        </Table>

        <Modal
          open={batchOpen}
          title={`批量出款 ${selectedPending.length} 笔，合计 ${yuan(selectedTotalFen)}`}
          width={520}
          okText="确认出款"
          cancelText="取消"
          confirmLoading={batchBusy}
          onOk={runBatchApprove}
          onCancel={() => setBatchOpen(false)}
        >
          <div style={{ lineHeight: 1.9 }}>
            <div>
              审核通过后<b>立刻</b>发起支付宝转账并扣账户余额。请先确认
              <Typography.Link href="https://b.alipay.com" target="_blank" rel="noreferrer">
                B.alipay.com → 资金管理 → 资产总览
              </Typography.Link>
              的可用余额 ≥ <b>{yuan(selectedTotalFen)}</b>。
            </div>
            <div style={{ marginTop: 8, color: "#8c8c8c", fontSize: 12 }}>
              余额不足时不会乱发：那一笔会留在「待发起」并写明失败原因，充值后重发即可。
              同一单号幂等，不会重复打款。
            </div>
          </div>
        </Modal>
      </List>
      <Modal
        title="提现资金处置"
        open={disposeRow !== null}
        onCancel={() => {
          if (disposing) return
          setDisposeRow(null)
        }}
        onOk={() => void submitDispose()}
        confirmLoading={disposing}
        okText={disposeAction === "confirm_paid" ? "确认到账" : "确认未打款"}
        okButtonProps={disposeAction === "confirm_unpaid" ? { danger: true } : undefined}
        destroyOnHidden
      >
        {disposeRow && (
          <Space direction="vertical" style={{ width: "100%" }} size="middle">
            <div>
              <div>
                渠道：<Tag color={providerColor(disposeRow.payoutProvider)}>
                  {providerLabel(disposeRow.payoutProvider)}
                </Tag>
                {PROVIDER_META[disposeRow.payoutProvider]?.accountLabel
                  ? `（到账账户：${PROVIDER_META[disposeRow.payoutProvider].accountLabel}）`
                  : ""}
              </div>
              <div>单号：{disposeRow.partnerTradeNo ?? "—"}</div>
              <div>金额：{yuan(disposeRow.amount)}</div>
              <div>伙伴：{disposeRow.partnerName ?? disposeRow.partnerId}</div>
            </div>
            {disposeRow.batchState === "uncertain" && (
              <Alert
                type="warning"
                showIcon
                message="该单转账结果未知。请先按「渠道」列到对应后台（微信商家转账 / 支付宝转账）查单，再选择处置结论。"
              />
            )}
            <Radio.Group
              value={disposeAction}
              onChange={(e) => {
                setDisposeAction(e.target.value as typeof disposeAction)
                setDisposeNote(e.target.value === "confirm_paid" ? "已到账" : "")
              }}
            >
              <Radio value="confirm_paid">
                确认到账（{providerLabel(disposeRow.payoutProvider)}已打款成功）
              </Radio>
              <Radio value="confirm_unpaid">确认未打款（回滚佣金）</Radio>
            </Radio.Group>
            {disposeAction === "confirm_unpaid" && (
              <Input.TextArea
                rows={3}
                value={disposeNote}
                onChange={(e) => setDisposeNote(e.target.value)}
                placeholder="未打款的处理依据（必填）"
              />
            )}
          </Space>
        )}
      </Modal>
    </>
  )
}
