"use client"

import { useMemo, useState } from "react"
import { createPortal } from "react-dom"
import { Check, Copy, Download, Loader2, X } from "lucide-react"
import { toast } from "sonner"
import { BRAND } from "@/lib/brand"
import { INVITE_REGISTER_DAYS, INVITE_REGISTER_INVITER_DAYS } from "@/lib/invite-rules"
import { INVITE_POSTER, buildInvitePosterSvg, posterFileName } from "@/lib/invite-poster"

/**
 * 「邀请好友」海报弹窗。
 *
 * 2026-11 用户要求：点分享不再直接复制链接，而是先弹一张海报 —— 中间是专属二维码
 * （二维码正中放本人的头像），下面是复制邀请链接，另外可以保存图片。
 *
 * 两个技术选择，改之前先读：
 *
 * 1. **海报是 SVG，不是 canvas 手绘。** 版式只在 lib/invite-poster.ts 里写一份：
 *    内联渲染当预览、栅格化成 PNG 保存，一遍版式两处复用，不会出现
 *    「预览好看、存下来错位」。而且纯字符串能在 Node 里断言（见对应单测）。
 *
 * 2. **预览用内联 SVG，保存时才转 data URL。** 关键差别：`<img src="data:image/svg+xml…">`
 *    里的 SVG **取不到外链图片**（头像会丢），而内联 SVG 能正常加载站内路径。
 *    所以预览直接内联；保存前把头像 / 图标 fetch 成 data URL 重新拼一份，
 *    再画进 canvas —— 这样 canvas 不跨域、toBlob 不会抛安全错误。
 *
 * 头像必须落在二维码正中：纠错等级在 lib 里固定 H（30%），头像直径取二维码边长
 * 的 22%，这是「盖得住又不影响扫码」的常见占比。把头像调大或把纠错降级前，
 * 请先用真机扫一次。
 */
