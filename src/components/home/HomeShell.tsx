"use client"

import { useState, useEffect } from "react"
import { usePathname, useSearchParams } from "next/navigation"
import { PanelLeftClose, PanelLeft } from "lucide-react"
import { cn } from "@/lib/utils"
import { isImmersivePracticeRoute } from "@/lib/immersive-route"
import { applySiteTheme, clearSiteTheme, loadSiteTheme } from "@/lib/site-theme"
import { RefSidebar } from "@/components/home/RefSidebar"
import { MobileTabBar } from "@/components/home/MobileTabBar"
import { ExpiryBanner } from "@/components/home/ExpiryBanner"
import { TrialPromoBanner } from "@/components/home/TrialPromoBanner"
import type { ServerUser } from "@/components/layout/UserActions"

/**
 * 站内外框（`.container-fuild` + `.sidebar-wrapper` + `.main-wrapper`）。
 *
 * 与旧版 HomeShell 的差别（不是微调，是换了一套外框）：
 * · 删掉 64px 顶栏和 48px 内容标题栏 —— 右侧直接是
 *     main-wrapper/mainBox 通到底。顶栏上的用户区移进侧边栏底部。
 * · 移动端导航 2026-10-21 起改为底部 5-tab（MobileTabBar，见下方渲染）：
 *     桌面仍是侧边栏；移动端 64px 图标栏让位（≤768px 由 CSS 隐藏），
 *     低频入口收进 tab 的「我的」抽屉。
 *   · 页面标题原来靠 48px 标题栏显示，现在不再有标题栏。原本自带 `<h1>` 的
 *     页面（leaderboard、membership）不受影响；其余页面的标题改由内容区首屏
 * 区块自己承担。
 */
export function HomeShell({
  serverUser,
  children,
}: {
  serverUser: ServerUser | null
  children: React.ReactNode
}) {
  const [collapsed, setCollapsed] = useState(false)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const pathname = usePathname()
  const searchParams = useSearchParams()

  // 沉浸式练习页（/home/learn/*、/home/review/session、/home/animation/[id]?lesson=...）：外框整体让位。
  // 这些页面是 fixed inset-0 的全屏界面，留着侧边栏/底栏与外层 zoom 会遮挡题目。
  const isImmersive = isImmersivePracticeRoute(pathname, searchParams)

  // 站内主题：只有 /home 子树才带 `data-site-theme`。
  //
  // 首屏那次由 layout 里的内联脚本抢先写好（见 lib/site-theme 的 buildBootScript），
  // 这里只负责两件事：① 属性被外力清掉时补回来；② 离开 /home 时**移除**属性，
  // 否则带着深色跳到落地页/登录页 —— 那边的样式没做深色适配。
  //
  // 依赖只有 pathname：主题切换由开关自己写属性，不需要这里跟着重设。
  useEffect(() => {
    applySiteTheme(loadSiteTheme())
    return () => clearSiteTheme()
  }, [])

  // 路由一变就收起抽屉，否则点完菜单抽屉还压在新页面上。
  // 「props 变了要调 state」走 render 期调整（react.dev 推荐写法），
  // 不用 effect 里同步 setState —— 那会触发级联渲染，被 react-hooks 规则拦下。
  const [prevPathname, setPrevPathname] = useState(pathname)
  if (prevPathname !== pathname) {
    setPrevPathname(pathname)
    setDrawerOpen(false)
  }

  if (isImmersive) {
    return <div className="home-ref-shell is-immersive">{children}</div>
  }

  return (
    <div className={cn("home-ref-shell", collapsed && "is-collapsed")}>
      <RefSidebar
        serverUser={serverUser}
        collapsed={collapsed}
        onToggleCollapsed={() => setCollapsed((v) => !v)}
        drawerOpen={drawerOpen}
        onToggleDrawer={() => setDrawerOpen((v) => !v)}
        onCloseDrawer={() => setDrawerOpen(false)}
      />

      {drawerOpen && (
        <div className="ref-drawer-backdrop" onClick={() => setDrawerOpen(false)} />
      )}

 {/* 悬浮折叠圆钮（.display-switch 的重建） */}
      <button
        type="button"
        className="ref-display-switch"
        onClick={() => setCollapsed((v) => !v)}
        aria-label={collapsed ? "展开菜单" : "折叠菜单"}
      >
        {collapsed ? <PanelLeft /> : <PanelLeftClose />}
      </button>

      <div className="ref-main">
        {/*
          体验会员入口条排在到期提醒之前：未领取的新用户先看到「免费领」，
          领取后整个体验期内由它继续显示倒计时引导付费（2026-10-21 起体验档
          不再进 ExpiryBanner —— 那里只管付费档到期前 3 天，避免两行黄条叠加）。
        */}
        {serverUser && (
          <TrialPromoBanner
            trialAvailable={!!serverUser.trial_available}
            memberTier={serverUser.member_tier ?? "free"}
            proExpires={serverUser.pro_expires ?? null}
          />
        )}
        {serverUser && (
          <ExpiryBanner
            memberTier={serverUser.member_tier ?? "free"}
            proExpires={serverUser.pro_expires ?? null}
          />
        )}
        <div className="ref-mainbox">{children}</div>
      </div>

      {/* 手机端底部 5-tab 导航（≤768px 显示；桌面与练习页由 CSS/分支无痕）。
          2026-10-21 恢复底部 tab（旧 MobileBottomNav 当年被移除）：移动端
          原来的 64px 图标栏让位给 tab，低频入口收进「我的」抽屉。 */}
      <MobileTabBar serverUser={serverUser} />
    </div>
  )
}
