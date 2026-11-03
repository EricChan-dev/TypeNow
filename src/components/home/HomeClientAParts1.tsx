"use client"

/**
 * 套A「奶油橙贴纸卡通」首页 · 区块包 1
 * （WeChatLoginBannerA / FollowOABannerA / CsBannerA / ShareCardA /
 *   VocabCardA / MistakeStatsA / StudyCalendarA）
 *
 * 全部由 HomeClient.tsx 同名区块逐行拷贝逻辑、仅重写展示层（.hac-* 类，
 * 样式在 src/app/home/home-a-parts.css）。功能零变化。
 */

import { useState, useEffect, useMemo, useRef } from "react"
import Link from "next/link"
import { useSearchParams } from "next/navigation"
import {
  ChevronsLeft, ChevronsRight, Headphones, MonitorSmartphone, MessageSquarePlus,
  Share2, Users, ChevronRight, QrCode, BookText, Plus, TrendingUp,
  MessageCircle,
} from "lucide-react"
import { toast } from "sonner"
import { InviteRecordsModal } from "@/components/home/InviteRecordsModal"
import { SharePosterModal } from "@/components/home/SharePosterModal"
import { pickInvitePosterBackground } from "@/lib/invite-poster"
import { toShanghaiDateStr } from "@/lib/practice-stats"
import { INVITE_REGISTER_DAYS } from "@/lib/invite-rules"
import type { StatsData } from "@/components/home/home-a-utils"

// ─── WeChat login feedback (URL params) ───────────────────────────────────────

export function WeChatLoginBannerA() {
  const searchParams = useSearchParams()
  const cleanedRef = useRef(false)

  useEffect(() => {
    const loginSuccess = searchParams.get("login_success")
    if (loginSuccess === "wechat") {
      toast.success("微信登录成功")
    }
    // Clean URL params once
    if (!cleanedRef.current && loginSuccess) {
      cleanedRef.current = true
      const url = new URL(window.location.href)
      url.searchParams.delete("login_success")
      url.searchParams.delete("new_user")
      url.searchParams.delete("follow_oa")
      // bind_prompt 是 2026-10-26 软引导时代的参数，2026-11 改成 /bind-phone 硬闸后
      // 服务端不再产生它。这里仍在清：那个版本发出去的链接可能还带着参数在流传。
      url.searchParams.delete("bind_prompt")
      window.history.replaceState({}, "", url.toString())
    }
  }, [searchParams])

  const followOA = searchParams.get("follow_oa")
  const loginSuccess = searchParams.get("login_success")

  // follow_oa=0 takes priority: show follow guidance instead of the welcome flow
  if (followOA === "0" && loginSuccess === "wechat") {
    return <FollowOABannerA />
  }

  return null
}

function FollowOABannerA() {
  const [dismissed, setDismissed] = useState(false)

  if (dismissed) return null

  return (
    <div className="hac-oa">
      <div className="hac-oa-icon">
        <MessageCircle className="h-5 w-5" />
      </div>
      <div className="hac-oa-txt">
        <p>关注服务号，接收学习提醒</p>
        <span>打卡通知、复习提醒不再错过</span>
      </div>
      <img
        src="/wechat-oa.jpeg"
        alt="关注服务号"
        className="hac-oa-qr"
      />
      <button
        type="button"
        onClick={() => setDismissed(true)}
        aria-label="关闭"
        className="hac-oa-close"
      >
        ✕
      </button>
    </div>
  )
}

// ─── 区块：客户服务与支持 ──────────────────────────────

export function CsBannerA({
  onFeedback,
  onInstall,
}: {
  onFeedback: () => void
  onInstall: () => void
}) {
  return (
    <div className="hac-cs">
      <div className="hac-cs-left">
        <div className="hac-cs-icon">
          <Headphones className="h-5 w-5" />
        </div>
        <div className="hac-cs-text">
          <h3>客户服务与支持</h3>
          <p>在使用中遇到问题，或有意见建议，欢迎随时联系我们</p>
        </div>
      </div>
      <div className="hac-cs-right">
        {/* 「关注我们」（公众号二维码悬浮入口）2026-10-21 按用户要求先隐藏；
            顶替它的是「添加到桌面」—— 全平台可用的快捷方式引导（AddToDesktopModal）。 */}
        <button type="button" className="hac-btn hac-btn--mint" onClick={onInstall}>
          <MonitorSmartphone className="h-4 w-4" />
          添加到桌面
        </button>
        {/* 建议反馈 —— 复用 FeedbackModal（与侧栏/用户菜单同一组件、同一 /api/feedback 接口）。 */}
        <button type="button" className="hac-btn hac-btn--orange" onClick={onFeedback}>
          <MessageSquarePlus className="h-4 w-4" />
          建议反馈
        </button>
      </div>
    </div>
  )
}

// ─── 区块：分享给好友卡片（原「每日任务」三卡按需求精简为这一个动作）───

