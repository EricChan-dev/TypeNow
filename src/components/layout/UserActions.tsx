"use client"

import { useState, useEffect, useRef } from "react"
import Link from "next/link"
import Image from "next/image"
import { useRouter } from "next/navigation"
import { User, Settings, Crown, LogOut, ChevronRight, Handshake, MessageSquarePlus } from "lucide-react"
import { signOutAction } from "@/app/actions/auth"
import { cn } from "@/lib/utils"
import { CoinRulesModal } from "@/components/home/CoinRulesModal"
import type { MemberTier } from "@/lib/pricing"
import { GlobalSettingsModal } from "@/components/home/GlobalSettingsModal"
import { FeedbackModal } from "@/components/home/FeedbackModal"

interface TierConfig {
  label: string
  className: string
  style?: React.CSSProperties
  avatarRing: string
  avatarRingStyle?: React.CSSProperties
}

const TIER_CONFIG: Record<MemberTier, TierConfig> = {
  free: {
    label: "普通用户",
    className: "bg-muted text-muted-foreground border border-transparent",
    avatarRing: "",
  },
  trial: {
    label: "体验会员",
    className: "bg-amber-500/20 text-amber-500 border border-amber-400/60",
    avatarRing: "ring-2 ring-offset-2 ring-amber-400/80 ring-offset-background",
  },
  monthly: {
    label: "月度会员",
    className: "bg-blue-500/20 text-blue-500 border border-blue-400/60",
    avatarRing: "ring-2 ring-offset-2 ring-blue-500 ring-offset-background",
  },
  quarterly: {
    label: "季度会员",
    className: "bg-cyan-500/20 text-cyan-500 border border-cyan-400/60",
    avatarRing: "ring-2 ring-offset-2 ring-cyan-500 ring-offset-background",
  },
  yearly: {
    label: "年度会员",
    className: "bg-violet-500/20 text-violet-500 border border-violet-400/60",
    avatarRing: "ring-2 ring-offset-2 ring-violet-500 ring-offset-background",
  },
  partner: {
    // 语义＝「合伙人版」：终身学习权益 + 推广权益。
    // ⚠️ 2026-10-10 起推广资格重新随该商品附赠（2026-09-29 曾解绑），
    // 未经律师复核，见 docs/membership-alignment-risk-2026-10.md。
    label: "合伙人版",
    className: "border text-white",
    style: {
      background: "linear-gradient(135deg, #b45309 0%, #d97706 60%, #f59e0b 100%)",
      borderColor: "rgba(251,191,36,0.6)",
      boxShadow: "0 0 8px rgba(234,179,8,0.4)",
    },
    avatarRing: "ring-2 ring-offset-2 ring-offset-background",
    avatarRingStyle: {
      boxShadow: "0 0 0 2px #0001, 0 0 0 4px rgba(234,179,8,0.9)",
    },
  },
}

function TierBadge({ tier, size = "sm" }: { tier: MemberTier; size?: "sm" | "xs" }) {
  const { label, className, style } = TIER_CONFIG[tier]
  const iconSize = size === "sm" ? 14 : 12
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full font-semibold",
        size === "sm" ? "px-2 py-0.5 text-[11px]" : "px-1.5 py-0.5 text-[10px]",
        className
      )}
      style={style}
    >
      {tier !== "free" && (
        <Image src="/VIP.png" alt="VIP" width={iconSize} height={iconSize} className="shrink-0" />
      )}
      {label}
    </span>
  )
}

interface UserProfile {
  name: string | null
  avatar: string | null
  is_pro: boolean
  is_partner: boolean
  level: number
  member_tier: MemberTier
  /** 钻石（付费货币）：会员每日赠送，用于 AI 助手 / 语音评测的超额消耗 */
  diamonds: number
  /** 金币（免费货币）：学习获得，可兑换会员天数与道具 */
  coins: number
}

export interface ServerUser {
  name: string | null
  avatar: string | null
  email: string | null
  is_pro: boolean
  is_partner?: boolean
  level: number
  member_tier?: MemberTier
  pro_expires?: string | null
  /** 还能领体验会员吗（非会员且从未领过）；顶部试用横幅据此决定显示领取还是剩余天数 */
  trial_available?: boolean
  diamonds?: number
  coins?: number
  check_in_goal?: number
}

interface UserActionsProps {
  serverUser?: ServerUser | null
  variant?: "public" | "home"
}

