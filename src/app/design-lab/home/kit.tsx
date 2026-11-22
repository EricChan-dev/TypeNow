"use client"

/**
 * 首页改版提案 · 共用零件
 *
 * 这里只放「一个模块长什么样」和数据，不放版式 —— 五个版本的差别全部在
 * `versions.tsx` 的排列 + `versions.css` 的栅格/卡片语言里。这样五个版本用的是
 * 同一份内容与同一批交互，观感差异只来自布局，评审时不会被「内容不一样」干扰。
 *
 * 数据是写死的样例（不是真接口）：这里是设计稿，接真数据要等版式定下来再做，
 * 否则改一版就要跟着改一遍接口，代价不对等。
 */

import { useState, type ReactNode } from "react"
import {
  ArrowRight, BookOpen, CalendarDays, Check, ChevronRight, Copy, Crown,
  Flame, Headphones, MessageCircle, Mic, Settings, Share2, Sparkles,
  TrendingUp, Users, X,
} from "lucide-react"

// ─── 样例数据 ────────────────────────────────────────────────────────────────

export const MOCK = {
  name: "小雨",
  avatarText: "雨",
  streak: 12,
  todaySentences: 8,
  goal: 15,
  totalSentences: 1284,
  todayMinutes: 23,
  totalHours: 34.2,
  thousandHoursPercent: 3.4,
  words: 486,
  mistakes: 23,
  pendingReviews: 6,
  accuracy: 92,
  weekly: [12, 18, 9, 26, 21, 14, 8],
  weeklyLabels: ["一", "二", "三", "四", "五", "六", "日"],
  course: {
    title: "趣学音标 · 元音篇",
    lesson: "第 6 课 · 长元音 /iː/",
    emoji: "🔤",
    progress: 62,
    remain: 11,
  },
  courses: [
    { title: "趣学音标 · 元音篇", sub: "第 6 课 · 长元音 /iː/", emoji: "🔤", progress: 62 },
    { title: "新概念第一册", sub: "Lesson 21 · 单词跟读", emoji: "📘", progress: 34 },
    { title: "日常口语 900 句", sub: "Unit 3 · 点餐", emoji: "🎙️", progress: 78 },
  ],
  inviteCode: "12345",
  inviteBound: false,
}

/** 本月打卡（2026-11）：1 号是周日，前面留 6 个空格 */
export const CALENDAR: Array<{ day: number; on: boolean; today: boolean } | null> = [
  ...Array.from({ length: 6 }, () => null),
  ...Array.from({ length: 30 }, (_, i) => {
    const day = i + 1
    return { day, on: [1, 2, 4, 5, 6, 7, 9, 10, 11, 12, 14, 15].includes(day), today: day === 15 }
  }),
]

// ─── 基础零件 ────────────────────────────────────────────────────────────────

export function Card({
  title,
  action,
  icon,
  className,
  children,
}: {
  title?: string
  action?: ReactNode
  icon?: ReactNode
  className?: string
  children?: ReactNode
}) {
  return (
    <section className={`dl-card${className ? ` ${className}` : ""}`}>
      {title ? (
        <header className="dl-card-head">
          <h3 className="dl-card-title">
            {icon ? <span className="dl-card-ico">{icon}</span> : null}
            {title}
          </h3>
          {action ? <div className="dl-card-action">{action}</div> : null}
        </header>
      ) : null}
      {children}
    </section>
  )
}

/** 顶部问候条：左边头像+问候，右边一排入口按钮 */
export function TopBar({ onOpen }: { onOpen: (kind: ModalKind) => void }) {
  const pct = Math.round((MOCK.todaySentences / MOCK.goal) * 100)
  return (
    <div className="dl-topbar">
      <div className="dl-id">
        <span className="dl-avatar">{MOCK.avatarText}</span>
        <div className="dl-id-txt">
          <h1>
            嗨，{MOCK.name}！
            <Sparkles className="dl-h1-spark" />
          </h1>
          <p>
            今天已练 <b>{MOCK.todaySentences}</b> 句 · 连续 <b>{MOCK.streak}</b> 天
          </p>
        </div>
      </div>

      <div className="dl-topbar-right">
        <div className="dl-mini-progress" title={`今日 ${MOCK.todaySentences}/${MOCK.goal} 句`}>
          <span style={{ width: `${pct}%` }} />
        </div>
        <button type="button" className="dl-ico-btn" onClick={() => onOpen("invite")} title="邀请码">
          <Users />
          <em>邀请码</em>
        </button>
        <button type="button" className="dl-ico-btn" onClick={() => onOpen("share")} title="分享给好友">
          <Share2 />
          <em>分享</em>
        </button>
        <button type="button" className="dl-ico-btn" onClick={() => onOpen("support")} title="客服与设置">
          <Headphones />
          <em>客服</em>
        </button>
        <button type="button" className="dl-ico-btn dl-ico-btn--ghost" onClick={() => onOpen("support")} title="设置">
          <Settings />
        </button>
      </div>
    </div>
  )
}

