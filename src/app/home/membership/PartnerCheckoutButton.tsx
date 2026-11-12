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
    {agreement && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      <section role="dialog" aria-modal="true" aria-labelledby="agreement-title" className="flex max-h-[90vh] w-full max-w-3xl flex-col rounded-2xl border border-border bg-card p-4">
        <h2 id="agreement-title" className="text-lg font-semibold">购买前确认推广合作协议</h2>
        <p className="text-sm text-muted-foreground">版本 {agreement.version} · <a href="/partner-agreement" target="_blank" rel="noreferrer" className="underline">新窗口查看</a></p>
        {/* HTML仅来自服务端随代码发布的固定协议快照，不包含用户输入。 */}
        <div className="my-3 overflow-auto border border-border" dangerouslySetInnerHTML={{ __html: agreement.html }} />
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} />我已阅读并同意以上版本《推广合作协议》，理解佣金、退款回扣和税务条款。</label>
        <div className="mt-4 flex justify-end gap-3">
          <button type="button" onClick={() => setAgreement(null)} disabled={checking} className="rounded-lg border border-border px-4 py-2">暂不购买</button>
          <button type="button" disabled={checking} onClick={() => void accept()} className="rounded-lg bg-primary px-4 py-2 text-primary-foreground disabled:opacity-40">{checking ? "保存中…" : "确认协议并前往付款"}</button>
        </div>
      </section>
    </div>}
    {agreement && confirmOpen && <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4">
      <section role="dialog" aria-modal="true" aria-labelledby="partner-consent-title" className="w-full max-w-sm rounded-xl border border-border bg-card p-6">
        <h2 id="partner-consent-title" className="text-lg font-semibold">请确认同意合作协议</h2>
        <p className="my-3 text-sm">请阅读上方完整协议（版本 {agreement.version}）。点击“同意并继续”表示您同意该版本的合作、佣金、退款回扣及税务条款。</p>
        <div className="flex justify-end gap-3">
          <button type="button" onClick={() => setConfirmOpen(false)}>返回阅读</button>
          <button type="button" disabled={checking} onClick={() => { setChecked(true); setConfirmOpen(false); void accept(true) }} className="rounded-lg bg-primary px-4 py-2 text-primary-foreground">同意并继续</button>
        </div>
      </section>
    </div>}
  </>
}
