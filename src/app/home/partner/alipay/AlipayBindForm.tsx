"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { ArrowLeft, CheckCircle2, Wallet } from "lucide-react"

/**
 * 合伙人收款支付宝绑定。
 *
 * 「绑定」做两件事，缺一不可：
 *   1. 存下账号 + 实名（本地）；
 *   2. 支付宝侧建立分账关系（royalty.relation.bind）—— 没绑关系的话，
 *      第一笔分账会直接失败，而那时用户已经以为「当场到账」了。
 *
 * 支付宝商户号还没下来时（alipay_ready=false），表单照常可提交：
 * 账号先存着，等商户号配好后，下一笔分账会自动补绑关系。
 *
 * 两个入口共用这一份实现（2026-11-19）：
 *   · 独立页 `/home/partner/alipay` —— 客服能直接发链接，也方便手机端一步到位；
 *   · 个人设置 `/home/settings` 的「收款支付宝」卡 —— 传 `embedded`，
 *     去掉页头与返回链接（卡片标题已经说了这是什么），其余完全一致。
 *   不另写一份的理由：这是**涉及钱**的表单，两处校验/文案/报错必须永远一样。
 */

interface Status {
  bound: boolean
  account: string | null
  realName: string | null
  bound_at: string | null
  relation_bound: boolean
  alipay_ready: boolean
}

export function AlipayBindForm({
  embedded = false,
  onSuccess,
}: {
  embedded?: boolean
  /**
   * 保存成功后的回调（可选）。
   *
   * 提现页把它放在弹窗里用：绑完要立刻重拉看板，否则「还没绑定」的黄条和
   * 灰掉的提现按钮会一直留在弹窗后面，用户以为没成功。独立页/设置页不传，
   * 行为与之前完全一致。
   */
  onSuccess?: () => void
}) {
  const [status, setStatus] = useState<Status | null>(null)
  const [account, setAccount] = useState("")
  const [realName, setRealName] = useState("")
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")
  const [done, setDone] = useState(false)

  const load = async () => {
    const res = await fetch("/api/partner/alipay", { cache: "no-store" })
    const data = await res.json()
    if (res.ok) setStatus(data)
  }

  useEffect(() => {
    void load()
  }, [])

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    setError("")
    try {
      const res = await fetch("/api/partner/alipay", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ account, realName }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error ?? "保存失败")
      setDone(true)
      await load()
      onSuccess?.()
    } catch (err) {
      setError(err instanceof Error ? err.message : "保存失败")
    } finally {
      setSaving(false)
    }
  }

  const body = (
    <>
      {status?.bound && (
        <section className="alipay-bind-card">
          <dl className="alipay-bind-status-list">
            <div className="alipay-bind-status-row">
              <dt>账号绑定</dt>
              <dd className="alipay-bind-account-status">
                <CheckCircle2 aria-hidden="true" />
                <span>已绑定 {status.account}</span>
              </dd>
            </div>
            <div className="alipay-bind-status-row">
              <dt>实名信息</dt>
              <dd>{status.realName}</dd>
            </div>
            <div className="alipay-bind-status-row">
              <dt>分账关系</dt>
              <dd>
                {status.relation_bound ? "已建立" : status.alipay_ready ? "待建立（下一笔自动重试）" : "等支付宝商户号开通后自动建立"}
              </dd>
            </div>
          </dl>
          <button
            type="button"
            className="alipay-bind-link"
            onClick={() => {
              setStatus({ ...status, bound: false })
              setAccount("")
              setRealName("")
            }}
          >
            换一个账户
          </button>
        </section>
      )}

      {(!status?.bound || done) && (
        <form className="alipay-bind-card" onSubmit={submit}>
          <label className="alipay-bind-label" htmlFor={embedded ? "alipay-account-settings" : "alipay-account"}>
            支付宝账号
            <span>手机号或邮箱，必须与实名一致</span>
          </label>
          <input
            id={embedded ? "alipay-account-settings" : "alipay-account"}
            className="alipay-bind-input"
            value={account}
            onChange={(e) => setAccount(e.target.value)}
            placeholder="例如 138****0000 或 name@example.com"
            autoComplete="off"
            required
          />

          <label className="alipay-bind-label" htmlFor={embedded ? "alipay-name-settings" : "alipay-name"}>
            真实姓名
            <span>与支付宝账户的实名完全相同，否则分账会失败</span>
          </label>
          <input
            id={embedded ? "alipay-name-settings" : "alipay-name"}
            className="alipay-bind-input"
            value={realName}
            onChange={(e) => setRealName(e.target.value)}
            placeholder="例如 张三"
            autoComplete="off"
            required
          />

          {error && <p className="alipay-bind-error">{error}</p>}
          {done && !error && <p className="alipay-bind-ok">已保存，之后的佣金会打到这个账户。</p>}

          <button type="submit" className="alipay-bind-submit" disabled={saving}>
            {saving ? "保存中…" : "保存并绑定"}
          </button>

          <p className="alipay-bind-note">
            只用于接收推广佣金。平台不会从这个账户扣款；解绑或换号请先联系客服。
          </p>
        </form>
      )}
    </>
  )

  if (embedded) {
    return <div className="alipay-bind-embedded">{body}</div>
  }

  return (
    <div className="alipay-bind-page">
      <Link href="/home/partner" className="partner-back-link">
        <ArrowLeft aria-hidden="true" />
        返回推广中心
      </Link>

      <header className="alipay-bind-head">
        <span className="alipay-bind-icon">
          <Wallet aria-hidden="true" />
        </span>
        <div>
          <h1>收款支付宝</h1>
          <p>绑定后，支付宝付款的订单佣金会当场打到这个账户，不用再等提现。</p>
        </div>
      </header>

      {body}
    </div>
  )
}
