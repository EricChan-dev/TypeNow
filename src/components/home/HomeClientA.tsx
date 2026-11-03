"use client"

/**
 * 奶油贴纸版首页（2026-11 正式版）。
 *
 * · 逻辑层（state / fetch / 签到 / 弹窗 / 动画）逐行拷贝自 HomeClient.tsx，
 *   功能零变化；展示层全部重写为奶油贴纸风（.ha-* / .hac-* 类 +
 *   src/app/home/home-a.css + home-a-parts.css + home-cream.css）。
 * · 区块组件来自 HomeClientAParts1/2（同为逻辑照搬、展示重写）。
 * · 版式对齐 design/home-style-proposals/theme-lab.html 套A：
 *   顶栏 → Hero「开始今日训练」→ 会员条 → 并排（今日打卡/每日任务）
 *   → 八宫格入口（仅手机）→ 最近课程 → 学习数据 → 学习日历
 *   → 练习趋势 + 错题 → 右栏（单词本/分享/客服）。
 * · 浅色奶油、深色沿用原主题色：颜色全部走 --cr-* 令牌，
 *   深色覆写在 home-cream.css 里，见该文件顶部说明。
 */

import { useState, useEffect, useLayoutEffect, useRef, useCallback, Suspense } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { animate, stagger } from "animejs"
import {
  CalendarDays, Check, ChevronRight, Flame, HelpCircle, Loader2, Plus,
} from "lucide-react"
import { toast } from "sonner"
import { cn } from "@/lib/utils"
import { ArchivePanel } from "@/components/home/ArchiveClient"
import { StarterCard } from "@/components/home/StarterCard"
import { CheckInRulesModal } from "@/components/home/CheckInRulesModal"
import { GlobalSettingsModal } from "@/components/home/GlobalSettingsModal"
import { PaymentSuccessReceipt } from "@/components/payment/PaymentReceipt"
import { FeedbackModal } from "@/components/home/FeedbackModal"
import { AddToDesktopModal } from "@/components/home/AddToDesktopModal"
import { MembershipInfoModal } from "@/components/home/MembershipInfoModal"
import { PracticeTrendChart } from "@/components/home/PracticeTrendChart"
import { ReferralBindTrigger } from "@/components/home/ReferralBindTrigger"
import { NAV_GROUPS } from "@/components/home/nav-groups"
import { toShanghaiDateStr } from "@/lib/practice-stats"
import { CHECK_IN_GOAL_DEFAULT } from "@/lib/coins"
import { BRAND } from "@/lib/brand"
import {
  CsBannerA, MistakeStatsA, ShareCardA, StudyCalendarA, VocabCardA, WeChatLoginBannerA,
} from "@/components/home/HomeClientAParts1"
import { MembershipCardA, RecentCoursesA } from "@/components/home/HomeClientAParts2"
import { THOUSAND_HOURS, fixed, type MeData, type StatsData } from "@/components/home/home-a-utils"

// 时段问候（纯展示）。
function greetingText(): string {
  const h = new Date().getHours()
  if (h < 6) return "夜深了"
  if (h < 12) return "早上好"
  if (h < 14) return "中午好"
  if (h < 18) return "下午好"
  return "晚上好"
}

/**
 * 手机端八宫格入口：直接取侧边栏的「课程」组 + 「复习」组，
 * 共 8 项（我的课程/课程广场/教材同步/视频跟练/单词课/趣学音标/错题本/单词本），
 * 与设计稿一致，也不再多维护一份入口清单。
 */
const MOBILE_ENTRIES = [...NAV_GROUPS[1], ...NAV_GROUPS[3]].filter((i) => !i.membersOnly)

