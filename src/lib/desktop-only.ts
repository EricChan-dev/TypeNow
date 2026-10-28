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

// ── 系统软键盘：粗指针（触屏）判定 ─────────────────────────────────────────
//
// 与上面的 `isTouchPrimaryDevice` 是**两个问题**，不要合并成一个：
//
//   · `isTouchPrimaryDevice` 问的是「要不要弹提示」，条件必须 coarse + noHover
//     —— 接了鼠标/触控板的平板已经像 PC，提示纯属打扰；
//   · 这里问的是「系统会不会把软键盘抬起来」，只看 `(pointer: coarse)`。
//     只要主指针是手指，iOS/Android 就会在输入框获得焦点时抬软键盘，
//     **哪怕同时连着蓝牙/磁吸物理键盘**（iPadOS 对第三方蓝牙键盘尤其如此）。
//
// 2026-11 用户反馈：平板接物理键盘后，一进练习页软键盘照样自动弹起，把句子区
// 顶掉一半。根因是练习页为了「进来就能直接打字」会 `focus()` 第一个输入格，
// 而那个 `<input inputmode="latin">` 显式要求了拉丁软键盘。
//
// 修法：触屏设备首帧渲染成 `inputmode="none"`（聚焦但不抬键盘，物理键盘的
// keydown 照常进输入框、照常被 handleKeyDown 接管），用户**手指点输入框**时
// 才切成 `latin` 把软键盘叫出来。

/** 此刻是否粗指针（触屏）—— 只在客户端 effect / 事件里用，别在渲染期裸读。 */
export function isCoarsePointerNow(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false
  return window.matchMedia("(pointer: coarse)").matches
}

/**
 * 听写输入格该用哪个 `inputmode`。
 *
 * - 触屏且用户还没点过输入格 → `none`：聚焦不抬软键盘，物理键盘照常打；
 * - 其余（桌面 / 用户点过）→ `latin`：原来的行为，手机上弹拉丁键盘而不是本地语言键盘。
 *
 * 抽成纯函数是为了能单测：这条判定的错误代价很高（触屏用户打不了字，
 * 或者平板用户一进页面就被键盘顶掉半屏），但组件本身在 node 环境下测不了。
 */
export function resolveWordInputMode(input: {
  coarsePointer: boolean
  softKeyboardWanted: boolean
}): "none" | "latin" {
  return input.coarsePointer && !input.softKeyboardWanted ? "none" : "latin"
}

const coarseListeners = new Set<() => void>()

/** 订阅指针形态变化（平板插拔键鼠时 Chrome 会切换）。 */
export function subscribeCoarsePointer(listener: () => void): () => void {
  const cleanups: Array<() => void> = []

  if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
    const mq = window.matchMedia("(pointer: coarse)")
    mq.addEventListener("change", listener)
    cleanups.push(() => mq.removeEventListener("change", listener))
  }

  coarseListeners.add(listener)
  cleanups.push(() => {
    coarseListeners.delete(listener)
  })

  return () => {
    for (const cleanup of cleanups) cleanup()
  }
}

/** 客户端快照：返回布尔字面量，值不变时引用天然相等。 */
export function getCoarsePointerSnapshot(): boolean {
  return isCoarsePointerNow()
}

/** 服务端/首屏快照：恒 false，保证 SSR 输出与客户端首帧一致。 */
export function getCoarsePointerServerSnapshot(): boolean {
  return false
}
