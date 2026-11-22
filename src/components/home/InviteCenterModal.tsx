"use client"

import { useCallback, useEffect, useState } from "react"
import { toast } from "sonner"
import { Check, Copy, ImageIcon, Link2, Loader2, Users, X } from "lucide-react"
import { InviteRecordsModal } from "@/components/home/InviteRecordsModal"
import { SharePosterModal } from "@/components/home/SharePosterModal"
import { pickInvitePosterBackground } from "@/lib/invite-poster"
import { INVITE_REGISTER_DAYS } from "@/lib/invite-rules"
import { ATTRIBUTION_LABEL } from "@/lib/partner-rules"

/**
 * 「邀请中心」弹窗（2026-11，V1 版首页）。
 *
 * 用户口径：「邀请码作为一个入口，点击弹窗进行交互，而不是一个模块展示在首页」。
 *
 * 所以首页不再挂两块常驻模块：
 *   · `ReferralBindTrigger`（绑定邀请码的一行入口 + 表单）
 *   · `ShareCardA`（邀请海报 + 邀请记录）
 * 它们的能力全部收进这里 —— 顶栏一个「邀请码」按钮就是唯一入口，点开是这个弹窗：
 *   1. 我的邀请码（复制 / 生成海报 / 看邀请记录）
 *   2. 填好友的邀请码（未绑定时才出现；已绑定只留一行只读事实）
 *   3. 三条产品口径（不填也能用 / 只可绑一次 / 绑定后长期有效）
 *
 * 状态自取（`GET /api/invite/bind` 给 bound / inviterName / ownCode），
 * 不依赖父组件透传 —— 首页与个人设置页都能各自挂一份。
 */

interface BindStatus {
  bound: boolean
  inviterName: string | null
  ownCode: string | null
}