export function HomeClientA() {
  // 顶部切换栏已移除，activeTab 恒为 "today"：档案面板保留挂载但暂时没有入口。
  const [activeTab] = useState<"today" | "archive">("today")
  const router = useRouter()
  const [stats, setStats] = useState<StatsData | null>(null)
  const [me, setMe] = useState<MeData | null>(null)
  const [loading, setLoading] = useState(true)
  const [fetchError, setFetchError] = useState(false)
  const [checkingIn, setCheckingIn] = useState(false)
  const [checkedIn, setCheckedIn] = useState(false)
  const [streak, setStreak] = useState(0)
  const [todaySentences, setTodaySentences] = useState(0)
  const [checkInGoal, setCheckInGoal] = useState(CHECK_IN_GOAL_DEFAULT)
  const [checkInRulesOpen, setCheckInRulesOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [feedbackOpen, setFeedbackOpen] = useState(false)
  const [installOpen, setInstallOpen] = useState(false)
  const [memberInfoOpen, setMemberInfoOpen] = useState(false)
  /** 今日 AI 口语评测次数（真实计数，来自 pronunciation_scores） */
  const [pronunciationToday, setPronunciationToday] = useState(0)

  const checkInBtnRef = useRef<HTMLButtonElement>(null)
  const streakRef = useRef<HTMLSpanElement>(null)
  const pageRef = useRef<HTMLDivElement>(null)

  const fetchStats = useCallback(async () => {
    setFetchError(false)
    try {
      const res = await fetch("/api/home/stats")
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const d: StatsData = await res.json()
      setStats(d)
      setCheckedIn(d.checkedInToday)
      setStreak(d.streakDays)
      setTodaySentences(d.todaySentences ?? 0)
      setCheckInGoal(d.checkInGoal ?? CHECK_IN_GOAL_DEFAULT)
      setPronunciationToday(d.pronunciationToday ?? 0)
    } catch (e) {
      console.error(e)
      setStats(null)
      setFetchError(true)
    }
  }, [])

  // 会员信息（头像 / 档位 / 试用资格）：没有全局 user context，只能自己拉。
  const fetchMe = useCallback(async () => {
    try {
      const res = await fetch("/api/auth/me")
      if (!res.ok) return
      const d = await res.json()
      if (d?.user) setMe(d.user)
    } catch {
      /* 会员卡降级为「普通用户」即可，不打扰用户 */
    }
  }, [])

  useEffect(() => {
    // 首屏拉数据。放进微任务再跑：fetchStats 一进来就 setFetchError(false)，
    // 直接在 effect 体里同步调用会被 react-hooks/set-state-in-effect 判为级联渲染。
    let alive = true
    void Promise.resolve().then(() => {
      if (!alive) return
      return Promise.all([fetchStats(), fetchMe()]).finally(() => {
        if (alive) setLoading(false)
      })
    })
    return () => { alive = false }
  }, [fetchStats, fetchMe])

  // Refresh data when user returns to the page (visibility change or focus)
  // Debounced to avoid duplicate calls from rapid focus+visibility events
  useEffect(() => {
    let lastRefresh = 0
    const refresh = () => {
      const now = Date.now()
      if (now - lastRefresh < 5000) return // 5s debounce
      lastRefresh = now
      fetchStats()
    }
    document.addEventListener("visibilitychange", refresh)
    window.addEventListener("focus", refresh)
    return () => {
      document.removeEventListener("visibilitychange", refresh)
      window.removeEventListener("focus", refresh)
    }
  }, [fetchStats])

  // Animation — useLayoutEffect to set invisible BEFORE paint, then animate in
  useLayoutEffect(() => {
    if (!stats || !pageRef.current) return
    const cards = Array.from(pageRef.current.querySelectorAll(".anim-card") as NodeListOf<HTMLElement>)
    cards.forEach((c) => { c.style.opacity = "0"; c.style.transform = "translateY(24px)" })
    requestAnimationFrame(() => {
      animate(cards, {
        translateY: [24, 0],
        opacity: [0, 1],
        duration: 550,
        delay: stagger(70, { start: 100 }),
        ease: "out(3)",
      })
    })
  }, [stats])

  const handleCheckIn = useCallback(async () => {
    if (checkedIn || checkingIn) return
    if (todaySentences < checkInGoal) {
      setCheckInRulesOpen(true)
      return
    }
    setCheckingIn(true)
    try {
      const res = await fetch("/api/home/check-in", { method: "POST" })
      const data = await res.json()
      if (res.status === 403 && data.error === "need_more_diamonds") {
        const remaining = (data.checkInGoal ?? checkInGoal) - (data.todaySentences ?? todaySentences)
        toast.error(`还差 ${remaining} 句才能签到`)
        return
      }
      if (data.success) {
        setCheckedIn(true)
        setStreak(data.streakDays)

        // 把金币塞回 me，让字体动画期间侧栏的余额就是新值，不用等刷新回来。
        if (typeof data.totalCoins === "number") {
          setMe((prev) => (prev ? { ...prev, coins: data.totalCoins } : prev))
        }

        if (checkInBtnRef.current) {
          animate(checkInBtnRef.current, {
            scale: [1, 1.18, 0.94, 1.06, 1],
            duration: 550,
            ease: "out(2)",
          })
        }
        if (streakRef.current) {
          animate(streakRef.current, {
            scale: [1, 1.45, 0.9, 1.1, 1],
            duration: 700,
            ease: "out(2)",
          })
        }

        toast.success(
          data.coinsEarned > 0
            ? `签到成功，连续 ${data.streakDays} 天 · 金币 +${data.coinsEarned}`
            : `签到成功，连续 ${data.streakDays} 天`
        )

        // 侧栏头像区/底栏的金币数字来自服务端 layout 算好的 serverUser，
        // React 组件里改 me 影响不到它，必须 router.refresh()。
        router.refresh()
      } else {
        toast.error(data.error || "签到失败，请稍后重试")
      }
    } finally {
      setCheckingIn(false)
    }
  }, [checkedIn, checkingIn, todaySentences, checkInGoal, router])

  if (loading) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="flex flex-col items-center gap-3">
          <Loader2 className="h-6 w-6 animate-spin" style={{ color: "var(--cr-accent)" }} />
          <p className="text-sm" style={{ color: "var(--cr-ink-2)" }}>加载中…</p>
        </div>
      </div>
    )
  }

  const totalDurationHours = stats?.totalDurationHours ?? 0
  const hoursPercent = Math.min(100, (totalDurationHours / THOUSAND_HOURS) * 100)

  const todayMinutes = (stats?.heatmapDuration?.[toShanghaiDateStr()] ?? 0) / 60

  // ── Hero / 每日任务 用到的派生值（纯展示，无新请求）─────────────────────
  const lastStudied = stats?.lastStudied ?? null
  const remainSentences = Math.max(0, checkInGoal - todaySentences)
  const todayPercent = checkInGoal > 0 ? Math.min(100, (todaySentences / checkInGoal) * 100) : 0
  const pendingReviews = stats?.pendingReviews ?? 0
  const heroHref = lastStudied
    ? `/home/learn/${lastStudied.courseId}?lesson=${lastStudied.lessonId}`
    : "/home/store"

  /** 每日任务：全部来自真实计数，不编造 */
  const dailyTasks = [
    {
      done: checkedIn,
      txt: "完成每日签到",
      num: checkedIn ? "已打卡" : "待打卡",
    },
    {
      done: todaySentences >= checkInGoal,
      txt: `跟读 ${checkInGoal} 句`,
      num: `${Math.min(todaySentences, checkInGoal)}/${checkInGoal}`,
    },
    {
      done: pendingReviews === 0,
      txt: "清理待复习错题",
      num: pendingReviews === 0 ? "已清空" : `${pendingReviews} 道`,
    },
  ]

  return (
    <div ref={pageRef} className="h-full overflow-y-auto scrollbar-none">
      <div className="ha-root">

        <div className={cn(activeTab === "today" ? "block" : "hidden")}>

          {/* ── Error banner ── */}
          {fetchError && (
            <div className="ha-error anim-card">
              <span>数据加载失败</span>
              <button type="button" onClick={fetchStats}>点击重试</button>
            </div>
          )}

          {/* ── WeChat login feedback ── */}
          <Suspense fallback={null}>
            <WeChatLoginBannerA />
          </Suspense>

          {/* ── Payment success modal ── */}
          <Suspense fallback={null}>
            <PaymentSuccessReceipt />
          </Suspense>

          {/* ── 顶栏：头像 + 问候 + 连续天数 / 钻石 ── */}
          <div className="ha-topbar anim-card">
            <div className="ha-avatar">
              {me?.avatar ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={me.avatar} alt="头像" />
              ) : (
                <span>{(me?.name ?? "猫").slice(0, 1)}</span>
              )}
            </div>
            <div className="ha-topbar-text">
              <h1>{greetingText()}，{me?.name ?? "同学"}！</h1>
              <p>
                {streak > 0 ? `已连续学习 ${streak} 天` : "今天也要加油"}
                {todaySentences > 0 ? ` · 今日已练 ${todaySentences} 句` : ""}
              </p>
            </div>
            <div className="ha-chips">
              <span className="ha-chip ha-chip--warm">
                <Flame className="h-3.5 w-3.5" />
                {streak} 天
              </span>
              <span className="ha-chip ha-chip--mint">💎 {me?.diamonds ?? 0}</span>
            </div>
          </div>

          {/* ── Hero：开始今日训练 ── */}
          <div className="ha-hero anim-card">
            <span className="ha-hero-badge">🎯 今日目标 {checkInGoal} 句</span>
            <h2>{lastStudied ? "继续今日训练" : "开始今日训练"}</h2>
            <p>
              {lastStudied
                ? `${lastStudied.courseTitle} · ${lastStudied.lessonTitle}`
                : "还没有练习记录，先挑一门合适的课程"}
              {lastStudied && remainSentences > 0 ? ` · 还差 ${remainSentences} 句通关` : ""}
            </p>
            <div className="ha-hero-track">
              <div className="ha-hero-fill" style={{ width: `${todayPercent}%` }} />
            </div>
            <Link href={heroHref} className="ha-hero-cta">
              {lastStudied ? "继续训练" : "去挑课程"}
              <ChevronRight className="h-4 w-4" />
            </Link>
          </div>

          {/* ── 会员条 ── */}
          <div className="anim-card">
            <MembershipCardA
              me={me}
              todaySentences={todaySentences}
              checkInGoal={checkInGoal}
              pronunciationToday={pronunciationToday}
              onOpenMemberInfo={() => setMemberInfoOpen(true)}
              streak={streak}
              checkedIn={checkedIn}
              checkingIn={checkingIn}
              onCheckIn={handleCheckIn}
            />
          </div>

          <div className="ha-grid">
            <div className="ha-col-main">

              {/*
                零练习新用户的「开始第一课」主卡片 —— 必须排在最前。
                判定用 totalSentences === 0（服务端已返回，不额外请求）；
                数据还没到时（stats 为 null）不渲染，避免首屏闪一下再消失。
              */}
              {!!stats && (stats.totalSentences ?? 0) === 0 && (
                <div className="anim-card">
                  <StarterCard />
                </div>
              )}

              {/* ── 并排：今日打卡 / 每日任务 ── */}
              <div className="ha-duo">
                <div className="ha-card anim-card">
                  <div className="ha-title">
                    <h2>● 今日打卡</h2>
                    <button type="button" className="ha-mini-btn" onClick={() => setCheckInRulesOpen(true)}>
                      <HelpCircle className="ha-mini-ico" />
                      签到规则
                    </button>
                  </div>

                  <div className="ha-ci">
                    <div className="ha-ci-left">
                      <div className="ha-ci-flame"><Flame className="h-6 w-6" /></div>
                      <div>
                        <p className="ha-ci-label">连续打卡</p>
                        <div className="ha-ci-numrow">
                          <span ref={streakRef} className="ha-ci-num">{streak}</span>
                          <span className="ha-ci-unit">天</span>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="ha-ci-mid" style={{ marginTop: 12 }}>
                    <div className="ha-ci-goalrow">
                      <span className="ha-ci-goal">今日 {todaySentences} / {checkInGoal} 句</span>
                      {!checkedIn && remainSentences > 0 && (
                        <span className="ha-ci-remain">还差 {remainSentences} 句</span>
                      )}
                    </div>
                    <div className="ha-track">
                      <div
                        className={cn("ha-track-fill", todaySentences >= checkInGoal && "is-done")}
                        style={{ width: `${todayPercent}%` }}
                      />
                    </div>
                  </div>

                  <button
                    ref={checkInBtnRef}
                    onClick={handleCheckIn}
                    disabled={checkedIn || checkingIn}
                    aria-label={
                      checkedIn ? "已签到" :
                      remainSentences > 0 ? `还需练 ${remainSentences} 句` :
                      "签到打卡"
                    }
                    className={cn("ha-ci-btn", checkedIn && "is-done")}
                    style={{ marginTop: 12, width: "100%" }}
                  >
                    {checkingIn ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : checkedIn ? (
                      <Check className="h-4 w-4" />
                    ) : (
                      <CalendarDays className="h-4 w-4" />
                    )}
                    {checkedIn ? "已签到" : "签到 +1"}
                  </button>
                </div>

                <div className="ha-card anim-card">
                  <div className="ha-title">
                    <h2>● 每日任务</h2>
                    <span className="ha-mini-btn" style={{ cursor: "default" }}>
                      {dailyTasks.filter((t) => t.done).length}/{dailyTasks.length}
                    </span>
                  </div>
                  <div>
                    {dailyTasks.map((t) => (
                      <div key={t.txt} className={cn("ha-task", t.done && "is-done")}>
                        <span className="ha-task-dot">{t.done ? "✓" : ""}</span>
                        <span className="ha-task-txt">{t.txt}</span>
                        <span className="ha-task-num">{t.num}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* ── 八宫格入口（仅手机 —— PC 有侧边栏，不重复）── */}
              <div className="ha-entries-wrap anim-card">
                <div className="ha-entries">
                  {MOBILE_ENTRIES.map((item) => {
                    const Icon = item.icon
                    return (
                      <Link key={item.key} href={item.key} className="ha-entry">
                        <span className="ha-entry-ico"><Icon /></span>
                        <span className="ha-entry-label">{item.label}</span>
                      </Link>
                    )
                  })}
                </div>
              </div>

              {/* ── 最近课程 ── */}
              <div className="anim-card">
                <RecentCoursesA
                  recentPractices={stats?.recentPractices ?? []}
                  lastStudied={stats?.lastStudied ?? null}
                />
              </div>

              {/* ── 学习数据四格 + 千小时进度 ── */}
              <div className="ha-card anim-card">
                <div className="ha-title">
                  <h2>● 学习数据</h2>
                  <Link href="/home/store" className="ha-mini-btn">
                    <Plus className="ha-mini-ico" />
                    添加课程
                  </Link>
                </div>

                <div className="ha-parame">
                  <ul>
                    <li>
                      <span>今日练习时长(分钟)</span>
                      <p><b>{fixed(todayMinutes)}</b></p>
                    </li>
                    <li>
                      <span>今日练习(句)</span>
                      <p><b>{stats?.todayCount ?? 0}</b></p>
                    </li>
                    <li>
                      <span>累计练习(句)</span>
                      <p><b>{stats?.totalSentences ?? 0}</b></p>
                    </li>
                    <li>
                      <span>连续天数(天)</span>
                      <p><b>{streak}</b></p>
                    </li>
                  </ul>
                </div>

                <div className="ha-hours">
                  <div className="ha-hours-txt">
                    <div className="ha-hours-title">
                      不积跬步，无以至千里；<br />达成你的<span className="ha-hours-hl">一千小时定律</span>
                    </div>
                    <div className="ha-hours-sub">英语不存在速成，一千小时高质量的输入输出，就是普通人的破局之道</div>
                  </div>
                  <div className="ha-hours-right">
                    <div className="ha-hours-num">{fixed(hoursPercent)}<em>%</em></div>
                    <div className="ha-hours-bar"><i style={{ width: `${fixed(hoursPercent)}%` }} /></div>
                    <div className="ha-hours-label">
                      <span className="ha-hours-cur">{fixed(totalDurationHours, 1)}H</span>
                      <span className="ha-hours-total">/{THOUSAND_HOURS}H COMPLETED</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* ── 学习日历（月历）── */}
              <div className="anim-card">
                <StudyCalendarA
                  heatmap={stats?.heatmap ?? {}}
                  heatmapDuration={stats?.heatmapDuration ?? {}}
                  streakDays={streak}
                />
              </div>

              {/* ── 练习趋势（ECharts）+ 错题统计 ── */}
              <div className="ha-row73">
                <div className="ha-card anim-card">
                  <div className="ha-title">
                    <h2>● 练习趋势</h2>
                  </div>
                  <div className="ha-trend">
                    <PracticeTrendChart data={stats?.weekly ?? []} height={300} />
                  </div>
                </div>
                <div className="ha-card anim-card">
                  <MistakeStatsA stats={stats ?? {
                    streakDays: 0, todayCount: 0, checkedInToday: false,
                    heatmap: {}, heatmapDuration: {}, lastStudied: null,
                    recentPractices: [], checkInDatesThisMonth: [],
                    todaySentences: 0, checkInGoal, weekly: [], pendingReviews: 0,
                  }} />
                </div>
              </div>

            </div>

            {/* 右栏：词汇 / 分享邀请 / 客服（PC 320px 竖排；移动端顺延在主列后） */}
            <div className="ha-col-side">
              <div className="ha-card anim-card">
                <VocabCardA
                  wordCount={stats?.wordbookCount ?? 0}
                  pendingReviews={stats?.pendingReviews ?? 0}
                />
              </div>

              <div className="anim-card">
                <ShareCardA avatar={me?.avatar ?? null} name={me?.name ?? null} />
              </div>

              {/*
                补绑邀请码：分享卡是「我有码、我给别人」，这块是「别人给过我码」，
                意图相反所以分开。已绑定时一行只读；未绑定时一行入口 + 弹窗填写。
              */}
              <div className="anim-card">
                <ReferralBindTrigger />
              </div>

              <div className="anim-card">
                <CsBannerA onFeedback={() => setFeedbackOpen(true)} onInstall={() => setInstallOpen(true)} />
              </div>
            </div>
          </div>

          {/* ── 页脚 ── */}
          <div className="ha-footer">
            <span className="ha-footer-copy">
              © {new Date().getFullYear()} {BRAND.nameZh}. All Rights Reserved.
            </span>
            <div className="ha-footer-links">
              <Link href="/terms">用户协议</Link>
              <Link href="/privacy">隐私政策</Link>
              <Link href="/children-privacy">儿童隐私保护</Link>
            </div>
          </div>
        </div>

        <div className={cn(activeTab === "archive" ? "block" : "hidden")}>
          <ArchivePanel />
        </div>

      </div>

      <CheckInRulesModal
        open={checkInRulesOpen}
        onClose={() => setCheckInRulesOpen(false)}
        todaySentences={todaySentences}
        checkInGoal={checkInGoal}
        onOpenSettings={() => setSettingsOpen(true)}
      />
      <GlobalSettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        initialGoal={checkInGoal}
        onSaved={(g) => setCheckInGoal(g)}
      />
      <FeedbackModal open={feedbackOpen} onClose={() => setFeedbackOpen(false)} />
      <AddToDesktopModal open={installOpen} onClose={() => setInstallOpen(false)} />
      <MembershipInfoModal open={memberInfoOpen} onClose={() => setMemberInfoOpen(false)} />
    </div>
  )
}
