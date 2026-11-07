"use client"

import { useState, type ReactNode } from "react"
import { ContactModal } from "@/components/auth/ContactModal"

interface Props {
  className?: string
  children?: ReactNode
}

/**
 * 「联系客服」文字入口。
 *
 * 为什么需要它：`ContactModal` 是客户端组件，而两个落地页（`/` 与 `/classic`）
 * 都是 Server Component，没法直接挂 `onClick`。抽这个薄壳，落地页与将来的任何
 * 服务端页面都能一行接入，且**不需要**为此新开一个 `/contact` 路由 ——
 * 多一次跳转只是多一次流失，二维码就地弹出才是最短路径。
 *
 * 不用 `<a href>`：它不导航，只开弹窗。浏览器默认按钮样式（灰底、边框、字体）
 * 由 Tailwind preflight 复位，传进来的 className 直接决定外观，视觉上与旁边的
 * 链接完全一致（见两处页脚的调用）。
 */
export function ContactLink({ className, children = "联系客服" }: Props) {
  const [open, setOpen] = useState(false)

  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>
        {children}
      </button>
      <ContactModal open={open} onClose={() => setOpen(false)} />
    </>
  )
}
