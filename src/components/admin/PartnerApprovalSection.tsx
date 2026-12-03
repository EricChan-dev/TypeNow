"use client"

import { useCallback, useEffect, useState, type ReactNode } from "react"
import Link from "next/link"
import {
  Alert,
  App,
  Badge,
  Button,
  Card,
  Descriptions,
  Empty,
  Input,
  Modal,
  Radio,
  Select,
  Space,
  Table,
  Tag,
  Typography,
  message,
} from "antd"
import { formatAdminTime } from "@/lib/admin-time"
import {
  COMMISSION_RATE,
  PARTNER_TIER_LABELS,
  commissionPercent,
  partnerPlanPercent,
  type PartnerTier,
} from "@/lib/partner-rules"

/** 会员卡两档比例（后台文案直接取常量，改比例时不会再漏改这里）。 */
const SUB_FIRST_PCT = commissionPercent(COMMISSION_RATE.subscription.first)
const SUB_RENEWAL_PCT = commissionPercent(COMMISSION_RATE.subscription.renewal)

interface ApplicationRow {
  id: string
  userId: string
  name: string | null
  phone: string | null
  content: string
  createdAt: string
  alreadyPartner: boolean
  partnerTier: PartnerTier
}

interface PartnerRow {
  id: string
  name: string | null
  phone: string | null
  partnerTier: PartnerTier
  tierLabel: string
  partnerPlanRate: string
  partnerAgreedAt: string | null
  commissionFen: number
}

interface PartnersResponse {
  data: PartnerRow[]
  total: number
  seniorCount: number
  expertCount: number
  strategicCount: number
}

function PartnerIdentityReview({ identityRef }: { identityRef: string }) {
  const { message: appMessage, modal } = App.useApp()
  const [deleted, setDeleted] = useState(false)
  const endpoint = `/api/admin/partner-apply-identity/${identityRef}`

  return (
    <Space wrap style={{ margin: "4px 0" }}>
      <Button
        size="small"
        disabled={deleted}
        onClick={async () => {
          try {
            const res = await fetch(endpoint, { cache: "no-store" })
            const data = (await res.json().catch(() => ({}))) as {
              error?: string
              realName?: string
              idNumber?: string
              expiresAt?: string
            }
            if (!res.ok) {
              appMessage.error(data.error || "无权查看或资料已过期")
              return
            }
            modal.info({
              title: "仅用于申请审核，请勿复制传播",
              content: (
                <div>
                  <p>姓名：{data.realName}</p>
                  <p>身份证：{data.idNumber}</p>
                  <p>到期时间：{data.expiresAt}</p>
                </div>
              ),
            })
          } catch {
            appMessage.error("读取失败，请检查网络后重试")
          }
        }}
      >
        查看身份资料（授权审核员）
      </Button>
      <Button
        size="small"
        danger
        disabled={deleted}
        onClick={() =>
          modal.confirm({
            title: "永久删除身份资料？",
            content: "删除后不能恢复。审核完毕或收到用户删除请求时请及时删除。",
            okButtonProps: { danger: true },
            onOk: async () => {
              const res = await fetch(endpoint, { method: "DELETE" })
              if (!res.ok) {
                appMessage.error("删除失败或无权限")
                throw new Error("identity_delete_failed")
              }
              setDeleted(true)
              appMessage.success("身份资料已删除")
            },
          })
        }
      >
        {deleted ? "已删除" : "删除身份资料"}
      </Button>
    </Space>
  )
}

/**
 * 渲染申请正文：
 * 1. 识别 `身份资料：<uuid>` 行，接入实名信息查看与审后删除组件；
 * 2. 识别站内私有图片路径 `/api/admin/partner-apply-file/[a-zA-Z0-9._-]+`，渲染可点击缩略图 + 新窗口查看原图；
 * 3. 识别外链 `https?://`，自动剥离末尾紧跟的中文标点或右括号，避免点出 404。
 */
