"use client"

/**
 * 助教头像。
 *
 * 为什么还留着 emoji 兜底：catalog 里 `avatarImage` 是可选的。新加一位老师时
 * 可以先只写 emoji 上线，图晚几天补——调用方不用判断「有没有图」。
 *
 * 说话态用一圈呼吸光晕，而不是做口型：静态图配 TTS 时嘴不动本来就会出戏，
 * 光晕传达的是「她在说」而不是「她在动嘴」，成本为零也不会崩。
 */

import { cn } from "@/lib/utils"
import type { TalkPersona } from "@/lib/ai-talk/types"

interface PersonaAvatarProps {
  persona: TalkPersona
  size?: "sm" | "md" | "lg"
  /** 正在朗读时给一圈呼吸光晕 */
  speaking?: boolean
  /**
   * 正在「打」这一句：比朗读更快的波纹。
   *
   * 和 `speaking` 分开是因为两种状态会同时出现（自动朗读 + 打字动画），
   * 用同一个类名会让后渲染的那个把前一个的动画盖掉。
   */
  typing?: boolean
  className?: string
}

const SIZE_CLASS = { sm: "at-avatar-sm", md: "", lg: "at-avatar-lg" } as const

export function PersonaAvatar({
  persona,
  size = "md",
  speaking = false,
  typing = false,
  className,
}: PersonaAvatarProps) {
  if (!persona.avatarImage) {
    return (
      <span className={cn("at-avatar", SIZE_CLASS[size], typing && "is-typing", className)}>
        {persona.avatar}
      </span>
    )
  }

  return (
    <span
      className={cn(
        "at-avatar at-avatar-photo",
        SIZE_CLASS[size],
        speaking && "is-speaking",
        typing && "is-typing",
        className,
      )}
    >
      {/* 30–38px 的头像走 next/image 要多一层 loader 与 srcset，收益为负 */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={persona.avatarImage} alt="" loading="lazy" decoding="async" />
    </span>
  )
}
