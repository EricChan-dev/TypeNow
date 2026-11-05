/**
 * 「练习页 PC 优先」的判定与提示记忆。
 *
 * 背景（2026-10-24 更正过一次事实前提）：
 *
 *   旧注释写的是「输入完全依赖 document 上的 keydown，页面上没有可见输入框」，
 *   **这句已经不符合代码**：听写槽位是真实 `<input type="text">`
 *   （见 DictationPractice 的 `word-input` / `fragment-word-*`），并且带了
 *   `autoCorrect="off" autoCapitalize="off" spellCheck={false} inputMode="latin"`
 *   与 `onChange` 兜底 —— 软键盘在原理上可用。旧结论据此判"移动端只能劝退"，
 *   属于**用过时前提做的产品决策**，必须先纠正再谈体验。
 *
 *   现在仍存在的移动端问题是布局与焦点（三顶栏、指法键盘、程序化 focusSlot
 *   导致的键盘遮挡），不是输入内核。所以这里的定位改成「提示 + 不拦截」：
 *   触屏设备打字手感确实不如物理键盘，提示仍然有价值，但不再声称"用不了"。
 *
 * 注意这里只做「要不要提示」的判断，不做「禁止练习」的拦截：
 * 有用户在平板上配了外接键盘，或某些 Android 输入法确实工作正常，
 * 硬拦会把本来能用的场景一并挡掉。
 */

export const DESKTOP_NOTICE_STORAGE_KEY = "typenow.practice.desktopNoticeDismissed"

/**
 * 判断是否「以触屏为主要输入方式」。
 *
 * 必须两个条件同时成立：
 *   - `(pointer: coarse)`：主指针是手指而非鼠标；
 *   - `(hover: none)`：设备无法悬停。
 * 只看粗指针会把触屏笔记本误判成手机——那类设备有物理键盘，打字毫无问题，
 * 弹提示只会打扰用户。
 */
export function isTouchPrimaryDevice(input: {
  coarsePointer: boolean
  noHover: boolean
}): boolean {
  return input.coarsePointer && input.noHover
}

/**
 * 设备类别，供埋点当**维度**用。
 *
 * 为什么需要它：要回答「扫码进来的手机用户是不是就是那些练不了一句的人」，
 * 必须能把漏斗按设备拆开（见 lib/analytics —— 它把 device 挂在**每个**事件上）。
 * 这比只埋一个"提示条出现了"更有用：后者只能证明有人看到了提示，
 * 前者能算出"触屏用户走到 lesson_start 之后还剩多少"。
 *
 * 与 isTouchPrimaryDevice 同源是刻意的：若提示条用一套判定、埋点用另一套，
 * 就会出现「提示说你是手机、埋点说你是桌面」，据此得出的结论是错的。
 *
 * 保留 `unknown` 而**不并进 desktop**：拿不到 matchMedia 时（老浏览器、
 * 非浏览器环境）算成桌面会把未知混进分母，让"手机的转化率"被高估。
 */
export type DeviceClass = "touch" | "desktop" | "unknown"

export function deviceClassOf(
  input: { coarsePointer: boolean; noHover: boolean } | null
): DeviceClass {
  if (!input) return "unknown"
  return isTouchPrimaryDevice(input) ? "touch" : "desktop"
}

/**
 * 屏幕方向，作为**独立维度**挂在每个事件的 properties 上（与 device 并列）。
 *
 * 为什么不并进 DeviceClass：两者回答的是不同问题。device 是「什么输入设备」，
 * orientation 是「当时那块屏是竖的还是横的」。练习页按宽屏设计（见
 * OrientationHint 的注释），所以「手机用户练不下去」有两种完全不同的原因 ——
 * 设备本身不适合打字，还是竖屏排不下打字区。只有 device=touch 一个维度时，
 * 这两个原因在数据上完全同形，无法区分；加了这个维度才能回答
 * 「把竖屏布局做好了，到底能救回多少人」。
 *
 * 与 DeviceClass 一样保留 `unknown`：拿不到 matchMedia 时若强行算成
 * landscape，会让「竖屏转化率」的分母被污染，据此得出的结论是错的。
 */
export type Orientation = "portrait" | "landscape" | "unknown"

