"use client"

import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { List, useTable } from "@refinedev/antd"
import { useInvalidate, useUpdate } from "@refinedev/core"
import {
  Alert,
  Button,
  Descriptions,
  Input,
  Modal,
  Radio,
  Select,
  Space,
  Table,
  Tag,
  Tooltip,
  Typography,
  message,
} from "antd"
import { formatAdminTime } from "@/lib/admin-time"
import { useAdminMobile } from "@/lib/hooks/useAdminMobile"
import type { WithdrawBatchState } from "@/lib/withdraw-safety"
import { diagnoseWithdrawFailure, transferStateLabel } from "@/lib/withdraw-diagnostics"
import { PROVIDER_META, PROVIDER_PROVIDERS, providerLabel, providerColor } from "@/lib/payout-channel"

interface WithdrawalRow {
  id: string
  partnerId: string
  amount: number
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
  byProvider?: Record<string, ProviderSummary>
}

type DecisionAction = "approve" | "reject" | "mark_paid"

export default function WithdrawalsList() {
  const isMobile = useAdminMobile()
  const { tableProps, filters, setFilters } = useTable({
    pagination: { pageSize: 20 },
    syncWithLocation: true,
  })
  const [summary, setSummary] = useState<Summary | null>(null)
  const [qDraft, setQDraft] = useState<string | null>(null)
  const [rowBusyId, setRowBusyId] = useState<string | null>(null)

  const fetchSummary = useCallback(async () => {
    try {
      const r = await fetch("/api/admin/withdrawals?pageSize=1")
      if (!r.ok) return
      const j = await r.json()
      if (j?.summary) {
        setSummary({ ...(j.summary as Summary), byProvider: j.byProvider })
      }
    } catch {
      // 忽略网络抖动，保留旧汇总
    }
  }, [])

  useEffect(() => {
    let alive = true
    fetch("/api/admin/withdrawals?pageSize=1")
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (alive && j?.summary) setSummary({ ...(j.summary as Summary), byProvider: j.byProvider })
      })
      .catch(() => null)
    return () => {
      alive = false
    }
  }, [])

  const { mutateAsync: updateRow } = useUpdate()
  const [messageApi, contextHolder] = message.useMessage()
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [batchBusy, setBatchBusy] = useState(false)

  const readFilter = (field: string) => {
    const hit = (filters ?? []).find((f) => "field" in f && f.field === field)
    return hit && "value" in hit && hit.value != null ? String(hit.value) : ""
  }

  const filterQ = readFilter("q")
  const searchValue = qDraft ?? filterQ

  /**
   * 一次性合并写入多个筛选条件，避免连续两次 `applyFilter` 时后一次读到同一轮旧闭包里的
   * `filters` 而把前一个条件覆盖掉（此前点「只看待核对」只会留下 `handled=0`、丢掉 `status=processing`）。
   */
  const applyFilters = (updates: Record<string, string>) => {
    const keys = new Set(Object.keys(updates))
    const next = (filters ?? []).filter((f) => !("field" in f && keys.has(String(f.field))))
    for (const [field, value] of Object.entries(updates)) {
      if (value) next.push({ field, operator: "eq", value } as never)
    }
    setFilters(next, "replace")
  }

  const applyFilter = (field: string, value: string) => {
    applyFilters({ [field]: value })
  }

  const invalidate = useInvalidate()

  // 资金处置（processing 单子的人工收口入口）
  const [disposeRow, setDisposeRow] = useState<WithdrawalRow | null>(null)
  const [disposeAction, setDisposeAction] = useState<"confirm_paid" | "confirm_unpaid">("confirm_paid")
  const [disposeNote, setDisposeNote] = useState("")
  const [disposing, setDisposing] = useState(false)

  // pending 单审核弹窗（替代原生 window.prompt）
  const [decisionTarget, setDecisionTarget] = useState<{
    row: WithdrawalRow
    action: DecisionAction
  } | null>(null)
  const [decisionNote, setDecisionNote] = useState("")

  // 人工核对标记弹窗（替代原生 window.prompt）
  const [markTarget, setMarkTarget] = useState<WithdrawalRow | null>(null)
  const [markNote, setMarkNote] = useState("")

  const openDispose = (row: WithdrawalRow, action: "confirm_paid" | "confirm_unpaid") => {
    setDisposeRow(row)
    setDisposeAction(action)
    setDisposeNote(action === "confirm_paid" ? "已到账" : "")
  }

  const submitDispose = async () => {
    if (!disposeRow) return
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
      messageApi.success(
        disposeAction === "confirm_paid"
          ? "已确认到账，单子已更新为已到账"
          : "已确认未打款，佣金已退回可提现",
      )
      setDisposeRow(null)
      invalidate({ resource: "withdrawals", invalidates: ["list"] })
      void fetchSummary()
    } catch (e) {
      messageApi.error(e instanceof Error ? e.message : "处置失败，请刷新后重试")
    } finally {
      setDisposing(false)
    }
  }

  const mark = async (row: WithdrawalRow, handled: boolean, note?: string) => {
    setRowBusyId(row.id)
    try {
      await updateRow({
        resource: "withdrawals",
        id: row.id,
        values: { handled, note: note ?? "" },
      })
      messageApi.success(handled ? "已标记为人工核对完成" : "已撤销核对标记")
      if (handled) {
        setMarkTarget(null)
        setMarkNote("")
      }
      void fetchSummary()
    } catch (e) {
      messageApi.error(e instanceof Error ? e.message : "操作失败")
    } finally {
      setRowBusyId(null)
    }
  }

  const openDecisionModal = (row: WithdrawalRow, action: DecisionAction) => {
    const defaultNote =
      action === "mark_paid" ? "已手动打款" : action === "reject" ? "" : "审核通过"
    setDecisionTarget({ row, action })
    setDecisionNote(defaultNote)
  }

  const submitDecision = async () => {
    if (!decisionTarget) return
    const { row, action } = decisionTarget
    const trimmed = decisionNote.trim()
    if ((action === "reject" || action === "mark_paid") && !trimmed) {
      messageApi.warning(action === "reject" ? "驳回必须填写原因" : "标记已打款必须填写打款凭证或说明")
      return
    }
    setRowBusyId(row.id)
    try {
      const res = await fetch(`/api/admin/withdrawals/${row.id}/decision`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, note: trimmed }),
      })
      const d = (await res.json().catch(() => ({}))) as {
        error?: string
        payout?: { result?: string; provider?: string }
      }
      if (!res.ok) {
        messageApi.error(d.error || "操作失败，请刷新后重试")
        return
      }
      if (action === "approve") {
        const result = d.payout?.result
        const provider = d.payout?.provider === "alipay" ? "alipay" : "wechat"
        const label = provider === "alipay" ? "支付宝转账" : "微信转账"
        if (result === "paid") messageApi.success(`审核通过，${label}已到账`)
        else if (result === "partial")
          messageApi.warning("审核通过，但有子单失败：已部分到账，差额需人工核对")
        else if (result === "awaiting")
          messageApi.success(
            provider === "alipay"
              ? "审核通过，支付宝转账已发起，通常几秒到账"
              : "审核通过，已发起转账，等待对方在微信中确认收款",
          )
        else if (result === "failed")
          messageApi.error("审核通过但转账失败，金额已退回可提现，详见单据")
        else if (result === "uncertain")
          messageApi.warning("审核通过，转账结果待确认，单据已置为处理中，等查单收口")
        else if (result === "no_openid")
          messageApi.warning(
            "审核通过，但该用户没有微信 openid，无法自动转账，请线下打款后点「标记已打款」",
          )
        else if (result === "scheduled")
          messageApi.success(
            "已通过审核。当前是 T+1 结算模式：本单已进入批次队列，次日 :07 批次执行转账后才到账；要「审核通过立刻到账」，需在服务端设 PAYOUT_SETTLEMENT_MODE=instant",
          )
        else messageApi.success("已通过审核，等待出款")
      } else {
        messageApi.success(action === "mark_paid" ? "已标记为已打款" : "已驳回，佣金已退回")
      }
      setDecisionTarget(null)
      setDecisionNote("")
      invalidate({ resource: "withdrawals", invalidates: ["list"] })
      void fetchSummary()
    } catch (e) {
      messageApi.error(e instanceof Error ? e.message : "操作失败")
    } finally {
      setRowBusyId(null)
    }
  }

  const rows = (tableProps.dataSource ?? []) as unknown as WithdrawalRow[]
  const selectedRows = rows.filter((r) => selectedIds.includes(r.id))
  const selectedPending = selectedRows.filter((r) => r.status === "pending")
  const selectedTotalFen = selectedPending.reduce((sum, r) => sum + r.amount, 0)
  const selectedProviders = new Set(selectedPending.map((r) => r.payoutProvider))
  const batchChannelName =
    selectedProviders.has("wechat") && selectedProviders.has("alipay")
      ? "微信商家转账 / 支付宝转账"
      : selectedProviders.has("wechat")
        ? "微信商家转账"
        : "支付宝转账"

  const [batchOpen, setBatchOpen] = useState(false)

  const runBatchApprove = async () => {
    const ids = selectedPending.map((r) => r.id)
    if (!ids.length) return
    setBatchBusy(true)
    const tally = { paid: 0, awaiting: 0, failed: 0, other: 0 }
    const errors: string[] = []
    const queue = [...ids]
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
    void fetchSummary()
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
              placeholder="批次号 / 手机号 / 姓名 / 单号"
              allowClear
              style={{ width: 240 }}
              value={searchValue}
              onChange={(e) => {
                const val = e.target.value
                setQDraft(val)
                if (val === "") {
                  setQDraft(null)
                  applyFilter("q", "")
                }
              }}
              onSearch={(v) => {
                setQDraft(null)
                applyFilter("q", v.trim())
              }}
            />
          </Space>
        )}
      >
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
                    <span style={{ fontSize: 12, color: "rgba(0,0,0,0.65)" }}>
                      笔 · {yuan(b.total.fen)}
                    </span>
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
                    applyFilters({ status: "processing", handled: "0" })
                  }}
                >
                  只看待核对
                </Button>
              </span>
            }
          />
        ) : null}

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
                  审核通过即按单据所属渠道发起{batchChannelName}，请先确认对应账户余额充足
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
            getCheckboxProps: (record) => ({
              disabled: (record as unknown as WithdrawalRow).status !== "pending",
            }),
          }}
        >
          <Table.Column
            title="用户"
            render={(_, row: WithdrawalRow) => (
              <Space direction="vertical" size={0}>
                <Link href={`/admin/users/${row.partnerId}`} style={{ color: "#4F46E5" }}>
                  {row.partnerName || "（无名）"}
                </Link>
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  {row.partnerPhone ?? "—"}
                </Typography.Text>
              </Space>
            )}
          />
          <Table.Column
            title="渠道"
            dataIndex="payoutProvider"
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
              if (row.status === "processing" && row.batchState === "awaiting_confirm") {
                return (
                  <Tooltip title="渠道已受理该批次，等待打款结果；结果以对应渠道后台（微信商家转账 / 支付宝转账）查单为准。">
                    <Tag color="blue">待渠道确认</Tag>
                  </Tooltip>
                )
              }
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
            render={(_, row: WithdrawalRow) => {
              if (!row.partnerTradeNo && !row.wxTransferId) {
                return <Typography.Text type="secondary">—</Typography.Text>
              }
              return (
                <Space direction="vertical" size={2}>
                  {row.partnerTradeNo ? (
                    <Typography.Text copyable={{ text: row.partnerTradeNo }} style={{ fontSize: 12 }}>
                      单号：{row.partnerTradeNo}
                    </Typography.Text>
                  ) : null}
                  {row.wxTransferId ? (
                    <Typography.Text copyable={{ text: row.wxTransferId }} style={{ fontSize: 12 }}>
                      流水：{row.wxTransferId}
                    </Typography.Text>
                  ) : null}
                </Space>
              )
            }}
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
            fixed={isMobile ? undefined : "right"}
            width={280}
            render={(_, row: WithdrawalRow) => {
              const rowBusy = rowBusyId === row.id
              return (
                <Space>
                  {row.status === "pending" && (
                    <>
                      {row.handledAt ? (
                        <Button
                          size="small"
                          type="primary"
                          loading={rowBusy}
                          disabled={rowBusy}
                          onClick={() => openDecisionModal(row, "approve")}
                        >
                          发起出款
                        </Button>
                      ) : (
                        <Button
                          size="small"
                          type="primary"
                          loading={rowBusy}
                          disabled={rowBusy}
                          onClick={() => openDecisionModal(row, "approve")}
                        >
                          通过审核
                        </Button>
                      )}
                      <Button
                        size="small"
                        loading={rowBusy}
                        disabled={rowBusy}
                        onClick={() => openDecisionModal(row, "mark_paid")}
                      >
                        标记已打款
                      </Button>
                      <Button
                        size="small"
                        danger
                        loading={rowBusy}
                        disabled={rowBusy}
                        onClick={() => openDecisionModal(row, "reject")}
                      >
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
                  {row.status !== "pending" &&
                    (row.handledAt ? (
                      <Button
                        size="small"
                        loading={rowBusy}
                        disabled={rowBusy}
                        onClick={() => void mark(row, false)}
                      >
                        撤销标记
                      </Button>
                    ) : (
                      <Button
                        size="small"
                        type="primary"
                        loading={rowBusy}
                        disabled={rowBusy}
                        onClick={() => {
                          setMarkTarget(row)
                          setMarkNote(row.status === "processing" ? "已到账" : "未打款")
                        }}
                      >
                        标记已核对
                      </Button>
                    ))}
                </Space>
              )
            }}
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
              审核通过后将按每笔单据绑定的渠道<b>立刻</b>发起<b>{batchChannelName}</b>并扣减对应商户余额。
              请先确认对应出款后台的可用余额 ≥ <b>{yuan(selectedTotalFen)}</b>：
              {selectedProviders.has("alipay") ? (
                <div>
                  · 支付宝：
                  <Typography.Link href="https://b.alipay.com" target="_blank" rel="noreferrer">
                    b.alipay.com → 资金管理 → 资产总览
                  </Typography.Link>
                </div>
              ) : null}
              {selectedProviders.has("wechat") ? (
                <div>
                  · 微信支付：
                  <Typography.Link href="https://pay.weixin.qq.com" target="_blank" rel="noreferrer">
                    pay.weixin.qq.com → 交易中心 → 商家转账
                  </Typography.Link>
                </div>
              ) : null}
            </div>
            <div style={{ marginTop: 8, color: "#8c8c8c", fontSize: 12 }}>
              余额不足时不会乱发：那一笔会留在「待发起」并写明失败原因，充值后重发即可。
              同一单号幂等，不会重复打款。
            </div>
          </div>
        </Modal>
      </List>

      {/* 待发起单审核弹窗 */}
      <Modal
        open={decisionTarget !== null}
        title={
          !decisionTarget
            ? ""
            : decisionTarget.action === "approve"
              ? "通过提现审核并发起出款"
              : decisionTarget.action === "mark_paid"
                ? "标记线下已手动打款"
                : "驳回提现申请"
        }
        okText={
          decisionTarget?.action === "reject"
            ? "确认驳回"
            : decisionTarget?.action === "mark_paid"
              ? "确认已打款"
              : "确认通过"
        }
        cancelText="取消"
        okButtonProps={decisionTarget?.action === "reject" ? { danger: true } : undefined}
        confirmLoading={Boolean(decisionTarget && rowBusyId === decisionTarget.row.id)}
        onOk={() => void submitDecision()}
        onCancel={() => {
          if (!rowBusyId) {
            setDecisionTarget(null)
            setDecisionNote("")
          }
        }}
        destroyOnHidden
      >
        {decisionTarget && (
          <Space direction="vertical" size={12} style={{ width: "100%" }}>
            <Descriptions column={1} size="small" bordered>
              <Descriptions.Item label="提现伙伴">
                {decisionTarget.row.partnerName || decisionTarget.row.partnerId}{" "}
                {decisionTarget.row.partnerPhone ?? ""}
              </Descriptions.Item>
              <Descriptions.Item label="提现金额">
                <b>{yuan(decisionTarget.row.amount)}</b>
              </Descriptions.Item>
              <Descriptions.Item label="出款渠道">
                <Tag color={providerColor(decisionTarget.row.payoutProvider)}>
                  {providerLabel(decisionTarget.row.payoutProvider)}
                </Tag>
              </Descriptions.Item>
            </Descriptions>
            {decisionTarget.action === "reject" ? (
              <Alert
                type="warning"
                showIcon
                message="驳回后占用的推广佣金将立即退回可提现余额，并通知推广员。"
              />
            ) : decisionTarget.action === "mark_paid" ? (
              <Alert
                type="info"
                showIcon
                message="仅用于管理员已通过线下转账完成打款的场景，提交后单据直接结为「已到账」。"
              />
            ) : null}
            <div>
              <Typography.Text style={{ fontSize: 13 }}>
                {decisionTarget.action === "reject"
                  ? "驳回原因（必填，将展示给推广员）"
                  : decisionTarget.action === "mark_paid"
                    ? "打款说明 / 转账流水号（必填，记入审计）"
                    : "审核备注（可选，记入单据）"}
              </Typography.Text>
              <Input.TextArea
                rows={3}
                maxLength={255}
                showCount
                style={{ marginTop: 6 }}
                value={decisionNote}
                onChange={(e) => setDecisionNote(e.target.value)}
                placeholder={
                  decisionTarget.action === "reject"
                    ? "例如：收款账户实名信息与本人不一致，请重新核对绑定后再申请"
                    : decisionTarget.action === "mark_paid"
                      ? "例如：已通过企业支付宝手动转账，流水号 202611..."
                      : "审核通过"
                }
              />
            </div>
          </Space>
        )}
      </Modal>

      {/* 标记已人工核对弹窗 */}
      <Modal
        open={markTarget !== null}
        title="标记人工核对完成"
        okText="保存标记"
        cancelText="取消"
        confirmLoading={Boolean(markTarget && rowBusyId === markTarget.id)}
        onOk={() => {
          if (markTarget) void mark(markTarget, true, markNote)
        }}
        onCancel={() => {
          if (!rowBusyId) {
            setMarkTarget(null)
            setMarkNote("")
          }
        }}
        destroyOnHidden
      >
        {markTarget && (
          <Space direction="vertical" size={12} style={{ width: "100%" }}>
            <Descriptions column={1} size="small" bordered>
              <Descriptions.Item label="提现伙伴">
                {markTarget.partnerName || markTarget.partnerId} {markTarget.partnerPhone ?? ""}
              </Descriptions.Item>
              <Descriptions.Item label="金额与渠道">
                <b>{yuan(markTarget.amount)}</b>{" "}
                <Tag color={providerColor(markTarget.payoutProvider)} style={{ marginLeft: 6 }}>
                  {providerLabel(markTarget.payoutProvider)}
                </Tag>
              </Descriptions.Item>
            </Descriptions>
            <Alert
              type="info"
              showIcon
              message="核对标记仅记录核查留痕，不改变资金状态；若需确认到账或回滚佣金请使用「确认到账 / 确认未打款」。"
            />
            <Input.TextArea
              rows={3}
              maxLength={255}
              showCount
              value={markNote}
              onChange={(e) => setMarkNote(e.target.value)}
              placeholder="核对结论（会记在备注里，方便日后对账；可留空）"
            />
          </Space>
        )}
      </Modal>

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
                渠道：
                <Tag color={providerColor(disposeRow.payoutProvider)}>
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