/**
 * 分享卡：点按钮打开「邀请海报」弹窗（2026-11 改版）。
 * 复制动作整体搬进 SharePosterModal，这里只负责取邀请码和开弹窗。
 */
export function ShareCardA({ avatar, name }: { avatar: string | null; name: string | null }) {
  const [inviteCode, setInviteCode] = useState<string | null>(null)
  // 「邀请记录」弹窗：邀请了谁、攒了多少天全可看。
  const [recordsOpen, setRecordsOpen] = useState(false)
  const [posterOpen, setPosterOpen] = useState(false)
  // 每次打开随机一张风景背景（在事件里取，避免 render 期调用 Math.random）
  const [posterBackground, setPosterBackground] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    fetch("/api/tasks/status")
      .then((r) => r.json())
      .then((d) => { if (alive) setInviteCode(d?.inviteCode ?? null) })
      .catch(() => null)
    return () => { alive = false }
  }, [])

  return (
    <div className="hac-share">
      <div className="hac-share-row">
        <div className="hac-share-icon">
          <Share2 className="h-6 w-6" />
        </div>
        <div className="hac-share-txt">
          <p>邀请好友一起学英语</p>
          <span>
            生成你的专属邀请海报，好友扫码注册立得 {INVITE_REGISTER_DAYS} 天体验会员
          </span>
          <button
            type="button"
            onClick={() => setRecordsOpen(true)}
            className="hac-share-records"
          >
            <Users className="h-3.5 w-3.5" />
            邀请记录
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
        <button
          type="button"
          onClick={() => { setPosterBackground(pickInvitePosterBackground()); setPosterOpen(true) }}
          className="hac-btn hac-btn--orange hac-share-poster"
        >
          <QrCode className="h-4 w-4" />
          邀请海报
        </button>
      </div>
      {/* 两个弹窗都 portal 到 body：分享卡在 .anim-card（transform 动画）内，
          就地渲染会被低层级层叠上下文压住（CheckoutModal 层级 bug 同款陷阱）。 */}
      <SharePosterModal
        open={posterOpen}
        onClose={() => setPosterOpen(false)}
        inviteCode={inviteCode}
        avatar={avatar}
        name={name}
        background={posterBackground}
      />
      <InviteRecordsModal open={recordsOpen} onClose={() => setRecordsOpen(false)} />
    </div>
  )
}

// ─── 区块：词汇学习 ────────────────────────────────────

export function VocabCardA({ wordCount, pendingReviews }: { wordCount: number; pendingReviews: number }) {
  return (
    <div className="hac-vocab">
      <h5>📒 词汇学习</h5>
      {wordCount === 0 ? (
        <div className="hac-vocab-empty">
          <div className="hac-vocab-ring">
            <svg viewBox="0 0 120 120">
              <circle className="hac-ring-bg" cx="60" cy="60" r="52" />
            </svg>
            <Plus className="h-6 w-6 hac-ring-plus" />
          </div>
          <p>开启词汇学习之旅</p>
          <Link href="/home/study-plan" className="hac-btn hac-btn--orange hac-vocab-start">
            创建学习计划
          </Link>
        </div>
      ) : (
        <>
          <div className="hac-vocab-grid">
            <div className="hac-vocab-stat">
              <b>{wordCount}</b>
              <span>已收藏单词</span>
            </div>
            <div className="hac-vocab-stat">
              <b>{pendingReviews}</b>
              <span>待复习项</span>
            </div>
          </div>
          <Link href="/home/wordbook" className="hac-btn hac-btn--orange hac-vocab-go">
            <BookText className="h-4 w-4" />
            继续背单词
          </Link>
        </>
      )}
    </div>
  )
}

// ─── 区块：错题统计 ────────────────────────────────────

/**
 * **数据库没有错题分类字段** —— practice_records.mistakes 只有一个总数。
 * 换成同源的、真实存在的三个档位：已掌握 / 接近掌握 / 复习中
 * （借 review_queue 的 FSRS 字段，口径与 lib/review-utils.ts 的 masteryLabel 一致）。
 */
export function MistakeStatsA({ stats }: { stats: StatsData }) {
  const total = stats.totalMistakes ?? 0
  const rb = stats.reviewBreakdown ?? { mastered: 0, almost: 0, reviewing: 0 }
  const reviewTotal = rb.mastered + rb.almost + rb.reviewing
  const pct = (n: number) => (reviewTotal > 0 ? Math.round((n / reviewTotal) * 100) : 0)

  const rows = [
    { key: "px", label: "已掌握", n: rb.mastered, p: pct(rb.mastered) },
    { key: "yf", label: "接近掌握", n: rb.almost, p: pct(rb.almost) },
    { key: "ch", label: "复习中", n: rb.reviewing, p: pct(rb.reviewing) },
  ]

  return (
    <div className="hac-mistake">
      <div className="hac-mistake-head">
        <h5>📌 错题统计</h5>
        <div className="hac-mistake-total">
          <TrendingUp className="h-4 w-4" />
          <span>累计错题</span>
          <b>{total}</b>
        </div>
      </div>
      <div className="hac-mistake-rows">
        {rows.map((r) => (
          <div key={r.key} className={`hac-mrow hac-mrow--${r.key}`}>
            <label>{r.label}</label>
            <div className="hac-mbar">
              <i style={{ width: `${r.p}%` }} />
            </div>
            <em>{r.n}项</em>
            <b>{r.p}%</b>
          </div>
        ))}
      </div>
      <Link href="/home/review" style={{ display: "block" }}>
        <button type="button" className="hac-btn hac-btn--orange hac-mistake-go">
          智能错题复习
        </button>
      </Link>
    </div>
  )
}

