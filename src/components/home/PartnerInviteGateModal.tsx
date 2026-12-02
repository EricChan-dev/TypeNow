"use client"

import { useState } from "react"
import { toast } from "sonner"
import { Loader2, X } from "lucide-react"

/**
 * 「开通合伙人必须先绑定邀请码」的弹窗（2026-11-12 用户要求）。
 *
 * 用户原话：「开通合伙人必须要邀请码，如果注册时没有邀请码就要弹窗绑定，
 * 没有邀请码就找引导联系客服获取」。
 *
 * ── 为什么门禁落在「开通」而不是「注册」 ──────────────────────────────────
 *
 * 注册不该被邀请码挡住：那是拉新漏斗的第一跳，挡了就直接丢用户，
 * 而且与「不填也能正常用」的历史口径冲突（见 ReferralBindCard 文件头）。
 * 合伙人开通是低频、单次、需要人主动点按钮的动作，在这里加一道
 * 「先补绑邀请码」既不影响普通用户，又保证每个合伙人都挂在一条推广关系下。
 *
 * ── 与 /api/invite/bind 的分工 ────────────────────────────────────────────
 *
 * 绑定规则（只能绑一次、不能绑自己、不能成环、限流 5 次/小时）全部在
 * `src/app/api/invite/bind/route.ts`，这里只负责把错误码翻译成人话。
 * 不要在这份组件里复制业务判定 —— 两处各写一份必然漂移。
 *
 * 服务端还有一道硬闸（`POST /api/partner/apply` 与 `create-order` 的
 * NEED_INVITE_CODE），前端这个弹窗只是把用户引导过去，不是安全边界。
 */

interface Props {
  open: boolean
  onClose: () => void
  /** 绑定成功后回调：调用方据此继续原来的动作（下单 / 申请） */
  onBound?: () => void
  /** 弹窗标题，默认用于「开通合伙人」场景 */
  title?: string
}

/** `/api/invite/bind` 的错误码 → 用户能看懂的话。未知码统一兜底。 */
function bindErrorMessage(code: string | undefined, fallback: string): string {
  switch (code) {
    case "already_bound":
      return "当前账号已经绑定过邀请码，不能重复绑定"
    case "self_code":
      return "不能绑定自己的邀请码"
    case "code_not_found":
      return "邀请码不存在，请核对后重试"
    case "same_identity":
      return "不能绑定与自己身份相同的账号"
    case "circular":
      return "该邀请关系会形成循环，无法绑定"
    case "invalid_code":
      return "邀请码格式不正确（4–12 位字母或数字）"
    default:
      return fallback
  }
}

export function PartnerInviteGateModal({ open, onClose, onBound, title }: Props) {
  const [code, setCode] = useState("")
  const [submitting, setSubmitting] = useState(false)

  if (!open) return null

  const submit = async () => {
    if (submitting) return
    const value = code.trim().toUpperCase()
    if (!value) {
      toast.error("请输入邀请码")
      return
    }
    setSubmitting(true)
    try {
      const res = await fetch("/api/invite/bind", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: value }),
      })
      const data = (await res.json().catch(() => ({}))) as {
        error?: string
        code?: string
        inviterName?: string
      }
      if (!res.ok) {
        toast.error(bindErrorMessage(data.code, data.error ?? "绑定失败，请稍后重试"))
        return
      }
      toast.success(data.inviterName ? `已绑定邀请人：${data.inviterName}` : "邀请码绑定成功")
      setCode("")
      onBound?.()
    } catch {
      toast.error("网络异常，请稍后重试")
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-black/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title ?? "绑定邀请码"}
      onClick={() => {
        if (!submitting) onClose()
      }}
    >
      <div
        className="w-full max-w-[420px] rounded-2xl bg-background p-5 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-foreground">
              {title ?? "开通合伙人前，请先绑定邀请码"}
            </h3>
            <p className="mt-1.5 text-[12.5px] leading-relaxed text-muted-foreground">
              加入喵学未来合伙人需要一位邀请人。填写邀请码后，你与邀请人的推广关系即长期有效。
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="关闭"
            className="shrink-0 rounded-lg p-1 text-muted-foreground hover:bg-muted disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 flex gap-2">
          <input
            value={code}
            // 5 位数字码：只收数字（见 lib/subscription 的 INVITE_CODE_LENGTH）
            onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 5))}
            onKeyDown={(e) => {
              if (e.key === "Enter") void submit()
            }}
            placeholder="请输入 5 位数字邀请码"
            inputMode="numeric"
            autoComplete="off"
            className="min-w-0 flex-1 rounded-xl border border-border bg-background px-3 py-2.5 font-mono text-sm tracking-wider uppercase text-foreground outline-none focus:border-primary"
          />
          <button
            type="button"
            onClick={() => void submit()}
            disabled={submitting}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground disabled:opacity-60"
          >
            {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : "绑定"}
          </button>
        </div>

        <div className="mt-3 space-y-1.5 text-[11.5px] leading-relaxed text-muted-foreground">
          <p>
            <strong className="text-foreground/80">没有邀请码？</strong>
            请通过首页右上角「客服」或直接联系平台客服获取，客服会为你分配一位邀请人。
          </p>
          <p>每个账号只能绑定一次，绑定后不可更改。</p>
        </div>
      </div>
    </div>
  )
}
