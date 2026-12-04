"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { PartnerInviteGateModal } from "@/components/home/PartnerInviteGateModal"

interface Agreement { accepted: boolean; version: string; contentHash: string; html: string }

/** 购买前展示完整版本正文并记录明确同意；后端仍独立校验，不能只靠按钮。 */
export function PartnerCheckoutButton({ className, children }: { className?: string; children: React.ReactNode }) {
  const router = useRouter()
  const [gateOpen, setGateOpen] = useState(false)
  const [checking, setChecking] = useState(false)
  const [agreement, setAgreement] = useState<Agreement | null>(null)
  const [checked, setChecked] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const goCheckout = () => router.push("/home/checkout?plan=partner")
  const showAgreement = async () => {
    const res = await fetch("/api/partner/agreement", { cache: "no-store" })
    if (!res.ok) throw new Error("协议加载失败，请重试")
    const status: Agreement = await res.json()
    if (status.accepted) { goCheckout(); return }
    setChecked(false)
    setConfirmOpen(false)
    setAgreement(status)
  }
  async function begin() {
    setChecking(true)
    try {
      const res = await fetch("/api/invite/bind", { cache: "no-store" })
      if (!res.ok) throw new Error("邀请关系查询失败，请重试")
      const status = await res.json()
      if (!status.bound && !status.inviteExempt) { setGateOpen(true); return }
      await showAgreement()
    } catch (error) { toast.error(error instanceof Error ? error.message : "暂时无法购买") }
    finally { setChecking(false) }
  }
  async function accept(explicitConsent = false) {
    if (!agreement || checking) return
    if (!checked && !explicitConsent) { setConfirmOpen(true); return }
    setChecking(true)
    try {
      const res = await fetch("/api/partner/agreement", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ accepted: true, version: agreement.version, contentHash: agreement.contentHash }) })
      const body = await res.json()
      if (!res.ok) throw new Error(body.error || "协议确认失败，请重新加载")
      goCheckout()
    } catch (error) { toast.error(error instanceof Error ? error.message : "协议确认失败") }
    finally { setChecking(false) }
  }
  return <>
    <button type="button" disabled={checking} onClick={() => void begin()} className={className}>{children}</button>
    <PartnerInviteGateModal open={gateOpen} onClose={() => setGateOpen(false)} onBound={() => {
      setGateOpen(false)
      void showAgreement().catch((error) => toast.error(error instanceof Error ? error.message : "协议加载失败"))
    }} />
    {agreement && <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 sm:items-center sm:p-4">
      <section role="dialog" aria-modal="true" aria-labelledby="agreement-title" className="flex max-h-[88dvh] w-full max-w-3xl flex-col rounded-t-3xl border border-border bg-card p-5 shadow-2xl sm:max-h-[90vh] sm:rounded-2xl sm:p-6">
        <h2 id="agreement-title" className="text-base font-bold sm:text-lg">购买前确认推广合作协议</h2>
        <p className="mt-1 text-xs text-muted-foreground sm:text-sm">版本 {agreement.version} · <a href="/partner-agreement" target="_blank" rel="noreferrer" className="font-medium text-brand underline underline-offset-2">新窗口查看</a></p>
        {/* HTML仅来自服务端随代码发布的固定协议快照，不包含用户输入。 */}
        <div className="my-3.5 min-h-0 flex-1 overflow-auto rounded-xl border border-border bg-muted/30 p-3.5 text-sm leading-relaxed" dangerouslySetInnerHTML={{ __html: agreement.html }} />
        <label className="flex cursor-pointer items-start gap-2.5 text-xs leading-relaxed text-foreground/90 sm:text-sm"><input type="checkbox" className="mt-1 h-4 w-4 shrink-0 rounded accent-brand" checked={checked} onChange={(e) => setChecked(e.target.checked)} /><span>我已阅读并同意以上版本《推广合作协议》，理解佣金、退款回扣和税务条款。</span></label>
        <div className="mt-4 grid grid-cols-[auto_1fr] gap-2.5 pb-[env(safe-area-inset-bottom)] sm:flex sm:justify-end sm:gap-3 sm:pb-0">
          <button type="button" onClick={() => setAgreement(null)} disabled={checking} className="min-h-11 rounded-xl border border-border px-4 py-2.5 text-sm font-medium">暂不购买</button>
          <button type="button" disabled={checking} onClick={() => void accept()} className="min-h-11 rounded-xl bg-brand px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-40">{checking ? "保存中…" : "确认协议并前往付款"}</button>
        </div>
      </section>
    </div>}
    {agreement && confirmOpen && <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4">
      <section role="dialog" aria-modal="true" aria-labelledby="partner-consent-title" className="w-full max-w-sm rounded-2xl border border-border bg-card p-5 shadow-2xl sm:p-6">
        <h2 id="partner-consent-title" className="text-base font-bold sm:text-lg">请确认同意合作协议</h2>
        <p className="my-3 text-sm leading-relaxed text-muted-foreground">请阅读上方完整协议（版本 {agreement.version}）。点击“同意并继续”表示您同意该版本的合作、佣金、退款回扣及税务条款。</p>
        <div className="mt-4 grid grid-cols-2 gap-2.5 sm:flex sm:justify-end sm:gap-3">
          <button type="button" onClick={() => setConfirmOpen(false)} className="min-h-10 rounded-xl border border-border px-4 py-2 text-sm font-medium">返回阅读</button>
          <button type="button" disabled={checking} onClick={() => { setChecked(true); setConfirmOpen(false); void accept(true) }} className="min-h-10 rounded-xl bg-brand px-4 py-2 text-sm font-semibold text-white">同意并继续</button>
        </div>
      </section>
    </div>}
  </>
}
