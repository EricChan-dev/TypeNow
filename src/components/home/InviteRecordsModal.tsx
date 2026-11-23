"use client"

import { useEffect, useState } from "react"
import { createPortal } from "react-dom"
import { X, Link2 } from "lucide-react"
import { toast } from "sonner"
import { INVITE_REGISTER_DAYS } from "@/lib/invite-rules"

/**
 * 「邀请记录」弹窗：普通用户查看邀请了谁、攒了多少天。
 *
 * 背景（2026-10-21 用户提问）：邀请奖励双轨（好友注册 TA 得体验会员、你得 1 天；
 * 首购你再得天数）早就上线，但普通用户只有一张「复制链接」卡，没有任何入口
 * 看到邀请结果 —— 站内通知又把人往 /home/partner（合伙人门控页）引。
 * 本弹窗挂在首页分享卡上，补上这个闭环。
 *
 * 与 CheckoutModal 同理必须 portal 到 body：分享卡在 .anim-card（transform
 * 动画）内，就地渲染会被低层级层叠上下文压住，侧边栏会盖在遮罩上。
 * 仅在 open=true（用户点击后）才渲染，SSR 不会执行 portal 代码。
 */

interface InviteRecordsData {
  inviteCode: string | null
  proExpires: string | null
  daysEarned: number
  invitedUsers: {
    name: string
    avatar: string | null
    registeredAt: string
    rewardDays: number
  }[]
}

export function InviteRecordsModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [data, setData] = useState<InviteRecordsData | null>(null)
  const [loading, setLoading] = useState(false)
  const [inviteLink, setInviteLink] = useState("")
  const [linkCopied, setLinkCopied] = useState(false)

  useEffect(() => {
    if (!open) return
    let alive = true
    setLoading(true)
    fetch("/api/invite/records")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (alive) setData(d) })
      .catch(() => null)
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [open])

  // 链接在 effect 里拼：弹窗 portal 到 body，首屏没有 origin，render 期取会不一致。
  useEffect(() => {
    setInviteLink(data?.inviteCode ? `${window.location.origin}/ref/${data.inviteCode}` : "")
  }, [data?.inviteCode])

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(inviteLink)
      toast.success("邀请链接已复制")
      setLinkCopied(true)
      window.setTimeout(() => setLinkCopied(false), 1600)
    } catch {
      toast.error("复制失败，长按链接手动复制")
    }
  }

  if (!open || typeof document === "undefined") return null

  const fmtDate = (iso: string) => new Date(iso).toLocaleDateString("zh-CN")
  const users = data?.invitedUsers ?? []

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-[420px] max-h-[80dvh] overflow-y-auto rounded-t-2xl sm:rounded-2xl bg-card border border-border shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 头部 */}
        <div className="sticky top-0 flex items-center justify-between bg-card px-5 pt-5 pb-3">
          <h3 className="text-lg font-bold text-card-foreground">邀请记录</h3>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
            aria-label="关闭"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="px-5 pb-6">
          {/* 汇总：邀请人数 / 累计天数 / 到期时间 */}
          <div className="grid grid-cols-3 gap-2 mb-4">
            <div className="rounded-xl bg-muted/60 border border-border px-2 py-3 text-center">
              <div className="text-xl font-extrabold text-card-foreground">{data ? users.length : "—"}</div>
              <div className="text-[11px] text-muted-foreground mt-0.5">已邀请好友</div>
            </div>
            <div className="rounded-xl bg-muted/60 border border-border px-2 py-3 text-center">
              <div className="text-xl font-extrabold text-cyan-700">{data ? `+${data.daysEarned}` : "—"}</div>
              <div className="text-[11px] text-muted-foreground mt-0.5">累计获得天数</div>
            </div>
            <div className="rounded-xl bg-muted/60 border border-border px-2 py-3 text-center">
              <div className="text-xl font-extrabold text-card-foreground">
                {data?.proExpires ? fmtDate(data.proExpires) : "—"}
              </div>
              <div className="text-[11px] text-muted-foreground mt-0.5">会员有效期至</div>
            </div>
          </div>

          {/* 邀请链接（2026-11）：链接是邀请的主路径，二维码只能贴微信/私聊，
              小红书等平台还明令禁止。这里原来只写「复制上方链接」，
              可弹窗里根本没有链接 —— 顺手把这个悬空指路也补实。 */}
          {inviteLink && (
            <div className="rounded-xl border border-cyan-200 bg-cyan-50/60 px-3 py-2.5 mb-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-muted-foreground">
                  你的专属邀请链接
                </span>
                <button
                  type="button"
                  onClick={copyLink}
                  className="inline-flex items-center gap-1 rounded-full bg-cyan-600 px-2.5 py-1 text-[11px] font-semibold text-white active:translate-y-px"
                >
                  <Link2 className="h-3 w-3" />
                  {linkCopied ? "已复制" : "复制链接"}
                </button>
              </div>
              <code className="mt-1.5 block break-all font-mono text-[11.5px] leading-relaxed text-cyan-700">
                {inviteLink}
              </code>
            </div>
          )}

          {/* 规则提示（2026-11 起首购只奖励邀请者，被邀请人不再叠送天数） */}
          <p className="text-xs text-muted-foreground leading-relaxed mb-4">
            好友通过你的链接注册，TA 立得 {INVITE_REGISTER_DAYS} 天体验会员；
            TA 首次购买会员，你作为邀请人可获得会员天数奖励。
          </p>

          {/* 记录列表 */}
          {loading ? (
            <div className="py-10 text-center text-sm text-muted-foreground">加载中…</div>
          ) : users.length === 0 ? (
            <div className="py-10 text-center text-sm text-muted-foreground leading-relaxed">
              还没有好友通过你的链接注册
              <br />
              复制上方链接，邀请好友一起学英语吧～
            </div>
          ) : (
            <ul className="divide-y divide-border">
              {users.map((u, i) => (
                <li key={`${u.registeredAt}-${i}`} className="flex items-center gap-3 py-3">
                  {u.avatar ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={u.avatar} alt="" className="h-9 w-9 rounded-full object-cover shrink-0" />
                  ) : (
                    <div className="h-9 w-9 rounded-full bg-muted flex items-center justify-center text-sm font-semibold text-muted-foreground shrink-0">
                      {u.name.slice(0, 1)}
                    </div>
                  )}
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-medium text-card-foreground truncate">{u.name}</div>
                    <div className="text-xs text-muted-foreground mt-0.5">{fmtDate(u.registeredAt)} 注册</div>
                  </div>
                  {u.rewardDays > 0 && (
                    <span className="shrink-0 rounded-full bg-cyan-50 border border-cyan-200 text-cyan-700 text-xs font-semibold px-2.5 py-1">
                      +{u.rewardDays} 天
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>,
    document.body,
  )
}
