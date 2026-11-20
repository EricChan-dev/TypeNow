"use client"

import { useEffect, useState, type CSSProperties, type ReactNode } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import {
  BarChart3,
  BookMarked,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  Clock,
  Crown,
  FileText,
  Flame,
  History,
  Info,
  ListOrdered,
  Play,
  PlayCircle,
  Quote,
  Sparkles,
  Trash2,
  XCircle,
} from "lucide-react"
import { getCategoryLabel, resolveCourseCover } from "@/lib/course-cover"
import { resolveCourseOrigin } from "@/lib/course-origin"
import { trackCourseOpen } from "@/lib/analytics"
import { FREE_PRACTICE_MINUTES_PER_DAY } from "@/lib/free-time"
import { FeedbackModal } from "@/components/home/FeedbackModal"
import { modeStorageKey, resolvePracticeMode, type PracticeMode } from "@/lib/practice-mode"
import { ModeSelectModal } from "@/components/home/learn/ModeSelectModal"
import { UpgradeCta } from "@/components/home/UpgradeCta"
import type { GrammarPoint, LessonComplexity } from "@/lib/course-ai"

/**
 * 我的课程 · 课程详情页。
 *
 * ── 三处刻意裁定（都是「不造假数据」决议的落点）────────────────────
 *
 * 1. **课节级付费墙不搬**。课节锁定（pay-locked +「开通解锁」升级框）与
 *    我们的模型不符：每节课都能进，免费档限制在时长（每天 30 分钟，
 *    lib/free-time），句子全量下发。课节锁等于按钮承诺一个不存在的限制。
 *    课程级的会员引导照做，但文案说的是真话（「开通会员，不限练习时长」），
 *    锁定提示也只描述真实限制。
 * 2. **难度标签不渲染**。courses 表没有
 *    difficulty 列、sentences.difficulty 全库恒为 1，派生不出真实难度。
 *    `.course-meta-line` 只保留在学人数。
 * 3. **语法点 / 句子复杂度是真实生成 + 落库缓存**（不是占位）：课节展开时
 *    按需请求 /api/lessons/[id]/ai（一个课节只生成一次，之后命中缓存）。
 *    逐块校验放行 —— 没产出的块显示「暂未产出」，绝不编造。
 *    核心词汇 / 核心短语从 sentences.words / chunks / dependency_analysis
 *    现场派生（/api/lessons/[id]/insight，规则在 lib/lesson-insight.ts）。
 *
 * ── 图标约定 ────────────────────────────────────────────────────────────────
 *
 * 本仓统一 lucide 图标（不引入 remixicon 字体图标）。
 * course-detail.css 里大量选择器落在 `i` 元素上（按钮里的圆形图标底、
 * 状态色、字号），所以 lucide 组件外面包一层 `<i>`：装饰由 CSS 的 `i`
 * 规则给，图形尺寸由 lucide 的 size 给（font-size 对 svg 无效）。
 */

interface LessonInfo {
  id: string
  title: string
  summary: string | null
  sortOrder: number
  sentenceCount: number
  state: "completed" | "current" | "none"
  lastPracticedAt: string | null
  /** 该课节累计练完几轮（跨模式求和）；0 = 还没练到过完成页。 */
  completedRounds?: number
}

interface DetailData {
  course: {
    id: string
    title: string
    description: string | null
    coverUrl: string | null
    learnerCount: number | null
    categoryKey: string | null
    subCategoryKey: string | null
    textbookVersion: string | null
    /** 课程来源：官方 / 会员投稿（投稿课才展示「举报侵权」）。 */
    source?: "official" | "user"
    sourceName?: string
  }
  stats: {
    practiceCount: number
    /** 累计完成轮次：练到完成页算 1 次（「练习次数」卡的真实口径）。 */
    completedRounds?: number
    completedSentences: number
    mistakeCount: number
    elapsedSeconds: number
  }
  progress: { completedLessons: number; totalLessons: number; percent: number }
  viewer: { isPro: boolean; trialAvailable: boolean; acquired: boolean }
  lessons: LessonInfo[]
}

