"use client"

import type { ReactNode } from "react"
import { MIMI_ASSET_V } from "@/components/layout/MimiCat"

/**
 * 精致单色线性猫头 SVG（替代各系统渲染不统一的 🐱 emoji）。
 * 跟随 currentColor，自动适配深浅色主题与品牌蓝。
 */
export function CatHeadIcon({
  size = 16,
  className,
}: {
  size?: number
  className?: string
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      {/* 猫耳 + 头部轮廓 */}
      <path d="M5 10.5V5.2c0-.7.8-1.1 1.4-.6L10 7.4a7.8 7.8 0 0 1 4 0l3.6-2.8c.6-.5 1.4-.1 1.4.6v5.3c0 4.6-3.1 8-7 8s-7-3.4-7-8Z" />
      {/* 眼睛 */}
      <circle cx="9.4" cy="12" r="0.9" fill="currentColor" stroke="none" />
      <circle cx="14.6" cy="12" r="0.9" fill="currentColor" stroke="none" />
      {/* 鼻尖与微笑 */}
      <path d="M11 14.3h2l-1 1-1-1Z" fill="currentColor" stroke="none" />
      <path d="M9.6 15.8c.8.8 1.6.9 2.4.1.8.8 1.6.7 2.4-.1" strokeWidth="1.5" />
    </svg>
  )
}

/**
 * 精致单色猫爪印 SVG（用于打卡日历水印、进度条彩蛋、成就徽标）。
 * 跟随 currentColor，低透明度叠加不抢主体视线。
 */
export function CatPawIcon({
  size = 14,
  className,
}: {
  size?: number
  className?: string
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="currentColor"
      className={className}
      aria-hidden="true"
    >
      {/* 四颗小肉垫 */}
      <ellipse cx="6.2" cy="10.2" rx="2.1" ry="2.7" transform="rotate(-18 6.2 10.2)" />
      <ellipse cx="10.1" cy="7.1" rx="2" ry="2.7" transform="rotate(-6 10.1 7.1)" />
      <ellipse cx="14.3" cy="7.1" rx="2" ry="2.7" transform="rotate(6 14.3 7.1)" />
      <ellipse cx="18" cy="10.2" rx="2.1" ry="2.7" transform="rotate(18 18 10.2)" />
      {/* 主肉垫 */}
      <path d="M12 11.6c-2.9 0-5.4 2.3-5.4 4.8 0 1.8 1.3 3 3 3 1 0 1.7-.4 2.4-.4s1.4.4 2.4.4c1.7 0 3-1.2 3-3 0-2.5-2.5-4.8-5.4-4.8Z" />
    </svg>
  )
}

export type MimiMood = "sleep" | "sit" | "awake" | "back"

const MIMI_STATIC_MAP: Record<MimiMood, string> = {
  sleep: `/mimi/mimi-sleep-static.png${MIMI_ASSET_V}`,
  sit: `/mimi/mimi-sit-static.png${MIMI_ASSET_V}`,
  awake: `/mimi/mimi-awake-static.png${MIMI_ASSET_V}`,
  back: `/mimi/mimi-awake-back.webp${MIMI_ASSET_V}`,
}

/**
 * 统一的小咪空状态陪伴组件：用于生词本空、错题本清空、通知收件箱空等情绪拐点。
 * 克制柔和，自动适配深浅色主题。
 */
export function MimiEmptyState({
  mood = "sleep",
  title,
  description,
  compact = false,
  action,
  className,
}: {
  mood?: MimiMood
  title: string
  description?: string
  compact?: boolean
  action?: ReactNode
  className?: string
}) {
  return (
    <div
      className={`flex flex-col items-center justify-center text-center ${
        compact ? "py-7 px-4 gap-2" : "py-12 px-5 gap-2.5"
      }${className ? ` ${className}` : ""}`}
    >
      <img
        src={MIMI_STATIC_MAP[mood]}
        alt=""
        aria-hidden="true"
        className={`${compact ? "h-12" : "h-16"} w-auto select-none opacity-90 drop-shadow-sm`}
        loading="lazy"
      />
      <p
        className={`${
          compact ? "text-xs" : "text-sm"
        } font-semibold text-foreground/85`}
      >
        {title}
      </p>
      {description ? (
        <p className="max-w-xs text-xs leading-relaxed text-muted-foreground">
          {description}
        </p>
      ) : null}
      {action ? <div className="mt-2">{action}</div> : null}
    </div>
  )
}
