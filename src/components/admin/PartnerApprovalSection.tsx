"use client"

import { useCallback, useEffect, useState } from "react"
import {
  Alert,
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


/**
 * 订阅管理页顶部的两块推广相关区域。
 *
 * 为什么放在订阅管理而不是新开一个菜单：用户的原话是「免费申请推广资格应该
 * 显示在订阅管理里，然后有一个审批按钮」。推广资格与付费订阅本来就是同一个
 * 运营动作的两面（有人免费开、有人买 699 开），放一起看不会漏。
 *
 * 数据源：
 *   · 待审批 = `user_feedback` 里 source='partner-apply' 且未处理的记录
 *     （申请没有单独建表，理由见 api/partner/apply 文件头）；
 *   · 合伙人 = `users.is_partner = 1`，带累计佣金，用于判断值不值得升高级。
 *
 * 两条**产品口径**写在这里，改动前先读：
 *   1. 高级合伙人只在后台出现，用户端不展示（推广中心、协议、素材都只有普通比例）；
 *   2. 升级不重算历史佣金，只影响之后的订单。
 */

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

/** 把申请正文里的附件 URL 变成可点链接；其余按纯文本渲染（保留换行）。 */
function renderContent(content: string) {
  const parts = content.split(/(https?:\/\/\S+)/g)
  return parts.map((part, i) =>
    /^https?:\/\//.test(part) ? (
      <a key={i} href={part} target="_blank" rel="noreferrer">
        {part.length > 64 ? `${part.slice(0, 64)}…` : part}
      </a>
    ) : (
      <span key={i}>{part}</span>
    ),
  )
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
): Promise<{ data: PartnerRow[]; seniorCount: number }> {
  const params = new URLSearchParams()
  if (q) params.set("q", q)
  if (tier !== "all") params.set("tier", tier)
  const query = params.toString()
  const url = query ? `/api/admin/partners?${query}` : "/api/admin/partners"
  const res = await fetch(url, { cache: "no-store" })
  const json = (await res.json()) as {
    data?: PartnerRow[]
    seniorCount?: number
    error?: string
  }
  if (!res.ok) throw new Error(json.error ?? "加载合伙人失败")
  return { data: json.data ?? [], seniorCount: json.seniorCount ?? 0 }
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
  const [seniorCount, setSeniorCount] = useState(0)
  const [partnersLoading, setPartnersLoading] = useState(true)
  const [query, setQuery] = useState("")
  const [tierFilter, setTierFilter] = useState<PartnerTier | "all">("all")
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
    async (q: string, selectedTier: PartnerTier | "all" = tierFilter) => {
      setPartnersLoading(true)
      try {
        const { data, seniorCount: seniors } = await fetchPartners(q, selectedTier)
        setPartners(data)
        setSeniorCount(seniors)
      } catch (e) {
        messageApi.error(e instanceof Error ? e.message : "加载合伙人失败")
      } finally {
        setPartnersLoading(false)
      }
    },
    [messageApi, tierFilter],
  )

  /**
   * 首次加载不从 reload* 里走：那两个函数一进来就 setLoading(true)，
   * 在 effect 里同步 setState 会被 react-hooks/set-state-in-effect 拦下
   * （也确实会多一次渲染）。这里直接 await，再一次性落状态。
   */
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
    void fetchPartners("", "all")
      .then(({ data, seniorCount: seniors }) => {
        if (!alive) return
        setPartners(data)
        setSeniorCount(seniors)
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
          <Space>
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
                  <a href={`/admin/users/${r.userId}`}>{r.name || "（无名）"}</a>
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
          <Space>
            <span>合伙人</span>
            <Tag color="blue">高级 {seniorCount} 人</Tag>
          </Space>
        }
        extra={
          <Space>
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
                void reloadPartners(query, next)
              }}
            />
            <Input.Search
              allowClear
              placeholder="搜索姓名 / 手机号"
              style={{ width: 240 }}
              onSearch={(v) => {
                const next = v.trim()
                setQuery(next)
                void reloadPartners(next, tierFilter)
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
          pagination={{ pageSize: 10, hideOnSinglePage: true }}
          columns={[
            {
              title: "合伙人",
              key: "user",
              width: 220,
              render: (_, r) => (
                <Space direction="vertical" size={0}>
                  <a href={`/admin/users/${r.id}`}>{r.name || "（无名）"}</a>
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
                <Tag color={r.partnerTier === "strategic" ? "purple" : r.partnerTier === "expert" ? "cyan" : r.partnerTier === "senior" ? "gold" : "default"}>{v}</Tag>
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

      {/* 申请详情：附件是私有的，点链接走 admin 鉴权路由打开 */}
      <Modal
        open={detail !== null}
        title="推广资格申请材料"
        footer={null}
        width={680}
        onCancel={() => setDetail(null)}
      >
        {detail && (
          <Descriptions column={1} size="small" style={{ marginBottom: 12 }}>
            <Descriptions.Item label="申请人">
              {detail.name || "（无名）"} {detail.phone ?? ""}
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

      {/* 审批通过：选等级。文案必须写清「高级只影响合伙人版」，
          否则运营会以为升高级连会员卡的比例也变了（会员卡两档对所有等级统一） */}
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
              会员卡与普通一致（{SUB_FIRST_PCT} / {SUB_RENEWAL_PCT}）；合伙人版提高到{" "}
              {partnerPlanPercent("senior")}。仅后台可见，用户端不展示。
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

      {/* 等级变更确认：用户要求升级前必须弹确认 */}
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
