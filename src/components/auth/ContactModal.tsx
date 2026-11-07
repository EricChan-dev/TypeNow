"use client"

import { useEffect, useState } from "react"
import Image from "next/image"
import { X, MessageCircle, Download } from "lucide-react"
import { cn } from "@/lib/utils"
import { BRAND } from "@/lib/brand"

interface Props {
  open: boolean
  onClose: () => void
  /** 从哪个通道打开：页脚的「公众号」码点进来时直接落在公众号页签。 */
  initialChannel?: ContactChannel
}

/**
 * 「联系我们」二维码弹窗（客服 / 公众号两个通道）。
 *
 * ── 历史 ────────────────────────────────────────────────────────────────────
 * 全站此前**没有任何可用的客服入口**：登录页那句「请联系客服」指向
 * `/privacy#contact`，而隐私政策第 9 节没有 `id="contact"`，点下去只是把用户
 * 丢到政策页顶部，等于死链。第一版弹窗只有 `/wechat-oa.jpeg` 一张公众号码，
 * 注释里写明了「标签要诚实」——不把公众号伪装成客服专线。
 *
 * 2026-11 拿到企业微信「微信客服」的官方二维码（`/wechat-kf.png`，从后台导出的
 * 客服卡片裁掉了标题与绿底，只留方形码 + 安静区，见 git 记录），这份弹窗才
 * 第一次有了**真正的客服入口**：扫码后直接进会话，客户不用加好友。
 *
 * ── 为什么是「页签 + 一张码」而不是两张码上下排 ──────────────────────────────
 * 两张 200px 的码竖排会把弹窗顶到 600px 以上，手机上要滚动才能看全，而滚动区里
 * 的二维码很容易被截一半——截一半的码扫不出来，比没有更糟。改成两个页签后
 * 任何时候都只有一张码，尺寸足够（200px），弹窗高度稳定。
 *
 * 公众号仍然保留：账号注销、金币/会员异常这些事一直是从公众号留言处理的，
 * 不能因为上了客服就把老通道删掉。
 */
export type ContactChannel = "kf" | "oa"

const CHANNELS: Record<
  ContactChannel,
  { src: string; alt: string; title: string; desc: string }
> = {
  kf: {
    src: "/wechat-kf.png",
    alt: "微信客服二维码",
    title: "微信扫码，直接和客服对话",
    desc: "企业微信客服，扫完就能发消息，不用加好友。",
  },
  oa: {
    src: "/wechat-oa.jpeg",
    alt: `${BRAND.lockup}公众号二维码`,
    title: `关注「${BRAND.lockup}」公众号`,
    desc: "关注后在公众号里直接留言，账号注销、金币与会员异常也从这里处理。",
  },
}

const TABS: { value: ContactChannel; label: string }[] = [
  { value: "kf", label: "微信客服" },
  { value: "oa", label: "公众号" },
]

/**
 * 关闭时不渲染内部面板、打开时重新挂载 —— 页签状态因此每次打开都回到「客服」。
 * 早先的写法是 `useEffect(() => { if (open) setChannel("kf") })`，会被
 * `react-hooks/set-state-in-effect` 判错（在 effect 里同步 setState 会多渲染一轮），
 * 而 remount 天然把 state 复位，既省一次渲染也不用再写复位逻辑。
 */
export function ContactModal({ open, onClose, initialChannel }: Props) {
  if (!open) return null
  return <ContactDialog onClose={onClose} initialChannel={initialChannel} />
}

function ContactDialog({
  onClose,
  initialChannel,
}: {
  onClose: () => void
  initialChannel?: ContactChannel
}) {
  const [channel, setChannel] = useState<ContactChannel>(initialChannel ?? "kf")

  // Esc 关闭。站内其它弹窗（CoinRulesModal 等）只支持点关闭按钮，
  // 这个弹窗会从登录页这个高频路径打开，顺手补上键盘退出。
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [onClose])

  const active = CHANNELS[channel]

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="contact-modal-title"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-[360px] max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-2xl shadow-2xl"
        style={{ background: "var(--card)", border: "1px solid var(--border)" }}
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="关闭"
          className="absolute top-4 right-4 text-foreground/30 hover:text-foreground/60 transition-colors"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="flex flex-col items-center px-6 pt-8 pb-4 gap-2">
          <div
            className="w-14 h-14 rounded-full flex items-center justify-center mb-1"
            style={{ background: "rgba(37,99,235,0.12)" }}
          >
            <MessageCircle className="h-6 w-6 text-[#2563eb]" aria-hidden />
          </div>
          <h2
            id="contact-modal-title"
            className="text-[18px] font-bold text-foreground"
          >
            联系我们
          </h2>
          <p className="text-sm text-muted-foreground text-center">
            遇到登录、支付或学习问题，都可以找我们
          </p>
        </div>

        {/* 通道页签：客服优先（默认），公众号次之 */}
        <div
          role="tablist"
          aria-label="联系方式"
          className="mx-6 mb-4 grid grid-cols-2 gap-1 rounded-xl bg-muted p-1"
        >
          {TABS.map((tab) => (
            <button
              key={tab.value}
              id={`contact-tab-${tab.value}`}
              type="button"
              role="tab"
              aria-selected={channel === tab.value}
              aria-controls="contact-qr-panel"
              onClick={() => setChannel(tab.value)}
              className={cn(
                "rounded-lg py-1.5 text-[13px] font-medium transition-colors",
                channel === tab.value
                  ? "bg-card text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div
          id="contact-qr-panel"
          role="tabpanel"
          aria-labelledby={`contact-tab-${channel}`}
          className="flex flex-col items-center px-6 pb-6 gap-3"
        >
          <div className="rounded-xl border border-border overflow-hidden bg-white p-2">
            {/* 二维码走原图：next/image 按 srcset 选档，200px 显示在 dpr2 下要 400px，
                会取到 640 档把 452px 的原图放大，模块边缘发虚、影响识别。 */}
            <Image
              src={active.src}
              alt={active.alt}
              width={200}
              height={200}
              unoptimized
              className="block h-[200px] w-[200px] object-contain"
            />
          </div>
          <p className="text-[13px] font-medium text-foreground/80 text-center">
            {active.title}
          </p>
          <p className="text-[12px] text-muted-foreground text-center leading-relaxed">
            {active.desc}
          </p>

          {/* 手机上长按图片就能「识别二维码 / 保存图片」，所以这里必须是真实 <img>
              （上面的 <Image unoptimized> 就是），不能换成背景图。
              保存按钮给桌面端和没有长按菜单的安卓浏览器兜底；同源图片，
              download 属性在 iOS Safari 13+ 也生效。 */}
          <div className="mt-1 flex flex-col items-center gap-1.5">
            <a
              href={active.src}
              download={active.src.split("/").pop()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-[12px] font-medium text-foreground/75 transition-colors hover:border-[var(--brand)] hover:text-[var(--brand)]"
            >
              <Download className="h-3.5 w-3.5" aria-hidden />
              保存图片
            </a>
            <span className="text-[11px] text-muted-foreground">
              手机上也可以长按二维码识别
            </span>
          </div>
        </div>
      </div>
    </div>
  )
}
