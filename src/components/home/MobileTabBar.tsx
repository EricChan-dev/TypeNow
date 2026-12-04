"use client"

import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import Image from "next/image"
import { usePathname, useRouter } from "next/navigation"
import {
  Home, BookOpen, BookMarked, BookText, CircleUserRound,
  Settings, Crown, LogOut, MessageSquarePlus, X, Building2, ExternalLink,
} from "lucide-react"
import { cn } from "@/lib/utils"
import { NAV_GROUPS } from "@/components/home/nav-groups"
import { canUseStudio } from "@/lib/studio-tier"
import { CORPORATE_PORTAL_URL } from "@/lib/site"
import type { MemberTier } from "@/lib/pricing"
import { TierBadge, TierAvatarCrown, tierBadgeInfo } from "@/components/home/TierBadge"
import { signOutAction } from "@/app/actions/auth"
import { CoinRulesModal } from "@/components/home/CoinRulesModal"
import { useViewportBottomGap } from "@/lib/use-viewport-bottom-gap"
import { FeedbackModal } from "@/components/home/FeedbackModal"
import { MembershipInfoModal } from "@/components/home/MembershipInfoModal"
import { NoticeBell } from "@/components/home/NoticeBell"
import { ThemeSwitch } from "@/components/home/ThemeSwitch"
import type { ServerUser } from "@/components/layout/UserActions"

/**
 * 手机端底部 5-tab 导航（≤768px 显示，桌面/练习页无痕）。
 *
 * 用户需求（2026-10-21）：手机端 home 适配 —— 提取重要功能做 5 个手机 tab，
 * 主要功能放里面。五个 tab 的取舍：
 *   · 首页（今日任务/打卡/统计）、课程（我的课程/广场/教材）、复习（错题本，
 *     带到期徽标）、单词本 —— 学习动线上最高频的四类入口；
 *   · 我的 —— 低频入口收进抽屉：完整导航（NAV_GROUPS 里没进 tab 的全部条目）、
 *     个人设置、VIP 会员权益（会员就地弹窗，非会员跳会员页，与 ⑥ 同口径）、
 *     金币与钻石、问题反馈、通知铃铛、退出登录。
 *
 * 与左侧栏的关系：移动端原来那条 64px 图标栏 + 抽屉整体让位（home-shell.css
 * 里 display:none），tab + 我的抽屉成为移动端唯一导航，375px 宽的屏不再被
 * 吃掉 64px。桌面端这个组件由 CSS 隐藏，零影响。
 *
 * 弹窗渲染位置沿用 RefSidebar 的教训：MembershipInfoModal/CoinRulesModal/
 * FeedbackModal 必须渲染在 fixed+z-index 容器**外面**（这里与 .mobile-tabbar、
 * .mobile-sheet 同级），否则被压进父层层叠上下文，盖不住 AiChatWidget。
 */
const TABS = [
  { key: "/home", label: "首页", icon: Home },
  { key: "/home/courses", label: "课程", icon: BookOpen },
  { key: "/home/review", label: "复习", icon: BookMarked },
  { key: "/home/wordbook", label: "单词本", icon: BookText },
] as const

/** 我的抽屉里不再重复出现的 key：前四个是 tab 本身，会员中心由 VIP 入口承担 */
const SHEET_EXCLUDED = new Set(["/home", "/home/courses", "/home/review", "/home/wordbook", "/home/membership"])