/** 继续学习：整套版式的视觉重心，五个版本都用它，但各自摆放不同 */
export function ContinueCard({ hero = false }: { hero?: boolean }) {
  const pct = MOCK.course.progress
  return (
    <section className={`dl-continue${hero ? " dl-continue--hero" : ""}`}>
      <div className="dl-continue-main">
        <div className="dl-continue-tag">
          <Flame />
          今日目标 {MOCK.todaySentences}/{MOCK.goal} 句
        </div>
        <h2>
          继续练 <span>{MOCK.course.lesson}</span>
        </h2>
        <p>
          {MOCK.course.title} · 还差 {MOCK.course.remain} 句通关
        </p>
        <div className="dl-continue-prog">
          <span style={{ width: `${pct}%` }} />
        </div>
        <div className="dl-continue-meta">
          <span>课程进度 {pct}%</span>
          <span>今日 {MOCK.todayMinutes} 分钟</span>
        </div>
        <button type="button" className="dl-cta">
          <Mic />
          开始练习
          <ArrowRight />
        </button>
      </div>
      <div className="dl-continue-emoji" aria-hidden>
        {MOCK.course.emoji}
      </div>
    </section>
  )
}

/** 今日打卡：连续天数 + 今日进度 + 签到按钮 */
export function CheckInCard({ onOpenRules }: { onOpenRules: () => void }) {
  const [done, setDone] = useState(false)
  const pct = Math.min(100, Math.round((MOCK.todaySentences / MOCK.goal) * 100))
  return (
    <Card
      title="今日打卡"
      icon={<Flame />}
      action={
        <button type="button" className="dl-link" onClick={onOpenRules}>
          签到规则
        </button>
      }
    >
      <div className="dl-checkin">
        <div className="dl-checkin-streak">
          <b>{MOCK.streak}</b>
          <span>天连续</span>
        </div>
        <div className="dl-checkin-track">
          <span style={{ width: `${pct}%` }} className={done ? "is-done" : ""} />
        </div>
        <p className="dl-checkin-hint">
          今日 {MOCK.todaySentences} / {MOCK.goal} 句
          {MOCK.todaySentences >= MOCK.goal ? " · 可以签到" : ` · 还差 ${MOCK.goal - MOCK.todaySentences} 句`}
        </p>
        <button
          type="button"
          className={`dl-checkin-btn${done ? " is-done" : ""}`}
          onClick={() => setDone(true)}
        >
          {done ? <Check /> : <CalendarDays />}
          {done ? "已签到" : "签到打卡"}
        </button>
      </div>
    </Card>
  )
}

/** 学习数据四格 */
export function StatsGrid({ compact = false }: { compact?: boolean }) {
  const items = [
    { label: "今日练习时长", value: MOCK.todayMinutes, unit: "分钟" },
    { label: "今日练习", value: MOCK.todaySentences, unit: "句" },
    { label: "累计练习", value: MOCK.totalSentences, unit: "句" },
    { label: "连续天数", value: MOCK.streak, unit: "天" },
  ]
  return (
    <div className={`dl-stats${compact ? " dl-stats--compact" : ""}`}>
      {items.map((it) => (
        <div className="dl-stat" key={it.label}>
          <span>{it.label}</span>
          <p>
            <b>{it.value}</b>
            <em>{it.unit}</em>
          </p>
        </div>
      ))}
    </div>
  )
}

/** 千小时定律进度条 */
export function HoursBar() {
  return (
    <Card className="dl-hours-card">
      <div className="dl-hours">
        <div className="dl-hours-txt">
          <p>
            达成你的 <b>一千小时定律</b>
          </p>
          <span>英语不存在速成，一千小时高质量输入输出</span>
        </div>
        <div className="dl-hours-num">
          <b>{MOCK.thousandHoursPercent}</b>
          <em>%</em>
          <span>
            {MOCK.totalHours}H / 1000H
          </span>
        </div>
      </div>
      <div className="dl-hours-track">
        <span style={{ width: `${MOCK.thousandHoursPercent}%` }} />
      </div>
    </Card>
  )
}

