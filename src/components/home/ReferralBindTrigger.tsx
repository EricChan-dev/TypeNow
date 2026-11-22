"use client"

import { useCallback, useEffect, useState } from "react"
import { toast } from "sonner"
import { ChevronRight, Link2, Loader2, X } from "lucide-react"
import { cn } from "@/lib/utils"

/**
 * 首页的「绑定邀请码」小入口 + 弹窗（2026-11 用户要求）。
 *
 * 用户原话：「home 的邀请码，你给个入口就行，点击弹窗里填写，不用占那么大篇幅」。
 *
 * 原来首页挂的是 `ReferralBindCard`：标题 + 两段说明 + 输入框 + 提交按钮 +
 * 两行警示，横在打卡区里占掉半屏，把「今日打卡 / 分享」这两个主动作压下去了。
 * 现在收缩成一行入口，点开才是表单；已绑定时只留一行只读文字。
 *
 * ── 与 ReferralBindCard 的关系 ────────────────────────────────────────────────
 *
 * `ReferralBindCard` 仍保留给「个人设置」页用 —— 那里是设置项列表，
 * 展开的表单反而是对的（用户主动来管理，不需要再点一次）。
 * 两处的三条产品口径完全一致（见 ReferralBindCard 文件头）：
 *   1. 不填也能正常用（不是门禁）；
 *   2. 只能绑一次、绑了不能改（写入是 `referred_by IS NULL` 条件更新）；
 *   3. 绑定后长期有效（2026-11-12 取消 90 天窗口，与 lib/partner-rules 同口径）。
 * 这三条必须在提交前可见，所以弹窗里原样保留警示文案。
 *
 * 状态仍是自取（`GET /api/invite/bind`）：首页两版（HomeClient / HomeClientA）
 * 都是自取数组件，透传状态就得改两处服务端查询，不划算。
 */

interface BindStatus {
  bound: boolean
  inviterName: string | null
  ownCode: string | null
}

export function ReferralBindTrigger({ className }: { className?: string }) {
  const [status, setStatus] = useState<BindStatus | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const [open, setOpen] = useState(false)
  const [code, setCode] = useState("")
  const [submitting, setSubmitting] = useState(false)

  const load = useCallback(() => {
    let alive = true
    fetch("/api/invite/bind")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: BindStatus) => {
        if (alive) setStatus(d)
      })
      .catch(() => {
        // 拉不到就整块不渲染 —— 与其显示入口让用户点进去报错，
        // 不如安静地不出现（这不是关键路径）。
        if (alive) setLoadFailed(true)
      })
    return () => {
      alive = false
    }
  }, [])

  useEffect(() => load(), [load])

  const close = () => {
    if (submitting) return
    setOpen(false)
  }

  const submit = async () => {
    if (submitting) return
    const value = code.trim()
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
      const body = (await res.json().catch(() => null)) as
        | { ok?: boolean; error?: string; code?: string; inviterName?: string | null }
        | null
      if (res.ok && body?.ok) {
        setStatus((prev) => ({
          bound: true,
          inviterName: body.inviterName ?? null,
          ownCode: prev?.ownCode ?? null,
        }))
        setCode("")
        setOpen(false)
        toast.success("绑定成功，邀请关系已建立")
        return
      }
      // already_bound 是"别人刚绑完"或"本机状态过期"，重新拉一次让界面回到事实
      if (body?.code === "already_bound") {
        load()
      }
      toast.error(body?.error || "绑定失败，请稍后重试")
    } catch {
      toast.error("网络异常，请稍后重试")
    } finally {
      setSubmitting(false)
    }
  }

  if (loadFailed || !status) return null

  // 已绑定：只留一行只读文字。**不能**给任何"改绑"入口 ——
  // 协议第二条写明「先到先得、一经确立不可修改」，给了按钮就是给了抢客的口子。
  if (status.bound) {
    return (
      <div className={cn("flex w-full items-center gap-2 px-1 py-2 text-xs text-muted-foreground", className)}>
        <Link2 className="h-4 w-4 shrink-0" aria-hidden />
        <span className="min-w-0 truncate">
          已绑定邀请人
          {status.inviterName ? (
            <b className="text-primary"> · {status.inviterName}</b>
          ) : null}
          <span className="text-muted-foreground/70">（绑定后不可更改）</span>
        </span>
      </div>
    )
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cn(
          "flex w-full items-center gap-2 rounded-xl border border-dashed border-border px-3 py-2.5",
          "text-xs text-muted-foreground transition-colors hover:border-primary/50 hover:text-primary",
          className,
        )}
      >
        <Link2 className="h-4 w-4 shrink-0" aria-hidden />
        <span>有朋友分享过邀请码？</span>
        <b className="font-semibold">点此绑定</b>
        <ChevronRight className="ml-auto h-3.5 w-3.5 shrink-0" aria-hidden />
      </button>

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-sm"
          onClick={close}
        >
          <div
            className="relative w-full max-w-[360px] rounded-2xl p-5 shadow-2xl"
            style={{ background: "var(--card)", border: "1px solid var(--border)" }}
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="绑定邀请码"
          >
            <button
              type="button"
              onClick={close}
              aria-label="关闭"
              className="absolute right-3 top-3 rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>

            <h3 className="text-base font-semibold text-foreground">绑定邀请码</h3>
            <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
              有朋友分享过邀请码？填上就能把这次注册记在他名下。
              <span className="text-foreground/80">不填也不影响任何功能。</span>
            </p>

            <div className="mt-4 flex items-center gap-2">
              <input
                value={code}
                // 5 位数字码：移动端直接弹数字键盘，非数字输入即时滤掉（见 ReferralBindCard）
                onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 5))}
                onKeyDown={(e) => {
                  if (e.key === "Enter") submit()
                }}
                inputMode="numeric"
                autoComplete="off"
                placeholder="输入 5 位数字邀请码"
                aria-label="邀请码"
                autoFocus
                className="h-10 min-w-0 flex-1 rounded-lg border border-border bg-muted/40 px-3 font-mono text-sm tracking-wider text-foreground placeholder:font-sans placeholder:tracking-normal placeholder:text-muted-foreground/60 focus:border-primary/60 focus:outline-none"
              />
              <button
                type="button"
                onClick={submit}
                disabled={submitting || !code.trim()}
                className={cn(
                  "h-10 shrink-0 rounded-lg px-4 text-sm font-semibold transition-colors",
                  submitting || !code.trim()
                    ? "cursor-not-allowed bg-muted text-muted-foreground"
                    : "bg-primary text-primary-foreground hover:opacity-90",
                )}
              >
                {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : "绑定"}
              </button>
            </div>

            <p className="mt-3 text-[11px] leading-relaxed text-muted-foreground">
              ⚠️ 每个账号<strong className="text-foreground/80">只能绑定一次</strong>，绑定后不可更改；
              绑定后长期有效：此后好友任何时候首次付费都计为有效推广。
            </p>
          </div>
        </div>
      )}
    </>
  )
}