export function InviteCenterModal({
  open,
  onClose,
  avatar,
  name,
}: {
  open: boolean
  onClose: () => void
  avatar: string | null
  name: string | null
}) {
  const [status, setStatus] = useState<BindStatus | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const [code, setCode] = useState("")
  const [submitting, setSubmitting] = useState(false)
  const [copied, setCopied] = useState(false)
  /** 邀请链接（`/ref/<code>`）—— 分享主路径，二维码只是补位。 */
  const [inviteLink, setInviteLink] = useState("")
  const [linkCopied, setLinkCopied] = useState(false)
  const [recordsOpen, setRecordsOpen] = useState(false)
  const [posterOpen, setPosterOpen] = useState(false)
  // 每次打开随机一张风景背景（在事件里取，避免 render 期调用 Math.random）
  const [posterBackground, setPosterBackground] = useState<string | null>(null)

  const load = useCallback(() => {
    if (!open) return
    let alive = true
    fetch("/api/invite/bind")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: BindStatus) => {
        if (alive) {
          setStatus(d)
          setLoadFailed(false)
        }
      })
      .catch(() => {
        if (alive) setLoadFailed(true)
      })
    return () => {
      alive = false
    }
  }, [open])

  useEffect(() => load(), [load])

  const close = () => {
    if (submitting) return
    onClose()
  }

  const ownCode = status?.ownCode ?? null

  /*
    链接在 effect 里算，不在 render 期取 window：服务端渲染时没有 origin，
    直接算会导致首屏 hydration 前后文案不一致（弹窗在门户里，水合错误会整块崩）。
  */
  useEffect(() => {
    if (!ownCode) {
      setInviteLink("")
      return
    }
    setInviteLink(`${window.location.origin}/ref/${ownCode}`)
  }, [ownCode])

  const copyLink = async () => {
    if (!inviteLink) return
    try {
      await navigator.clipboard.writeText(inviteLink)
      setLinkCopied(true)
      toast.success("邀请链接已复制")
      window.setTimeout(() => setLinkCopied(false), 1600)
    } catch {
      toast.error("复制失败，请长按选择后手动复制")
    }
  }

  const copyCode = async () => {
    if (!ownCode) return
    try {
      await navigator.clipboard.writeText(ownCode)
      setCopied(true)
      toast.success("邀请码已复制")
      window.setTimeout(() => setCopied(false), 1600)
    } catch {
      toast.error("复制失败，请长按选择后手动复制")
    }
  }

  const submit = async () => {
    if (submitting) return
    const value = code.trim()
    if (!value) {
      toast.error("请输入邀请码")
      return
    }
    setSubmitting(true)
    try {
      const res = await fetch("/api/invite/bind", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: value }),
      })
      const body = (await res.json().catch(() => null)) as
        | { ok?: boolean; error?: string; code?: string; inviterName?: string | null }
        | null
      if (res.ok && body?.ok) {
        setStatus((prev) => ({
          bound: true,
          inviterName: body.inviterName ?? null,
          ownCode: prev?.ownCode ?? null,
        }))
        setCode("")
        toast.success("绑定成功，邀请关系已建立")
        return
      }
      // already_bound：本机状态过期，重新拉一次回到事实
      if (body?.code === "already_bound") {
        load()
      }
      toast.error(body?.error || "绑定失败，请稍后重试")
    } catch {
      toast.error("网络异常，请稍后重试")
    } finally {
      setSubmitting(false)
    }
  }

  if (!open) return null

  return (
    <>
      <div
        className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-sm"
        onClick={close}
      >
        <div
          className="hac-inv"
          onClick={(e) => e.stopPropagation()}
          role="dialog"
          aria-modal="true"
          aria-label="邀请中心"
        >
          <button type="button" className="hac-inv-close" onClick={close} aria-label="关闭">
            <X className="h-4 w-4" />
          </button>

          <h3 className="hac-inv-title">邀请好友一起学</h3>
          <p className="hac-inv-sub">
            把邀请码发给同学，双方各得 {INVITE_REGISTER_DAYS} 天体验会员。
          </p>

          {/* 我的邀请码 */}
          <div className="hac-inv-mine">
            <span className="hac-inv-mine-label">我的邀请码</span>
            <div className="hac-inv-mine-row">
              <b className="hac-inv-code">{ownCode ?? (loadFailed ? "获取失败" : "···")}</b>
              <button
                type="button"
                className="hac-inv-copy"
                onClick={copyCode}
                disabled={!ownCode}
              >
                {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? "已复制" : "复制"}
              </button>
            </div>
          </div>

          {/* 邀请链接 —— 分享主路径（2026-11 用户口径：「以邀请链接为主」）。
              二维码只能贴微信朋友圈/私聊，小红书等平台明令禁止二维码与站外链接，
              而链接能被转发、保存、稍后打开，所以链接在前、海报在后。 */}
          <div className="hac-inv-link">
            <div className="hac-inv-link-head">
              <span className="hac-inv-mine-label">我的邀请链接</span>
              <button
                type="button"
                className="hac-inv-link-copy"
                onClick={copyLink}
                disabled={!inviteLink}
              >
                {linkCopied ? <Check className="h-3.5 w-3.5" /> : <Link2 className="h-3.5 w-3.5" />}
                {linkCopied ? "已复制" : "复制链接"}
              </button>
            </div>
            <code className="hac-inv-link-url">
              {inviteLink || (loadFailed ? "获取失败" : "生成中…")}
            </code>
            <p className="hac-inv-link-note">
              发给同学或群里，点开注册就归到你名下 —— 不用先做海报。
            </p>
          </div>

          <div className="hac-inv-actions">
            <button
              type="button"
              className="hac-inv-btn hac-inv-btn--primary"
              onClick={() => {
                setPosterBackground(pickInvitePosterBackground())
                setPosterOpen(true)
              }}
            >
              <ImageIcon className="h-4 w-4" />
              生成邀请海报
            </button>
            <button
              type="button"
              className="hac-inv-btn"
              onClick={() => setRecordsOpen(true)}
            >
              <Users className="h-4 w-4" />
              邀请记录
            </button>
          </div>

          {/* 绑定好友的邀请码 */}
          <div className="hac-inv-bind">
            {status?.bound ? (
              <p className="hac-inv-bound">
                <Link2 className="h-3.5 w-3.5" />
                已绑定邀请人
                {status.inviterName ? <b> · {status.inviterName}</b> : null}
                <span>（绑定后不可更改）</span>
              </p>
            ) : (
              <>
                <span className="hac-inv-bind-label">有朋友分享过邀请码？</span>
                <div className="hac-inv-bind-row">
                  <input
                    value={code}
                    // 5 位数字码（见 lib/subscription 的 INVITE_CODE_LENGTH）
                    onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 5))}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") void submit()
                    }}
                    inputMode="numeric"
                    autoComplete="off"
                    placeholder="输入 5 位数字邀请码"
                    aria-label="邀请码"
                    className="hac-inv-input"
                  />
                  <button
                    type="button"
                    className="hac-inv-submit"
                    onClick={() => void submit()}
                    disabled={submitting || !code.trim()}
                  >
                    {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : "绑定"}
                  </button>
                </div>
              </>
            )}
          </div>

          <p className="hac-inv-rules">
            · 不填也能正常使用，不是门禁
            <br />· 每个账号<b>只能绑定一次</b>，绑定后不可更改
            <br />· 绑定后 <b>{ATTRIBUTION_LABEL}</b>，之后的付费不计入邀请
          </p>
        </div>
      </div>

      <InviteRecordsModal open={recordsOpen} onClose={() => setRecordsOpen(false)} />
      <SharePosterModal
        open={posterOpen}
        onClose={() => setPosterOpen(false)}
        inviteCode={ownCode}
        avatar={avatar}
        name={name}
        background={posterBackground}
      />
    </>
  )
}
