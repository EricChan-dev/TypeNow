"use client"

import { useEffect } from "react"

/**
 * 把「布局视口下沿 − 可视区下沿」写进 CSS 变量 `--app-bottom-gap`。
 *
 * 为什么需要它：iOS 26 的 Safari / WKWebView 底部浮动工具条（Liquid Glass）
 * 是浮在页面之上的，`100dvh` / `position: fixed; bottom: 0` 仍按布局视口
 * 定位，于是底部固定元素会有半截落到工具条下面 —— `env(safe-area-inset-bottom)`
 * 只算 Home 指示条，算不到浏览器自己的工具条。
 *
 * 用 `visualViewport` 量两者的差，比硬编码工具条高度可靠（横竖屏、工具条
 * 收展都会变）。键盘弹起时这个差值会变成两三百，按键盘处理归零：底栏本来
 * 就会被键盘盖住，不该跟着键盘飞起来。
 */
const KEYBOARD_GAP = 120

export function useViewportBottomGap() {
  useEffect(() => {
    const vv = window.visualViewport
    if (!vv) return

    let raf = 0
    const apply = () => {
      raf = 0
      // 双指缩放时 visualViewport.height 会变小，此时不应顶起底部固定栏
      if (Number.isFinite(vv.scale) && vv.scale > 1.01) {
        document.documentElement.style.setProperty("--app-bottom-gap", "0px")
        return
      }
      const gap = window.innerHeight - (vv.offsetTop + vv.height)
      const px = gap > 0 && gap <= KEYBOARD_GAP ? Math.round(gap) : 0
      document.documentElement.style.setProperty("--app-bottom-gap", `${px}px`)
    }
    const schedule = () => {
      if (raf) return
      raf = window.requestAnimationFrame(apply)
    }

    apply()
    vv.addEventListener("resize", schedule)
    vv.addEventListener("scroll", schedule)
    window.addEventListener("resize", schedule)
    window.addEventListener("orientationchange", schedule)
    return () => {
      if (raf) window.cancelAnimationFrame(raf)
      vv.removeEventListener("resize", schedule)
      vv.removeEventListener("scroll", schedule)
      window.removeEventListener("resize", schedule)
      window.removeEventListener("orientationchange", schedule)
      document.documentElement.style.removeProperty("--app-bottom-gap")
    }
  }, [])
}