export function SharePosterModal({
  open,
  onClose,
  inviteCode,
  avatar,
  name,
  background = null,
}: {
  open: boolean
  onClose: () => void
  /** 用户的专属邀请码；还没拿到时退化成站点首页链接，不阻塞弹窗 */
  inviteCode: string | null
  /** 用户头像（data:image 或站内默认头像路径） */
  avatar: string | null
  /** 昵称，用于「来自 X 的邀请」 */
  name: string | null
  /** 风景背景图（站内路径或 data URL）；null 时退回渐变底 */
  background?: string | null
}) {
  const [copied, setCopied] = useState(false)
  const [saving, setSaving] = useState(false)

  const link = useMemo(() => {
    if (typeof window === "undefined") return ""
    const origin = window.location.origin
    return inviteCode ? `${origin}/ref/${inviteCode}` : origin
  }, [inviteCode])

  // 预览：直接内联（头像走站内路径也能显示），不做任何请求
  const posterSvg = useMemo(
    () =>
      buildInvitePosterSvg({
        link: link || "https://typenow.cn",
        avatarSrc: avatar,
        iconSrc: "/brand/icon.png",
        inviterName: name,
        inviteCode,
        brandName: BRAND.nameZh,
        backgroundSrc: background,
      }),
    [link, avatar, name, inviteCode, background],
  )

  if (!open) return null

  async function handleCopy() {
    if (!link) return
    try {
      await navigator.clipboard.writeText(link)
    } catch {
      // 非安全上下文（http / 部分内嵌浏览器）下剪贴板 API 不可用，退回 execCommand
      const ta = document.createElement("textarea")
      ta.value = link
      ta.style.position = "fixed"
      ta.style.opacity = "0"
      document.body.appendChild(ta)
      ta.select()
      document.execCommand("copy")
      ta.remove()
    }
    toast.success("邀请链接已复制")
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  async function handleSave() {
    if (saving) return
    setSaving(true)
    try {
      // 保存前把图片换成 data URL：SVG 作为图片加载时不能取外链
      const [avatarData, iconData, bgData] = await Promise.all([
        toDataUrl(avatar),
        toDataUrl("/brand/icon.png"),
        toDataUrl(background),
      ])
      const svg = buildInvitePosterSvg({
        link: link || "https://typenow.cn",
        avatarSrc: avatarData,
        iconSrc: iconData,
        inviterName: name,
        inviteCode,
        brandName: BRAND.nameZh,
        backgroundSrc: bgData,
      })
      const blob = await rasterizeSvg(svg, 2)
      if (!blob) throw new Error("toBlob returned null")

      const objectUrl = URL.createObjectURL(blob)
      const a = document.createElement("a")
      a.href = objectUrl
      a.download = posterFileName(inviteCode)
      document.body.appendChild(a)
      a.click()
      a.remove()
      // 立刻 revoke 会让部分浏览器（Safari）下载中断，给 10s 缓冲
      setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000)
      toast.success("海报已保存")
    } catch (e) {
      console.error("[invite-poster] 保存失败:", e)
      toast.error("保存失败，可长按上方海报手动保存")
    } finally {
      setSaving(false)
    }
  }

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="flex max-h-[92dvh] w-full max-w-[420px] flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center justify-between px-5 pb-3 pt-5">
          <h3 className="text-lg font-bold text-card-foreground">邀请好友</h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            aria-label="关闭"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-6">
          {/*
            海报预览：内联 SVG（不是 <img>，否则头像取不到站内路径）。
            高度上限 46dvh：海报是 3:4 的竖版，手机上不压住「复制 / 保存」两个按钮；
            `[&>svg]` 那串是给内联 SVG 的尺寸规则（Tailwind v4 的任意变体）。
          */}
          <div
            className="overflow-hidden rounded-xl bg-muted shadow-lg ring-1 ring-black/5 [&>svg]:mx-auto [&>svg]:block [&>svg]:h-auto [&>svg]:max-h-[46dvh] [&>svg]:w-auto [&>svg]:max-w-full"
            // 内容是本仓库自己生成的 SVG 字符串，不含任何用户可控的 HTML
            dangerouslySetInnerHTML={{ __html: posterSvg }}
          />

          {/* 邀请链接 + 复制 */}
          <div className="mt-4 flex items-center gap-2 rounded-xl border border-border bg-muted/50 p-1.5 pl-3">
            <span className="min-w-0 flex-1 truncate text-[12px] text-muted-foreground">{link}</span>
            <button
              type="button"
              onClick={handleCopy}
              className="flex shrink-0 items-center gap-1 rounded-lg px-3 py-2 text-xs font-semibold text-white transition-opacity hover:opacity-90"
              style={{ background: "linear-gradient(135deg, #3b82f6, #6366f1)" }}
            >
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? "已复制" : "复制邀请链接"}
            </button>
          </div>

          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="mt-2.5 flex w-full items-center justify-center gap-2 rounded-xl border border-border bg-card py-2.5 text-sm font-semibold text-card-foreground transition-colors hover:bg-muted disabled:opacity-60"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
            {saving ? "正在生成图片…" : "保存海报"}
          </button>

          <p className="mt-3 text-center text-[11px] leading-relaxed text-muted-foreground">
            海报含你的专属二维码，发到群里或朋友圈，好友扫码即可注册
            <br />
            好友得 {INVITE_REGISTER_DAYS} 天体验会员，你得 {INVITE_REGISTER_INVITER_DAYS} 天 · 保存失败可长按上方海报
          </p>
        </div>
      </div>
    </div>,
    document.body,
  )
}

/**
 * 把地址转成 data URL。已经是 `data:` 的原样返回；
 * 站内路径（头像 / 品牌图标）走 fetch —— 同源，不会污染 canvas。
 */
async function toDataUrl(src: string | null): Promise<string | null> {
  if (!src) return null
  if (src.startsWith("data:")) return src
  try {
    const res = await fetch(src)
    if (!res.ok) return null
    const blob = await res.blob()
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result))
      reader.onerror = () => reject(reader.error)
      reader.readAsDataURL(blob)
    })
  } catch {
    return null
  }
}

/** SVG 字符串 → PNG Blob（scale=2 出 1500×2000，微信/相册里都够清晰）。 */
async function rasterizeSvg(svg: string, scale: number): Promise<Blob | null> {
  const svgUrl = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }))
  try {
    const img = new Image()
    img.src = svgUrl
    // decode() 比 onload 更可靠：等 SVG 里的图片也解码完成
    await img.decode()
    const canvas = document.createElement("canvas")
    canvas.width = INVITE_POSTER.width * scale
    canvas.height = INVITE_POSTER.height * scale
    const ctx = canvas.getContext("2d")
    if (!ctx) return null
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    return await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"))
  } finally {
    URL.revokeObjectURL(svgUrl)
  }
}