interface InsightData {
  vocab: { word: string; pos: string; count: number }[]
  phrases: { phrase: string; count: number }[]
  grammar: null
  complexity: null
}

type InsightSlot = InsightData | "loading" | "error"

/** 课节分析：语法点 + 句子复杂度，来自 /api/lessons/[id]/ai（落库缓存）。 */
interface AiInsightData {
  grammar: GrammarPoint[] | null
  complexity: LessonComplexity | null
}
type AiSlot = AiInsightData | "loading" | "error"
/** 课程简介（任务④）：课程级 AI 导学文案，来自 /api/courses/[id]/ai-intro。失败/未生成整块收起。 */
type AiIntroState = { status: "loading" | "ready" | "hidden"; text?: string }

/** 图标包一层 <i>：CSS 的 `i` 规则（圆底/颜色）落在包装上，svg 尺寸由 size 给。 */
const iconWrap: CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  // .detailname button i 有 text-indent:2px（给字体图标调的），svg 不需要
  textIndent: 0,
}

function Icon({ children }: { children: ReactNode }) {
  return <i style={iconWrap}>{children}</i>
}

/** 学习时长的人话格式（直接渲染「N秒」在几千秒时不可读）。 */
export function formatStudyDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds))
  if (s < 60) return `${s}秒`
  if (s < 3600) return `${Math.round(s / 60)}分钟`
  return `${(s / 3600).toFixed(1)}小时`
}

/** 「最近练习」的相对时间。 */
export function formatRelativeTime(iso: string): string {
  const t = new Date(iso).getTime()
  if (!Number.isFinite(t)) return ""
  const diff = Date.now() - t
  const min = Math.floor(diff / 60000)
  if (min < 1) return "刚刚"
  if (min < 60) return `${min} 分钟前`
  const hr = Math.floor(min / 60)
  if (hr < 24) return `${hr} 小时前`
  const day = Math.floor(hr / 24)
  if (day < 30) return `${day} 天前`
  return new Date(t).toLocaleDateString("zh-CN")
}

