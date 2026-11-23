"use client"

/**
 * 后台移动端顶栏。
 *
 * ── 为什么需要自己写一条顶栏 ────────────────────────────────────────────────
 *
 * `@refinedev/antd` 的 `ThemedLayout` 默认会渲染 `ThemedHeader`，但它在
 * `useGetIdentity()` 拿不到 user 时**直接 return null**（我们是自建管理员鉴权，
 * 没有 identity provider）。于是后台从来没有顶栏：
 *
 *   · 桌面端靠左侧 Sider 表达「我在哪」，还说得过去；
 *   · 移动端没有 Sider，只剩 `ThemedSider` 自带的那个 `position: fixed; top: 64`
 *     的浮动汉堡按钮 —— 它没有任何容器，直接压在页面标题和筛选条上
 *     （比如「近一天 / 近一周」被盖住半个字）。
 *
 * 所以这里补一条只在 <lg 出现的顶栏，把汉堡按钮收进一个真正的容器里，
 * 并顺便显示当前菜单分组名（移动端没有 Sider，不放这个用户会失去方位感）。
 *
 * ── 为什么用 CSS 控制显隐，而不是 `Grid.useBreakpoint()` ────────────────────
 *
 * breakpoint 首帧是空对象（`isMobile` 为 false），用 JS 判会先渲染 null、
 * 再在测量后突然插入一条 56px 高的顶栏 —— 页面会跳一下。CSS 媒体查询没有这个问题，
 * 而且桌面端这条顶栏本来就要 `display: none`，不占布局。
 *
 * 汉堡按钮的点击走 `useThemedLayoutContext().setMobileSiderOpen` ——
 * 就是 refine 自己的 Drawer 状态，不另起一套抽屉，避免和它打架。
 */

import { MenuOutlined } from "@ant-design/icons"
import { useThemedLayoutContext } from "@refinedev/antd"
import { usePathname } from "next/navigation"
import { BRAND } from "@/lib/brand"
import { resources } from "@/lib/refine/resources"

/**
 * 当前路径命中的菜单标签。
 *
 * 取**最长前缀**而不是第一个命中：`/admin/courses/new` 同时匹配
 * `/admin`（仪表盘）与 `/admin/courses`，只有最长的那个才是用户认知里的位置。
 */
function currentLabel(pathname: string): string {
  const candidates = resources
    .map((r) => ({
      label: typeof r.meta?.label === "string" ? r.meta.label : r.name,
      list: typeof r.list === "string" ? r.list : null,
    }))
    .filter((r): r is { label: string; list: string } => r.list !== null)
    .filter((r) => pathname === r.list || pathname.startsWith(`${r.list}/`))
    .sort((a, b) => b.list.length - a.list.length)

  return candidates[0]?.label ?? "管理后台"
}

export function AdminMobileBar() {
  const pathname = usePathname()
  const { setMobileSiderOpen } = useThemedLayoutContext()

  return (
    <div className="admin-mobile-bar">
      <button
        type="button"
        className="admin-mobile-bar-menu"
        aria-label="打开菜单"
        onClick={() => setMobileSiderOpen(true)}
      >
        <MenuOutlined />
      </button>
      <span className="admin-mobile-bar-title">{currentLabel(pathname)}</span>
      <span className="admin-mobile-bar-brand">{BRAND.nameZh} · 后台</span>
    </div>
  )
}
