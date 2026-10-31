"use client"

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

/** 现在就应该跳过自动全屏吗？ */
export function shouldSkipAutoFullscreen(): boolean {
  if (typeof document === "undefined") return true
  if (typeof window === "undefined") return true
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
