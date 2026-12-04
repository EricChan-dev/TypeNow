"use client"

/**
 * 首页（2026-11 版）。
 *
 * · 逻辑层（state / fetch / 签到 / 弹窗 / 动画）逐行拷贝自 HomeClient.tsx，
 *   功能零变化；展示层为 .ha-* / .hac-* 类 +
 *   src/app/home/home-a.css + home-a-parts.css + home-a-tokens.css。
 * · 区块组件来自 HomeClientAParts1/2（同为逻辑照搬、展示重写）。
 * · 版式：顶栏（头像菜单 + 邀请码）→ Hero「开始今日训练」→ 并排（今日打卡/每日任务）
 *   → 八宫格入口（仅手机）→ 学习数据 → 练习趋势 + 错题
 *   → 右栏（单词本 / 最近课程 / 学习日历）。
 * · 去重口径（2026-11）：
 *   - 今日进度只在 Hero 出现一次（打卡卡只留连续天数 + 签到按钮，不再复述 N/M 句）；
 *   - 会员权益/升级/设置/客服/安装/退出统一收进顶栏「用户菜单」（UserMenu.tsx），
 *     原来常驻的「会员条」整块删除，错题复习也不再在会员条里出现第二次。
 * · 颜色全部走 --cr-* 令牌，深色覆写在 home-a-tokens.css 里。
 */