// ─── 区块：学习日历 ────────────────────────────────────

export function StudyCalendarA({
  heatmap,
  heatmapDuration,
  streakDays,
}: {
  heatmap: Record<string, number>
  heatmapDuration: Record<string, number>
  streakDays: number
}) {
  const [offset, setOffset] = useState(0)

  const { year, month, cells, studiedDays, avgMinutes } = useMemo(() => {
    const d = new Date()
    d.setDate(1)
    d.setMonth(d.getMonth() + offset)
    const y = d.getFullYear()
    const m = d.getMonth()
    const daysInMonth = new Date(y, m + 1, 0).getDate()
    const today = toShanghaiDateStr()

    const list: { day: number; date: string; studied: boolean; isToday: boolean; future: boolean }[] = []
    for (let n = 1; n <= daysInMonth; n++) {
      const date = `${y}-${String(m + 1).padStart(2, "0")}-${String(n).padStart(2, "0")}`
      // heatmap 是「日期 → 当日金币」，>0 视为当天有练习记录。
      // 只统计到今天：未来的格子恒为未学习（否则会跟随历史数据「预知未来」）。
      list.push({
        day: n,
        date,
        studied: date <= today && (heatmap[date] ?? 0) > 0,
        isToday: date === today,
        future: date > today,
      })
    }

    const monthPrefix = `${y}-${String(m + 1).padStart(2, "0")}`
    // 本月平均时长：只对**本月有过练习的天**取平均，除以整月天数会得到一个
    // 随日期推进不断下降的假数字。
    let seconds = 0
    let active = 0
    for (const c of list) {
      if (!c.date.startsWith(monthPrefix)) continue
      const sec = heatmapDuration[c.date] ?? 0
      if (sec > 0) { seconds += sec; active += 1 }
    }

    return {
      year: y,
      month: m,
      cells: list,
      studiedDays: list.filter((c) => c.studied).length,
      avgMinutes: active > 0 ? Math.round(seconds / 60 / active) : 0,
    }
  }, [offset, heatmap, heatmapDuration])

  // 首格之前的留白（渲染成空占位，保持 7 列对齐）
  const padCount = new Date(year, month, 1).getDay()
  const rows: (typeof cells[number] | null)[][] = []
  {
    const flat: (typeof cells[number] | null)[] = [
      ...Array.from({ length: padCount }, () => null),
      ...cells,
    ]
    while (flat.length % 7 !== 0) flat.push(null)
    for (let i = 0; i < flat.length; i += 7) rows.push(flat.slice(i, i + 7))
  }

  return (
    <div className="hac-cal">
      <div className="hac-cal-head">
        <h5>🗓️ 学习日历</h5>
        <div className="hac-cal-nav">
          <button type="button" aria-label="上个月" onClick={() => setOffset((o) => Math.max(-11, o - 1))}>
            <ChevronsLeft className="h-4 w-4" />
          </button>
          <span>{year}年{month + 1}月</span>
          <button type="button" aria-label="下个月" disabled={offset >= 0} onClick={() => setOffset((o) => Math.min(0, o + 1))}>
            <ChevronsRight className="h-4 w-4" />
          </button>
        </div>
      </div>
      <div className="hac-cal-days">
        <p className="hac-cal-week">
          {["日", "一", "二", "三", "四", "五", "六"].map((w) => <em key={w}>{w}</em>)}
        </p>
        {rows.map((row, ri) => (
          <p key={ri} className="hac-cal-row">
            {row.map((c, ci) => (
              <label
                key={c?.date ?? `pad-${ri}-${ci}`}
                className={c ? [c.studied ? "is-studied" : "", c.isToday ? "is-today" : "", c.future ? "is-future" : ""].filter(Boolean).join(" ") || undefined : "is-pad"}
              >
                {c && <span>{c.day}</span>}
              </label>
            ))}
          </p>
        ))}
      </div>
      <div className="hac-cal-tit">
        <p>本月学习<b>{studiedDays} 天</b></p>
        <p>连续天数<b>{streakDays} 天</b></p>
        <p>本月平均时长<b>{avgMinutes} 分</b></p>
      </div>
    </div>
  )
}