export function UserActions({ serverUser, variant = "public" }: UserActionsProps) {
  const router = useRouter()

  const [user, setUser] = useState<UserProfile | null>(serverUser ? {
    name: serverUser.name,
    avatar: serverUser.avatar,
    is_pro: serverUser.is_pro,
    is_partner: !!serverUser.is_partner,
    level: serverUser.level,
    member_tier: serverUser.member_tier ?? "free",
    diamonds: serverUser.diamonds ?? 0,
    coins: serverUser.coins ?? 0,
  } : null)
  const [coinRulesOpen, setCoinRulesOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [feedbackOpen, setFeedbackOpen] = useState(false)
  const [loading, setLoading] = useState(!serverUser)
  const [dropdownOpen, setDropdownOpen] = useState(false)
  const dropdownRef = useRef<HTMLDivElement>(null)
  const hoverTimeout = useRef<ReturnType<typeof setTimeout> | null>(null)

  function handleMouseEnter() {
    if (hoverTimeout.current) clearTimeout(hoverTimeout.current)
    setDropdownOpen(true)
  }

  function handleMouseLeave() {
    hoverTimeout.current = setTimeout(() => setDropdownOpen(false), 150)
  }

  useEffect(() => {
    if (serverUser) { setLoading(false); return }

    fetch("/api/auth/me")
      .then((r) => r.json())
      .then(({ user: u }) => {
        if (u) setUser({ ...u, is_partner: !!u.is_partner, member_tier: u.member_tier ?? "free", coins: u.coins ?? 0 })
        setLoading(false)
      })
      .catch(() => setLoading(false))
  }, [serverUser])

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setDropdownOpen(false)
      }
    }
    document.addEventListener("mousedown", handleClickOutside)
    return () => document.removeEventListener("mousedown", handleClickOutside)
  }, [])

  async function handleLogout() {
    setDropdownOpen(false)
    try {
      await signOutAction()
    } catch {
      // ignore — proceed to redirect anyway
    }
    setUser(null)
    window.location.href = "/"
  }

  const isLoggedIn = !!user

  return (
    <div className="flex items-center gap-3">
      {/* Auth section */}
      {loading ? (
        <div className="h-9 w-9 rounded-full bg-muted animate-pulse" />
      ) : isLoggedIn ? (
        <>
          <div
            className="flex items-center gap-2 relative"
            ref={dropdownRef}
            onMouseEnter={handleMouseEnter}
            onMouseLeave={handleMouseLeave}
          >
          {variant === "home" && (
            <>
              <Link href="/home/membership" className="shrink-0">
                <TierBadge tier={user.member_tier} size="sm" />
              </Link>
              {/* 入口对所有用户展示，但**进入推广中心的门禁已改回 `is_partner`**
 （2026-10-10：为对齐现行版本合伙人版，推广资格重新绑回 ¥699 商品，
                  2026-09-29 的免费开放被撤销）。非合伙人点进去会看到合伙人版开通页。
                  ⚠️ 未经律师复核，见 docs/membership-alignment-risk-2026-10.md。 */}
              <Link
                href="/home/partner"
                className="hidden sm:inline-flex items-center gap-1.5 rounded-full bg-amber-500/10 border border-amber-500/30 px-3 py-1 text-[12px] font-semibold text-amber-500 hover:bg-amber-500/20 transition-colors whitespace-nowrap"
              >
                <Handshake className="h-3.5 w-3.5 shrink-0" />
                推广赚佣金
              </Link>
              {/* 金币是用户主动积累、可兑换会员天数的免费货币，放主位并可点击看规则 */}
              <button
                onClick={() => setCoinRulesOpen(true)}
                title="金币：学习获得，可兑换会员天数"
                className="hidden sm:flex items-center gap-1 px-2 py-1 rounded-lg hover:bg-accent/20 transition-colors text-sm font-semibold text-foreground/70 hover:text-foreground"
              >
                <span>🪙</span>
                <span>{user.coins}</span>
              </button>
              {/* 钻石只由会员每日赠送、用于 AI 助手，所以是非交互展示 */}
              <span
                title="钻石：会员每日赠送，用于 AI 助手与语音评测"
                className="hidden sm:flex items-center gap-1 px-2 py-1 text-sm font-semibold text-foreground/50"
              >
                <span>💎</span>
                <span>{user.diamonds}</span>
              </span>
            </>
          )}

            <div className="relative">
            <button
              className={cn("flex items-center justify-center h-9 w-9 rounded-full text-sm font-bold shrink-0 transition-opacity hover:opacity-80 overflow-hidden", user.avatar ? "" : "bg-accent text-white", TIER_CONFIG[user.member_tier].avatarRing)}
              style={TIER_CONFIG[user.member_tier].avatarRingStyle}
            >
              {user.avatar ? (
                <Image src={user.avatar} alt={user.name || "用户"} width={36} height={36} className="object-cover" />
              ) : (
                (user.name || "U")[0].toUpperCase()
              )}
            </button>

            {dropdownOpen && (
              <div className="absolute right-0 top-full mt-2 w-64 rounded-xl bg-card border border-border shadow-xl z-50 py-2">
                <div className="px-4 py-3 border-b border-border">
                  <div className="flex items-center gap-3">
                    <div className={cn("flex items-center justify-center h-10 w-10 rounded-full text-sm font-bold shrink-0 overflow-hidden", user.avatar ? "" : "bg-accent text-white", TIER_CONFIG[user.member_tier].avatarRing)} style={TIER_CONFIG[user.member_tier].avatarRingStyle}>
                      {user.avatar ? <Image src={user.avatar} alt="" width={40} height={40} className="object-cover" /> : (user.name || "U")[0].toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-foreground truncate">{user.name || "用户"}</p>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        <TierBadge tier={user.member_tier} size="xs" />
                      </p>
                    </div>
                  </div>
                </div>
                <div className="py-1">
                  <Link href="/home" onClick={() => setDropdownOpen(false)} className="flex items-center justify-between px-4 py-2.5 text-sm text-foreground hover:bg-muted transition-colors">
                    <span className="flex items-center gap-3"><User className="h-4 w-4 text-muted-foreground" />个人主页</span>
                    <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />
                  </Link>
                  <button
                    onClick={() => { setDropdownOpen(false); setSettingsOpen(true) }}
                    className="flex items-center justify-between px-4 py-2.5 text-sm text-foreground hover:bg-muted transition-colors w-full"
                  >
                    <span className="flex items-center gap-3"><Settings className="h-4 w-4 text-muted-foreground" />设置</span>
                    <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />
                  </button>
                  <button
                    onClick={() => { setDropdownOpen(false); setFeedbackOpen(true) }}
                    className="flex items-center justify-between px-4 py-2.5 text-sm text-foreground hover:bg-muted transition-colors w-full"
                  >
                    <span className="flex items-center gap-3"><MessageSquarePlus className="h-4 w-4 text-muted-foreground" />问题反馈</span>
                    <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />
                  </button>
                  {!user.is_pro && (
                    <Link href="/home/membership" onClick={() => setDropdownOpen(false)} className="flex items-center justify-between px-4 py-2.5 text-sm text-foreground hover:bg-muted transition-colors">
                      <span className="flex items-center gap-3"><Crown className="h-4 w-4 text-amber-500" />升级会员</span>
                      <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />
                    </Link>
                  )}
                  {/* 推广入口：⚠️ 2026-10-10 起重新只为合伙人版开放。
                      文案只描述"按真实付费金额拿佣金"，不承诺收益。 */}
                  <Link href="/home/partner" onClick={() => setDropdownOpen(false)} className="flex items-center justify-between px-4 py-2.5 text-sm text-foreground hover:bg-muted transition-colors">
                    <span className="flex items-center gap-3"><Handshake className="h-4 w-4 text-amber-500" />推广中心</span>
                    <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />
                  </Link>
                </div>
                <div className="border-t border-border pt-1">
                  <button onClick={handleLogout} className="flex items-center gap-3 w-full px-4 py-2.5 text-sm text-muted-foreground hover:bg-muted transition-colors">
                    <LogOut className="h-4 w-4" />退出登录
                  </button>
                </div>
              </div>
            )}
            </div>
          </div>
        </>
      ) : variant === "home" ? (
        <div className="flex items-center gap-2">
          <div className="flex items-center justify-center h-9 w-9 rounded-full bg-accent text-white text-sm font-bold">
            {serverUser?.name?.[0]?.toUpperCase() || "U"}
          </div>
        </div>
      ) : (
        <Link href="/login" className="inline-flex items-center justify-center rounded-lg bg-primary px-6 py-2.5 text-sm font-semibold text-primary-foreground hover:bg-primary/90 transition-colors">
          登录
        </Link>
      )}

      <CoinRulesModal open={coinRulesOpen} onClose={() => setCoinRulesOpen(false)} />
      <FeedbackModal open={feedbackOpen} onClose={() => setFeedbackOpen(false)} />
      <GlobalSettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        initialGoal={serverUser?.check_in_goal ?? 50}
        onSaved={() => router.refresh()}
      />
    </div>
  )
}
