"use client"

import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import Image from "next/image"
import { usePathname, useRouter } from "next/navigation"
// 导航项的图标现在都在 nav-groups.ts 里，这个文件只保留自己用到的几个
import {
  Crown, Settings, LogOut, MessageSquarePlus,
  PanelLeftClose, PanelLeft, Menu, BookOpen, Sparkles,
  Building2, ExternalLink,
} from "lucide-react"
import { cn } from "@/lib/utils"
import { NAV_GROUPS } from "@/components/home/nav-groups"
import { canUseStudio } from "@/lib/studio-tier"
import { BRAND } from "@/lib/brand"
import { CORPORATE_PORTAL_URL } from "@/lib/site"
import { hasUnreadRelease, markReleaseRead } from "@/lib/releases"
import type { MemberTier } from "@/lib/pricing"
import { TierBadge, TierAvatarCrown, tierBadgeInfo } from "@/components/home/TierBadge"
import { signOutAction } from "@/app/actions/auth"
import { SidebarSaveToDesktopButton } from "@/components/home/InstallAppBanner"
import { FeedbackModal } from "@/components/home/FeedbackModal"
import { CoinRulesModal } from "@/components/home/CoinRulesModal"
import { MembershipInfoModal } from "@/components/home/MembershipInfoModal"
import { NoticeBell } from "@/components/home/NoticeBell"
import { ThemeSwitch } from "@/components/home/ThemeSwitch"
import type { ServerUser } from "@/components/layout/UserActions"

interface RefSidebarProps {
  serverUser: ServerUser | null
  collapsed: boolean
  onToggleCollapsed: () => void
  drawerOpen: boolean
  onToggleDrawer: () => void
  onCloseDrawer: () => void
}

