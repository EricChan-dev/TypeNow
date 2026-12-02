"use client"

import { useId, useRef, useState } from "react"
import { toast } from "sonner"
import { PartnerInviteGateModal } from "@/components/home/PartnerInviteGateModal"

/** 免费推广申请；原生 dialog 提供焦点限制、Escape 关闭和焦点恢复。
 *
 * 触发按钮的样式与文案可由外部传入（招募新版页用胶囊按钮），
 * 但入口本身不允许被隐藏或降级 —— 它是合规上的免费替代通道。
 */
export function FreePartnerApply({
  triggerClassName,
  triggerLabel,
  wrapClassName = "mt-3 text-sm",
}: {
  triggerClassName?: string
  triggerLabel?: string
  /**
   * 外层容器的类名。默认 `mt-3 text-sm`（招募页那几个入口用）。
   * 会员权益页要把入口压成没有外边距的小字，那里传空串。
   */
  wrapClassName?: string
} = {}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const [submitting, setSubmitting] = useState(false)
  const [done, setDone] = useState(false)
  const [realName, setRealName] = useState("")
  const [idNumber, setIdNumber] = useState("")
  const [note, setNote] = useState("")
  const [consent, setConsent] = useState(false)
  const [inviteGateOpen, setInviteGateOpen] = useState(false)
  const [inviteChecked, setInviteChecked] = useState(false)

  const clearIdentity = () => {
    setRealName("")
    setIdNumber("")
    setConsent(false)
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting) return
    if (!realName.trim() || !/^\d{17}[\dXx]$/.test(idNumber.trim())) {
      toast.error("请填写姓名及有效的18位身份证号")
      return
    }
    if (note.trim().length < 10 || note.trim().length > 2000) {
      toast.error("申请理由请填写10～2000字")
      return
    }
    if (!consent) {
      toast.error("请阅读并单独同意身份信息处理说明")
      return
    }
    if (!inviteChecked) {
      try {
        const status = await fetch("/api/invite/bind", { cache: "no-store" }).then((res) => res.json()) as { bound?: boolean; inviteExempt?: boolean }
        if (!status.bound && !status.inviteExempt) { setInviteGateOpen(true); return }
        setInviteChecked(true)
      } catch { toast.error("暂时无法确认邀请码绑定状态，请重试"); return }
    }
    setSubmitting(true)
    try {
      const form = new FormData()
      form.append("realName", realName.trim())
      form.append("idNumber", idNumber.trim().toUpperCase())
      form.append("identityConsent", "true")
      form.append("note", note.trim())
      const res = await fetch("/api/partner/apply", { method: "POST", body: form })
      const body = await res.json().catch(() => null) as { ok?: boolean; error?: string; code?: string } | null
      if (res.ok && body?.ok) {
        setDone(true)
        setNote("")
        dialog.current?.close()
        clearIdentity()
        toast.success("申请已提交，我们会在1～3个工作日内审核")
      } else if (body?.code === "already_partner") {
        dialog.current?.close()
        clearIdentity()
        toast.info("你已经拥有推广权益，无需申请")
      } else {
        toast.error(body?.error || "提交失败，请稍后重试")
      }
    } catch {
      toast.error("网络异常，请稍后重试")
    } finally {
      setSubmitting(false)
    }
  }

  const inputClass = "mt-2 w-full rounded-lg border border-border bg-background px-3 py-2 text-base text-foreground"

  /* 免费通道是合规支点，不是营销位 —— 所以它不该抢眼。
     字形、字号、颜色全部继承正文，只留一条下划线表示「这里可以点」。
     曾经是 text-accent（品牌蓝）实色文字，摆在 ¥699 旁边会自己变成第二个卖点，
     与「免费只是给不打算买会员的人留的备选」这个定位正好相反。 */
  const quietTriggerClass =
    "cursor-pointer text-inherit font-normal underline underline-offset-4 decoration-current/40 transition-colors hover:decoration-current"

  return (
    <div className={wrapClassName || undefined}>
      {done ? <p role="status">申请已提交，我们会在1～3个工作日内审核，结果以站内通知告知。</p> : (
        <button
          type="button"
          className={triggerClassName ?? quietTriggerClass}
          onClick={() => dialog.current?.showModal()}
        >
          {triggerLabel ?? "申请免费开通"}
        </button>
      )}
      <dialog ref={dialog} aria-labelledby={titleId}
        onCancel={(event) => { if (submitting) event.preventDefault() }}
        onClose={clearIdentity}
        className="fixed inset-0 m-auto max-h-[90dvh] w-[calc(100%_-_2rem)] max-w-lg overflow-y-auto rounded-2xl border border-border bg-background p-6 text-foreground shadow-xl backdrop:bg-black/50">
        <h2 id={titleId} className="text-xl font-semibold">免费开通推广权益申请</h2>
        <p className="mt-2 text-sm text-muted-foreground">无需购买会员，申请经人工审核。此通道用于免费开通推广权益，不等同于开通付费会员学习权益。</p>
        <form onSubmit={submit} className="mt-5 space-y-4">
          <label className="block">姓名
            <input autoFocus required autoComplete="name" maxLength={50} value={realName} onChange={(e) => setRealName(e.target.value)} disabled={submitting} className={inputClass} placeholder="请输入真实姓名" />
          </label>
          <label className="block">身份证号
            <input required autoComplete="off" spellCheck={false} maxLength={18} value={idNumber} onChange={(e) => setIdNumber(e.target.value)} disabled={submitting} className={inputClass} placeholder="请输入18位居民身份证号" />
          </label>
          <label className="block">申请理由
            <textarea required minLength={10} maxLength={2000} rows={5} value={note} onChange={(e) => setNote(e.target.value)} disabled={submitting} className={inputClass} placeholder="聊聊你对喵学未来的理解：它能帮你解决什么问题？为什么想参与推广？你如何理解并认同公司的核心价值观与发展理念？" />
          </label>
          <p className="text-right text-xs text-muted-foreground">{note.trim().length} / 2000 字</p>
          <p className="text-xs text-muted-foreground">请勿在申请理由中填写身份证号或其他敏感信息，无需上传身份证照片。</p>
          <label className="flex items-start gap-2 text-xs leading-6">
            <input type="checkbox" required checked={consent} onChange={(e) => setConsent(e.target.checked)} disabled={submitting} className="mt-1.5" />
            <span>我单独同意北京喵学科技有限公司为本次推广资格申请审核收集和处理我的姓名、身份证号。身份证号为敏感个人信息，将加密保存、仅限授权审核人员查看，不用于公开展示，最长保存30天；我可联系客服申请提前删除。不同意将无法提交本次申请，但不影响已有学习权益。</span>
          </label>
          <div className="flex justify-end gap-3">
            <button type="button" disabled={submitting} onClick={() => dialog.current?.close()} className="rounded-lg border border-border px-4 py-2">取消</button>
            <button type="submit" disabled={submitting} className="rounded-lg bg-accent px-4 py-2 text-white! disabled:opacity-50">{submitting ? "提交中…" : "提交申请"}</button>
          </div>
        </form>
        <PartnerInviteGateModal open={inviteGateOpen} onClose={() => setInviteGateOpen(false)} onBound={() => { setInviteGateOpen(false); setInviteChecked(true) }} />
      </dialog>
    </div>
  )
}
