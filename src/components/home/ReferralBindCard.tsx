"use client"

import { useCallback, useEffect, useState } from "react"
import { toast } from "sonner"
import { Link2, Loader2 } from "lucide-react"
import { cn } from "@/lib/utils"

/**
 * 「绑定邀请码」（补绑入口）。
 *
 * 挂在两处：个人设置、首页个人中心块。用户是"没有上级"的那批人 ——
 * 他们注册时没带邀请链接（链接过期、漏带参数、或者事后才听说有邀请这回事）。
 *
 * ── 三条产品口径（文案里必须写清，否则用户会以为是陷阱）───────────────────
 *
 *  1. **不填也能正常用**：这不是付费墙也不是功能门禁，只是归因入口。
 *  2. **只能绑一次、绑了不能改**：写入是条件更新（`referred_by IS NULL`），
 *     成功之后界面直接变只读。必须在点之前说清楚，不能事后才告知。
 *  3. **绑定后长期有效**：绑定后好友任何时候首付都算有效推广（2026-11-12 取消 90 天窗口）。
 *     界面不写这句，用户会以为"绑了就一直算"，而推广员那边会以为"绑了就有钱"。
 *
 * ── 为什么自己拉状态而不是接 props ──────────────────────────────────────────
 *
 * 两个挂载点的父组件一个是 Server Component（设置页，数据来自 getUser()）、
 * 一个是带自己轮询的 Client Component（首页）。走 props 就要在两处各加一次
 * 字段透传 + 各改一次服务端查询，而这份状态只被本组件使用。
 * 自取一次 `GET /api/invite/bind` 更内聚（接口已按用户 id 限流 60 次/分钟）。
 */

interface BindStatus {
  bound: boolean
  inviterName: string | null
  ownCode: string | null
}

export function ReferralBindCard({ className }: { className?: string }) {
  const [status, setStatus] = useState<BindStatus | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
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
        // 拉不到就整块不渲染 —— 与其显示"绑定邀请码"让用户以为能点、
        // 点下去报错，不如安静地不出现（这不是关键路径）。
        if (alive) setLoadFailed(true)
      })
    return () => {
      alive = false
    }
  }, [])

  useEffect(() => load(), [load])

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

  // 已绑定：只读展示。这里**不能**给任何"改绑"入口 —— 协议第二条写明
  // 「先到先得、一经确立不可修改」，给了按钮就是给了抢客的口子。
  if (status.bound) {
    return (
      <div className={cn("flex items-center gap-3", className)}>
        <Link2 className="h-4 w-4 text-muted-foreground shrink-0" />
        <div className="min-w-0">
          <p className="text-sm font-medium text-foreground">
            已绑定邀请人
            {status.inviterName ? (
              <span className="text-primary"> · {status.inviterName}</span>
            ) : null}
          </p>
          <p className="text-[11px] text-muted-foreground mt-0.5">
            邀请关系绑定后不可更改，长期有效：绑定后好友任何时候首次付费都计为有效推广。
          </p>
        </div>
      </div>
    )
  }

  return (
    <div className={cn("space-y-2", className)}>
      <div className="flex items-center gap-3">
        <Link2 className="h-4 w-4 text-muted-foreground shrink-0" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-foreground">绑定邀请码</p>
          <p className="text-[11px] text-muted-foreground mt-0.5">
            有朋友分享过邀请码？填上就能把这次注册记在他名下。
            <span className="text-foreground/80">不填也不影响任何功能。</span>
          </p>
        </div>
      </div>

      <div className="flex items-center gap-2">
        <input
          value={code}
          // 邀请码 2026-11 起是 5 位数字：手机上弹数字键盘，非数字直接滤掉，
          // 省得用户粘进「我的邀请码是 12345」这种整句后收到「码不存在」。
          //
          // 这里故意**不加 `maxLength`**：浏览器是先按 maxLength 截断、再触发
          // onChange，粘贴「我的邀请码是 12345」会先剩「我的邀请」→ 滤完是空。
          // 长度由 slice(0, 5) 兜底（2026-11 实测：加 maxLength=5 时粘整句只留 2 位）。
          onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 5))}
          onKeyDown={(e) => {
            if (e.key === "Enter") submit()
          }}
          inputMode="numeric"
          autoComplete="off"
          placeholder="输入 5 位数字邀请码"
          aria-label="邀请码"
          className="flex-1 min-w-0 h-9 px-3 rounded-lg border border-border bg-muted/40 text-sm font-mono tracking-wider text-foreground placeholder:text-muted-foreground/60 placeholder:font-sans placeholder:tracking-normal focus:outline-none focus:border-primary/60"
        />
        <button
          type="button"
          onClick={submit}
          disabled={submitting || !code.trim()}
          className={cn(
            "h-9 px-4 rounded-lg text-sm font-semibold transition-colors shrink-0",
            submitting || !code.trim()
              ? "bg-muted text-muted-foreground cursor-not-allowed"
              : "bg-primary text-primary-foreground hover:opacity-90",
          )}
        >
          {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : "绑定"}
        </button>
      </div>

      <p className="text-[11px] text-muted-foreground leading-relaxed">
        ⚠️ 每个账号<strong className="text-foreground/80">只能绑定一次</strong>，绑定后不可更改；
        绑定后长期有效：此后好友任何时候首次付费都计为有效推广。
      </p>
    </div>
  )
}
