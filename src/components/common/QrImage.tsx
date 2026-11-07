"use client"

import Image from "next/image"
import { cn } from "@/lib/utils"

interface Props {
  src: string
  alt: string
  /** 显示边长（px）。原图不缩放取档，单纯用 CSS 定尺寸。 */
  size: number
  className?: string
}

/**
 * 二维码图片本体。
 *
 * 为什么是 `<img>` 而不是背景图：微信 / iOS 的长按「识别二维码」「保存图片」
 * 只对真实的 img 元素生效，background-image 长按没有任何反应。
 *
 * 为什么不交给 next/image 优化：二维码是黑白模块图，缩放重采样会让模块边缘
 * 发虚，直接影响识别率；原图只有十几 KB，这点流量不值得省。
 *
 * 白底是刻意的：深色主题下二维码仍需白底 + 安静区才能扫出来。
 */
export function QrImage({ src, alt, size, className }: Props) {
  return (
    <Image
      src={src}
      alt={alt}
      width={size}
      height={size}
      unoptimized
      style={{ width: size, height: size }}
      className={cn(
        "block rounded-xl border border-border bg-white object-contain",
        className
      )}
    />
  )
}