export function MobileTabBar({ serverUser }: { serverUser: ServerUser | null }) {
  // iOS 26 浮动底栏不占布局视口：把可视区下沿的差写进 --app-bottom-gap，
  // 由 .mobile-tabbar / .mobile-sheet 的 CSS 自己上移。
  useViewportBottomGap()

  const pathname = usePathname()
  const router = useRouter()

  const [dueCount, setDueCount] = useState(0)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [coinRulesOpen, setCoinRulesOpen] = useState(false)
  const [feedbackOpen, setFeedbackOpen] = useState(false)
  const [memberInfoOpen, setMemberInfoOpen] = useState(false)
  const [avatarFailed, setAvatarFailed] = useState(false)
  const sheetRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    fetch("/api/review/list?status=due&pageSize=1")
      .then((r) => r.json())
      .then((d) => setDueCount(d.dueCount ?? 0))
      .catch(() => {})
  }, [])

  // 抽屉开着时点外部（backdrop 自己关，这里是兜底）与路由变化都收起抽屉。
  // 「props/state 变了要调 state」走 render 期调整（react.dev 推荐写法），
  // 不在 effect 里同步 setState —— 那会触发级联渲染，被 react-hooks 规则拦下。
  const [prevPathname, setPrevPathname] = useState(pathname)
  if (prevPathname !== pathname) {
    setPrevPathname(pathname)
    setSheetOpen(false)
  }

  // 点外部收起（backdrop 已覆盖整屏，这里主要防 sheet 内部 stopPropagation 的漏网）
  useEffect(() => {
    if (!sheetOpen) return
    function handleClickOutside(e: MouseEvent) {
      if (sheetRef.current && !sheetRef.current.contains(e.target as Node)) {
        setSheetOpen(false)
      }
    }
    document.addEventListener("mousedown", handleClickOutside)
    return () => document.removeEventListener("mousedown", handleClickOutside)
  }, [sheetOpen])

  const tier: MemberTier = serverUser?.member_tier ?? "free"
  const displayName = serverUser?.name || "同学"
  const avatar = serverUser?.avatar || null
  // 抽屉头像区与桌面侧栏同口径（2026-10-23）：版本徽章 + 金币钻石独立行
  const badge = tierBadgeInfo(tier)
  const coins = serverUser?.coins ?? 0
  const diamonds = serverUser?.diamonds ?? 0
  const coinParts = [
    ...(coins > 0 ? [`🪙${coins}`] : []),
    ...(diamonds > 0 ? [`💎${diamonds}`] : []),
  ]

  function go(key: string) {
    setSheetOpen(false)
    router.push(key)
  }

  async function handleLogout() {
    setSheetOpen(false)
    try {
      await signOutAction()
    } catch {
      // 忽略：无论如何都跳走
    }
    window.location.href = "/"
  }

  // 前缀匹配带边界（key + "/"）：避免 /home/partner-recruit 高亮「推广中心」；
  // 子页（如 /home/partner/withdraw）仍正确归入「推广中心」
  function isActive(key: string) {
    return pathname === key || (key !== "/home" && pathname.startsWith(`${key}/`))
  }

  return (
    <>
      <nav className="mobile-tabbar" aria-label="手机端主导航">
        {TABS.map((tab) => (
          <button
            key={tab.key}
            type="button"
            className={cn("mobile-tabbar-item", isActive(tab.key) && "is-active")}
            onClick={() => router.push(tab.key)}
          >
            <tab.icon aria-hidden />
            <span>{tab.label}</span>
            {tab.key === "/home/review" && dueCount > 0 && (
              <span className="mobile-tabbar-badge">{dueCount > 99 ? "99+" : dueCount}</span>
            )}
          </button>
        ))}
        <button
          type="button"
          className={cn(
            "mobile-tabbar-item",
            (sheetOpen || pathname === "/home/settings") && "is-active",
          )}
          aria-expanded={sheetOpen}
          onClick={() => {
            // 未登录不会出现在 /home（layout 有登录墙），这里兜底送登录页
            if (!serverUser) {
              router.push("/login")
              return
            }
            setSheetOpen((v) => !v)
          }}
        >
          <CircleUserRound aria-hidden />
          <span>我的</span>
        </button>
      </nav>

      {sheetOpen && <div className="mobile-sheet-backdrop" onClick={() => setSheetOpen(false)} />}

      {sheetOpen && (
        <div className="mobile-sheet" ref={sheetRef} role="dialog" aria-label="我的">
          <div className="mobile-sheet-head">
            {/* 与桌面侧栏同口径（2026-10-23）：版本装饰环 + 皇冠角标 */}
            <span
              className={cn(
                "mobile-avatar-wrap",
                badge.variant !== "free" && `tier-ring--${badge.variant}`
              )}
            >
              {avatar && !avatarFailed ? (
                <Image
                  src={avatar}
                  alt=""
                  width={40}
                  height={40}
                  className="mobile-sheet-avatar"
                  onError={() => setAvatarFailed(true)}
                />
              ) : (
                <span className="mobile-sheet-avatar mobile-sheet-avatar-fallback">
                  {displayName[0].toUpperCase()}
                </span>
              )}
              <TierAvatarCrown variant={badge.variant} />
            </span>
            <div className="mobile-sheet-who">
              <b>{displayName}</b>
              <TierBadge tier={tier} />
              {coinParts.length > 0 && (
                <i className="mobile-sheet-coins">{coinParts.join(" · ")}</i>
              )}
            </div>
            {serverUser && <NoticeBell placement="down" />}
            <button
              type="button"
              className="mobile-sheet-close"
              aria-label="收起"
              onClick={() => setSheetOpen(false)}
            >
              <X aria-hidden />
            </button>
          </div>

          <div className="mobile-sheet-body">
            {/* 高频操作四宫格 */}
            <div className="mobile-sheet-grid">
              <button type="button" onClick={() => go("/home/settings")}>
                <Settings aria-hidden />
                <span>个人设置</span>
              </button>
              {/* ⑥ 同口径：会员就地弹窗（到期/记录/升级），非会员跳会员页 */}
              <button
                type="button"
                onClick={() => {
                  setSheetOpen(false)
                  if (tier !== "free") setMemberInfoOpen(true)
                  else router.push("/home/membership")
                }}
              >
                <Crown aria-hidden />
                <span>VIP会员权益</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setSheetOpen(false)
                  setCoinRulesOpen(true)
                }}
              >
                <span className="mobile-sheet-grid-emoji" aria-hidden>🪙</span>
                <span>金币与钻石</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setSheetOpen(false)
                  setFeedbackOpen(true)
                }}
              >
                <MessageSquarePlus aria-hidden />
                <span>问题反馈</span>
              </button>
            </div>

            {/* 其余导航：NAV_GROUPS 里没进 tab 的全部条目（与桌面侧栏一致的会员权限过滤） */}
            <ul className="mobile-sheet-list">
              {NAV_GROUPS.flat()
                .filter((item) => !SHEET_EXCLUDED.has(item.key) && (!item.membersOnly || canUseStudio(tier)))
                .map((item) => (
                  <li key={item.key}>
                    <button
                      type="button"
                      className={cn("mobile-sheet-row", isActive(item.key) && "is-active")}
                      onClick={() => go(item.key)}
                    >
                      <item.icon aria-hidden />
                      <span>{item.label}</span>
                    </button>
                  </li>
                ))}
              <li>
                <a
                  href={CORPORATE_PORTAL_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mobile-sheet-row no-underline"
                  onClick={() => setSheetOpen(false)}
                >
                  <Building2 aria-hidden />
                  <span>企业官网</span>
                  <ExternalLink className="ml-auto !h-3.5 !w-3.5 opacity-45" aria-hidden />
                </a>
              </li>
            </ul>

            <ThemeSwitch collapsed={false} className="mt-2" />

            <button type="button" className="mobile-sheet-logout" onClick={handleLogout}>
              <LogOut aria-hidden />
              <span>退出登录</span>
            </button>
          </div>
        </div>
      )}

      {/* 弹窗渲染在 fixed 容器外（见顶部注释），与 RefSidebar 同一套做法 */}
      <CoinRulesModal open={coinRulesOpen} onClose={() => setCoinRulesOpen(false)} />
      <FeedbackModal open={feedbackOpen} onClose={() => setFeedbackOpen(false)} />
      <MembershipInfoModal open={memberInfoOpen} onClose={() => setMemberInfoOpen(false)} />
    </>
  )
}
