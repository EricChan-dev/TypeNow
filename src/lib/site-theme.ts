/**
 * 站内主题（深色 / 浅色）。
 *
 * ── 与练习页的关系（2026-10 起统一）────────────────────────────────────
 * 练习页曾经有自己的一套 `app_theme`（深色 + 浅色标准/纯白/浅灰，默认深色）。
 * 站点只有明暗两态，那三档浅色其实是同一件事的三种写法，代价是「站点浅色、
 * 练习页深色」这种打架的状态，用户每次进页面都要重挑一次。
 *
 * 现在练习页**没有独立偏好**了：它读的就是本模块的 `site_theme`，只是把结果
 * 写成 `.practice-shell` 上的 `data-theme`（练习 CSS 全部作用域在那一层）。
 * 所以：
 *   · site_theme   —— 唯一的事实来源，默认浅色
 *   · app_theme    —— 已废弃，只在 `loadThemeStyle()` 里做旧值迁移
 * 属性仍然分开写（`data-site-theme` 在 html / `data-theme` 在练习壳），
 * 因为两套 CSS 的作用域不同，写到 documentElement 会把练习色漏进别处。
 *
 * ── 为什么写在 documentElement 上，而不是壳元素 ──────────────────────────
 * 练习页的主题写在 `.practice-shell` 的 `data-theme` 上（同样是「壳内」的
 * 属性），因为抽取出来的练习 CSS 全部作用域在那一层，写到 documentElement
 * 会漏进别处。两套属性各管一摊，值都来自本模块。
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

/**
 * 同一标签页内的广播。`storage` 事件**只在别的标签页**触发，
 * 所以练习页的主题下拉改完之后，侧边栏的开关收不到任何信号 —— 用自定义事件补上。
 */
export const SITE_THEME_EVENT = "typenow:site-theme"

/**
 * 把选择同步给服务端。练习页的首帧底色由 SSR 决定（那时读不到 localStorage），
 * 没有这个 cookie 就会先画深色再翻浅色。默认浅色不写 cookie 也一致，所以只在
 * 用户真正选过一次之后才有它的成本。
 */
export const SITE_THEME_COOKIE = "site_theme"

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
  const theme = normalizeSiteTheme(v)
  try {
    window.localStorage.setItem(SITE_THEME_KEY, theme)
  } catch {
    /* ignore */
  }
  try {
    // 给服务端看的那一份（练习页首帧要用）。一年为期，用户不选就一直沿用。
    document.cookie = `${SITE_THEME_COOKIE}=${theme}; path=/; max-age=31536000; samesite=lax`
  } catch {
    /* cookie 被禁用（隐私模式）→ 只是首帧闪一下，不影响功能 */
  }
  try {
    window.dispatchEvent(new Event(SITE_THEME_EVENT))
  } catch {
    /* ignore */
  }
}

/**
 * 订阅主题变化：同标签页靠自定义事件，跨标签页靠 `storage`。
 *
 * 调用方负责照返回值再 `applySiteTheme()` —— 这里只负责「变了」这件事，
 * 不替你写 DOM：练习页要写的是壳元素，不是 html。
 */
export function subscribeSiteTheme(cb: (theme: SiteTheme) => void): () => void {
  if (typeof window === "undefined") return () => {}
  const notify = () => cb(loadSiteTheme())
  const onStorage = (e: StorageEvent) => {
    // key === null 表示别的标签页调用了 localStorage.clear()
    if (e.key === null || e.key === SITE_THEME_KEY) notify()
  }
  window.addEventListener(SITE_THEME_EVENT, notify)
  window.addEventListener("storage", onStorage)
  return () => {
    window.removeEventListener(SITE_THEME_EVENT, notify)
    window.removeEventListener("storage", onStorage)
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
