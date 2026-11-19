"use client"

/**
 * 后台是否处于移动端宽度（< lg，即 < 992px）。
 *
 * 为什么单独一个 hook 而不是各页自己 `Grid.useBreakpoint()`：
 * 需要这个判断的地方都是「antd 不做的响应式」——典型是 Table 的 `fixed: "right"`。
 * 判定口径一旦各写一份，就会出现「A 页在 991px 收起了固定列、B 页没收起」这种
 * 只在小屏上才发现的错位。
 *
 * 为什么首帧按「桌面」算：antd 的 `screens` 首帧是空对象，`lg` 为 undefined。
 * 把 undefined 当移动端会让桌面端先渲染一帧没有固定列的表格（可见的跳变）；
 * 反过来只影响移动端首帧的固定列，一帧后即修正，代价小得多。
 */
import { Grid } from "antd"

export function useAdminMobile(): boolean {
  const screens = Grid.useBreakpoint()
  return screens.lg === false
}