function renderInlineTokens(text: string): ReactNode[] {
  const tokenRe = /(\/api\/admin\/partner-apply-file\/[a-zA-Z0-9._-]+|https?:\/\/[^\s<>"'`]+)/g
  const nodes: ReactNode[] = []
  let lastIndex = 0
  let match: RegExpExecArray | null

  while ((match = tokenRe.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(<span key={`t-${lastIndex}`}>{text.slice(lastIndex, match.index)}</span>)
    }
    const raw = match[0]
    if (raw.startsWith("/api/admin/partner-apply-file/")) {
      nodes.push(
        <span key={`f-${match.index}`} style={{ display: "inline-block", verticalAlign: "top", margin: "4px 8px 4px 0" }}>
          <a href={raw} target="_blank" rel="noreferrer noopener" title="点击在新窗口打开原图">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={raw}
              alt="推广申请附件"
              style={{
                maxWidth: 160,
                maxHeight: 120,
                objectFit: "cover",
                borderRadius: 6,
                border: "1px solid #d9d9d9",
                display: "block",
                marginBottom: 4,
              }}
            />
          </a>
          <a href={raw} target="_blank" rel="noreferrer noopener" style={{ fontSize: 12 }}>
            新窗口查看原图 ↗
          </a>
        </span>,
      )
    } else {
      const trailingMatch = /[，。！？；：、）》】」』),.;!?]+$/.exec(raw)
      const cleanUrl = trailingMatch ? raw.slice(0, -trailingMatch[0].length) : raw
      const trailing = trailingMatch ? trailingMatch[0] : ""
      nodes.push(
        <span key={`u-${match.index}`}>
          <a href={cleanUrl} target="_blank" rel="noreferrer noopener">
            {cleanUrl.length > 64 ? `${cleanUrl.slice(0, 64)}…` : cleanUrl}
          </a>
          {trailing}
        </span>,
      )
    }
    lastIndex = tokenRe.lastIndex
  }

  if (lastIndex < text.length) {
    nodes.push(<span key={`t-end-${lastIndex}`}>{text.slice(lastIndex)}</span>)
  }
  return nodes
}

export function renderContent(content: string) {
  const lines = content.split("\n")
  return lines.map((line, idx) => {
    const prefix = idx > 0 ? "\n" : ""
    const identityMatch =
      /^身份资料：([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.exec(
        line.trim(),
      )
    if (identityMatch) {
      return (
        <span key={idx}>
          {prefix}
          <PartnerIdentityReview identityRef={identityMatch[1]} />
        </span>
      )
    }
    return (
      <span key={idx}>
        {prefix}
        {renderInlineTokens(line)}
      </span>
    )
  })
}

async function fetchApplications(): Promise<ApplicationRow[]> {
  const res = await fetch("/api/admin/partner-applications", { cache: "no-store" })
  const json = (await res.json()) as { data?: ApplicationRow[]; error?: string }
  if (!res.ok) throw new Error(json.error ?? "加载申请失败")
  return json.data ?? []
}

async function fetchPartners(
  q: string,
  tier: PartnerTier | "all",
  page: number,
  pageSize: number,
): Promise<PartnersResponse> {
  const params = new URLSearchParams()
  if (q) params.set("q", q)
  if (tier !== "all") params.set("tier", tier)
  params.set("current", String(page))
  params.set("pageSize", String(pageSize))
  const res = await fetch(`/api/admin/partners?${params.toString()}`, { cache: "no-store" })
  const json = (await res.json()) as Partial<PartnersResponse> & { error?: string }
  if (!res.ok) throw new Error(json.error ?? "加载合伙人失败")
  return {
    data: json.data ?? [],
    total: json.total ?? 0,
    seniorCount: json.seniorCount ?? 0,
    expertCount: json.expertCount ?? 0,
    strategicCount: json.strategicCount ?? 0,
  }
}

export function PartnerApprovalSection() {
  const [messageApi, contextHolder] = message.useMessage()

  const [applications, setApplications] = useState<ApplicationRow[]>([])
  const [appsLoading, setAppsLoading] = useState(true)
  const [detail, setDetail] = useState<ApplicationRow | null>(null)

  const [approveTarget, setApproveTarget] = useState<ApplicationRow | null>(null)
  const [approveTier, setApproveTier] = useState<PartnerTier>("standard")
  const [rejectTarget, setRejectTarget] = useState<ApplicationRow | null>(null)
  const [rejectNote, setRejectNote] = useState("")
  const [submitting, setSubmitting] = useState(false)

  const [partners, setPartners] = useState<PartnerRow[]>([])
  const [partnersTotal, setPartnersTotal] = useState(0)
  const [seniorCount, setSeniorCount] = useState(0)
  const [expertCount, setExpertCount] = useState(0)
  const [strategicCount, setStrategicCount] = useState(0)
  const [partnersLoading, setPartnersLoading] = useState(true)
  const [query, setQuery] = useState("")
  const [tierFilter, setTierFilter] = useState<PartnerTier | "all">("all")
  const [partnerPage, setPartnerPage] = useState(1)
  const [partnerPageSize, setPartnerPageSize] = useState(10)
  const [tierTarget, setTierTarget] = useState<{ row: PartnerRow; next: PartnerTier } | null>(null)

  const reloadApplications = useCallback(async () => {
    setAppsLoading(true)
    try {
      setApplications(await fetchApplications())
    } catch (e) {
      messageApi.error(e instanceof Error ? e.message : "加载申请失败")
    } finally {
      setAppsLoading(false)
    }
  }, [messageApi])

  const reloadPartners = useCallback(
    async (
      q: string,
      selectedTier: PartnerTier | "all" = tierFilter,
      page: number = partnerPage,
      pageSize: number = partnerPageSize,
    ) => {
      setPartnersLoading(true)
      try {
        const res = await fetchPartners(q, selectedTier, page, pageSize)
        setPartners(res.data)
        setPartnersTotal(res.total)
        setSeniorCount(res.seniorCount)
        setExpertCount(res.expertCount)
        setStrategicCount(res.strategicCount)
      } catch (e) {
        messageApi.error(e instanceof Error ? e.message : "加载合伙人失败")
      } finally {
        setPartnersLoading(false)
      }
    },
    [messageApi, tierFilter, partnerPage, partnerPageSize],
  )

  useEffect(() => {
    let alive = true
    void fetchApplications()
      .then((rows) => {
        if (!alive) return
        setApplications(rows)
        setAppsLoading(false)
      })
      .catch((e: unknown) => {
        if (!alive) return
        setAppsLoading(false)
        messageApi.error(e instanceof Error ? e.message : "加载申请失败")
      })
    void fetchPartners("", "all", 1, 10)
      .then((res) => {
        if (!alive) return
        setPartners(res.data)
        setPartnersTotal(res.total)
        setSeniorCount(res.seniorCount)
        setExpertCount(res.expertCount)
        setStrategicCount(res.strategicCount)
        setPartnersLoading(false)
      })
      .catch((e: unknown) => {
        if (!alive) return
        setPartnersLoading(false)
        messageApi.error(e instanceof Error ? e.message : "加载合伙人失败")
      })
    return () => {
      alive = false
    }
  }, [messageApi])

  const submitDecision = async (action: "approve" | "reject") => {
    const target = action === "approve" ? approveTarget : rejectTarget
    if (!target) return
    setSubmitting(true)
    try {
      const res = await fetch(`/api/admin/partner-applications/${target.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          action === "approve"
            ? { action, tier: approveTier }
            : { action, note: rejectNote.trim() },
        ),
      })
      const json = (await res.json()) as { error?: string }
      if (!res.ok) throw new Error(json.error ?? "操作失败")
      messageApi.success(
        action === "approve"
          ? `已开通（${PARTNER_TIER_LABELS[approveTier]}）`
          : "已标记为不通过",
      )
      setApproveTarget(null)
      setRejectTarget(null)
      setRejectNote("")
      await Promise.all([reloadApplications(), reloadPartners(query)])
    } catch (e) {
      messageApi.error(e instanceof Error ? e.message : "操作失败")
    } finally {
      setSubmitting(false)
    }
  }

  const submitTier = async () => {
    if (!tierTarget) return
    setSubmitting(true)
    try {
      const res = await fetch("/api/admin/partners", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: tierTarget.row.id, tier: tierTarget.next }),
      })
      const json = (await res.json()) as { error?: string }
      if (!res.ok) throw new Error(json.error ?? "操作失败")
      messageApi.success(`已改为${PARTNER_TIER_LABELS[tierTarget.next]}`)
      setTierTarget(null)
      await reloadPartners(query)
    } catch (e) {
      messageApi.error(e instanceof Error ? e.message : "操作失败")
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <>
      {contextHolder}

      <Card
        size="small"
        style={{ marginBottom: 16 }}
        title={
          <Space wrap>
            <span>推广资格申请</span>
            <Badge
              count={applications.length}
              showZero
              color={applications.length > 0 ? "#fa8c16" : "#d9d9d9"}
            />
          </Space>
        }
        extra={
          <Button size="small" onClick={() => void reloadApplications()} loading={appsLoading}>
            刷新
          </Button>
        }
      >
        <Table<ApplicationRow>
          size="small"
          scroll={{ x: "max-content" }}
          rowKey="id"
          loading={appsLoading}
          dataSource={applications}
          pagination={false}
          locale={{ emptyText: <Empty description="没有待审批的申请" /> }}
          columns={[
            {
              title: "申请人",
              key: "user",
              width: 220,
              render: (_, r) => (
                <Space direction="vertical" size={0}>
                  <Link href={`/admin/users/${r.userId}`} style={{ color: "#4F46E5" }}>
                    {r.name || "（无名）"}
                  </Link>
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                    {r.phone ?? ""}
                  </Typography.Text>
                </Space>
              ),
            },
            {
              title: "提交时间",
              dataIndex: "createdAt",
              width: 160,
              render: (v: string) => formatAdminTime(v),
            },
            {
              title: "材料",
              key: "content",
              render: (_, r) => (
                <Button type="link" size="small" onClick={() => setDetail(r)}>
                  查看说明与附件
                </Button>
              ),
            },
            {
              title: "状态",
              key: "state",
              width: 110,
              render: (_, r) =>
                r.alreadyPartner ? <Tag color="blue">已有推广资格</Tag> : <Tag>待审</Tag>,
            },
            {
              title: "操作",
              key: "action",
              fixed: "right",
              width: 180,
              render: (_, r) => (
                <Space>
                  <Button
                    type="primary"
                    size="small"
                    onClick={() => {
                      setApproveTier("standard")
                      setApproveTarget(r)
                    }}
                  >
                    审批通过
                  </Button>
                  <Button size="small" danger onClick={() => setRejectTarget(r)}>
                    不通过
                  </Button>
                </Space>
              ),
            },
          ]}
        />
      </Card>

      <Card
        size="small"
        style={{ marginBottom: 16 }}
        title={
          <Space wrap size={6}>
            <span>合伙人</span>
            <Tag color="gold">高级 {seniorCount} 人</Tag>
            <Tag color="cyan">资深 {expertCount} 人</Tag>
            <Tag color="purple">战略 {strategicCount} 人</Tag>
          </Space>
        }
        extra={
          <Space wrap>
            <Select
              value={tierFilter}
              style={{ width: 150 }}
              options={[
                { value: "all", label: "全部等级" },
                { value: "standard", label: PARTNER_TIER_LABELS.standard },
                { value: "senior", label: PARTNER_TIER_LABELS.senior },
                { value: "expert", label: PARTNER_TIER_LABELS.expert },
                { value: "strategic", label: PARTNER_TIER_LABELS.strategic },
              ]}
              onChange={(value) => {
                const next = value as PartnerTier | "all"
                setTierFilter(next)
                setPartnerPage(1)
                void reloadPartners(query, next, 1, partnerPageSize)
              }}
            />
            <Input.Search
              allowClear
              placeholder="搜索姓名 / 手机号"
              style={{ width: 240 }}
              onSearch={(v) => {
                const next = v.trim()
                setQuery(next)
                setPartnerPage(1)
                void reloadPartners(next, tierFilter, 1, partnerPageSize)
              }}
            />
          </Space>
        }
      >
        <Table<PartnerRow>
          size="small"
          scroll={{ x: "max-content" }}
          rowKey="id"
          loading={partnersLoading}
          dataSource={partners}
          pagination={{
            current: partnerPage,
            pageSize: partnerPageSize,
            total: partnersTotal,
            showSizeChanger: true,
            pageSizeOptions: [10, 20, 50],
            hideOnSinglePage: partnerPage === 1 && partnersTotal <= partnerPageSize,
            showTotal: (t) => `共 ${t} 位合伙人`,
            onChange: (nextPage, nextSize) => {
              const p = nextSize !== partnerPageSize ? 1 : nextPage
              setPartnerPage(p)
              setPartnerPageSize(nextSize)
              void reloadPartners(query, tierFilter, p, nextSize)
            },
          }}
          columns={[
            {
              title: "合伙人",
              key: "user",
              width: 220,
              render: (_, r) => (
                <Space direction="vertical" size={0}>
                  <Link href={`/admin/users/${r.id}`} style={{ color: "#4F46E5" }}>
                    {r.name || "（无名）"}
                  </Link>
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                    {r.phone ?? ""}
                  </Typography.Text>
                </Space>
              ),
            },
            {
              title: "等级",
              dataIndex: "tierLabel",
              width: 130,
              render: (v: string, r) => (
                <Tag
                  color={
                    r.partnerTier === "strategic"
                      ? "purple"
                      : r.partnerTier === "expert"
                        ? "cyan"
                        : r.partnerTier === "senior"
                          ? "gold"
                          : "default"
                  }
                >
                  {v}
                </Tag>
              ),
            },
            {
              title: "合伙人版分佣",
              dataIndex: "partnerPlanRate",
              width: 130,
            },
            {
              title: "累计佣金",
              dataIndex: "commissionFen",
              width: 130,
              render: (fen: number) => `¥${(fen / 100).toFixed(2)}`,
            },
            {
              title: "开通时间",
              dataIndex: "partnerAgreedAt",
              width: 160,
              render: (v: string | null) => (v ? formatAdminTime(v) : "—"),
            },
            {
              title: "操作",
              key: "action",
              fixed: "right",
              width: 150,
              render: (_, r) => (
                <Select
                  size="small"
                  value={r.partnerTier}
                  style={{ width: 140 }}
                  options={[
                    { value: "standard", label: PARTNER_TIER_LABELS.standard },
                    { value: "senior", label: PARTNER_TIER_LABELS.senior },
                    { value: "expert", label: PARTNER_TIER_LABELS.expert },
                    { value: "strategic", label: PARTNER_TIER_LABELS.strategic },
                  ]}
                  onChange={(value) => {
                    const next = value as PartnerTier
                    if (next !== r.partnerTier) setTierTarget({ row: r, next })
                  }}
                />
              ),
            },
          ]}
        />
      </Card>

      <Modal
        open={detail !== null}
        title="推广资格申请材料"
        footer={null}
        width={680}
        onCancel={() => setDetail(null)}
        destroyOnHidden
      >
        {detail && (
          <Descriptions column={1} size="small" style={{ marginBottom: 12 }}>
            <Descriptions.Item label="申请人">
              <Space size={6}>
                <Link href={`/admin/users/${detail.userId}`} style={{ color: "#4F46E5" }}>
                  {detail.name || "（无名）"}
                </Link>
                <span>{detail.phone ?? ""}</span>
              </Space>
            </Descriptions.Item>
            <Descriptions.Item label="提交时间">{formatAdminTime(detail.createdAt)}</Descriptions.Item>
          </Descriptions>
        )}
        <div
          style={{
            whiteSpace: "pre-wrap",
            lineHeight: 1.7,
            fontSize: 13,
            maxHeight: 420,
            overflow: "auto",
            background: "#fafafa",
            padding: 12,
            borderRadius: 6,
          }}
        >
          {detail ? renderContent(detail.content) : null}
        </div>
      </Modal>

      <Modal
        open={approveTarget !== null}
        title={`审批通过 · ${approveTarget?.name || approveTarget?.phone || ""}`}
        okText="确认开通"
        confirmLoading={submitting}
        onOk={() => void submitDecision("approve")}
        onCancel={() => setApproveTarget(null)}
      >
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 12 }}
          message="开通后立即拥有推广资格，可以生成邀请链接并拿佣金。"
        />
        <Radio.Group
          value={approveTier}
          onChange={(e) => setApproveTier(e.target.value as PartnerTier)}
          style={{ display: "flex", flexDirection: "column", gap: 12 }}
        >
          <Radio value="standard">
            <b>{PARTNER_TIER_LABELS.standard}</b>
            <div style={{ fontSize: 12, color: "#8c8c8c" }}>
              会员卡首单 {SUB_FIRST_PCT} / 续签 {SUB_RENEWAL_PCT}；合伙人版{" "}
              {partnerPlanPercent("standard")}。
            </div>
          </Radio>
          <Radio value="senior">
            <b>{PARTNER_TIER_LABELS.senior}</b>
            <div style={{ fontSize: 12, color: "#8c8c8c" }}>
              会员卡与普通一致（{SUB_FIRST_PCT} / {SUB_RENEWAL_PCT}）；合伙人版{" "}
              {partnerPlanPercent("senior")}（历史兼容档，与普通一致）。仅后台可见，用户端不展示。
            </div>
          </Radio>
          <Radio value="expert">
            <b>{PARTNER_TIER_LABELS.expert}</b>
            <div style={{ fontSize: 12, color: "#8c8c8c" }}>
              会员卡与普通一致（{SUB_FIRST_PCT} / {SUB_RENEWAL_PCT}）；合伙人版提高到{" "}
              {partnerPlanPercent("expert")}。仅后台可见，用户端不展示。
            </div>
          </Radio>
          <Radio value="strategic">
            <b>{PARTNER_TIER_LABELS.strategic}</b>
            <div style={{ fontSize: 12, color: "#8c8c8c" }}>
              会员卡与普通一致（{SUB_FIRST_PCT} / {SUB_RENEWAL_PCT}）；合伙人版提高到{" "}
              {partnerPlanPercent("strategic")}。仅后台可见，用户端不展示。
            </div>
          </Radio>
        </Radio.Group>
        {approveTarget?.alreadyPartner && (
          <Alert
            type="warning"
            showIcon
            style={{ marginTop: 12 }}
            message="该用户已经有推广资格，这次审批只会更新等级与待办状态。"
          />
        )}
      </Modal>

      <Modal
        open={rejectTarget !== null}
        title={`不通过 · ${rejectTarget?.name || rejectTarget?.phone || ""}`}
        okText="确认不通过"
        okButtonProps={{ danger: true }}
        confirmLoading={submitting}
        onOk={() => void submitDecision("reject")}
        onCancel={() => setRejectTarget(null)}
      >
        <Input.TextArea
          rows={3}
          maxLength={200}
          value={rejectNote}
          onChange={(e) => setRejectNote(e.target.value)}
          placeholder="原因（可选，会写进反馈的处理备注，方便以后回看）"
        />
      </Modal>

      <Modal
        open={tierTarget !== null}
        title={
          !tierTarget
            ? ""
            : tierTarget.next === "standard"
              ? "降为普通合伙人"
              : `调整为${PARTNER_TIER_LABELS[tierTarget.next]}`
        }
        okText="确认变更"
        confirmLoading={submitting}
        onOk={() => void submitTier()}
        onCancel={() => setTierTarget(null)}
      >
        {tierTarget && (
          <>
            <p>
              <b>{tierTarget.row.name || tierTarget.row.phone}</b>：{tierTarget.row.tierLabel} →{" "}
              <b>{PARTNER_TIER_LABELS[tierTarget.next]}</b>
            </p>
            <p style={{ color: "#595959" }}>
              合伙人版分佣：{tierTarget.row.partnerPlanRate} →{" "}
              <b>{partnerPlanPercent(tierTarget.next)}</b>；会员卡比例不变（首单{" "}
              {SUB_FIRST_PCT} / 续签 {SUB_RENEWAL_PCT}）。
            </p>
            <Alert
              type="warning"
              showIcon
              message="历史佣金不重算"
              description="已经入账或已提现的佣金保持原样，新等级只对该用户之后的订单生效。"
            />
          </>
        )}
      </Modal>
    </>
  )
}
