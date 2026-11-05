/**
 * 软键盘上的「确认」按钮：该不该显示 + 该贴在什么位置。
 *
 * 背景（2026-10-29 用户反馈）：pad/手机用软键盘时没有"回车提交"这个习惯 ——
 * 打完最后一个词，屏幕上只有系统键盘，按不到 Enter，底部工具栏又被键盘盖住。
 * 所以触屏上聚焦格子时，在输入行下方右侧浮一个「确认」，等价于按 Enter。
 *
 * ── 为什么不用键盘高度来定位（第一版的做法，真机上没显示出来）───────────────
 *
 * 第一版用 `innerHeight - visualViewport.height` 算键盘高度，再 `bottom: 高度+12`。
 * 逻辑没错，但安卓上键盘怎么占位取决于浏览器：
 *   · `interactive-widget=resizes-visual`（Chrome 默认）→ 可视视口变矮，能算出来；
 *   · `resizes-content` / 某些 WebView / 悬浮键盘 → 两者一起变矮，或压根不变，
 *     算出来接近 0 → 按钮判定"键盘没弹"，什么都不显示（用户实测就是这样）。
 *
 * 现在改成**锚定输入行**：按钮贴在"当前输入格那一行"的下方，键盘怎么开都看得见
 * （浏览器本来就会把输入行滚进可视区域），也不依赖任何键盘高度 API。
 */

/** 按钮高度与间距（与组件里的 inline style 保持一致）。 */
export const SOFT_KB_CONFIRM_HEIGHT = 44
export const SOFT_KB_CONFIRM_GAP = 12

/**
 * 按钮顶边位置（px，`position: fixed` 坐标）。
 *
 * ── 2026-11 用户反馈（原话）：「提交按钮太高太靠上了，要在键盘上方」─────────
 *
 * 第一版**优先锚定输入行**（`anchorTop - height - gap`）。当时的理由是
 * 「输入行一定可见，它上方必然在键盘之上」，听起来稳妥，但真机上是个反复
 * 出现的错位：软键盘弹起时浏览器会把聚焦的输入行滚进可视区，而**滚到哪儿
 * 由浏览器决定** —— 常见结果是把输入行顶到可视区上沿附近（锚点 anchorTop
 * 很小）。于是"输入行上方"就变成了屏幕顶部，按钮离键盘隔了大半屏，
 * 拇指够不到，得先抬手。
 *
 * 现在改成**贴着键盘上沿**：键盘弹起时 `viewportBottom` 就是键盘的上边缘
 * （见文件头：visualViewport 变矮后的下边），
 * `viewportBottom - height - gap` 就是键盘正上方那一格。这也正是用户要的位置
 * ——按钮落在拇指自然停留的区域。
 *
 * 唯一的例外：这个位置如果会**盖住正在输入的那一行**，就退回输入行上方。
 * 不是保守，是因为盖住输入的代价更大：光标和正在打的字被挡住，用户不知道
 * 自己打到哪了。两个目标冲突时，先保"能看见自己在打什么"。
 */
export function softKbConfirmTop(input: {
  /** 当前输入行的上/下边（视口坐标） */
  anchorTop: number
  anchorBottom: number
  /** 可视区域上下边（键盘弹起时 visualViewport 才是真正能看到的那块） */
  viewportTop: number
  viewportBottom: number
  height?: number
  gap?: number
}): number {
  const height = input.height ?? SOFT_KB_CONFIRM_HEIGHT
  const gap = input.gap ?? SOFT_KB_CONFIRM_GAP
  if (!Number.isFinite(input.anchorTop) || !Number.isFinite(input.anchorBottom)) return 0

  const minTop = input.viewportTop + gap
  const maxTop = input.viewportBottom - height - gap
  // 可视区比按钮还矮（横屏 + 键盘 + 极小的 Viewport）：已经无处可放，
  // 贴着可视区上沿，至少还在屏幕里。
  if (maxTop < minTop) return Math.round(minTop)

  // 目标：键盘正上方
  const nearKeyboard = maxTop
  const coversRow =
    nearKeyboard < input.anchorBottom && nearKeyboard + height > input.anchorTop
  if (!coversRow) return Math.round(nearKeyboard)

  // 会盖住输入行 → 退到输入行上方，仍夹在可视区内
  const above = input.anchorTop - height - gap
  return Math.round(Math.max(minTop, Math.min(above, maxTop)))
}

/**
 * 是否显示「确认」。
 *
 * 只看三件事：触屏 / 正在输入态 / 有聚焦的格子。
 * **刻意不看键盘高度** —— 安卓上拿不到可靠的键盘高度（见文件头注释），
 * 拿它当开关的结果就是"该显示时什么都不显示"。
 */
export function shouldShowSoftKbConfirm(input: {
  touchPrimary: boolean
  hasFocusedSlot: boolean
  acceptingInput: boolean
}): boolean {
  return input.touchPrimary && input.hasFocusedSlot && input.acceptingInput
}
