"use client"

import { useState } from "react"
import { ContactModal, type ContactChannel } from "@/components/auth/ContactModal"
import { QrImage } from "@/components/common/QrImage"

/**
 * 页脚二维码（客服 / 公众号）。
 *
 * 改版前「公众号」与「客服」两个格子指向**同一张图**（/wechat-oa.jpeg）——
 * 扫「客服」实际得到的是公众号，是一个会误导用户的假入口。那条约束的解法是
 * 「只渲染确实有独立图片的入口，缺图宁可不放」；2026-11 企业微信认证开通后
 * 拿到真正的客服码，才敢把两个都放出来：
 *
 *   · `/wechat-kf.png` —— 企业微信「微信客服」后台导出的客服卡片，裁掉了
 *     卡片上的标题文字与绿色底栏，只留 378×378 的方形码 + 安静区。
 *     **不要**直接把 700×908 的原始卡片塞进 100px 的格子：`object-cover`
 *     会把标题和绿底一起裁成半截，码本身也会被压小、扫不出来。
 *   · 顺序把「客服」放前面：它是这里唯一**能直接解决问题**的入口。
 *
 * 交互（2026-11 用户要求）：
 *   · hover 在格子**上方**弹出 188px 的大图 —— 不是把 96px 的图原地放大：
 *     两张码只隔 16px，原地放大 1.5 倍会盖住旁边那张，看起来像渲染错位。
 *   · 点击打开大图弹窗（手机上在弹窗里长按即可识别 / 保存）。
 *   · 触屏没有 hover，浮层用 `[@media(hover:none)]:hidden` 直接隐藏。
 *
 * 换码时只改 QR_CODES，别在 JSX 里加分支。
 */
const QR_CODES: { src: string; label: string; channel: ContactChannel }[] = [
  { src: "/wechat-kf.png", label: "微信客服", channel: "kf" },
  { src: "/wechat-oa.jpeg", label: "公众号", channel: "oa" },
]

export function FooterQrCodes() {
  const [open, setOpen] = useState<ContactChannel | null>(null)

  return (
    <>
      <div className="flex flex-wrap gap-4">
        {QR_CODES.map((qr) => (
          <div key={qr.label} className="group/qr relative flex flex-col items-center gap-2">
            <button
              type="button"
              onClick={() => setOpen(qr.channel)}
              aria-label={`${qr.label}二维码，点击查看大图`}
              className="cursor-zoom-in rounded-xl transition-shadow focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand)]/50"
            >
              <QrImage
                src={qr.src}
                alt={`${qr.label}二维码`}
                size={96}
                className="transition-shadow duration-200 group-hover/qr:shadow-lg group-hover/qr:ring-2 group-hover/qr:ring-[var(--brand)]/40"
              />
            </button>
            <span className="text-[12px] text-muted-foreground">{qr.label}</span>

            {/* hover 预览：往上弹，不盖住旁边那张码 */}
            <div
              className="pointer-events-none absolute bottom-full left-1/2 z-40 mb-3 flex w-[212px] -translate-x-1/2 translate-y-1 flex-col items-center rounded-2xl border border-border bg-card p-3 opacity-0 shadow-2xl transition-all duration-150 group-hover/qr:translate-y-0 group-hover/qr:opacity-100 group-focus-within/qr:translate-y-0 group-focus-within/qr:opacity-100 [@media(hover:none)]:hidden"
              aria-hidden
            >
              <QrImage src={qr.src} alt="" size={188} className="border-0" />
              <p className="mt-2 text-center text-[11px] text-muted-foreground">
                扫码直接{qr.channel === "kf" ? "和客服对话" : "关注公众号"}
              </p>
            </div>
          </div>
        ))}
      </div>
      <ContactModal
        open={open !== null}
        initialChannel={open ?? "kf"}
        onClose={() => setOpen(null)}
      />
    </>
  )
}
