"use client"

import { useEffect, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { Gift, X } from "lucide-react"
import { BRAND } from "@/lib/brand"
import { INVITE_REGISTER_DAYS } from "@/lib/invite-rules"

/**
 * 首页的「有人邀请你」弹窗（2026-11 改版）。
 *
 * 背景：邀请链接以前会进一个独立落地页（/ref/<code> 的页面版），好友看完还要再
 * 点一次才去登录，微信授权回来又落回登录页 —— 链路长且容易断。
 * 现在 /ref/<code> 只负责写 ref_code cookie 再 302 到 `/`，由这个弹窗在**正常首页**
 * 上说明「谁邀请你、送几天、去哪注册」，首页本身完全照常展示。
 *
 * 三个判定，缺一个都会打扰错人：
 *   ① 没有 ref_code cookie → 不渲染（普通访客什么都看不到）；
 *   ② 本会话已经关掉过 → 不再弹（sessionStorage 记一条，刷新不重复烦）；
 *   ③ 已经是登录用户 → 不渲染（邀请只对新注册生效，弹给老用户等于骗他点）。
 *
 * 邀请码本身不可信（URL 可伪造），所以邀请人昵称走 /api/invite/who 由服务端查；
 * 查不到就退化成「一位朋友」，不显示半截信息。
 */
const COOKIE_KEY = "ref_code"
const DISMISS_KEY = "typenow:invite-modal-dismissed"

function readCookie(name: string): string | null {
  if (typeof document === "undefined") return null
  const hit = document.cookie
    .split(";")
    .map((s) => s.trim())
    .find((s) => s.startsWith(`${name}=`))
  if (!hit) return null
  const value = decodeURIComponent(hit.slice(name.length + 1))
  return value || null
}

export function InviteWelcomeModal() {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [name, setName] = useState<string | null>(null)
  const [avatar, setAvatar] = useState<string | null>(null)
  // 邀请码只给「关闭时记住」用，不需要参与渲染 —— 放 ref，
  // 免得在 effect 体里同步 setState（react-hooks/set-state-in-effect）。
  const codeRef = useRef<string | null>(null)

  useEffect(() => {
    const inviteCode = readCookie(COOKIE_KEY)
    if (!inviteCode) return
    // ② 本会话已经关过一次
    try {
      if (window.sessionStorage.getItem(DISMISS_KEY) === inviteCode) return
    } catch {
      /* 隐私模式下读不到，按「没关过」处理 */
    }
    codeRef.current = inviteCode

    let alive = true
    // ③ 已登录用户不打扰：和邀请人信息并行取，谁先回都不影响
    Promise.all([
      fetch("/api/auth/me", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
      fetch(`/api/invite/who?code=${encodeURIComponent(inviteCode)}`, { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
    ]).then(([me, who]: [{ user?: unknown } | null, { name?: string | null; avatar?: string | null } | null]) => {
      if (!alive) return
      if (me?.user) return
      setName(who?.name ?? null)
      setAvatar(who?.avatar ?? null)
      setOpen(true)
    })
    return () => {
      alive = false
    }
  }, [])

  if (!open) return null

  const displayName = name?.trim() || "一位朋友"

  function dismiss() {
    setOpen(false)
    try {
      if (codeRef.current) window.sessionStorage.setItem(DISMISS_KEY, codeRef.current)
    } catch {
      /* 忽略 */
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 backdrop-blur-sm sm:items-center sm:p-4"
      onClick={dismiss}
    >
      <div
        className="w-full overflow-hidden rounded-t-3xl bg-card p-5 shadow-2xl sm:max-w-[360px] sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex justify-end">
          <button
            type="button"
            onClick={dismiss}
            aria-label="关闭"
            className="rounded-lg p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="-mt-2 flex flex-col items-center text-center">
          {avatar ? (
            // 头像是用户自己的上传/默认头像，尺寸固定 64，用 img 足够
            // eslint-disable-next-line @next/next/no-img-element
            <img src={avatar} alt="" className="h-16 w-16 rounded-full object-cover ring-2 ring-border" />
          ) : (
            <div className="flex h-16 w-16 items-center justify-center rounded-full bg-gradient-to-br from-brand to-cyan-400 text-xl font-bold text-white">
              {displayName.slice(0, 1)}
            </div>
          )}

          <p className="mt-3 text-[15px] font-semibold text-card-foreground">
            {displayName} 邀请你加入 {BRAND.nameZh}
          </p>
          <p className="mt-1 text-[12.5px] leading-relaxed text-muted-foreground">
            注册即得 <b className="text-amber-600">{INVITE_REGISTER_DAYS} 天体验会员</b>
            ，全站课程完整可用
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            dismiss()
            router.push("/login")
          }}
          className="mt-4 flex w-full items-center justify-center gap-1.5 rounded-xl py-3 text-sm font-semibold text-white transition-opacity hover:opacity-90"
          style={{ background: "linear-gradient(135deg, var(--brand-strong), var(--brand))" }}
        >
          <Gift className="h-4 w-4" />
          立即注册领取
        </button>
        <button
          type="button"
          onClick={dismiss}
          className="mt-2 w-full py-2 text-[12.5px] text-muted-foreground transition-colors hover:text-foreground"
        >
          先随便看看
        </button>
      </div>
    </div>
  )
}
