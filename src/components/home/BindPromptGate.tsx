"use client"

/**
 * /home 上的手机号绑定软引导。
 *
 * 服务对象是**微信 OAuth 回调**那一路的用户：他们在手机微信里点授权登录，
 * 没有扫码、也就没有登录页上的绑定弹窗；回调发现账号没手机号，会带上
 * `?bind_prompt=1` 进站（见 api/auth/wechat/callback），这里据此弹一次
 * WeChatBindModal。
 *
 * 为什么只看 URL 参数、不做"每次进站都弹"：
 *   · 引导最自然的时刻是**刚登录** —— 用户刚完成一步操作，多看一句话不突兀；
 *   · 之后每次进站都弹是骚扰，会把"软引导"做成"软拦截"（用户 m03647 明确
 *     反对过全局弹窗）；
 *   · 想补绑的人随时能从 /home/settings 的「账号安全」进 —— 那里本来就有
 *     一套完整的绑定表单（SettingsClient）。
 *
 * `enabled` 由服务端 layout 算好传入（已登录 && 没有手机号 && 非 dev 旁路）：
 * 手机号在 session 里，客户端拿不到，也不该为此多发一次请求。
 */

import { useEffect, useState } from "react"
import { useSearchParams } from "next/navigation"
import { WeChatBindModal } from "@/components/auth/WeChatBindModal"

export function BindPromptGate({ enabled }: { enabled: boolean }) {
  const searchParams = useSearchParams()
  const [open, setOpen] = useState(false)

  useEffect(() => {
    if (!enabled) return
    if (searchParams.get("bind_prompt") !== "1") return
    // 参数消费掉就清掉：刷新/分享链接时不该再弹一次，
    // 也避免带着一个无意义的参数在站内跳来跳去。
    const url = new URL(window.location.href)
    url.searchParams.delete("bind_prompt")
    window.history.replaceState({}, "", url.toString())
    // 下一拍再弹：首屏先画完，避免进站第一帧就被遮罩盖住；也避开
    // 「在 effect 里同步 setState」的级联渲染（react-hooks/set-state-in-effect）。
    const timer = window.setTimeout(() => setOpen(true), 0)
    return () => window.clearTimeout(timer)
  }, [enabled, searchParams])

  return (
    <WeChatBindModal
      open={open}
      onClose={() => setOpen(false)}
      source="home_entry"
      afterBindPath="/home"
    />
  )
}
