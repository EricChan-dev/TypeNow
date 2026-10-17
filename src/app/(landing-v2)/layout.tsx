import "./landing-v2-fonts.css"
import "./landing-v2.css"

/**
 * 新落地页（方案 08「应用即首页」）的样式层。
 *
 * ── 为什么是新的一个路由组，而不是改老的 ─────────────────────────────────────
 *
 * 用户要求：落地页换新界面，但**旧的不能删**。所以这里新建了 `(landing-v2)`
 * 这一层，老的落地页原封不动地留在 `src/app/(landing)/classic/page.tsx`
 * （路由 /classic，样式仍是 `(landing)/landing.css`，一个字没改）。
 *
 * 两个路由组各自带自己的 CSS，互不加载：
 *   · `/`        → (landing-v2)：本文件 + landing-v2.css
 *   · `/classic` → (landing)   ：landing-fonts.css + landing.css
 *
 * 要回退到旧版，只需把 `(landing)/classic/page.tsx` 移回 `(landing)/page.tsx`，
 * 并删掉 `(landing-v2)`。不涉及任何样式/组件复用，切换是零成本的。
 *
 * 字体策略见 ./landing-v2-fonts.css：只额外拉 Noto Sans SC（中文），
 * 拉丁字母和等宽沿用根布局已自托管的 Inter / Geist Mono。
 */
export default function LandingV2Layout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return <div className="landing-v2">{children}</div>
}
