import { DesignLabView } from "./DesignLabView"
import { normalizeVariant } from "./variants"

/**
 * /design-lab —— 首页改版的样式提案预览页（2026-11）。
 *
 * 分工：本文件只做服务端的事（读 `?v=` 决定初值），三套方案的全部结构在
 * `DesignLabView.tsx`、样式在 `design-lab.css`。这样 `?v=b` 直接可分享、
 * 刷新不丢方案，也不用在 effect 里改 state
 * （react-hooks/set-state-in-effect 在本项目是 error）。
 *
 * 只给内部看：`robots: noindex`、没有入口链接，不会被收录，也不在站内导航里。
 */

export const metadata = {
  title: "首页改版样式提案 · 内部预览",
  robots: { index: false, follow: false },
}

export default async function DesignLabPage({
  searchParams,
}: {
  // Next 15+ 起 searchParams 是 Promise，必须 await
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const sp = await searchParams
  return <DesignLabView initialVariant={normalizeVariant(sp.v)} />
}
