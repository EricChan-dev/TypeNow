/**
 * 软键盘上的「确认」按钮：该不该显示 + 该贴在什么高度。
 *
 * 背景（2026-10-29 用户反馈）：pad/手机上的软键盘没有"回车提交"这个习惯 ——
 * 用户打完最后一个词，屏幕上只有一个系统键盘，没有 Enter 可按（部分输入法
 * 把回车画成「换行」或「完成」，语义也不一定落到 keydown 上）。所以要在
 * **软键盘弹起时**，在键盘正上方的右侧浮一个"确认"，点它等价于按 Enter。
 *
 * 这里只放纯函数，组件在 node 环境下测不了渲染，但这两条判定很容易错：
 *   · 判定太松 → 桌面也冒出个"确认"，或者键盘没弹出来它就先亮着；
 *   · 位置算错 → 按钮被键盘盖住，等于没有。
 */

/**
 * 键盘占据的高度（px）。
 *
 * `visualViewport` 是唯一能"看到"软键盘的 API：键盘弹出时可视视口变矮，
 * 但 layout viewport（innerHeight）不变，两者的差就是键盘高度。
 * `offsetTop` 要一起减：页面被顶起/滚动的场景下，可视窗口的原点会下移。
 *
 * 夹在 [0, innerHeight] 之间：某些浏览器在滚动时会给负数或超过屏幕的值。
 */
export function softKeyboardInset(input: {
  innerHeight: number
  visualViewportHeight: number
  visualViewportOffsetTop: number
}): number {
  const raw = input.innerHeight - input.visualViewportHeight - input.visualViewportOffsetTop
  if (!Number.isFinite(raw)) return 0
  return Math.min(Math.max(Math.round(raw), 0), Math.round(input.innerHeight))
}

/**
 * 阈值取 120px：手机横屏时地址栏收起/工具栏变化大约 60–90px，而软键盘
 * （即便只是候选词条）通常在 200px 以上。低于这个值一律当作"键盘没弹"，
 * 免得因为视口抖动把按钮闪出来。
 */
export const SOFT_KEYBOARD_MIN_INSET = 120

/** 是否显示「确认」：触屏 + 键盘真的弹着 + 正在输入态 + 有聚焦的格子。 */
export function shouldShowSoftKbConfirm(input: {
  touchPrimary: boolean
  keyboardInset: number
  hasFocusedSlot: boolean
  acceptingInput: boolean
}): boolean {
  if (!input.touchPrimary) return false
  if (!input.acceptingInput) return false
  if (!input.hasFocusedSlot) return false
  return input.keyboardInset >= SOFT_KEYBOARD_MIN_INSET
}

/**
 * 按钮底边离屏幕底部多少像素（= 键盘高度 + 一点间隙）。
 *
 * 键盘边缘往往还有一条候选词/工具条，直接贴着会显得挤，所以留 12px。
 */
export function softKbConfirmBottom(keyboardInset: number, gap = 12): number {
  return Math.max(0, Math.round(keyboardInset)) + gap
}
