"use client"

import { useState } from "react"
import { toast } from "sonner"

/**
 * 「申请免费开通推广权益」。
 *
 * 存在的理由不是体验，是合规：现在的产品结构是「付 ¥699 合伙人才有推广资格」，
 * 而《禁止传销条例》第七条(二)禁止「变相交纳费用…取得加入或者发展其他人员加入的
 * 资格」。让这一条不成立的关键，是**真的存在一条不付费也能拿到资格的路径** ——
 * 只要它在，「费用」就不再是取得资格的对价，而是终身会员（真实内容权益）的对价。
 *
 * 所以这个入口不能做成"看起来很便宜"的营销位，也不能藏到用户找不到的地方：
 * 它必须可点、可用、有反馈，运营在后台按 `source='partner-apply'` 处理。
 * 审核通后由运营把 users.is_partner 置 1（见 api/admin/users/[id] 的 isPartner）。
 */
export function FreePartnerApply() {
  const [submitting, setSubmitting] = useState(false)
  const [done, setDone] = useState(false)

  // 样式全部内联：本页 CSS 是抽取产物（partner-recruit.css，选择器收敛在
  // .home-ref-shell 下），为新组件加类名就得改生成物，不值得。
  if (done) {
    return (
      <p style={{ marginTop: 12, fontSize: 13, color: "var(--ink-3, #8a8f98)" }}>
        申请已提交。我们会在 1~3 个工作日内审核，结果以站内通知告知。
      </p>
    )
  }

  const apply = async () => {
    if (submitting) return
    setSubmitting(true)
    try {
      const res = await fetch("/api/partner/apply", { method: "POST" })
      const body = (await res.json().catch(() => null)) as
        | { ok?: boolean; error?: string; code?: string }
        | null
      if (res.ok && body?.ok) {
        setDone(true)
        toast.success("申请已提交，审核通过后会通知你")
        return
      }
      if (body?.code === "already_partner") {
        toast.info("你已经拥有推广权益，无需申请")
        setDone(true)
        return
      }
      toast.error(body?.error || "提交失败，请稍后重试")
    } catch {
      toast.error("网络异常，请稍后重试")
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <p style={{ marginTop: 12, fontSize: 13, color: "var(--ink-3, #8a8f98)" }}>
      不想付费开通？
      <button
        type="button"
        onClick={apply}
        disabled={submitting}
        style={{
          background: "none",
          border: "none",
          padding: "0 2px",
          font: "inherit",
          color: "inherit",
          textDecoration: "underline",
          textUnderlineOffset: 3,
          cursor: submitting ? "progress" : "pointer",
        }}
      >
        {submitting ? "提交中…" : "申请免费获得推广权益"}
      </button>
      （人工审核，不影响任何学习权益）
    </p>
  )
}
