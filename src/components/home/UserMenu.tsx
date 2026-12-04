"use client"

/**
 * 首页顶栏「用户信息 + 账户菜单」
 *
 * 2026-11 口径：账户类的动作（会员权益/升级、设置、客服、安装、退出）以前散在
 * 「会员条」和顶栏图标里，同一屏能看到两三个入口。现在统一收进这里 ——
 * 顶栏只留两块：左边是「头像 + 问候 + ▾」（点开本菜单），右边是「邀请码」入口。
 *
 * 功能一个没少：
 * - 会员信息（已开通）/ 获取会员权益（未开通）→ 父组件弹窗或跳会员页
 * - 设置 → 父组件的 SettingsModal
 * - 联系客服 → 父组件的 FeedbackModal
 * - 安装到桌面 → 父组件的 AddToDesktopModal
 * - 退出登录 → signOutAction（无论成败都跳首页）
 */

import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import {
  BookOpen,
  Building2,
  ChevronDown,
  Crown,
  ExternalLink,
  Headset,
  LogOut,
  Settings,
  Sparkles,
} from "lucide-react"
import { signOutAction } from "@/app/actions/auth"
import { memberTierLabel } from "@/lib/pricing"
import { hasUnreadRelease, markReleaseRead } from "@/lib/releases"
import { CORPORATE_PORTAL_URL } from "@/lib/site"
import type { MeData } from "@/components/home/home-a-utils"

export function UserMenu({
  me,
  greeting,
  onOpenMemberInfo,
  onOpenSettings,
  onOpenFeedback,
}: {
  me: MeData | null
  /** 「早上好」这类不带名字的问候语，名字由本组件拼 */
  greeting: string
  onOpenMemberInfo: () => void
  onOpenSettings: () => void
  onOpenFeedback: () => void
  /** @deprecated 保存桌面入口已收敛，保留可选签名兼容旧调用 */
  onOpenInstall?: () => void
}) {
  const [open, setOpen] = useState(false)
  const [unreadRelease, setUnreadRelease] = useState(false)
  const wrapRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    setUnreadRelease(hasUnreadRelease())
  }, [])

  // 点外面 / Esc 关闭。菜单只在 open 时挂监听，避免常年挂两个 document 事件。
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false)
    }
    document.addEventListener("mousedown", onDown)
    document.addEventListener("keydown", onKey)
    return () => {
      document.removeEventListener("mousedown", onDown)
      document.removeEventListener("keydown", onKey)
    }
  }, [open])

  const name = me?.name ?? "同学"
  const tier = me?.member_tier ?? "free"
  const isVip = tier !== "free"
  const close = () => setOpen(false)

  return (
    <div className="ha-id-wrap" ref={wrapRef}>
      <button
        type="button"
        className="ha-id"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="账户菜单"
      >
        <span className="ha-avatar">
          {me?.avatar ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={me.avatar} alt="头像" />
          ) : (
            <span>{name.slice(0, 1)}</span>
          )}
        </span>
        <span className="ha-topbar-text">
          <span className="ha-id-name">
            {greeting}，{name}！
          </span>
          <span className="ha-id-sub">
            {isVip ? `👑 ${memberTierLabel(tier)}` : "免费版 · 升级解锁全部课程"}
          </span>
        </span>
        <ChevronDown className="ha-id-caret" />
      </button>

      {open && (
        <div className="ha-user-menu" role="menu">
          <div className="ha-menu-head">
            <b>{name}</b>
            <span>
              {isVip
                ? `${memberTierLabel(tier)} · 全部课程与 AI 口语对话已解锁`
                : "免费版 · 升级后解锁全部课程与更多 AI 口语对话"}
            </span>
          </div>

          {isVip ? (
            <button
              type="button"
              role="menuitem"
              className="ha-menu-item ha-menu-item--vip"
              onClick={() => {
                close()
                onOpenMemberInfo()
              }}
            >
              <Crown />
              会员信息
            </button>
          ) : (
            <Link
              role="menuitem"
              href="/home/membership"
              className="ha-menu-item ha-menu-item--vip"
              onClick={close}
            >
              <Crown />
              获取会员权益
            </Link>
          )}

          <button
            type="button"
            role="menuitem"
            className="ha-menu-item"
            onClick={() => {
              close()
              onOpenSettings()
            }}
          >
            <Settings />
            个人中心
          </button>

          <Link role="menuitem" href="/help" className="ha-menu-item" onClick={close}>
            <BookOpen />
            操作手册
          </Link>

          <Link
            role="menuitem"
            href="/releases"
            className="ha-menu-item"
            onClick={() => {
              markReleaseRead()
              setUnreadRelease(false)
              close()
            }}
          >
            <Sparkles />
            <span>更新日志</span>
            {unreadRelease && (
              <span
                style={{
                  marginLeft: "auto",
                  width: 7,
                  height: 7,
                  borderRadius: 999,
                  background: "#2563eb",
                }}
                aria-label="有新版本"
              />
            )}
          </Link>

          <a
            role="menuitem"
            href={CORPORATE_PORTAL_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="ha-menu-item"
            onClick={close}
          >
            <Building2 />
            <span>企业官网</span>
            <ExternalLink style={{ marginLeft: "auto", width: 13, height: 13, opacity: 0.45 }} aria-hidden />
          </a>

          <button
            type="button"
            role="menuitem"
            className="ha-menu-item"
            onClick={() => {
              close()
              onOpenFeedback()
            }}
          >
            <Headset />
            联系客服
          </button>

          <div className="ha-menu-sep" />

          <button
            type="button"
            role="menuitem"
            className="ha-menu-item ha-menu-item--danger"
            onClick={async () => {
              close()
              try {
                await signOutAction()
              } catch {
                /* 忽略：无论成败都跳走 */
              }
              window.location.href = "/"
            }}
          >
            <LogOut />
            退出登录
          </button>
        </div>
      )}
    </div>
  )
}