/** 练习趋势（手绘柱状，不引 ECharts，避免设计稿依赖图表库） */
export function TrendCard() {
  const max = Math.max(...MOCK.weekly)
  return (
    <Card title="练习趋势" icon={<TrendingUp />} action={<span className="dl-card-sub">近 7 天</span>}>
      <div className="dl-trend">
        {MOCK.weekly.map((v, i) => (
          <div className="dl-trend-col" key={i}>
            <div className="dl-trend-bar">
              <span style={{ height: `${Math.round((v / max) * 100)}%` }} />
            </div>
            <em>{MOCK.weeklyLabels[i]}</em>
          </div>
        ))}
      </div>
      <div className="dl-trend-foot">
        <span>
          本周共 <b>{MOCK.weekly.reduce((a, b) => a + b, 0)}</b> 句
        </span>
        <span className="dl-trend-up">
          <TrendingUp /> 比上周 +18%
        </span>
      </div>
    </Card>
  )
}

/** 错题统计 */
export function MistakeCard() {
  return (
    <Card
      title="错题本"
      icon={<BookOpen />}
      action={
        <button type="button" className="dl-link">
          去复习 <ChevronRight />
        </button>
      }
    >
      <div className="dl-mistake">
        <div className="dl-mistake-num">
          <b>{MOCK.mistakes}</b>
          <span>道待攻克</span>
        </div>
        <div className="dl-mistake-bars">
          {[
            { label: "拼写", v: 62, tone: "rose" },
            { label: "语法", v: 28, tone: "amber" },
            { label: "发音", v: 10, tone: "cyan" },
          ].map((r) => (
            <div className="dl-mbar" key={r.label}>
              <span className="dl-mbar-label">{r.label}</span>
              <i className={`dl-mbar-track dl-mbar-track--${r.tone}`}>
                <b style={{ width: `${r.v}%` }} />
              </i>
              <span className="dl-mbar-val">{r.v}%</span>
            </div>
          ))}
        </div>
      </div>
      <p className="dl-mistake-foot">今日待复习 {MOCK.pendingReviews} 道 · 正确率 {MOCK.accuracy}%</p>
    </Card>
  )
}

/** 学习日历 */
export function CalendarCard() {
  return (
    <Card
      title="学习日历"
      icon={<CalendarDays />}
      action={<span className="dl-card-sub">11 月 · 打卡 12 天</span>}
    >
      <div className="dl-cal">
        <div className="dl-cal-dow">
          {["一", "二", "三", "四", "五", "六", "日"].map((d) => (
            <i key={d}>{d}</i>
          ))}
        </div>
        <div className="dl-cal-days">
          {CALENDAR.map((d, i) =>
            d ? (
              <span
                key={i}
                className={`dl-cal-d${d.on ? " is-on" : ""}${d.today ? " is-today" : ""}`}
              >
                {d.day}
              </span>
            ) : (
              <span key={i} className="dl-cal-d is-pad" />
            ),
          )}
        </div>
      </div>
      <div className="dl-cal-legend">
        <span>
          <i className="is-on" /> 已打卡
        </span>
        <span>
          <i /> 未打卡
        </span>
      </div>
    </Card>
  )
}

/** 我的课程 */
export function CoursesCard({ rows = 2 }: { rows?: number }) {
  return (
    <Card
      title="我的课程"
      icon={<BookOpen />}
      action={
        <button type="button" className="dl-link">
          全部课程 <ChevronRight />
        </button>
      }
    >
      <div className="dl-courses">
        {MOCK.courses.slice(0, rows).map((c) => (
          <button type="button" className="dl-course" key={c.title}>
            <span className="dl-course-cover">{c.emoji}</span>
            <span className="dl-course-body">
              <b>{c.title}</b>
              <em>{c.sub}</em>
              <i className="dl-course-track">
                <span style={{ width: `${c.progress}%` }} />
              </i>
            </span>
            <span className="dl-course-pct">{c.progress}%</span>
          </button>
        ))}
      </div>
    </Card>
  )
}

/** 词汇学习 */
export function VocabCard() {
  return (
    <Card
      title="词汇学习"
      icon={<BookOpen />}
      action={
        <button type="button" className="dl-link">
          开始 <ChevronRight />
        </button>
      }
    >
      <div className="dl-vocab">
        <div className="dl-vocab-ring" style={{ ["--p" as string]: "72%" }}>
          <b>{MOCK.words}</b>
          <span>已学单词</span>
        </div>
        <div className="dl-vocab-meta">
          <p>
            待复习 <b>{MOCK.pendingReviews}</b> 个
          </p>
          <p>
            今日目标 <b>15</b> 个
          </p>
        </div>
      </div>
    </Card>
  )
}

