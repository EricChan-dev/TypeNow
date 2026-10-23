/**
 * 站内主题（深色 / 浅色）。
 *
 * ── 为什么新开一个 `site_theme`，不复用 `app_theme` ──────────────────────
 * `app_theme`（lib/practice-prefs.ts）是**练习页**的显示风格，四个取值、
 * 默认 `dark`，写的是 `.practice-shell` 元素上的 `data-theme`。它的默认值
 * 就是深色 —— 如果站内主题复用它，一个从没动过设置的用户进站会直接是深色，
 * 与现在的浅色首页完全反了。
 *
 * 两者语义本来就不同：
 *   · app_theme    —— 练习壳的底色风格（深色/浅色三档），默认深色
 *   · site_theme   —— 站内外框 + 内容区的明暗，默认浅色
 * 所以用独立 key、独立属性名（`data-site-theme`），互不干扰。
 *
 * ── 为什么写在 documentElement 上，而不是壳元素 ──────────────────────────
 * 练习页的 `applyThemeStyle` 刻意只写 `.practice-shell`，因为抽取出来的
 * 练习 CSS 全部作用域在那一层，写到 documentElement 会漏进别处。
 * 站内主题相反：**弹窗都用 createPortal 挂到 document.body**，壳元素罩不住它们。
 * 属性写在 `<html>` 上，body 及其下所有子树（包括 portal）都在范围内；
 * 而落地页/登录页也不会被误伤 —— 见下一条。
 *
 * ── 落地页为什么不会跟着变黑 ────────────────────────────────────────────
 * 这个属性**只在 /home 的 layout 里被设置**（首屏由内联脚本设、切换由开关设），
 * 离开 /home 时 HomeShell 卸载并移除属性。所以落地页、登录页、后台永远读不到
 * 它，`html[data-site-theme="dark"]` 那些规则对它们不生效。
 *
 * ── 首屏防闪 ────────────────────────────────────────────────────────────
 * 纯 localStorage 读取要等 React 挂载，会先画一帧浅色再翻黑（刺眼）。
 * 所以 /home 的 layout 在 SSR 输出里塞一段内联脚本，在浏览器解析到它时
 * 就把属性写好 —— 早于首屏绘制。`buildBootScript()` 生成的就是那段代码，
 * 它和本模块共用同一个 key 与合法值，不会写成两套口径。
 */

export type SiteTheme = "light" | "dark"

export const SITE_THEME_LABELS: Record<SiteTheme, string> = {
  light: "浅色模式",
  dark: "深色模式",
}

/** 与 `buildBootScript()` 内联脚本里的字面量必须一致（有测试兜底）。 */
export const SITE_THEME_KEY = "site_theme"
export const SITE_THEME_ATTR = "data-site-theme"
export const SITE_THEME_DEFAULT: SiteTheme = "light"

/** 只认这两个值；脏数据（旧版本、手改、别的站同名 key）一律回落默认浅色。 */
export function normalizeSiteTheme(raw: unknown): SiteTheme {
  return raw === "dark" ? "dark" : "light"
}

export function loadSiteTheme(): SiteTheme {
  try {
    return normalizeSiteTheme(window.localStorage.getItem(SITE_THEME_KEY))
  } catch {
    /* localStorage 被禁用（隐私模式 / 站点设置）→ 用默认值，不要抛 */
  }
  return SITE_THEME_DEFAULT
}

export function saveSiteTheme(v: SiteTheme): void {
  try {
    window.localStorage.setItem(SITE_THEME_KEY, normalizeSiteTheme(v))
  } catch {
    /* ignore */
  }
}

/**
 * 把主题写到 `<html>`。浅色 = 移除属性（CSS 默认就是浅色），
 * 这样「没有属性」与「浅色」是同一件事，少一条规则要维护。
 */
export function applySiteTheme(theme: SiteTheme): void {
  if (typeof document === "undefined") return
  const root = document.documentElement
  if (normalizeSiteTheme(theme) === "dark") {
    root.setAttribute(SITE_THEME_ATTR, "dark")
  } else {
    root.removeAttribute(SITE_THEME_ATTR)
  }
}

/**
 * 离开 /home 时清掉属性，避免带着深色去落地页。
 *
 * 注意**不要**在这里顺手改 localStorage：属性是"当前页面长什么样"，
 * 存储是"用户选过什么"，卸载时清属性不等于取消用户的选择。
 */
export function clearSiteTheme(): void {
  if (typeof document === "undefined") return
  document.documentElement.removeAttribute(SITE_THEME_ATTR)
}

/**
 * 首屏内联脚本。在 `<head>` 里同步执行，早于首次绘制。
 *
 * 用 try/catch 包住整个读取：localStorage 在部分浏览器的隐私模式下**抛异常**
 * 而不是返回 null，脚本一旦抛错，后面的属性设置就断了，页面会停在浅色。
 */
export function buildBootScript(): string {
  return (
    `(function(){try{` +
    `var t=localStorage.getItem(${JSON.stringify(SITE_THEME_KEY)});` +
    `if(t==="dark"){document.documentElement.setAttribute(` +
    `${JSON.stringify(SITE_THEME_ATTR)},"dark")}` +
    `}catch(e){}})();`
  )
}