export function RefSidebar({
  serverUser,
  collapsed,
  onToggleCollapsed,
  drawerOpen,
  onToggleDrawer,
  onCloseDrawer,
}: RefSidebarProps) {
  const pathname = usePathname()
  const router = useRouter()

  const [dueCount, setDueCount] = useState(0)
  const [userboxOpen, setUserboxOpen] = useState(false)
  const [feedbackOpen, setFeedbackOpen] = useState(false)
  const [coinRulesOpen, setCoinRulesOpen] = useState(false)
  const [memberInfoOpen, setMemberInfoOpen] = useState(false)
  const [avatarFailed, setAvatarFailed] = useState(false)
  const [unreadRelease, setUnreadRelease] = useState(false)

  const userboxRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    setUnreadRelease(hasUnreadRelease())
  }, [])

  useEffect(() => {
    fetch("/api/review/list?status=due&pageSize=1")
      .then((r) => r.json())
      .then((d) => setDueCount(d.dueCount ?? 0))
      .catch(() => {})
  }, [])

  // 弹出面板由点击开合（不是 hover），点外部或按 Esc 收起
  useEffect(() => {
    if (!userboxOpen) return
    function handleClickOutside(e: MouseEvent) {
      if (userboxRef.current && !userboxRef.current.contains(e.target as Node)) {
        setUserboxOpen(false)
      }
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setUserboxOpen(false)
    }
    document.addEventListener("mousedown", handleClickOutside)
    document.addEventListener("keydown", handleKeyDown)
    return () => {
      document.removeEventListener("mousedown", handleClickOutside)
      document.removeEventListener("keydown", handleKeyDown)
    }
  }, [userboxOpen])

  async function handleLogout() {
    setUserboxOpen(false)
    try {
      await signOutAction()
    } catch {
      // 忽略：无论如何都跳走
    }
    window.location.href = "/"
  }

  function navigate(key: string) {
    onCloseDrawer()
    router.push(key)
  }

  const tier: MemberTier = serverUser?.member_tier ?? "free"
  const displayName = serverUser?.name || "同学"
  const avatar = serverUser?.avatar || null
  // 头像区版本装饰（2026-10-23）：合伙人版金环+皇冠、会员卡紫环+皇冠、体验会员青环
  const badge = tierBadgeInfo(tier)
  // 金币/钻石独立成行（原来跟版本标签挤在同一行）
  const coins = serverUser?.coins ?? 0
  const diamonds = serverUser?.diamonds ?? 0
  const coinParts = [
    ...(coins > 0 ? [`🪙${coins}`] : []),
    ...(diamonds > 0 ? [`💎${diamonds}`] : []),
  ]

  // 三个弹窗必须渲染在 <aside> **外面**：
  // .ref-sidebar 是 position:fixed + z-index:30，自己构成层叠上下文，
  // 挂在它内部的弹窗（z-50）只能在它内部比较，整棵子树被压在 30 这一层 ——
  // 结果就是 z-40 的 AiChatWidget 会盖在弹窗遮罩上，而侧边栏本身又盖不住。
  // 放到同级（都在 .home-ref-shell 下）后，50 > 40 > 30 恢复正常。
  return (
    <>
      <aside
        className={cn("ref-sidebar", collapsed && "is-collapsed", drawerOpen && "is-drawer-open")}
        aria-label="主导航"
      >
 {/* Logo —— 折叠态不换 small 图形：让 /brand/icon.png 随侧边栏宽度缩放即可，
          不必准备两张图。字标已去掉（见下方注释），折叠/展开只影响导航标签。 */}
      {/* m00545-1：滚动区把 logo + 抽屉开关 + 导航包在一起 ——
          此前只有 .ref-nav 自己 overflow-y:auto，logo 是 flex:0 0 auto
          钉在顶部、永远不跟着滚，用户要求 logo 随侧边栏一起滑动。
          新增 .ref-scroll 作为唯一纵向滚动容器；底部用户区与通知铃铛
          仍留在容器外，保持钉底（与改动前行为一致）。 */}
      <div className="ref-scroll">
      <div className="ref-logo">
        {/* 2026-11 用户要求：侧栏顶部 logo 区**只留猫标，不要「喵学未来」字标** ——
            侧栏本来就窄（200px，内容宽 168px），减掉 64px 字标之后图标成为唯一
            视觉锚点，也更像"工具"而不是"带品牌名的网页"。
            字标移除后品牌名只剩图片 alt 一个出口：链接的可访问名靠它，
            读屏用户仍然听到「喵学未来」，别改成 alt=""。 */}
        <Link href="/home" style={{ display: "inline-flex", alignItems: "center" }}>
          {/* 侧边栏 logo 在首屏内，且是 Next 判定出的 LCP 元素。默认 lazy
              会让它晚一步才请求，既拖慢 LCP 也会触发
              「Image ... detected as the Largest Contentful Paint (LCP)」警告，
              故显式 eager。m00858：源图换成紧裁版（同
              brand/web-logo/png/icon-tight.png，512×343）——旧方形图上下 39%
              是空白，72px 盒里猫只有 ~44px 高；当时 60px 盒高即 60px 猫高，
              宽 90 = 60×1.494 跟随源图宽高比（属性比≈实际比，防拉伸）。
              m01319：用户要求整个 logo 缩小 1/3 → 盒高 40、宽 60 = 40×1.5，
              比例不变。 */}
          <Image src="/brand/icon.png" alt={BRAND.nameZh} width={60} height={40} loading="eager" />
        </Link>
      </div>

 {/* 移动端抽屉开关（.display-switch 在平板态切抽屉） */}
      <button
        type="button"
        className="ref-mobile-toggle"
        onClick={drawerOpen ? onCloseDrawer : onToggleDrawer}
        aria-label={drawerOpen ? "收起菜单" : "展开菜单"}
      >
        {drawerOpen ? <PanelLeftClose /> : <Menu />}
      </button>

      <nav className="ref-nav">
        {/* 会员专属入口（目前只有「课程孵化间」）按档位过滤：
            口径在 lib/studio-tier.canUseStudio，与页面/接口共用同一份，
            避免出现「侧栏看得见、点进去 403」。 */}
        {NAV_GROUPS.map((group) =>
          group.filter((item) => !item.membersOnly || canUseStudio(tier)),
        ).map((group, gi) => (
          <ul key={gi}>
            {group.map((item) => {
              // 前缀匹配必须带边界（key + "/"）：否则 /home/partner-recruit
              // 会让「推广中心」(/home/partner) 也一起高亮。
              // /home 特判保持：首页只精确匹配，不吃掉所有 /home/* 子页。
              const isActive =
                pathname === item.key ||
                (item.key !== "/home" && pathname.startsWith(`${item.key}/`))
              return (
                <li key={item.key} className={cn(isActive && "is-active")}>
                  <button
                    type="button"
                    onClick={() => navigate(item.key)}
                    title={collapsed ? item.label : undefined}
                    className={cn("ref-nav-item", isActive && "is-active")}
                  >
                    <item.icon className="ref-nav-icon" />
                    <span className="ref-nav-label">{item.label}</span>
                    {item.badge && <span className="ref-nav-new">{item.badge}</span>}
                    {item.key === "/home/review" && dueCount > 0 && (
                      <span className="ref-nav-badge">{dueCount > 99 ? "99+" : dueCount}</span>
                    )}
                  </button>
                </li>
              )
            })}
          </ul>
        ))}
      </nav>
      </div>
      {/* ↑ .ref-scroll 结束：logo + 抽屉开关 + 导航一起滚，下方通知与账号区钉底 */}

 {/*
        站内通知铃铛。放在底部用户区上方而不是顶栏：
        顶栏是 64px 的紧凑条（移动端还会收起），塞进去会和折叠按钮抢位置；
        这里固定在侧栏底部，任何页面都能看到，且和账号区在视觉上同属"我的"。
      */}
      {serverUser && (
        <div className="px-2 pb-1 flex items-center justify-center">
          <NoticeBell />
        </div>
      )}

      {/* PC 侧边栏常驻「保存桌面」入口，确保在任意 /home/* 子页都一键可见 */}
      <SidebarSaveToDesktopButton collapsed={collapsed} />

      {/* 主题切换 —— 放在账号区**上方**（用户要求）。
          不套 `serverUser &&`：主题是浏览器偏好，未登录的游客态也该能切。
          折叠态由 CSS 收成只剩开关本体（.is-collapsed .ref-theme-switch-text）。 */}
      <ThemeSwitch collapsed={collapsed} />

      {/* 底部用户区 —— 用户信息放在这里（原来放在 64px 顶栏） */}
      {serverUser && (
        <div className="ref-userinfo" ref={userboxRef}>
          <button
            type="button"
            className="ref-userinfo-trigger"
            onClick={() => setUserboxOpen((v) => !v)}
            aria-expanded={userboxOpen}
            aria-label="账号菜单"
          >
            {/* 版本装饰环：合伙人版金 / 会员卡紫 / 体验会员青；皇冠角标只给付费版本 */}
            <span
              className={cn(
                "ref-avatar-wrap",
                badge.variant !== "free" && `tier-ring--${badge.variant}`
              )}
            >
              {avatar && !avatarFailed ? (
                <Image
                  src={avatar}
                  alt=""
                  width={28}
                  height={28}
                  className="ref-userinfo-avatar"
                  onError={() => setAvatarFailed(true)}
                />
              ) : (
                <span
                  className="ref-userinfo-avatar"
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    background: "var(--accent)",
                    color: "#fff",
                    fontSize: 13,
                    fontWeight: 700,
                  }}
                >
                  {displayName[0].toUpperCase()}
                </span>
              )}
              <TierAvatarCrown variant={badge.variant} />
            </span>
            <span className="ref-userinfo-text">
              <b className="ref-userinfo-name">{displayName}</b>
              {/* 版本徽章独立一行；金币/钻石再换一行（原三段挤一行太挤） */}
              <TierBadge tier={tier} />
              {coinParts.length > 0 && (
                <i className="ref-userinfo-coins">{coinParts.join(" · ")}</i>
              )}
            </span>
          </button>

          {userboxOpen && (
            <div className="ref-userbox" role="menu" aria-label="账号菜单">
              {/* 顶部摘要：昵称 + 等级 + 金币/钻石 */}
              <div className="ref-userbox-head">
                <div className="ref-userbox-head-row">
                  <b className="ref-userbox-head-name">{displayName}</b>
                  <TierBadge tier={tier} />
                </div>
                {coinParts.length > 0 && (
                  <p className="ref-userbox-head-sub">{coinParts.join(" · ")}</p>
                )}
              </div>

              <div className="ref-userbox-actions">
                {/* 账户与权益 */}
                <Link href="/home/settings" role="menuitem" onClick={() => setUserboxOpen(false)}>
                  <Settings className="ref-userbox-icon" />
                  <span className="ref-userbox-label">个人中心</span>
                </Link>
                {tier !== "free" ? (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => { setUserboxOpen(false); setMemberInfoOpen(true) }}
                  >
                    <Crown className="ref-userbox-icon" />
                    <span className="ref-userbox-label">VIP 会员权益</span>
                  </button>
                ) : (
                  <Link href="/home/membership" role="menuitem" onClick={() => setUserboxOpen(false)}>
                    <Crown className="ref-userbox-icon" />
                    <span className="ref-userbox-label">VIP 会员权益</span>
                  </Link>
                )}
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => { setUserboxOpen(false); setCoinRulesOpen(true) }}
                >
                  <span className="ref-userbox-icon" style={{ textAlign: "center", lineHeight: "16px" }}>🪙</span>
                  <span className="ref-userbox-label">金币与钻石</span>
                </button>

                <div className="ref-userbox-sep" />

                {/* 文档与帮助 */}
                <Link href="/help" role="menuitem" onClick={() => setUserboxOpen(false)}>
                  <BookOpen className="ref-userbox-icon" />
                  <span className="ref-userbox-label">操作手册</span>
                </Link>
                <Link
                  href="/releases"
                  role="menuitem"
                  onClick={() => {
                    markReleaseRead()
                    setUnreadRelease(false)
                    setUserboxOpen(false)
                  }}
                >
                  <Sparkles className="ref-userbox-icon" />
                  <span className="ref-userbox-label">更新日志</span>
                  {unreadRelease && <span className="ref-userbox-dot" aria-label="有新版本" />}
                </Link>
                <a
                  href={CORPORATE_PORTAL_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  role="menuitem"
                  onClick={() => setUserboxOpen(false)}
                >
                  <Building2 className="ref-userbox-icon" />
                  <span className="ref-userbox-label">企业官网</span>
                  <ExternalLink
                    className="ref-userbox-icon"
                    style={{ marginLeft: "auto", width: 12, height: 12, opacity: 0.45 }}
                    aria-hidden
                  />
                </a>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => { setUserboxOpen(false); setFeedbackOpen(true) }}
                >
                  <MessageSquarePlus className="ref-userbox-icon" />
                  <span className="ref-userbox-label">问题反馈</span>
                </button>

                <div className="ref-userbox-sep" />

                <button type="button" role="menuitem" className="is-danger" onClick={handleLogout}>
                  <LogOut className="ref-userbox-icon" />
                  <span className="ref-userbox-label">退出登录</span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}
      </aside>

      <CoinRulesModal open={coinRulesOpen} onClose={() => setCoinRulesOpen(false)} />
      <FeedbackModal open={feedbackOpen} onClose={() => setFeedbackOpen(false)} />
      <MembershipInfoModal open={memberInfoOpen} onClose={() => setMemberInfoOpen(false)} />
    </>
  )
}
