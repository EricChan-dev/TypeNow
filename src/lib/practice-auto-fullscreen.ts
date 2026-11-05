"use client"

import { isTouchPrimaryDevice } from "@/lib/desktop-only"

/**
 * 进入练习页（句子课 / 视频课）自动全屏。
 *
 * ── 为什么不能「一加载就全屏」──────────────────────────────────────────────
 *
 * 浏览器规定 `requestFullscreen()` 必须由**用户手势**（transient activation）
 * 触发。整页跳转进来的那一刻没有激活上下文，直接调一定抛 `NotAllowedError`。
 * 这不是我们没写对，是浏览器的安全策略，绕不过去（iframe 里还得额外加
 * `allow="fullscreen"`）。
 *
 * 所以这里做的是「尽可能自动」：
 *   1. 挂载时先真调一次 —— Electron / 已激活的嵌入环境 / 部分 PWA 会成功；
 *   2. 失败就挂**一次性**手势监听：用户在页面上的第一次点击/按键/触摸就把
 *      页面切全屏。练习页的第一下几乎必然是「点我开始」「点词格」「按空格」，
 *      体感就是「进来就全屏」；
 *   3. 用户按 Esc 或用顶栏按钮主动退出全屏后，**本次会话不再自动进** ——
 *      否则会和他抢（退出立刻又被弹回去，比不自动还烦）。
 *
 * 另外三个跳过条件：浏览器不支持（`fullscreenEnabled === false`，iOS Safari 的
 * iPhone 就是）、已经在全屏里、页面被嵌在 iframe 里（没给 allow 会一直失败）。
 *
 * ── 2026-11 起：**手机端不再自动全屏** ──────────────────────────────────────
 *
 * 用户原话：「练习页手机端进去不默认全屏」。这里不是"手机做不到所以跳过"，
 * 而是产品上明确不要 —— 手机上全屏会藏起地址栏和标签栏，退出/切走反而变麻烦，
 * 而练习页本身是 100dvh 的满高滚动容器，全屏并不会多出可用高度。
 * 桌面保留：那里全屏是为了减少干扰，代价小得多。
 * 判定见 `shouldSkipAutoFullscreen` 里的 `isTouchPrimaryNow()`。
 */

/** 用户主动退出全屏后写 sessionStorage：只对**这个标签页会话**生效。 */
const OPT_OUT_KEY = "practice_auto_fullscreen_off"

/** 真调一次全屏；返回是否成功（不抛错，失败就走手势兜底）。 */
async function requestFullscreenOnce(): Promise<boolean> {
  const el = document.documentElement
  if (!el.requestFullscreen) return false
  try {
    await el.requestFullscreen({ navigationUI: "hide" })
    return true
  } catch {
    return false
  }
}

/**
 * 现在处于「触摸优先」设备上吗？
 *
 * 复用 lib/desktop-only 的 isTouchPrimaryDevice，与练习页的触屏判定、
 * 埋点的 device 维度**同一个口径**。三处各写一套判定的后果是实打见的：
 * 会出现「埋点说你是手机、提示条说你是桌面、全屏逻辑又判成第三种」。
 *
 * 拿不到 matchMedia 时返回 false（当作桌面，保持原有的自动全屏行为）——
 * 这里刻意不选保守方向：判定失败就关掉功能，等于在老浏览器上悄悄改行为，
 * 而这条逻辑只在「已支持 fullscreen API 的浏览器」里才会走到。
 */
function isTouchPrimaryNow(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false
  try {
    return isTouchPrimaryDevice({
      coarsePointer: window.matchMedia("(pointer: coarse)").matches,
      noHover: window.matchMedia("(hover: none)").matches,
    })
  } catch {
    return false
  }
}

/** 现在就应该跳过自动全屏吗？ */
export function shouldSkipAutoFullscreen(): boolean {
  if (typeof document === "undefined") return true
  if (typeof window === "undefined") return true
  // 2026-11 用户要求（原话）：「练习页手机端进去不默认全屏」。
  //
  // 放在最前面：手机上是**主动不要**这个功能，不是"做不到"。
  // 之前手机上会尽力去进全屏（安卓 Chrome 上确实成功），但用户明确嫌烦 ——
  // 进练习页地址栏消失、退出/切标签变麻烦，而练习页本身已经是 100dvh 的
  // 满高滚动容器（见 practice-ui-tuning.css「0. 外壳」），全屏并不额外多出
  // 可用高度。桌面保留自动全屏：那里全屏是"减少干扰"，收益和代价都不同。
  if (isTouchPrimaryNow()) return true
  if (document.fullscreenElement) return true
  if (!document.fullscreenEnabled) return true
  // 嵌在 iframe 里：没有 allow="fullscreen" 时 requestFullscreen 必然被拒，
  // 那就在加载后一直挂着一个注定失败的手势监听，还会干扰宿主页面。
  if (window.top !== window.self) return true
  try {
    if (window.sessionStorage.getItem(OPT_OUT_KEY) === "1") return true
  } catch {
    /* 隐私模式下 sessionStorage 可能抛错：当作没设置 */
  }
  return false
}

/**
 * 自动全屏的一次性编排（不依赖 React，方便在 effect 里直接用，也好单测）。
 *
 * @returns 取消函数：卸载时调用，摘掉手势监听。
 */
export function armAutoFullscreen(): () => void {
  if (shouldSkipAutoFullscreen()) return () => {}

  let stopped = false
  const gestures: Array<keyof WindowEventMap> = ["pointerdown", "keydown", "touchstart"]

  function stop() {
    if (stopped) return
    stopped = true
    for (const g of gestures) window.removeEventListener(g, onGesture, true)
    document.removeEventListener("fullscreenchange", onFullscreenChange)
  }

  function onGesture() {
    // 已经有全屏元素（第一次尝试成了，或用户自己点了全屏键）→ 不必再补
    if (document.fullscreenElement) {
      stop()
      return
    }
    void requestFullscreenOnce().then((ok) => {
      if (ok) stop()
    })
  }

  function onFullscreenChange() {
    // 主动退出：记下来，本次会话不再自动进
    if (!document.fullscreenElement && !stopped) {
      try {
        window.sessionStorage.setItem(OPT_OUT_KEY, "1")
      } catch {
        /* ignore */
      }
      stop()
    }
  }

  for (const g of gestures) window.addEventListener(g, onGesture, { capture: true, passive: true })
  document.addEventListener("fullscreenchange", onFullscreenChange)

  // 第一次尝试：Electron / 已激活环境会在这里就成功
  void requestFullscreenOnce().then((ok) => {
    if (ok) stop()
  })

  return stop
}
