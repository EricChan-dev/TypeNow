"use client"

import { useEffect, useState } from "react"
import { PORTRAIT_MEDIA_QUERY } from "@/lib/desktop-only"
import "./orientation-hint.css"

const DISMISS_KEY = "orientation-hint-dismissed"

function todayStamp() {
  return new Date().toDateString()
}

/**
 * 练习页横屏提示（手机/平板竖屏 + 触屏主设备时显示）。
 *
 * 练习界面（听写/口语/拼图/学习/指法共用一套 `.practice-shell` 外壳）按宽屏
 * 设计，竖屏时打字区被压得又窄又挤 —— 用户要求练习页在手机/pad 上默认横屏。
 *
 * 实现口径：
 *  · 只对触屏主设备提示（`(hover: none) and (pointer: coarse)`），桌面窄窗口不打扰；
 *  · 只在竖屏时显示，转成横屏自动消失（matchMedia 监听，不轮询）；
 *  · 浏览器不能替用户强制旋转（iOS Safari 没有 orientation.lock，Android 也要先
 *    fullscreen 才允许锁向，强上会打断进入练习的流程），所以用「可关闭的提示层」
 *    承担：点「仍要竖屏练习」当天不再提示（sessionStorage 按日期记，次日重新提示）。
 *
 * 挂载点：/home/learn/[courseId]/page.tsx 与 /home/review/session/page.tsx
 * （都是 fixed inset-0 的沉浸页，提示层 fixed 覆盖在其上，z-index 取 999）。
 */
export function OrientationHint() {
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    if (!window.matchMedia("(hover: none) and (pointer: coarse)").matches) return
    try {
      if (sessionStorage.getItem(DISMISS_KEY) === todayStamp()) return
    } catch {
      /* 隐私模式读不到就当作没关过 */
    }

    const mq = window.matchMedia(PORTRAIT_MEDIA_QUERY)
    const sync = () => setVisible(mq.matches)
    sync()
    mq.addEventListener("change", sync)
    return () => mq.removeEventListener("change", sync)
  }, [])

  function dismiss() {
    try {
      sessionStorage.setItem(DISMISS_KEY, todayStamp())
    } catch {
      /* 存不进去就算了：本次会话内 state 已经关掉 */
    }
    setVisible(false)
  }

  if (!visible) return null
  return (
    <div className="orientation-hint" role="alertdialog" aria-label="建议横屏使用">
      <div className="orientation-hint-card">
        <div className="orientation-hint-icon" aria-hidden>
          📱
        </div>
        <p className="orientation-hint-title">建议横屏使用</p>
        <p className="orientation-hint-desc">
          练习界面按横屏设计，旋转设备后句子更完整、打字区更大。
        </p>
        <button type="button" className="orientation-hint-btn" onClick={dismiss}>
          仍要竖屏练习
        </button>
      </div>
    </div>
  )
}
