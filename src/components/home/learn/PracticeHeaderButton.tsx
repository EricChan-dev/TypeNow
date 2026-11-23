"use client"

import type { ReactNode } from "react"

import { cn } from "@/lib/utils"

interface PracticeHeaderButtonProps {
  /** 既有选择器/探测脚本依赖的 id（如 settingsTriggerBtn），能保留就保留。 */
  id?: string
  /** 宽屏显示的文字；窄屏与沉浸态由 CSS 收掉，只留图标。 */
  label: string
  icon: ReactNode
  onClick: () => void
  /**
   * 开关型按钮的当前状态：传了就渲染成「按下」态（aria-pressed + 高亮底），
   * 不传则是纯动作按钮（反馈/设置/常见问题）。
   */
  pressed?: boolean
  title?: string
  ariaLabel?: string
  className?: string
}

/**
 * 练习页顶栏统一按钮。
 *
 * 句子页与视频页此前各长一套：句子页是「图标 + 文字」的文字按钮，视频页
 * 还有 role="switch" 的滑块和裸字符按钮。2026-11 用户要求两页右上角统一：
 * 宽屏文字按钮、选中即按下态、窄屏/沉浸态只留图标。
 *
 * 只做按钮本身，不决定顺序 —— 两页的控制条内容不一样，顺序留在各自页面里。
 */
export function PracticeHeaderButton({
  id,
  label,
  icon,
  onClick,
  pressed,
  title,
  ariaLabel,
  className,
}: PracticeHeaderButtonProps) {
  return (
    <button
      type="button"
      id={id}
      className={cn("header-icon-btn", className)}
      {...(pressed === undefined ? {} : { "aria-pressed": pressed })}
      title={title ?? label}
      aria-label={ariaLabel ?? label}
      onClick={onClick}
    >
      <span className="header-icon-btn-glyph" aria-hidden="true">
        {icon}
      </span>
      <span className="header-icon-btn-label">{label}</span>
    </button>
  )
}