/**
 * 判定方向的媒体查询字符串 —— **单一来源**。
 *
 * OrientationHint（练习页横屏提示）与埋点必须问同一个问题。两处各写一份
 * 字符串，改一处忘另一处就会出现「提示说你是竖屏、埋点说你是横屏」，
 * 而这正是 device 维度当初收进本模块要避免的同类问题。
 */
export const PORTRAIT_MEDIA_QUERY = "(orientation: portrait)"

export function orientationOf(portrait: boolean | null): Orientation {
  if (portrait === null) return "unknown"
  return portrait ? "portrait" : "landscape"
}

/** 读取「用户关闭过提示」的持久化标记。只认 "1"，其他一律视为未关闭。 */
export function parseDesktopNoticeDismissed(raw: string | null): boolean {
  return raw === "1"
}

/** 是否应当显示提示：在触屏设备上，且用户没有主动关掉过。 */
export function shouldShowDesktopNotice(input: {
  touchPrimary: boolean
  dismissed: boolean
}): boolean {
  return input.touchPrimary && !input.dismissed
}

// ── 订阅（useSyncExternalStore）────────────────────────────────────────────
//
// 与 sfx.ts 同样的理由：在 effect 里 setState 读 matchMedia 会同时踩水合不一致
// 和「状态变了但界面不更新」两个坑。这里改成订阅式读值，额外拿到一个好处：
// 用户在平板上插上鼠标/键盘时 (hover: none) 会变为 false，提示条能自动消失。
//
// 首屏快照恒为 false —— 服务端不知道设备形态，若先渲染提示条再撤掉会闪一下。

const listeners = new Set<() => void>()

function notify(): void {
  for (const listener of listeners) listener()
}

const MEDIA_QUERIES = ["(pointer: coarse)", "(hover: none)"] as const

/** 订阅「指针形态」与「关闭动作」两类变化，返回取消订阅函数。 */
export function subscribeDesktopNotice(listener: () => void): () => void {
  const cleanups: Array<() => void> = []

  if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
    for (const query of MEDIA_QUERIES) {
      const mq = window.matchMedia(query)
      mq.addEventListener("change", listener)
      cleanups.push(() => mq.removeEventListener("change", listener))
    }
  }

  listeners.add(listener)
  cleanups.push(() => {
    listeners.delete(listener)
  })

  return () => {
    for (const cleanup of cleanups) cleanup()
  }
}

/** 客户端快照。返回布尔字面量，值不变时引用天然相等。 */
export function getDesktopNoticeSnapshot(): boolean {
  if (typeof window === "undefined") return false
  const touchPrimary = isTouchPrimaryDevice({
    coarsePointer: window.matchMedia("(pointer: coarse)").matches,
    noHover: window.matchMedia("(hover: none)").matches,
  })
  // localStorage 在隐私模式下可能直接抛异常；读不到就当作没关过，
  // 最坏结果是多提示一次，比崩掉整个练习页轻得多。
  let dismissed = false
  try {
    dismissed = parseDesktopNoticeDismissed(
      window.localStorage.getItem(DESKTOP_NOTICE_STORAGE_KEY),
    )
  } catch {
    /* ignore */
  }
  return shouldShowDesktopNotice({ touchPrimary, dismissed })
}

/** 服务端/首屏快照：恒 false，保证 SSR 输出与客户端首帧一致。 */
export function getDesktopNoticeServerSnapshot(): boolean {
  return false
}

/**
 * 「此刻是否触屏为主」的即时判定 —— 只在客户端 effect 里用，别放进渲染期。
 *
 * 渲染期读它会踩水合不一致（服务端永远 false，客户端立刻 true），
 * 所以它只用来决定**初始偏好**（例如指法键盘在平板上默认关），
 * 由 effect 写进 state 后界面才跟着变。
 */
export function isTouchPrimaryNow(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false
  return isTouchPrimaryDevice({
    coarsePointer: window.matchMedia("(pointer: coarse)").matches,
    noHover: window.matchMedia("(hover: none)").matches,
  })
}

/** 记录用户关闭了提示，并通知订阅者立即收起。 */
export function dismissDesktopNotice(): void {
  if (typeof window === "undefined") return
  try {
    window.localStorage.setItem(DESKTOP_NOTICE_STORAGE_KEY, "1")
  } catch {
    /* ignore */
  }
  notify()
}
