import "./design-lab.css"

/**
 * /design-lab 的样式层（2026-11）。
 *
 * 只有这一条路由会加载 design-lab.css：`.dlab[data-v="a|b|c"]` 三套令牌 +
 * `.dlab .xxx` 组件样式，与 /home 的 home-ref.css / home-shell.css 完全隔离，
 * 所以在这里试方案不会影响线上首页。页面级 metadata 放在 page.tsx。
 */
export default function DesignLabLayout({ children }: { children: React.ReactNode }) {
  return children
}