// ─── 弹窗：邀请码改成「入口 + 弹窗」（本次改版的第一原则） ──────────────────────

export type ModalKind = "invite" | "share" | "support" | "rules" | null

export function LabModal({ kind, onClose }: { kind: ModalKind; onClose: () => void }) {
  if (!kind) return null
  return (
    <div className="dl-modal-backdrop" onClick={onClose}>
      <div className="dl-modal" onClick={(e) => e.stopPropagation()}>
        <header className="dl-modal-head">
          <h3>
            {kind === "invite" && "邀请码"}
            {kind === "share" && "分享给好友"}
            {kind === "support" && "客服与设置"}
            {kind === "rules" && "签到规则"}
          </h3>
          <button type="button" className="dl-modal-x" onClick={onClose} aria-label="关闭">
            <X />
          </button>
        </header>
        <div className="dl-modal-body">
          {kind === "invite" ? <InviteBody /> : null}
          {kind === "share" ? <ShareBody /> : null}
          {kind === "support" ? <SupportBody /> : null}
          {kind === "rules" ? <RulesBody /> : null}
        </div>
      </div>
    </div>
  )
}

function InviteBody() {
  const [code, setCode] = useState("")
  const [copied, setCopied] = useState(false)
  return (
    <>
      <div className="dl-invite-mine">
        <span className="dl-invite-label">我的邀请码</span>
        <div className="dl-invite-code">
          <b>{MOCK.inviteCode}</b>
          <button
            type="button"
            onClick={() => {
              setCopied(true)
              window.setTimeout(() => setCopied(false), 1500)
            }}
          >
            {copied ? <Check /> : <Copy />}
            {copied ? "已复制" : "复制"}
          </button>
        </div>
      </div>

      <div className="dl-invite-bind">
        <span className="dl-invite-label">
          {MOCK.inviteBound ? "已绑定好友邀请码" : "填写好友的邀请码"}
        </span>
        {MOCK.inviteBound ? (
          <p className="dl-invite-bound">
            <Check /> 已绑定，不可修改
          </p>
        ) : (
          <div className="dl-invite-input">
            <input
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 5))}
              placeholder="输入 5 位数字邀请码"
              inputMode="numeric"
            />
            <button type="button" disabled={code.trim().length < 5}>
              绑定
            </button>
          </div>
        )}
      </div>

      <ul className="dl-invite-rules">
        <li>邀请码只可绑定一次，绑定后不可更换</li>
        <li>好友注册后 90 天内首次付款才算有效邀请</li>
        <li>邀请奖励在好友付款后自动结算</li>
      </ul>
      <button type="button" className="dl-modal-cta">
        <Share2 /> 把邀请码发给好友
      </button>
    </>
  )
}

function ShareBody() {
  return (
    <>
      <p className="dl-modal-p">把你的专属链接发给好友，一起练发音。</p>
      <div className="dl-share-link">
        <span>typenow.cn/ref/{MOCK.inviteCode}</span>
        <button type="button">
          <Copy /> 复制
        </button>
      </div>
      <div className="dl-share-grid">
        <button type="button" className="dl-share-cell">
          <MessageCircle /> 微信好友
        </button>
        <button type="button" className="dl-share-cell">
          <MessageCircle /> 朋友圈
        </button>
        <button type="button" className="dl-share-cell">
          <Share2 /> 生成海报
        </button>
      </div>
    </>
  )
}

function SupportBody() {
  return (
    <>
      <p className="dl-modal-p">遇到问题？选一个入口，通常 10 分钟内回复。</p>
      <div className="dl-support-list">
        {[
          { icon: <MessageCircle />, t: "在线客服", s: "工作日 9:00 - 21:00" },
          { icon: <MessageCircle />, t: "意见反馈", s: "告诉我们哪里不好用" },
          { icon: <Headphones />, t: "添加到桌面", s: "像 App 一样打开" },
          { icon: <Crown />, t: "会员与订单", s: "查看权益、发票与续费" },
        ].map((r) => (
          <button type="button" className="dl-support-row" key={r.t}>
            <span className="dl-support-ico">{r.icon}</span>
            <span className="dl-support-txt">
              <b>{r.t}</b>
              <em>{r.s}</em>
            </span>
            <ChevronRight />
          </button>
        ))}
      </div>
    </>
  )
}

function RulesBody() {
  return (
    <ul className="dl-invite-rules">
      <li>每天完成 {MOCK.goal} 句练习即可签到</li>
      <li>连续签到 7 天额外获得钻石奖励</li>
      <li>漏签会重置连续天数，但历史打卡记录保留</li>
    </ul>
  )
}