export function CourseDetailClient({
  courseId,
  from,
}: {
  courseId: string
  /**
   * 用户是从哪个列表页点进来的（`?from=`，见 `@/lib/course-origin`）。
   * 决定返回条回到哪一页：从单词课来就回单词课，不要一律扔回课程列表。
   */
  from?: string | string[] | null
}) {
  const router = useRouter()
  const backTo = resolveCourseOrigin(from)
  const [data, setData] = useState<DetailData | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const [notFound, setNotFound] = useState(false)
  /** 「举报侵权」弹窗（仅会员投稿课）：复用全局反馈通道，主题写成侵权举报。 */
  const [reportOpen, setReportOpen] = useState(false)
  // 封面兜底：cover_url 可能是外链或后台上传的 base64，加载失败退回渐变色卡
  //（与 store/CourseDetailClient、CourseCard 的同一处兜底对应）。
  const [coverFailed, setCoverFailed] = useState(false)
 // 展开的课节（允许多个同时展开）
  const [expandedIds, setExpandedIds] = useState<ReadonlySet<string>>(new Set())
  // 课节学习要点缓存：展开时才拉，拉过就不再拉
  const [insights, setInsights] = useState<Record<string, InsightSlot>>({})
  // 课节分析缓存（语法点/句子复杂度）：与 insights 同一套懒加载策略，所有课节一致
  const [aiSlots, setAiSlots] = useState<Record<string, AiSlot>>({})
  // 课程简介：独立请求（路由侧落库缓存、缓存优先，详情页每次加载都调）
  const [aiIntro, setAiIntro] = useState<AiIntroState>({ status: "loading" })

  useEffect(() => {
    let cancelled = false
    // loading 的初值就是 true，不在这里同步 setLoading(true)——
    // react-hooks/set-state-in-effect 禁止 effect 体内同步 setState；
    // 本页面也不存在「同组件内换 courseId」的路径（课→课必经列表页）。
    // 与商城详情同一支漏斗事件：点进具体课程代表真实学习意图
    trackCourseOpen(courseId)
    fetch(`/api/courses/${courseId}/detail`)
      .then(async (r) => {
        if (r.status === 404) {
          if (!cancelled) setNotFound(true)
          return null
        }
        if (!r.ok) throw new Error(`HTTP ${r.status}`)
        return (await r.json()) as DetailData
      })
      .then((json) => {
        if (cancelled) return
        if (json) setData(json)
        else if (!notFound) setLoadError(true)
      })
      .catch(() => {
        if (!cancelled) setLoadError(true)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
    // notFound 只读一次做兜底判断，进依赖会让 404 分支自我循环
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [courseId])

  // 课程简介：课程级导学内容，所有人可见（与课节级分析同口径，均无会员门）。
  // 路由缓存优先所以通常很快；失败/未生成 → 整块收起，不占版面也不弹错。
  // loading 的初值就是 loading，不在这里同步 setState（react-hooks/set-state-in-effect）。
  useEffect(() => {
    let cancelled = false
    fetch(`/api/courses/${courseId}/ai-intro`)
      .then(async (r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`)
        return (await r.json()) as { intro: string }
      })
      .then((json) => {
        if (!cancelled) setAiIntro({ status: "ready", text: json.intro })
      })
      .catch(() => {
        if (!cancelled) setAiIntro({ status: "hidden" })
      })
    return () => {
      cancelled = true
    }
  }, [courseId])

  const toggleLesson = (lessonId: string) => {
    const isExpanding = !expandedIds.has(lessonId)

    setExpandedIds((prev) => {
      const next = new Set(prev)
      if (next.has(lessonId)) next.delete(lessonId)
      else next.add(lessonId)
      return next
    })

    // 首次展开才请求学习要点（懒加载：596 课节的课程不能全量随页面下发）。
    // fetch 必须放在 updater 外面——setState 的 updater 必须是纯函数，
    // StrictMode 下 updater 会跑两遍，请求就发两次了。
    const slot = insights[lessonId]
    if (isExpanding && (!slot || slot === "error")) {
      setInsights((cur) => ({ ...cur, [lessonId]: "loading" }))
      fetch(`/api/lessons/${lessonId}/insight`)
        .then(async (r) => {
          if (!r.ok) throw new Error(`HTTP ${r.status}`)
          return (await r.json()) as InsightData
        })
        .then((json) => {
          setInsights((c) => ({ ...c, [lessonId]: json }))
        })
        .catch(() => {
          setInsights((c) => ({ ...c, [lessonId]: "error" }))
        })
    }

    // 课节分析（语法点/句子复杂度）：所有人可见（2026-10 产品决定，取消「免费仅第一课节」）。
    // 服务端已无会员门；这里按课节懒加载，展开一次拉一次，失败可收起重试。
    const aiSlot = aiSlots[lessonId]
    if (isExpanding && (!aiSlot || aiSlot === "error")) {
      setAiSlots((cur) => ({ ...cur, [lessonId]: "loading" }))
      fetch(`/api/lessons/${lessonId}/ai`)
        .then(async (r) => {
          if (!r.ok) throw new Error(`HTTP ${r.status}`)
          return (await r.json()) as AiInsightData
        })
        .then((json) => {
          setAiSlots((c) => ({ ...c, [lessonId]: json }))
        })
        .catch(() => {
          setAiSlots((c) => ({ ...c, [lessonId]: "error" }))
        })
    }
  }

  // 进入学习前的「选择练习模式」弹窗：点课节先弹窗选模式，「开始练习」才跳
  // 练习页。打开时读本课时的上次模式（localStorage）作为预选，没有则听写。
  // 在点击时读 localStorage 并整体 setState，避免 effect 里读存储再 setState。
  const [modePick, setModePick] = useState<{ lessonId: string; initialMode: PracticeMode } | null>(
    null,
  )

  const startLesson = (lessonId: string) => {
    const stored = window.localStorage.getItem(modeStorageKey(lessonId))
    setModePick({ lessonId, initialMode: resolvePracticeMode({ storedMode: stored }) })
  }

  const unenroll = async () => {
 // 本仓没有全局确认弹窗组件，用原生 confirm
    if (!window.confirm("确定要移除此课程吗？移除后可在课程市场重新加入。")) return
    try {
      const res = await fetch("/api/user/acquired-courses", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ courseId }),
      })
      if (res.ok) router.push("/home/courses")
      else window.alert("移除失败，请稍后重试")
    } catch {
      window.alert("操作失败，请稍后重试")
    }
  }

  if (loading) {
    return (
      <div className="course-detail">
        <div className="maxWidth">
          <p style={{ padding: "80px 0", textAlign: "center", color: "#94a3b8", fontSize: 14 }}>
            正在加载课程…
          </p>
        </div>
      </div>
    )
  }

  if (notFound || (!data && loadError)) {
    return (
      <div className="course-detail">
        <div className="maxWidth">
          <div style={{ padding: "80px 20px", textAlign: "center" }}>
            <p style={{ fontSize: 15, color: "#475569", marginBottom: 12 }}>
              {notFound ? "课程未找到或已下架" : "课程详情加载失败"}
            </p>
            <Link
              href={backTo.href}
              style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 14, color: "#2C5AF4" }}
            >
              <ChevronLeft size={16} />
              {backTo.label}
            </Link>
          </div>
        </div>
      </div>
    )
  }

  if (!data) return null

  const { course, stats, progress, viewer, lessons } = data
  const cover = resolveCourseCover(course)
  const categoryLabel = getCategoryLabel(course.categoryKey, course.subCategoryKey)
  const currentLesson = lessons.find((l) => l.state === "current")
  const primaryLesson = currentLesson ?? lessons[0]

  return (
    <div className="course-detail">
      <div className="maxWidth">
 {/* ── 返回条（.location）── */}
        <div className="location">
          <div className="back">
            <Link href={backTo.href} aria-label={backTo.label}>
              <Icon>
                <ChevronLeft size={20} />
              </Icon>
            </Link>
          </div>
          <h2>
            <Link href={backTo.href} style={{ color: "inherit", textDecoration: "none" }}>
              <span style={{ paddingTop: 0 }}>{backTo.label}</span>
            </Link>
          </h2>
        </div>

        <div>
 {/* ── 课程头（.detailname）── */}
          <div className="detailname">
            <div className="img">
              {cover.kind === "image" && !coverFailed ? (
                // 裸 img 而不是 next/image：cover_url 可能是外链或 base64 dataURL，
                // next/image 对未登记 remotePatterns 的域名会直接抛错（store 详情同口径）
                /* eslint-disable-next-line @next/next/no-img-element */
                <img src={cover.src} alt="" onError={() => setCoverFailed(true)} />
              ) : (
                // 无图兜底与市场详情（store/CourseDetailClient）同口径：渐变 + 分类标签 + 标题，
                // 不能只渲染一块空色块——标题右侧虽有 h2，但封面本身空着观感很差。
                <div
                  style={{
                    background: cover.gradient,
                    // 与封面素材同比例（3:2），无图兜底也保持与真图一致的高度
                    aspectRatio: "3 / 2",
                    borderRadius: 10,
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 8,
                    padding: 24,
                    textAlign: "center",
                  }}
                >
                  <span
                    style={{
                      fontSize: 12,
                      color: "rgba(255,255,255,0.85)",
                      background: "rgba(0,0,0,0.18)",
                      borderRadius: 999,
                      padding: "2px 10px",
                    }}
                  >
                    {categoryLabel}
                  </span>
                  <span style={{ fontSize: 16, fontWeight: 600, color: "#fff" }}>{course.title}</span>
                </div>
              )}
            </div>
            <div className="text">
              <h2>
                {course.title}
                {course.description ? <span>{course.description}</span> : null}
              </h2>
              {(course.categoryKey === "school_sync" || course.categoryKey === "graded_reading") && (
                <p style={{ fontSize: 12, lineHeight: 1.6, opacity: 0.6, marginTop: 4 }}>
                  {course.categoryKey === "school_sync"
                    ? "本课程依据教材词汇范围自行编排，非官方授权，也不包含教材原文。"
                    : "本课程按分级读物的难度体系自行编排，非官方授权，也不包含原书内容。"}
                </p>
              )}
              <div className="course-meta-line">
                {/* 难度标签刻意不渲染：库里没有真实的难度数据（见文件头差异 2） */}
                <span className="enroll-count" title="热度">
                  <Icon>
                    <Flame size={14} className="text-[#f97316]" />
                  </Icon>
                  {course.learnerCount ?? 0}
                </span>
              </div>
              <div className="rate">
                <label>
                  学习进度
                  <em>
                    {progress.percent}%（{progress.completedLessons}/{progress.totalLessons} 节）
                  </em>
                </label>
                <p>
                  <span style={{ width: `${progress.percent}%` }} />
                </p>
              </div>
              <div className="course-actions">
                {primaryLesson && (
                  <button
                    type="button"
                    className="course-primary-action"
                    onClick={() => startLesson(primaryLesson.id)}
                  >
                    <Icon>
                      <Play size={12} />
                    </Icon>
                    {currentLesson ? "继续学习" : "开始学习"}
                  </button>
                )}
                {!viewer.isPro && (
                  <button
                    type="button"
                    className="btn-unlock-course"
                    onClick={() => router.push("/home/membership")}
                  >
                    <Icon>
                      <Crown size={12} />
                    </Icon>
                    开通会员，解锁全部句子
                  </button>
                )}
                {viewer.acquired && (
                  <Link
                    className="btn-unenroll"
                    href="/home/courses"
                    onClick={(e) => {
                      e.preventDefault()
                      void unenroll()
                    }}
                  >
                    <Icon>
                      <Trash2 size={16} />
                    </Icon>
                    移除课程
                  </Link>
                )}
              </div>
              {!viewer.isPro && (
                <p className="course-locked-tip">
                  <Icon>
                    <Info size={14} />
                  </Icon>
                  <span>免费账户每天可练 {FREE_PRACTICE_MINUTES_PER_DAY} 分钟（全站课程完整可用），</span>
                  {/* 只陈述限制等于把用户晾在原地：动作直接给出。体验领取
                      （2026-10-21 用户要求）不在这里放 —— 只留开通会员。 */}
                  <UpgradeCta
                    upgradeLabel="开通会员解锁全部内容"
                    join=""
                    hideClaim
                  />
                </p>
              )}
            </div>
          </div>

          {/* ── 课程简介（课程级导学，所有人可见）── */}
          {aiIntro.status !== "hidden" && (
            <div className="ai-intro-section">
              <h5>
                <Icon>
                  <Sparkles size={20} />
                </Icon>
                课程简介
              </h5>
              {aiIntro.status === "loading" ? (
                <p className="ai-intro-loading">正在生成课程简介…</p>
              ) : (
                <>
                  {(aiIntro.text ?? "")
                    .split("\n")
                    .filter(Boolean)
                    .map((para, pIdx) => (
                      <p key={pIdx}>{para}</p>
                    ))}
                  {/* 依《人工智能生成合成内容标识办法》显式标注 AI 生成；
                      同时保留「仅供参考」，避免被当成教材原文或权威结论。 */}
                  <p className="ai-intro-note">以上简介由 AI 生成，仅供参考</p>
                </>
              )}
            </div>
          )}

 {/* ── 学习统计（.study-stats-section，4 卡）── */}
          <div className="study-stats-section">
            <h5>
              <Icon>
                <BarChart3 size={20} />
              </Icon>
              学习统计
            </h5>
            <div className="stats-cards">
              {/*
                「练习次数」在 2026-11 之前读的是 practiceCount —— 那是
                practice_sessions 的**行数**（课节×模式槽位），3 个课节各练 3 遍
                也只会显示 3，和「次数」不是一回事。现在读 completedRounds：
                练到完成页算 1 次、半途退出不计、跨模式求和。
              */}
              <div className="stat-card" title="练到完成页算 1 次；半途退出不计（听写 3 轮 + 拼图 1 轮 = 4 次）">
                <div className="stat-icon practice">
                  <Icon>
                    <Play size={22} />
                  </Icon>
                </div>
                <div className="stat-info">
                  <span className="stat-value">
                    {stats.completedRounds ?? stats.practiceCount}
                  </span>
                  <span className="stat-label">练习次数</span>
                </div>
              </div>
              <div className="stat-card">
                <div className="stat-icon sentences">
                  <Icon>
                    <BookOpen size={22} />
                  </Icon>
                </div>
                <div className="stat-info">
                  <span className="stat-value">{stats.completedSentences}</span>
                  <span className="stat-label">完成句子</span>
                </div>
              </div>
              <div className="stat-card">
                <div className="stat-icon mistakes">
                  <Icon>
                    <XCircle size={22} />
                  </Icon>
                </div>
                <div className="stat-info">
                  <span className="stat-value">{stats.mistakeCount}</span>
                  <span className="stat-label">错题数</span>
                </div>
              </div>
              <div className="stat-card">
                <div className="stat-icon time">
                  <Icon>
                    <Clock size={22} />
                  </Icon>
                </div>
                <div className="stat-info">
                  <span className="stat-value">{formatStudyDuration(stats.elapsedSeconds)}</span>
                  <span className="stat-label">学习时长</span>
                </div>
              </div>
            </div>
          </div>

 {/* ── 课程目录（.lesson-list-section）── */}
          <div className="lesson-list-section">
            <div className="section-header">
              <h3>
                <Icon>
                  <ListOrdered size={22} />
                </Icon>
                课程目录
              </h3>
              <div className="header-right">
                <span className="lesson-count">共 {progress.totalLessons} 课节</span>
              </div>
            </div>
            <ul className="lesson-list">
              {lessons.map((lesson, idx) => {
                const expanded = expandedIds.has(lesson.id)
                const insight = insights[lesson.id]
                return (
                  <li
                    key={lesson.id}
                    className={[
                      "lesson-item-wrapper",
                      lesson.state === "completed" ? "completed" : "",
                      lesson.state === "current" ? "current" : "",
                      expanded ? "expanded" : "",
                    ]
                      .filter(Boolean)
                      .join(" ")}
                  >
                    <div className="lesson-item" onClick={() => toggleLesson(lesson.id)}>
                      <div className="lesson-status">
                        {lesson.state === "completed" && (
                          <i className="status-completed" style={iconWrap}>
                            <CheckCircle2 size={22} />
                          </i>
                        )}
                        {lesson.state === "current" && (
                          <i className="status-progress" style={iconWrap}>
                            <PlayCircle size={22} />
                          </i>
                        )}
                      </div>
                      <div className="lesson-number">{String(idx + 1).padStart(2, "0")}</div>
                      <div className="lesson-content">
                        <span className="lesson-title">{lesson.title}</span>
                        {lesson.summary ? (
                          <p className="lesson-description">{lesson.summary}</p>
                        ) : null}
                      </div>
                      <div className="lesson-right">
                        <span className="sentence-count">{lesson.sentenceCount} 句</span>
                        {/*
                          「已练 N 次」：练到完成页算 1 次（半途退出不计），
                          跨模式求和。0 次不显示 —— 一排 0 只是噪音，
                          「没练过」已经由状态（无 ✓ / 无「继续」）表达。
                        */}
                        {(lesson.completedRounds ?? 0) > 0 && (
                          <span
                            className="lesson-rounds"
                            title={`已练 ${lesson.completedRounds} 次（练到完成页算 1 次，半途退出不计）`}
                          >
                            已练 {lesson.completedRounds} 次
                          </span>
                        )}
                        {lesson.lastPracticedAt && (
                          <span className="last-practice-time">
                            <Icon>
                              <Clock size={12} />
                            </Icon>
                            {formatRelativeTime(lesson.lastPracticedAt)}
                          </span>
                        )}
                        <i
                          className={`lesson-toggle-icon${expanded ? " rotated" : ""}`}
                          style={iconWrap}
                        >
                          <ChevronDown size={18} />
                        </i>
                      </div>
                      <div className="lesson-actions" onClick={(e) => e.stopPropagation()}>
                        {lesson.state === "completed" && (
                          <button type="button" className="btn-review" onClick={() => startLesson(lesson.id)}>
                            <Icon>
                              <History size={14} />
                            </Icon>
                            复习
                          </button>
                        )}
                        {lesson.state === "current" && (
                          <button type="button" className="btn-continue" onClick={() => startLesson(lesson.id)}>
                            <Icon>
                              <Play size={14} />
                            </Icon>
                            继续
                          </button>
                        )}
                        {lesson.state === "none" && (
                          <button
                            type="button"
                            className="btn-start"
                            disabled={lesson.sentenceCount === 0}
                            title={lesson.sentenceCount === 0 ? "本课节暂无可练习句子" : undefined}
                            onClick={() => startLesson(lesson.id)}
                          >
                            <Icon>
                              <Play size={14} />
                            </Icon>
                            开始
                          </button>
                        )}
                      </div>
                    </div>
                    {expanded && (
                      <div className="lesson-detail">
                        <DetailSection
                          icon={<BookMarked size={14} />}
                          label="核心词汇"
                          insight={insight}
                          emptyText="本课节暂无可派生的词汇数据"
                          render={(d) =>
                            d.vocab.length > 0 ? (
                              <div className="detail-tags">
                                {d.vocab.map((v) => (
                                  <span className="tag-vocab" key={v.word}>
                                    {v.word}
                                  </span>
                                ))}
                              </div>
                            ) : null
                          }
                        />
                        <DetailSection
                          icon={<Quote size={14} />}
                          label="核心短语"
                          insight={insight}
                          emptyText="本课节暂无可派生的短语数据"
                          render={(d) =>
                            d.phrases.length > 0 ? (
                              <div className="detail-tags">
                                {d.phrases.map((p) => (
                                  <span className="tag-phrase" key={p.phrase}>
                                    {p.phrase}
                                  </span>
                                ))}
                              </div>
                            ) : null
                          }
                        />
                        {/* 语法点 / 句子复杂度（任务④）：课节级分析，LLM 产物落库缓存。
                            所有人可见（2026-10 起取消「免费仅第一课节」的会员锁）。
                            逐块校验放行，没产出的块渲染「暂未产出」而不是编造内容。 */}
                        <AiSection
                          icon={<FileText size={14} />}
                          label="语法点"
                          slot={aiSlots[lesson.id]}
                          render={(d) =>
                            d.grammar && d.grammar.length > 0 ? (
                              <div className="ai-grammar-list">
                                {d.grammar.map((g) => (
                                  <div className="ai-grammar-item" key={g.point}>
                                    <span className="ai-grammar-point">{g.point}</span>
                                    <span className="ai-grammar-explain">{g.explanation}</span>
                                    {g.example ? (
                                      <span className="ai-grammar-example">
                                        {g.example}
                                        {g.exampleZh ? `（${g.exampleZh}）` : ""}
                                      </span>
                                    ) : null}
                                  </div>
                                ))}
                              </div>
                            ) : null
                          }
                        />
                        <AiSection
                          icon={<BarChart3 size={14} />}
                          label="句子复杂度"
                          slot={aiSlots[lesson.id]}
                          render={(d) => {
                            const c = d.complexity
                            if (!c) return null
                            const dist = c.distribution
                            const total = dist.easy + dist.medium + dist.hard
                            const pct = (n: number) =>
                              total > 0 ? Math.round((n / total) * 100) : 0
                            return (
                              <div className="ai-complexity">
                                <p className="ai-complexity-summary">{c.summary}</p>
                                <div className="ai-complexity-bars">
                                  <span className="easy" style={{ width: `${pct(dist.easy)}%` }} />
                                  <span className="medium" style={{ width: `${pct(dist.medium)}%` }} />
                                  <span className="hard" style={{ width: `${pct(dist.hard)}%` }} />
                                </div>
                                <p className="complexity-reason">
                                  简单 {dist.easy} 句 · 中等 {dist.medium} 句 · 较难 {dist.hard} 句
                                </p>
                                {c.hardestExample ? (
                                  <p className="ai-complexity-hardest">
                                    最难句：{c.hardestExample}
                                    {c.hardestExampleZh ? `（${c.hardestExampleZh}）` : ""}
                                    {c.hardestReason ? ` —— ${c.hardestReason}` : ""}
                                  </p>
                                ) : null}
                              </div>
                            )
                          }}
                        />
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
          </div>
        </div>
      </div>
      {/*
        会员投稿课的「举报侵权」入口（设计稿 §9.3）。
        只在 `source === 'user'` 时出现：官方课的版权由我们自己负责，给它挂一条
        "侵权"暗示既没必要也误导。点击复用全局反馈弹窗，主题前缀写明是侵权举报，
        这样后台在反馈列表里一眼能筛出来。
      */}
      {course.source === "user" && (
        <div className="maxWidth">
          <p style={{ margin: "8px 0 40px", fontSize: 12, color: "#94a3b8", textAlign: "center" }}>
            本课为会员投稿，内容经人工审核。
            {" "}
            <button
              type="button"
              onClick={() => setReportOpen(true)}
              style={{
                border: 0,
                background: "none",
                padding: 0,
                color: "#2C5AF4",
                fontSize: 12,
                cursor: "pointer",
                textDecoration: "underline",
              }}
            >
              发现侵权，举报本课
            </button>
          </p>
        </div>
      )}

      <FeedbackModal
        open={reportOpen}
        onClose={() => setReportOpen(false)}
        context={`【侵权举报】课程《${course.title}》（id=${course.id}，来源：会员投稿）`}
      />

      {modePick && (
        <ModeSelectModal
          courseId={courseId}
          lessonId={modePick.lessonId}
          initialMode={modePick.initialMode}
          onClose={() => setModePick(null)}
        />
      )}
    </div>
  )
}

/**
 * 词汇/短语共用的展开区块：加载中 / 失败 / 空数据 / 有数据四态。
 * 空数据文案必须与「加载失败」区分开——词汇覆盖率 72.5%、chunks 只有 5%，
 * 「这一课真的没有可派生的数据」是常态而不是错误。
 */
function DetailSection({
  icon,
  label,
  insight,
  emptyText,
  render,
}: {
  icon: ReactNode
  label: string
  insight: InsightSlot | undefined
  emptyText: string
  render: (d: InsightData) => ReactNode | null
}) {
  let body: ReactNode
  if (!insight || insight === "loading") {
    body = <span className="complexity-reason">正在分析课节内容…</span>
  } else if (insight === "error") {
    body = <span className="complexity-reason">分析数据加载失败，收起后重新展开可重试</span>
  } else {
    body = render(insight) ?? <span className="complexity-reason">{emptyText}</span>
  }
  return (
    <div className="detail-section">
      <div className="detail-label">
        <Icon>{icon}</Icon>
        {label}
      </div>
      <div className="detail-tags">{body}</div>
    </div>
  )
}

/**
 * 课节分析区块（语法点/句子复杂度共用）：加载中 / 失败 / 数据 / 单块空 四态。
 * 「没产出该块」与「加载失败」必须区分开：逐块校验放行意味着 null 是真实结果、
 * 不是错误，不该提示用户重试。
 */
function AiSection({
  icon,
  label,
  slot,
  render,
}: {
  icon: ReactNode
  label: string
  slot: AiSlot | undefined
  render: (d: AiInsightData) => ReactNode | null
}) {
  let body: ReactNode
  if (!slot || slot === "loading") {
    body = <span className="complexity-reason">正在分析课节内容…</span>
  } else if (slot === "error") {
    body = <span className="complexity-reason">分析加载失败，收起后重新展开可重试</span>
  } else {
    body = render(slot) ?? <span className="complexity-reason">暂未产出该块内容</span>
  }
  return (
    <div className="detail-section">
      <div className="detail-label">
        <Icon>{icon}</Icon>
        {label}
      </div>
      <div className="detail-tags">{body}</div>
    </div>
  )
}
