"use client"

import { useEffect } from "react"
import { useRouter } from "next/navigation"
import { BRAND } from "@/lib/brand"
import { INVITE_REGISTER_DAYS } from "@/lib/invite-rules"

interface Props {
  inviteCode: string
  partnerName: string | null
  partnerAvatar: string | null
  /** 已登录用户点邀请链接时，码对他无效（归因只发生在注册时） */
  isLoggedIn: boolean
}

const COOKIE_KEY = "ref_code"
const STORAGE_KEY = "typenow_ref_code"
const COOKIE_DAYS = 30

export default function RefLandingClient({
  inviteCode,
  partnerName,
  partnerAvatar,
  isLoggedIn,
}: Props) {
  const router = useRouter()

  useEffect(() => {
    // Persist invite code in cookie + localStorage
    const expires = new Date(Date.now() + COOKIE_DAYS * 24 * 60 * 60 * 1000).toUTCString()
    document.cookie = `${COOKIE_KEY}=${inviteCode}; expires=${expires}; path=/; SameSite=Lax`
    localStorage.setItem(STORAGE_KEY, inviteCode)
  }, [inviteCode])

  function handleRegister() {
    const expires = new Date(Date.now() + COOKIE_DAYS * 24 * 60 * 60 * 1000).toUTCString()
    document.cookie = `${COOKIE_KEY}=${inviteCode}; expires=${expires}; path=/; SameSite=Lax`
    localStorage.setItem(STORAGE_KEY, inviteCode)
    router.push("/login")
  }

  const displayName = partnerName || "一位朋友"

  return (
    <div className="min-h-screen bg-background flex flex-col items-center justify-center px-6">
      <div className="w-full max-w-sm flex flex-col items-center gap-8">
        {/* App brand */}
        <div className="text-center">
          <div className="font-brand text-3xl text-foreground tracking-tight">{BRAND.lockup}</div>
          <div className="text-sm text-foreground/50 mt-1">AI 全程陪练，打字练就地道英语</div>
        </div>

        {/* Partner info */}
        <div className="flex flex-col items-center gap-3">
          {partnerAvatar ? (
            <img
              src={partnerAvatar}
              alt={displayName}
              className="w-16 h-16 rounded-full object-cover border-2 border-foreground/20"
            />
          ) : (
            <div className="w-16 h-16 rounded-full bg-foreground/10 flex items-center justify-center text-2xl text-foreground/60">
              {displayName.slice(0, 1)}
            </div>
          )}
          <p className="text-foreground/70 text-sm">
            <span className="text-foreground font-medium">{displayName}</span> 邀请你加入
          </p>
          {/* 被邀请人确实会得 N 天体验（注册流程里真发），但落地页从没说过 —— 白送的转化理由 */}
          <p className="text-[13px] text-emerald-400/90 bg-emerald-500/10 border border-emerald-500/20 rounded-full px-3 py-1">
            通过邀请注册，立得 {INVITE_REGISTER_DAYS} 天体验会员
          </p>
        </div>

        {/* Features */}
        <div className="w-full bg-foreground/[0.05] border border-foreground/10 rounded-2xl p-5 flex flex-col gap-3">
          {[
            "AI 智能拆句，渐进式打字练习",
            "音标 + 词性实时反馈，记词更高效",
            "间隔复习队列，科学巩固记忆",
            "真实场景句型，学了就能用",
          ].map((f) => (
            <div key={f} className="flex items-center gap-3 text-sm text-foreground/70">
              <span className="text-emerald-400">✓</span>
              {f}
            </div>
          ))}
        </div>

        {/* CTA */}
        <div className="w-full flex flex-col gap-2">
          <button
            onClick={() => router.push(isLoggedIn ? "/home" : "/login")}
            className="w-full py-4 rounded-2xl bg-accent text-white font-semibold text-base hover:bg-accent/90 transition-colors"
          >
            {isLoggedIn ? "进入我的学习" : "立即注册，免费体验"}
          </button>
          {isLoggedIn ? (
            <p className="text-foreground/40 text-xs text-center leading-relaxed">
              你已登录。邀请奖励只对新注册账号生效，这个邀请码会保留在你当前账号上但不产生收益。
            </p>
          ) : null}
        </div>

        <p className="text-foreground/30 text-xs text-center">
          使用邀请码 <span className="text-foreground/60 font-mono font-medium">{inviteCode}</span> 注册
        </p>
      </div>
    </div>
  )
}
