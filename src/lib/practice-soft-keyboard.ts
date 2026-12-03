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

/**
 * 是不是 iPad / iPhone（含 iPadOS 13+ 的「伪装成 Mac」）。
 *
 * 用途只有一个：软键盘把输入框顶出可视区时的兜底策略不同 ——
 * iPad Safari 只缩 visualViewport、不改 innerHeight，而且系统 caret reveal
 * 会被 `preventScroll` 和整页高度锁抵消，必须我们主动滚；安卓（小米平板等）
 * 本来就能把输入行滚到键盘上方，不能额外干预。
 *
 * iPadOS 13+ 的 Safari 默认发桌面 UA：platform 是 `MacIntel`，靠
 * `maxTouchPoints > 1` 与真 Mac 区分（真 Mac 的触控板不是 touch point）。
 */
export function isAppleTouchDevice(input: {
  userAgent: string
  platform: string
  maxTouchPoints: number
}): boolean {
  if (/iP(hone|ad|od)/i.test(input.userAgent)) return true
  return input.platform === "MacIntel" && input.maxTouchPoints > 1
}

/**
 * 软键盘是否已经展开。
 *
 * 只比 `visualViewport.height` 与 `window.innerHeight` 的差：iPad Safari 弹键盘时
 * 只缩可视视口、不改 innerHeight（见 `revealScrollDelta` 的坐标说明）；安卓走
 * `resizes-visual` 时同理。阈值取 120px，和 DictationPractice 里外壳锁的口径一致 ——
 * 浏览器工具栏/地址栏造成的几十 px 差不能被误判成键盘。
 */
export function isSoftKeyboardOpen(input: {
  innerHeight: number
  visualViewportHeight: number
  /** Android `resizes-content` 场景下的基准布局视口高度（键盘未弹起时的 innerHeight） */
  baselineInnerHeight?: number
  /** 当前视口宽度与基准宽度，用于排除横竖屏切换导致的高度变化 */
  innerWidth?: number
  baselineInnerWidth?: number
}): boolean {
  const {
    innerHeight,
    visualViewportHeight,
    baselineInnerHeight,
    innerWidth,
    baselineInnerWidth,
  } = input
  if (!Number.isFinite(innerHeight) || !Number.isFinite(visualViewportHeight)) return false
  if (innerHeight <= 0 || visualViewportHeight <= 0) return false
  if (visualViewportHeight < innerHeight - 120) return true
  if (
    typeof baselineInnerHeight === "number" &&
    Number.isFinite(baselineInnerHeight) &&
    baselineInnerHeight > 0
  ) {
    const orientationChanged =
      typeof innerWidth === "number" &&
      typeof baselineInnerWidth === "number" &&
      Number.isFinite(innerWidth) &&
      Number.isFinite(baselineInnerWidth) &&
      Math.abs(innerWidth - baselineInnerWidth) > 50
    if (!orientationChanged && baselineInnerHeight - innerHeight >= 120) {
      return true
    }
  }
  return false
}

/**
 * 换句后要不要自动聚焦输入框。
 *
 * 桌面（细指针）一直要；触屏默认不要 —— 程序化 focus 会把 iPad 的软键盘抬起来，
 * 用户没点格子却弹键盘，页面还会被顶。只有确认「这次练习在用实体键盘」时才
 * 在触屏上恢复自动聚焦：用户接实体键盘时，进下一句本该直接能打字，不该再点一下。
 *
 * 判定来源见 DictationPractice 的 `hardwareKeyboardRef`：软键盘未展开时收到
 * keydown = 实体键盘；软键盘一展开就降级回 false。
 */
export function shouldAutoFocusPracticeInput(input: {
  touchPrimary: boolean
  hardwareKeyboard: boolean
}): boolean {
  return !input.touchPrimary || input.hardwareKeyboard
}

/**
 * 让聚焦的输入框完整落在键盘上方，外壳需要向上滚多少 px。
 *
 * 返回正数 = 向上滚（内容上移），负数 = 向下滚；已经可见返回 0。
 * 上下都留 `margin`，避免输入框贴在可视区边缘（iOS 的光标气泡也会被裁）。
 *
 * 坐标口径：`rectTop/rectBottom` 来自 `getBoundingClientRect()`，是**布局视口**
 * 坐标；`viewportTop/viewportBottom` 必须传 visualViewport 的
 * `offsetTop / offsetTop + height`（再与 innerHeight 取交集）。键盘弹起时
 * 后者才是真正看得见的那块，直接用 innerHeight 会算出 0（iPad Safari 的
 * innerHeight 根本不变）。
 */
export function revealScrollDelta(input: {
  rectTop: number
  rectBottom: number
  viewportTop: number
  viewportBottom: number
  margin?: number
}): number {
  const { rectTop, rectBottom, viewportTop, viewportBottom } = input
  if (
    !Number.isFinite(rectTop) ||
    !Number.isFinite(rectBottom) ||
    !Number.isFinite(viewportTop) ||
    !Number.isFinite(viewportBottom)
  ) {
    return 0
  }
  const margin = input.margin ?? 16
  const bottomOverflow = rectBottom + margin - viewportBottom
  if (bottomOverflow > 0.5) return Math.ceil(bottomOverflow)
  const topOverflow = viewportTop + margin - rectTop
  if (topOverflow > 0.5) return -Math.ceil(topOverflow)
  return 0
}
