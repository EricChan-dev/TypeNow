"use client"

/**
 * 套A「奶油橙贴纸卡通」首页 · 区块包 2
 * （MembershipCardA / RecentCoursesA）
 *
 * 由 HomeClient.tsx 同名区块拷贝逻辑、仅重写展示层（.hac-member / .ha-course 结构，
 * 样式在 src/app/home/home-a-parts.css 与 home-a.css）。功能零变化。
 *
 * 展示层取舍（不影响功能）：
 * - 旧版 ≤768px 专用 .membership-mobile-stats / .membership-mobile-checkin 是把打卡
 *   并进会员卡的临时方案；套A已有独立的「今日打卡」并排卡（HomeClientA 的 .ha-duo），
 *   故这两块不再重复渲染。
 * - 旧版的「头像 + 昵称」由首页顶栏 .ha-topbar 承担，会员条只保留档位与数据，
 *   避免同一屏出现两次头像。
 * - 不渲染假的「课程进度百分比」——后端只给最近练习课时与相对时间，没有课程级完成度，
 *   所以课卡右侧放「继续」入口而不是编一个 pct。
 */

import Link from "next/link"
import { useMemo } from "react"
import {
  Settings, Crown, LogOut, Mic, Zap, BookOpen, ChevronRight,
} from "lucide-react"
import { cn } from "@/lib/utils"
import { signOutAction } from "@/app/actions/auth"
import type { MemberTier } from "@/lib/pricing"
import { memberTierLabel } from "@/lib/pricing"
import { relativeTime, type StatsData } from "@/components/home/home-a-utils"

// ─── 区块：会员状态卡片 ────────────────────────────────

export function MembershipCardA({
  me,
  todaySentences,
  checkInGoal,
  /** 今日 AI 口语评测次数 —— 额度单位是「调用次数」而非「分钟配额」 */
  pronunciationToday,
  onOpenMemberInfo,
}: {
  me: import("@/components/home/home-a-utils").MeData | null
  todaySentences: number
  checkInGoal: number
  pronunciationToday: number
  /** 会员点皇冠时回调 HomeClientA 打开会员信息弹窗（状态在父组件） */
  onOpenMemberInfo: () => void
  streak: number
  checkedIn: boolean
  checkingIn: boolean
  /** 签到动作，状态在 HomeClientA（同一个 loading / 已签到口径）；套A由 .ha-duo 打卡卡承接 */
  onCheckIn: () => void
}) {
  const tier: MemberTier = me?.member_tier ?? "free"
  const isVip = tier !== "free"

  return (
    <div className={cn("hac-member", isVip ? "is-vip" : "is-free")}>
      <div className="hac-member-main">
        <div className="hac-member-badge">
          {isVip ? <Crown className="h-4 w-4" /> : <Zap className="h-4 w-4" />}
        </div>
        <div className="hac-member-txt">
          <b>{isVip ? `👑 ${memberTierLabel(tier)}` : "免费版"}</b>
          <p>
            {isVip
              ? "全部课程与 AI 评测已解锁"
              : "升级后解锁全部课程与 AI 口语评测"}
          </p>
        </div>
      </div>

      {/* 真实指标：今天练了几句（对签到目标）/ AI 评测次数。
          这里不放「分钟配额」类指标 —— 我方额度单位是 AI 调用次数，练习本身不限次。 */}
      <div className="hac-member-stats">
        <div className="hac-member-stat">
          <b>
            {todaySentences}
            <small>/{checkInGoal}</small>
          </b>
          <span>今日练习(句)</span>
        </div>
        <div className="hac-member-stat">
          <b>{pronunciationToday}</b>
          <span>AI 口语评测</span>
        </div>
      </div>

      <div className="hac-member-actions">
        {/* 会员→就地弹窗（到期时间/开通记录/升级入口）；非会员→照旧跳会员页 */}
        {isVip ? (
          <button
            type="button"
            className="hac-btn hac-btn--orange"
            onClick={onOpenMemberInfo}
          >
            <Crown className="h-3.5 w-3.5" />
            会员信息
          </button>
        ) : (
          <Link href="/home/membership" className="hac-btn hac-btn--orange">
            <Crown className="h-3.5 w-3.5" />
            获取会员权益
          </Link>
        )}
        <Link href="/home/settings" className="hac-btn">
          <Settings className="h-3.5 w-3.5" />
          设置
        </Link>
        <Link href="/home/review" className="hac-btn">
          <Mic className="h-3.5 w-3.5" />
          错题复习
        </Link>
        <button
          type="button"
          className="hac-btn"
          onClick={async () => {
            try { await signOutAction() } catch { /* 忽略：无论成败都跳走 */ }
            window.location.href = "/"
          }}
        >
          <LogOut className="h-3.5 w-3.5" />
          退出
        </button>
      </div>
    </div>
  )
}

// ─── 区块：最近课程 ────────────────────────────────────

/** 课卡封面 emoji —— 按课程标题关键词取，保证同一门课图标固定 */
function coverOf(title: string): string {
  if (/音标|发音|音素/.test(title)) return "🔤"
  if (/单词|词汇/.test(title)) return "📖"
  if (/语法|句型/.test(title)) return "✏️"
  if (/口语|跟读|对话/.test(title)) return "🎙️"
  return "📘"
}

export function RecentCoursesA({
  recentPractices,
  lastStudied,
}: {
  recentPractices: StatsData["recentPractices"]
  lastStudied: StatsData["lastStudied"]
}) {
  // 后端已按 (courseId, lessonId) 去重并保持时间倒序；这里再按课程收一次，
  // 同一课的多个课时只在「最近课程」里占一格。
  const items = useMemo(() => {
    const seen = new Set<string>()
    return recentPractices.filter((p) => {
      if (seen.has(p.courseId)) return false
      seen.add(p.courseId)
      return true
    }).slice(0, 3)
  }, [recentPractices])

  return (
    <div className="ha-card ha-courses-card">
      <div className="ha-title">
        <h2>最近课程</h2>
        <Link href="/home/store" className="ha-mini-btn">
          <BookOpen className="ha-mini-ico" />
          课程广场
        </Link>
      </div>

      {items.length === 0 ? (
        <div className="ha-empty">
          还没有练习记录，<Link href="/home/store">去挑一门课</Link>
        </div>
      ) : (
        <div className="ha-courses">
          {items.map((p) => (
            <Link
              key={`${p.courseId}-${p.lessonId}`}
              href={`/home/learn/${p.courseId}?lesson=${p.lessonId}`}
              className="ha-course"
            >
              <span className="ha-course-cover">{coverOf(p.courseTitle)}</span>
              <div className="ha-course-body">
                <b>{p.courseTitle}</b>
                <p>
                  {p.lessonTitle} · {relativeTime(p.studiedAt)}
                </p>
              </div>
              <span className="ha-course-pct">
                <ChevronRight className="h-4 w-4" />
              </span>
            </Link>
          ))}
        </div>
      )}

      {items.length > 0 && lastStudied && (
        <div style={{ marginTop: 12 }}>
          <Link
            href={`/home/learn/${lastStudied.courseId}?lesson=${lastStudied.lessonId}`}
            className="hac-btn hac-btn--orange"
            style={{ width: "100%" }}
          >
            继续上次练习
            <ChevronRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      )}
    </div>
  )
}
