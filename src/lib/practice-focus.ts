/**
 * 练习页输入框的聚焦工具。
 *
 * 为什么单独成文件：这套逻辑是**跟浏览器打架**的结果，每一条都对应一个真实
 * 故障（iOS 不抬键盘、安卓抢焦点失焦、点空白丢焦点、平板上布局视口错位）。
 * 放在组件里会被两侧几百行 JSX 淹没，也没法单测。这里只做纯 DOM 操作，
 * 不依赖 React。
 *
 * 与 typlingo 的做法对齐（见 `docs/input-handling-comparison-2026-11.md`）：
 *   · 程序化 focus 一律 `preventScroll`（页面不许自己滚）；
 *   · 焦点可能被浏览器在下一帧抢走 → rAF 重试若干帧；
 *   · 触屏上「不在受信任手势里」的 focus 不会抬起软键盘 → 先 blur，
 *     再在 `pointerup` 里 focus。
 */

/** 一帧内没聚焦成功就重试，最多这么多次（24 帧 ≈ 400ms） */
export const FOCUS_RETRY_FRAMES = 24

export interface FocusPracticeInputOptions {
  /** 重试帧数，默认 `FOCUS_RETRY_FRAMES` */
  retries?: number
  /** 聚焦后把光标放到末尾，默认 true */
  caretToEnd?: boolean
}

/**
 * 聚焦输入框，失败就下一帧再试。
 *
 * 为什么要重试：软键盘弹出、`autoFocus` 竞争、iOS 在 `focusin` 之后重排
 * 都可能把焦点弹走。只调一次 `focus()` 的写法在真机上表现是「有时候能打、
 * 有时候要先点一下」—— 最难复现的那类 bug。
 *
 * 返回一个取消函数（换句/卸载时调用，避免在已卸载的元素上继续重试）。
 */
export function focusPracticeInput(
  el: HTMLElement | null | undefined,
  opts: FocusPracticeInputOptions = {}
): () => void {
  if (!el || typeof window === "undefined") return () => {}

  const retries = opts.retries ?? FOCUS_RETRY_FRAMES
  let frame = 0
  let raf = 0
  let cancelled = false

  const applyCaret = () => {
    if (opts.caretToEnd === false) return
    if (!(el instanceof HTMLInputElement) && !(el instanceof HTMLTextAreaElement)) return
    try {
      el.setSelectionRange(el.value.length, el.value.length)
    } catch {
      // 只读框 / 非文本输入调 setSelectionRange 会抛，忽略即可
    }
  }

  const attempt = () => {
    if (cancelled) return
    if (document.activeElement !== el) el.focus({ preventScroll: true })
    if (document.activeElement === el) {
      applyCaret()
      return
    }
    if (frame++ >= retries) return
    raf = window.requestAnimationFrame(attempt)
  }

  attempt()

  return () => {
    cancelled = true
    if (raf) window.cancelAnimationFrame(raf)
  }
}

/**
 * 触屏上的聚焦：必须发生在一次**受信任的手势**里，否则 iOS 不抬键盘。
 *
 * 做法与 typlingo 一致 —— 先把当前焦点 blur 掉，再挂一次性 `pointerup`：
 * 用户手指抬起就是手势的最后一刻，此刻 `focus()` 才会被系统当成用户发起。
 * 若在 blur 后、pointerup 前就聚焦，iOS 会认为这是脚本主动抢焦点并保持键盘收起。
 *
 * 返回取消函数（在 pointerup 之前卸载时要摘监听）。
 */
export function focusPracticeInputOnGesture(el: HTMLElement | null | undefined): () => void {
  if (!el || typeof window === "undefined") return () => {}

  const active = document.activeElement
  if (active instanceof HTMLElement && active !== el) active.blur()

  let done = false
  let cancelFocus: (() => void) | null = null
  const onUp = () => {
    if (done) return
    done = true
    window.removeEventListener("pointerup", onUp, true)
    window.removeEventListener("touchend", onUp, true)
    cancelFocus = focusPracticeInput(el, { retries: 8 })
  }

  window.addEventListener("pointerup", onUp, true)
  window.addEventListener("touchend", onUp, true)

  return () => {
    done = true
    window.removeEventListener("pointerup", onUp, true)
    window.removeEventListener("touchend", onUp, true)
    cancelFocus?.()
    cancelFocus = null
  }
}

/**
 * 这个节点算不算「可交互」。
 *
 * 用来判断页面上一次 pointerdown 该不该被拦下来送回输入框：
 * 点按钮、点词、点链接都是用户的真实意图，绝不能 preventDefault（会吞掉点击）。
 */
const INTERACTIVE_SELECTOR = [
  "button",
  "a",
  "input",
  "textarea",
  "select",
  "label",
  "summary",
  "[role='button']",
  "[role='link']",
  "[role='tab']",
  "[contenteditable='true']",
  ".clickable-word",
].join(",")

export function isInteractiveTarget(target: EventTarget | null): boolean {
  // `Element` 在 SSR/单测（node 环境）里不存在，先挡掉再判断
  if (typeof Element === "undefined") return false
  if (!(target instanceof Element)) return false
  return !!target.closest(INTERACTIVE_SELECTOR)
}

/**
 * 判断当前是不是「双指缩放中」。
 *
 * 练习页在缩放态下整页布局会跟着视觉视口走，横线和输入框错位；
 * typlingo 的做法是缩放期间锁掉滚动。这里只负责给判定，
 * 加类名/锁 touchmove 由组件做（它才知道外壳是谁）。
 */
export function isPinched(viewportScale: number): boolean {
  return Number.isFinite(viewportScale) && viewportScale > 1.01
}
