/**
 * 浮层的视口定位（portal 出去的弹层用）。
 *
 * 抽成纯函数的原因：这类"按锚点算位置 + 越界夹回"的代码写在组件里就没法测，
 * 而它的 bug 都长一个样 —— 右侧越界时面板被视口裁掉一半，只有真机才看得见。
 * 这里把三个约束写成可断言的形式（见 __tests__/popover-position.test.ts）：
 *   1. 面板贴锚点左侧对齐；
 *   2. 右侧越界时左移，但不小于安全边距；
 *   3. up 用 bottom 反向锚定（面板底边贴锚点上方），down 用 top（贴锚点下方）。
 */

export interface AnchorRect {
  top: number
  bottom: number
  left: number
}

export interface Viewport {
  width: number
  height: number
}

export interface PanelPosition {
  left: number
  top?: number
  bottom?: number
}

export function panelPosition(
  anchor: AnchorRect,
  viewport: Viewport,
  {
    width,
    maxHeight,
    placement = "up",
    gap = 8,
    pad = 8,
  }: { width: number; maxHeight?: number; placement?: "up" | "down"; gap?: number; pad?: number },
): PanelPosition {
  const maxLeft = viewport.width - width - pad
  const left = Math.max(pad, Math.min(anchor.left, maxLeft))
  const verticalMax =
    typeof maxHeight === "number" && Number.isFinite(maxHeight) && maxHeight > 0
      ? Math.max(pad, viewport.height - pad - maxHeight)
      : Math.max(pad, viewport.height - pad)
  // up：面板底边在锚点上方 gap 处（用 bottom 计，锚点滚动时不会跳动），同时做纵向越界夹取
  if (placement === "up") {
    const rawBottom = viewport.height - anchor.top + gap
    const bottom = Math.max(pad, Math.min(rawBottom, verticalMax))
    return { left, bottom }
  }
  const rawTop = anchor.bottom + gap
  const top = Math.max(pad, Math.min(rawTop, verticalMax))
  return { left, top }
}
