"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { X, Crown, CalendarClock, ReceiptText } from "lucide-react"
import { memberTierLabel, findPlan, type MemberTier } from "@/lib/pricing"

/**
 * 会员信息弹窗（2026-10-21 用户决策）：左下角「VIP会员权益」与主页的会员按钮，
 * 对会员不再跳会员中心，而是就地弹窗 —— 当前身份、到期时间、升级/续费入口、
 * 开通记录一眼可见；非会员保持跳 /home/membership。
 *
 * 数据在打开时现取（两个只读接口，不做全局缓存 —— 会员状态可能刚因支付回调
 * 变化，每次打开都要新鲜数据）：
 *   · /api/auth/me —— member_tier / pro_expires（2026-10-21 起回传）；
 *   · /api/user/subscriptions —— 最近 20 条开通记录（subscriptions 表，仅付费开通）。
 */

interface MemberInfo {
  member_tier: MemberTier
  is_partner: boolean
  pro_expires: string | null
}

interface SubscriptionRow {
  id: string
  plan: string
  status: string
  startsAt: string
  expiresAt: string
}

/** subscriptions.status 枚举（schema.ts）的展示口径。 */
const STATUS_LABEL: Record<string, string> = {
  active: "生效中",
  cancelled: "已取消",
  expired: "已过期",
}

function fmtDate(iso: string | null): string {
  if (!iso) return "—"
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return "—"
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
}

export function MembershipInfoModal({
  open,
  onClose,
}: {
  open: boolean
  onClose: () => void
}) {
  const [info, setInfo] = useState<MemberInfo | null>(null)
  const [subs, setSubs] = useState<SubscriptionRow[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    let alive = true
    setInfo(null)
    setSubs(null)
    setError(null)
    Promise.all([
      fetch("/api/auth/me").then((r) => (r.ok ? r.json() : null)),
      fetch("/api/user/subscriptions").then((r) => (r.ok ? r.json() : null)),
    ])
      .then(([meRes, subRes]) => {
        if (!alive) return
        const u = meRes?.user
        if (!u) {
          setError("登录状态已失效，请刷新页面重试")
          return
        }
        setInfo({
          member_tier: u.member_tier,
          is_partner: !!u.is_partner,
          pro_expires: u.pro_expires ?? null,
        })
        setSubs(Array.isArray(subRes?.data) ? subRes.data : [])
      })
      .catch(() => {
        if (alive) setError("加载失败，请稍后再试")
      })
    return () => {
      alive = false
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose()
    }
    window.addEventListener("keydown", onKey)
    document.body.style.overflow = "hidden"
    return () => {
      window.removeEventListener("keydown", onKey)
      document.body.style.overflow = ""
    }
  }, [open, onClose])

  if (!open) return null

  const isPartner = info?.is_partner === true
  // 合伙人版是终身会员，没有「升级」的概念，按钮只作导航；
  // 体验会员引导转正，付费会员引导续费/升级。
  const ctaText = !info || isPartner
    ? "查看会员中心"
    : info.member_tier === "trial"
      ? "开通正式会员"
      : "续费 / 升级"

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="relative max-w-sm w-full rounded-2xl bg-card border border-border p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          onClick={onClose}
          aria-label="关闭"
          className="absolute top-4 right-4 p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="flex flex-col gap-4">
          <div className="flex items-center gap-3">
            <div
              className="flex items-center justify-center w-11 h-11 rounded-xl shrink-0"
              style={{ background: "linear-gradient(135deg, var(--brand-strong), var(--brand))" }}
            >
              <Crown className="h-5 w-5 text-white" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-foreground leading-tight">
                会员信息
              </h2>
              <p className="text-xs text-muted-foreground mt-0.5">
                当前身份与开通记录
              </p>
            </div>
          </div>

          {error ? (
            <p className="text-sm text-red-600">{error}</p>
          ) : !info ? (
            <p className="text-sm text-muted-foreground">加载中…</p>
          ) : (
            <>
              {/* 当前身份 + 到期时间。pro_expires 对体验会员同样有意义
                 （体验天数也记在 users.pro_expires 上）。 */}
              <div className="rounded-xl border border-border px-4 py-3 flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs text-muted-foreground">当前身份</p>
                  <p className="text-base font-bold text-foreground mt-0.5 flex items-center gap-1.5">
                    <Crown className="h-4 w-4 text-amber-500" />
                    {memberTierLabel(info.member_tier)}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-xs text-muted-foreground">
                    {isPartner ? "有效期" : "到期时间"}
                  </p>
                  <p className="text-sm font-semibold text-foreground mt-0.5 flex items-center gap-1 justify-end">
                    <CalendarClock className="h-3.5 w-3.5 text-muted-foreground" />
                    {isPartner ? "终身有效" : fmtDate(info.pro_expires)}
                  </p>
                </div>
              </div>

              <Link
                href="/home/membership"
                className="block w-full py-2.5 rounded-xl text-sm font-semibold text-center text-white transition-opacity hover:opacity-90 active:scale-[0.98]"
                style={{ background: "linear-gradient(135deg, var(--brand-strong), var(--brand))" }}
              >
                {ctaText}
              </Link>

              {/* 开通记录：subscriptions 表只记付费开通；体验/赠送天数直接加在
                  users.pro_expires 上，不产生记录 —— 空态文案必须交代这一点，
                  否则被邀请注册的用户会以为数据丢了。 */}
              <div>
                <p className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5 mb-2">
                  <ReceiptText className="h-3.5 w-3.5" />
                  开通记录
                </p>
                {subs === null ? (
                  <p className="text-sm text-muted-foreground">加载中…</p>
                ) : subs.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    暂无记录 —— 体验天数与赠送天数不在这里展示。
                  </p>
                ) : (
                  <ul className="flex flex-col gap-1.5 m-0 p-0 list-none max-h-44 overflow-y-auto">
                    {subs.map((s) => (
                      <li
                        key={s.id}
                        className="flex items-center justify-between gap-2 rounded-lg bg-muted/60 px-3 py-2 text-sm"
                      >
                        <span className="font-medium text-foreground">
                          {findPlan(s.plan)?.label ?? s.plan}
                        </span>
                        <span className="text-xs text-muted-foreground">
                          {STATUS_LABEL[s.status] ?? s.status} · 至 {fmtDate(s.expiresAt)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