import { useState, useEffect, useLayoutEffect, useRef, useCallback, Suspense } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { animate, stagger } from "animejs"
import {
  CalendarDays, Check, ChevronRight, Coins, Flame, Gem, Gift, HelpCircle, Loader2, Plus,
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
import { tryAutoDesktopInstall } from "@/components/layout/PwaInstallBridge"
import { HomeLoadingCat } from "@/components/home/HomeLoadingCat"
import { InstallAppEntry } from "@/components/home/InstallAppBanner"
import { MembershipInfoModal } from "@/components/home/MembershipInfoModal"
import { UserMenu } from "@/components/home/UserMenu"
import { ContactEntry } from "@/components/home/ContactEntry"
import { PracticeTrendChart } from "@/components/home/PracticeTrendChart"
import { InviteCenterModal } from "@/components/home/InviteCenterModal"
import { CoinRulesModal } from "@/components/home/CoinRulesModal"
import { NAV_GROUPS } from "@/components/home/nav-groups"
import { toShanghaiDateStr } from "@/lib/practice-stats"
import { hasHomeReviewFacts, homeReviewTaskView } from "@/lib/home-review-task"
import { CHECK_IN_GOAL_DEFAULT, COINS_PER_MEMBER_DAY, MAX_MEMBER_DAYS_PER_MONTH } from "@/lib/coins"
import { AI_OVERAGE_DIAMOND_COST, MEMBER_DAILY_DIAMONDS } from "@/lib/membership-benefits"
import { BRAND } from "@/lib/brand"
import { CORPORATE_PORTAL_URL } from "@/lib/site"
import {
  MistakeStatsA, StudyCalendarA, WeChatLoginBannerA,
} from "@/components/home/HomeClientAParts1"
import { RecentStudyA } from "@/components/home/HomeClientAParts2"
import { CatPawIcon } from "@/components/common/CatBrandMarks"
import { MIMI_ASSET_V } from "@/components/layout/MimiCat"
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
const MOBILE_ENTRIES = [...NAV_GROUPS[1], ...NAV_GROUPS[3]]
  .filter((i) => !i.membersOnly && i.key !== "/home/wordbook")
  .slice(0, 8)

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
  /**
   * 邀请码入口（顶栏唯一动作按钮）→ 邀请中心弹窗。
   * 海报与邀请记录都在弹窗内部，不再单独开一份状态（2026-11 去重）。
   */
  const [inviteOpen, setInviteOpen] = useState(false)
  /** 顶栏「金币 / 钻石 / 连续天数」详情弹层（点击任意一枚打开） */
  const [assetsOpen, setAssetsOpen] = useState(false)
  const [coinRulesOpen, setCoinRulesOpen] = useState(false)
  const assetsRef = useRef<HTMLDivElement>(null)
  /** 今日 AI 口语对话局数（真实计数，来自 ai_talk_logs）——每日任务第 2 项用 */
  const [aiTalkToday, setAiTalkToday] = useState(0)

  useEffect(() => {
    if (!assetsOpen) return
    const onDown = (e: MouseEvent | TouchEvent) => {
      if (!assetsRef.current?.contains(e.target as Node)) setAssetsOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setAssetsOpen(false)
    }
    document.addEventListener("mousedown", onDown)
    document.addEventListener("touchstart", onDown)
    document.addEventListener("keydown", onKey)
    return () => {
      document.removeEventListener("mousedown", onDown)
      document.removeEventListener("touchstart", onDown)
      document.removeEventListener("keydown", onKey)
    }
  }, [assetsOpen])

  const checkInBtnRef = useRef<HTMLButtonElement>(null)
  const streakRef = useRef<HTMLSpanElement>(null)
  const pageRef = useRef<HTMLDivElement>(null)

  const fetchStats = useCallback(async () => {
    setFetchError(false)
    try {
      const res = await fetch("/api/home/stats")
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const d: StatsData = await res.json()
      if (!hasHomeReviewFacts(d)) throw new Error("Invalid review statistics")
      setStats(d)
      setCheckedIn(d.checkedInToday)
      setStreak(d.streakDays)
      setTodaySentences(d.todaySentences ?? 0)
      setCheckInGoal(d.checkInGoal ?? CHECK_IN_GOAL_DEFAULT)
      setAiTalkToday(d.aiTalkToday ?? 0)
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
      void fetchMe()
    }
    document.addEventListener("visibilitychange", refresh)
    window.addEventListener("focus", refresh)
    return () => {
      document.removeEventListener("visibilitychange", refresh)
      window.removeEventListener("focus", refresh)
    }
  }, [fetchStats, fetchMe])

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
    return <HomeLoadingCat />
  }

  const totalDurationHours = stats?.totalDurationHours ?? 0
  const hoursPercent = Math.min(100, (totalDurationHours / THOUSAND_HOURS) * 100)

  const todayMinutes = (stats?.heatmapDuration?.[toShanghaiDateStr()] ?? 0) / 60

  /** 本周练习总句数 —— 学习数据四格用它，避免与 Hero 的今日进度重复 */
  const weekSentences = (stats?.weekly ?? []).reduce((s, d) => s + (d.count ?? 0), 0)

  // ── Hero / 每日任务 用到的派生值（纯展示，无新请求）─────────────────────
  const lastStudied = stats?.lastStudied ?? null
  const remainSentences = Math.max(0, checkInGoal - todaySentences)
  const todayPercent = checkInGoal > 0 ? Math.min(100, (todaySentences / checkInGoal) * 100) : 0
  const reviewTask = homeReviewTaskView(stats
    ? { phase: "ready", dueCount: stats.reviewDueCount, reviewedToday: stats.reviewedToday }
    : { phase: fetchError ? "error" : "loading" })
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
      // 2026-11：产品口径把「AI 评测次数」切到 AI 口语对话，句子跟读评分
      // 是另一个维度，不再出现在这个每日任务里。
      done: aiTalkToday >= 1,
      txt: "和 AI 口语聊 1 局",
      num: aiTalkToday > 0 ? `今日 ${aiTalkToday} 局` : "待完成",
    },
  ]

  return (
    <div ref={pageRef} className="h-full overflow-y-auto scrollbar-none">
      <div className="ha-root">

        {/* 内容层 = 容器查询的容器（见 home-a.css 的 .ha-content）。
            为什么单独一层：container-type 会建立 layout containment、成为
            fixed 后代的包含块，而页面里的收藏成功收据等弹层就是 fixed；
           弹窗都渲染在文件末尾、这一层外面，圈进来会把它们定位搞坏。 */}
        <div className="ha-content">

        {/* 「添加到桌面」不再是一条通栏提示条（2026-11-19 用户反馈「别一直显示
            那么大」），改成顶栏一个图标按钮，见下方 ha-topbar-actions。 */}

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

          {/*
            顶栏（2026-11 去重口径）：
            左 = 头像 + 问候 + ▾ → 点开「账户菜单」（会员权益/设置/客服/安装/退出），
            中 = 连续天数 / 钻石，
            右 = 「邀请码」入口（点开 InviteCenterModal：我的码 / 海报 / 记录 / 填码 / 规则）。
            账户类动作不再散落在页面中部，也不再各占一个顶栏图标。
          */}
          <div className="ha-topbar anim-card">
            <UserMenu
              me={me}
              greeting={greetingText()}
              onOpenMemberInfo={() => setMemberInfoOpen(true)}
              onOpenSettings={() => setSettingsOpen(true)}
              onOpenFeedback={() => setFeedbackOpen(true)}
              onOpenInstall={() => setInstallOpen(true)}
            />
            <div className="ha-chips" ref={assetsRef}>
              <button
                type="button"
                className="ha-chip ha-chip--warm"
                onClick={() => setAssetsOpen((v) => !v)}
                aria-expanded={assetsOpen}
                title="连续打卡天数 · 点击查看金币与钻石"
              >
                <Flame className="h-3.5 w-3.5" />
                {streak} 天
              </button>
              <button
                type="button"
                className="ha-chip ha-chip--gold"
                onClick={() => setAssetsOpen((v) => !v)}
                aria-expanded={assetsOpen}
                title="金币 · 点击查看用途与兑换"
              >
                <Coins className="h-3.5 w-3.5" />
                {me?.coins ?? 0}
              </button>
              <button
                type="button"
                className="ha-chip ha-chip--mint"
                onClick={() => setAssetsOpen((v) => !v)}
                aria-expanded={assetsOpen}
                title="钻石 · 点击查看用途"
              >
                <Gem className="h-3.5 w-3.5" />
                {me?.diamonds ?? 0}
              </button>

              {assetsOpen && (
                <div className="ha-assets" role="dialog" aria-label="我的资产">
                  <div className="ha-assets-row">
                    <span className="ha-assets-ico ha-assets-ico--gold">
                      <Coins className="h-4 w-4" />
                    </span>
                    <div>
                      <b>金币 {me?.coins ?? 0}</b>
                      <p>
                        练习、打卡、完成任务获得，不用花钱买。
                        规则上 {COINS_PER_MEMBER_DAY} 金币 = 1 天会员（每人每月最多{" "}
                        {MAX_MEMBER_DAYS_PER_MONTH} 天），兑换入口尚未开放。
                      </p>
                    </div>
                  </div>
                  <div className="ha-assets-row">
                    <span className="ha-assets-ico ha-assets-ico--mint">
                      <Gem className="h-4 w-4" />
                    </span>
                    <div>
                      <b>钻石 {me?.diamonds ?? 0}</b>
                      <p>
                        AI 助手、AI 讲解超出每日额度后使用，每次 {AI_OVERAGE_DIAMOND_COST} 颗；
                        会员每天赠送 {MEMBER_DAILY_DIAMONDS} 颗。
                      </p>
                    </div>
                  </div>
                  <div className="ha-assets-row">
                    <span className="ha-assets-ico ha-assets-ico--warm">
                      <Flame className="h-4 w-4" />
                    </span>
                    <div>
                      <b>连续打卡 {streak} 天</b>
                      <p>每天练满 {checkInGoal} 句即可签到，断签后从 1 重新计算。</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="ha-assets-link"
                    onClick={() => {
                      setAssetsOpen(false)
                      setCoinRulesOpen(true)
                    }}
                  >
                    怎么看金币怎么赚（金币规则）
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>
            <div className="ha-topbar-actions">
              <ContactEntry />
              <span className="md:hidden">
                <InstallAppEntry
                  onInstall={() => {
                    void tryAutoDesktopInstall().then((outcome) => {
                      if (outcome === "unsupported") setInstallOpen(true)
                    })
                  }}
                />
              </span>
              <button
                type="button"
                className="ha-ico-btn ha-ico-btn--invite"
                onClick={() => setInviteOpen(true)}
                aria-label="邀请码"
                title="邀请码"
              >
                <Gift className="h-4 w-4" />
                <span>邀请码</span>
              </button>
            </div>
          </div>

          {/*
            今日训练：原来 Hero（今日 N/M 句 + 继续训练）和「今日打卡」卡是两块，
            但说的都是「今天练了多少句」—— 合成一张卡：上面是进度与继续训练，
            下沿一条分隔线放签到。每日任务紧挨着并排。
          */}
          <div className="ha-today-row">
            <div className="ha-hero anim-card">
              <div className="ha-hero-top">
                <div className="ha-hero-main">
                  <span className="ha-hero-badge">🎯 今日 {todaySentences}/{checkInGoal} 句</span>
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
                </div>
                <Link href={heroHref} className="ha-hero-cta">
                  {lastStudied ? "继续训练" : "去挑课程"}
                  <ChevronRight className="h-4 w-4" />
                </Link>
              </div>

              <div className="ha-hero-checkin">
                <div className="ha-hero-streak">
                  <img
                    src={
                      todaySentences > 0 || checkedIn
                        ? `/mimi/mimi-awake-static.png${MIMI_ASSET_V}`
                        : `/mimi/mimi-sleep-static.png${MIMI_ASSET_V}`
                    }
                    alt=""
                    aria-hidden="true"
                    title={todaySentences > 0 || checkedIn ? "今日已叫醒小咪" : "练一句就能叫醒小咪"}
                    className="h-6 w-auto shrink-0 select-none"
                  />
                  <span className="ha-hero-flame"><Flame className="h-4 w-4" /></span>
                  <span className="ha-hero-streak-txt">
                    连续 <b ref={streakRef}>{streak}</b> 天
                  </span>
                  <button
                    type="button"
                    className="ha-hero-rules"
                    onClick={() => setCheckInRulesOpen(true)}
                  >
                    <HelpCircle className="h-3.5 w-3.5" />
                    签到规则
                  </button>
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
                  className={cn("ha-hero-checkin-btn", checkedIn && "is-done")}
                >
                  {checkingIn ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : checkedIn ? (
                    <CatPawIcon size={15} />
                  ) : (
                    <CalendarDays className="h-4 w-4" />
                  )}
                  {checkedIn
                    ? "已打卡"
                    : remainSentences > 0
                      ? `还差 ${remainSentences} 句可签到`
                      : "签到 +1"}
                </button>
              </div>
            </div>

            {/* ── 八宫格高频入口（仅手机显示，紧贴「继续今日训练」主卡正下方；PC 端 display:none 不占栅格位）── */}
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

            {/* ── 每日任务（PC 与今日训练同排，手机排在高频入口下方）── */}
            <div className="ha-card anim-card ha-tasks-card">
              <div className="ha-title">
                <h2>● 每日任务</h2>
                <span className="ha-mini-btn" style={{ cursor: "default" }}>
                  {dailyTasks.filter((t) => t.done).length + (reviewTask.status === "completed" ? 1 : 0)}/{dailyTasks.length + 1}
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
                <Link href="/home/review" className={cn("ha-task", reviewTask.status === "completed" && "is-done")}>
                  <span className="ha-task-dot">{reviewTask.status === "completed" ? "✓" : ""}</span>
                  <span className="ha-task-txt">每日错题</span>
                  <span className="ha-task-num">{reviewTask.label}</span>
                </Link>
              </div>
            </div>
          </div>

          {/*
            原来这里有常驻的「会员条」（会员指标 + 会员信息/设置/错题复习/退出 四个按钮），
            其中今日练习句数、错题复习、设置、退出都与页面其他位置重复。
            2026-11 起整块删除：账户类动作全部收进顶栏的 UserMenu，
            今日进度只在 Hero 出现一次。
          */}

          <div className="ha-grid">
            <div className="ha-col-main">

              {/*
                零练习新用户的「开始第一课」主卡片 —— 必须排在最前。
                判定用 totalSentences === 0（服务端已返回，不额外请求）；
                数据还没到时（stats 为 null）不渲染，避免首屏闪一下再消失。
              */}
              {!!stats && (stats.totalSentences ?? 0) === 0 && (
                <div className="anim-card ha-card-starter">
                  <StarterCard />
                </div>
              )}

              {/* ── 学习数据四格 + 千小时进度 ── */}
              <div className="ha-card anim-card ha-card-stats">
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
                      <span>本周练习(句)</span>
                      <p><b>{weekSentences}</b></p>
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
                    <div className="ha-hours-bar" style={{ overflow: "visible" }}>
                      <i style={{ width: `${fixed(hoursPercent)}%`, position: "relative" }}>
                        <span
                          aria-hidden="true"
                          style={{
                            position: "absolute",
                            right: -6,
                            top: "50%",
                            transform: "translateY(-50%)",
                            display: "inline-flex",
                            color: "var(--brand, #2563eb)",
                            pointerEvents: "none",
                          }}
                        >
                          <CatPawIcon size={12} />
                        </span>
                      </i>
                    </div>
                    <div className="ha-hours-label">
                      <span className="ha-hours-cur">{fixed(totalDurationHours, 1)}H</span>
                      <span className="ha-hours-total">/{THOUSAND_HOURS}H COMPLETED</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* ── 练习趋势（ECharts）+ 错题统计 ── */}
              <div className="ha-row73">
                <div className="ha-card anim-card">
                  <div className="ha-title">
                    <h2>● 练习趋势</h2>
                  </div>
                  <div className="ha-trend">
                    <PracticeTrendChart data={stats?.weekly ?? []} height={220} />
                  </div>
                </div>
                {/* .hac-mistake 自带卡面，外层只留动画钩子 */}
                <div className="anim-card">
                  <MistakeStatsA stats={stats ?? {
                    streakDays: 0, todayCount: 0, checkedInToday: false,
                    heatmap: {}, heatmapDuration: {}, lastStudied: null,
                    recentPractices: [], checkInDatesThisMonth: [],
                    todaySentences: 0, checkInGoal, weekly: [], pendingReviews: 0,
                    reviewDueCount: 0, reviewedToday: 0,
                  }} />
                </div>
              </div>

            </div>

            {/* 右栏：最近学习 / 学习日历
                （PC 竖排；移动端顺序靠 CSS order 还原：最近学习在八宫格之后、
                 日历在学习数据之后 —— 见 home-a.css 的 ≤1023 块）
                「分享邀请」「绑定邀请码」两块不再常驻 —— 按 2026-11 口径收进
                顶栏的「邀请码」入口，点开是 InviteCenterModal。 */}
            <div className="ha-col-side">
              {/* .hac-recent 自带卡面（背景/边框/圆角），外层不再套 .ha-card，避免双层面板 */}
              <div className="anim-card ha-side-recent">
                <RecentStudyA
                  recentPractices={stats?.recentPractices ?? []}
                  lastStudied={stats?.lastStudied ?? null}
                  pendingReviews={stats?.pendingReviews ?? 0}
                />
              </div>

              <div className="anim-card ha-card-cal">
                <StudyCalendarA
                  heatmap={stats?.heatmap ?? {}}
                  heatmapDuration={stats?.heatmapDuration ?? {}}
                  streakDays={streak}
                />
              </div>
              {/* 客服/安装入口已并入顶栏账户菜单，不再单独占一张卡 */}
            </div>
          </div>

          {/* ── 页脚 ── */}
          <div className="ha-footer">
            <span className="ha-footer-copy">
              © {new Date().getFullYear()} {BRAND.nameZh}. All Rights Reserved.
            </span>
            <div className="ha-footer-links">
              <a href={CORPORATE_PORTAL_URL} target="_blank" rel="noopener noreferrer">企业官网</a>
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
      <CoinRulesModal open={coinRulesOpen} onClose={() => setCoinRulesOpen(false)} />
      <InviteCenterModal
        open={inviteOpen}
        onClose={() => setInviteOpen(false)}
        avatar={me?.avatar ?? null}
        name={me?.name ?? null}
      />
      </div>
    </div>
  )
}
