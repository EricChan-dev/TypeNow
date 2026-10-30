"use client"

import { useState, useEffect, useRef } from "react"
import Link from "next/link"
import { Check, ChevronDown, CircleX, Search, SearchX, ShoppingBag } from "lucide-react"
import type { Course } from "@/types/course"
import { COURSE_TYPE_FILTERS, isCourseTypeFilter } from "@/types/course"
import { cn } from "@/lib/utils"
import type { StoreFacets } from "@/lib/store-facets"
import { CourseTabs } from "./CourseTabs"
import { CourseCard, type CourseCardStats } from "./CourseCard"

/** 每页条数。个人课单一屏看得完，12 张（4×3 网格）正合适。 */
const PAGE_SIZE = 12

/**
 * 「我的课程」自己的排序档 —— 不复用广场的 SortMode（latest/most_used/name
 * 对个人课没有意义）。默认 smart 与既有行为一致（未学完最前 → 最近练习），
 * 其余三档对应「加入时间 / 最近练习 / 练习进度」。
 */
type MineSort = "smart" | "joined" | "last_practiced" | "progress"

const MINE_SORT_OPTIONS: { key: MineSort; label: string }[] = [
  { key: "smart", label: "智能排序" },
  { key: "joined", label: "加入时间" },
  { key: "last_practiced", label: "最近练习" },
  { key: "progress", label: "练习进度" },
]

/** 顶部「学习情况」统计条的数据（不随搜索/筛选变化，见 mine 路由注释）。 */
interface MineSummary {
  totalCourses: number
  totalLessons: number
  completedLessons: number
  activeCourses: number
  todayCourses: number
  todaySeconds: number
}

/** 秒数 → 人话：45秒 / 3分20秒 / 1小时25分（热力图同口径的 durationSeconds）。 */
function humanizeSeconds(total: number): string {
  if (total < 60) return `${total}秒`
  if (total < 3600) {
    const m = Math.floor(total / 60)
    const s = total % 60
    return s > 0 ? `${m}分${s}秒` : `${m}分`
  }
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  return m > 0 ? `${h}小时${m}分` : `${h}小时`
}

/**
 * 顶部统计卡。样式刻意全用 Tailwind 工具类、不起新类名：
 * store-market.css 是生成文件（未分层，优先级高于 @layer utilities），
 * 任何同名类都会被静默覆盖，索性不起名。
 */
function StatCard({
  label,
  title,
  value,
  tone,
}: {
  label: string
  /** 完整标签（手机上一行 6 格时显示缩写，悬停可看全称） */
  title?: string
  value: string | number
  /** 数字的颜色倾向；缺省用前景色 */
  tone?: "emerald" | "sky" | "violet" | "amber"
}) {
  const toneClass =
    tone === "emerald"
      ? "text-emerald-600 dark:text-emerald-400"
      : tone === "sky"
        ? "text-sky-600 dark:text-sky-400"
        : tone === "violet"
          ? "text-violet-600 dark:text-violet-400"
          : tone === "amber"
            ? "text-amber-600 dark:text-amber-400"
            : "text-foreground"
  return (
    <div className="rounded-lg border border-border bg-card p-2 sm:rounded-xl sm:p-3" title={title}>
      <p className="truncate text-[9.5px] leading-tight text-muted-foreground sm:text-[11px]">{label}</p>
      <p className={cn("mt-0.5 truncate text-[14px] font-semibold leading-tight sm:mt-1 sm:text-xl", toneClass)}>
        {value}
      </p>
    </div>
  )
}

/** 「我的课程」排序下拉 —— 外观复用广场 SortMenu 的 .kefu-btn 白胶囊。 */
function MineSortMenu({
  sortMode,
  onSortChange,
}: {
  sortMode: MineSort
  onSortChange: (v: MineSort) => void
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener("mousedown", handleClickOutside)
    return () => document.removeEventListener("mousedown", handleClickOutside)
  }, [])

  const currentLabel = MINE_SORT_OPTIONS.find((o) => o.key === sortMode)?.label ?? "智能排序"

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="listbox"
        className="kefu-btn"
      >
        {currentLabel}
        <ChevronDown size={16} className={cn("transition-transform", open && "rotate-180")} />
      </button>

      {open && (
        <div
          role="listbox"
          className="absolute right-0 top-full z-50 mt-1 min-w-[140px] rounded-xl border border-border bg-card py-1 shadow-xl"
        >
          {MINE_SORT_OPTIONS.map((option) => (
            <button
              type="button"
              role="option"
              aria-selected={option.key === sortMode}
              key={option.key}
              onClick={() => {
                onSortChange(option.key)
                setOpen(false)
              }}
              className={cn(
                // min-h-11（44px）：触摸端点不准的问题与广场排序下拉同源
                "flex min-h-11 w-full items-center justify-between px-4 text-sm transition-colors",
                option.key === sortMode ? "bg-accent/5 text-accent" : "text-foreground hover:bg-muted"
              )}
            >
              {option.label}
              {option.key === sortMode && <Check size={14} />}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

/**
 * `/api/courses/mine` 返回的形状：课程行 + 卡片所需的规模/进度 + 上次练习时间。
 *
 * 注意这里不再需要「拉全量课程再前端筛」——过滤已在服务端完成。
 * 原先那条路径有个真实 bug：它请求 pageSize=500，而 list 路由把 pageSize 夹到 100，
 * 于是最新 100 门之外的课程（774 门中的 674 门）在「我的课程」里完全不可见。
 */
type MyCourse = Course & {
  stats: CourseCardStats
  lastStudiedAt: string | null
}

function relativeTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime()
  const mins = Math.floor(diff / 60000)
  if (mins < 1) return "刚刚"
  if (mins < 60) return `${mins}分钟前`
  const hours = Math.floor(diff / 3600000)
  if (hours < 24) return `${hours}小时前`
  const days = Math.floor(diff / 86400000)
  if (days < 30) return `${days}天前`
  const months = Math.floor(diff / 2592000000)
  return `${Math.max(1, months)}个月前`
}

/**
 * 我的课程。
 *
 * 卡片与课程广场统一为 `.market-course-card`（用户要求：广场和我的课程一起改）——
 * 差异只在 variant="mine" 多一条学习进度，以及封面右上角的「N天前学过」。
 * 网格与卡片样式复用同一份生成的 store-market.css（scoped 到 `.store-market-page`，
 * 所以这里根节点也必须带上这个类名）。
 *
 * 2026-10-21 起与课程广场对齐（用户要求）：
 * - 两级分类筛选（CourseTabs，facets 用「我自己课程」的分布，随搜索词变）；
 * - 排序下拉（MineSortMenu，默认智能排序 = 既有服务端排序）；
 * - 顶部「学习情况」统计条（六张卡，不随搜索/筛选变化）。
 * 搜索框与分页条为既有功能，搜索语义与广场一致（标题模糊匹配，防抖 300ms）。
 */
export function MyCoursesClient() {
  const [searchQuery, setSearchQuery] = useState("")
  // 防抖后的搜索词：只有它变化才触发请求，输入框每敲一个字符不至于打一次接口
  const [search, setSearch] = useState("")
  const [activeMainTab, setActiveMainTab] = useState("all")
  const [activeSubTab, setActiveSubTab] = useState<string | null>(null)
  const [sortMode, setSortMode] = useState<MineSort>("smart")
  const [current, setCurrent] = useState(1)
  const [myCourses, setMyCourses] = useState<MyCourse[]>([])
  const [total, setTotal] = useState(0)
  const [facets, setFacets] = useState<StoreFacets | null>(null)
  const [summary, setSummary] = useState<MineSummary | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  // 重试信号：点击「点击重试」自增，取数 effect 依赖它整体重跑
  const [retryTick, setRetryTick] = useState(0)

  const abortRef = useRef<AbortController | null>(null)
  const searching = searchQuery.trim().length > 0
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))

  // 搜索防抖 300ms（与广场一致）；新搜索词总是回到第 1 页
  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(searchQuery.trim())
      setCurrent(1)
    }, 300)
    return () => clearTimeout(timer)
  }, [searchQuery])

  // 取数：search / 分类 / 排序 / 翻页变化时重取；上一请求没回来就 abort 掉，
  // 避免旧结果覆盖新结果
  useEffect(() => {
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller

    setLoading(true)
    setLoadError(false)
    const params = new URLSearchParams({ current: String(current), pageSize: String(PAGE_SIZE) })
    if (search) params.set("search", search)
    // 课型（视频课）与分类是同一条筛选栏上的两种轴，别把 video 当 categoryKey 发出去
    if (isCourseTypeFilter(activeMainTab)) params.set("contentType", activeMainTab)
    else if (activeMainTab !== "all") params.set("categoryKey", activeMainTab)
    if (activeSubTab) params.set("subCategoryKey", activeSubTab)
    params.set("sortMode", sortMode)
    fetch(`/api/courses/mine?${params.toString()}`, { signal: controller.signal })
      .then((r) => r.json())
      .then(
        (json: {
          data?: MyCourse[]
          total?: number
          facets?: StoreFacets | null
          summary?: MineSummary
        }) => {
          if (controller.signal.aborted) return
          if (json.data) {
            setMyCourses(json.data)
            setTotal(json.total ?? 0)
            setFacets(json.facets ?? null)
            setSummary(json.summary ?? null)
          } else {
            setLoadError(true)
          }
        },
      )
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === "AbortError") return
        setLoadError(true)
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })

    return () => controller.abort()
  }, [search, current, retryTick, activeMainTab, activeSubTab, sortMode])

  // 切分类 / 切排序都回到第 1 页
  const onMainTabChange = (key: string) => {
    setActiveMainTab(key)
    setCurrent(1)
  }
  const onSubTabChange = (key: string | null) => {
    setActiveSubTab(key)
    setCurrent(1)
  }
  const onSortChange = (v: MineSort) => {
    setSortMode(v)
    setCurrent(1)
  }

  const goToPage = (p: number) => {
    setCurrent(p)
    window.scrollTo({ top: 0, behavior: "smooth" })
  }

  return (
    <div className="store-market-page">
      <div className="maxWidth">
        <div className="market-hero-section">
          <div className="hero-left">
            <h2>我的课程</h2>
            <span className="hero-subtitle">
              共 {total} 门课程，继续上次的进度
              {searching ? ` · 正在搜索「${searchQuery.trim()}」` : ""}
            </span>
          </div>
          <div className="hero-right">
            {/* 搜索框与广场同构（.searchInp.modern-search），样式来自 store-market.css */}
            <div className="searchInp modern-search">
              <p>
                {/* 搜索图标也做成「点击即聚焦」的触发器 */}
                <i
                  className="search-icon-main"
                  role="button"
                  tabIndex={-1}
                  aria-hidden="true"
                  onClick={() => document.getElementById("my-courses-search-input")?.focus()}
                >
                  <Search size={20} />
                </i>
                <input
                  id="my-courses-search-input"
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="搜索我的课程..."
                  aria-label="搜索我的课程"
                />
                <i
                  className={cn("search-clear", searching && "on")}
                  role="button"
                  tabIndex={0}
                  aria-label="清空搜索"
                  onClick={() => setSearchQuery("")}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault()
                      setSearchQuery("")
                    }
                  }}
                >
                  <CircleX size={18} />
                </i>
              </p>
            </div>
          </div>
        </div>

        {/* ── 学习情况统计条：不随搜索/筛选变化（口径见 mine 路由注释）── */}
        {summary && (
          // 手机上一行 6 格：3×2 会占掉两行高度，用户要的是「一行看完」
          <div className="mb-4 grid grid-cols-6 gap-1 sm:gap-2">
            <StatCard label="我的课程" value={summary.totalCourses} />
            <StatCard label="总课节数" value={summary.totalLessons} />
            <StatCard label="已完成" title="已完成课节" value={summary.completedLessons} tone="emerald" />
            <StatCard label="学习中" title="学习中课程" value={summary.activeCourses} tone="sky" />
            <StatCard label="今日课程" title="今日练习课程" value={summary.todayCourses} tone="violet" />
            <StatCard label="今日时长" value={humanizeSeconds(summary.todaySeconds)} tone="amber" />
          </div>
        )}

        {/* ── 提示条：课程总数 + 排序（.modern-tip-card，与广场同构）── */}
        <div className="modern-tip-card">
          <div className="tip-left">
            <span>
              共 <strong>{total}</strong> 门课程
              {searching ? ` · 正在搜索「${searchQuery.trim()}」` : ""}
            </span>
          </div>
          <div className="tip-right">
            <MineSortMenu sortMode={sortMode} onSortChange={onSortChange} />
          </div>
        </div>

        {/* ── 两级分类筛选（与广场同构；facets 是「我的课程」的分布）── */}
        <CourseTabs
          activeMainTab={activeMainTab}
          activeSubTab={activeSubTab}
          onMainTabChange={onMainTabChange}
          onSubTabChange={onSubTabChange}
          facets={facets}
          typeFilters={COURSE_TYPE_FILTERS}
        />
      </div>

      <div className="maxWidth">
        <div className="TypeList">
          {loadError ? (
            <div className="flex flex-col items-center justify-center py-24 text-center">
              <p className="mb-3 text-sm text-muted-foreground">加载失败</p>
              <button
                type="button"
                onClick={() => setRetryTick((t) => t + 1)}
                className="text-sm font-medium text-accent hover:underline"
              >
                点击重试
              </button>
            </div>
          ) : loading ? (
            <ul>
              {Array.from({ length: 6 }).map((_, i) => (
                <li key={i} className="market-course-card">
                  <div className="img">
                    <div className="skeleton" />
                  </div>
                  <div className="market-card-info animate-pulse">
                    <div className="mt-1.5 h-4 w-3/4 rounded bg-foreground/[0.06]" />
                    <div className="mt-2 h-3 w-1/2 rounded bg-foreground/[0.04]" />
                  </div>
                </li>
              ))}
            </ul>
          ) : myCourses.length > 0 ? (
            <>
              <ul>
                {myCourses.map((course) => (
                  <CourseCard
                    key={course.id}
                    course={course}
                    variant="mine"
                    from="my-courses"
                    stats={course.stats}
                    cornerBadge={
                      course.lastStudiedAt ? (
                        <span className="inline-block rounded-full border border-border bg-background/80 px-2 py-0.5 text-[10px] leading-relaxed text-foreground/60 backdrop-blur-sm">
                          {relativeTime(course.lastStudiedAt)}学过
                        </span>
                      ) : null
                    }
                  />
                ))}
              </ul>

              {totalPages > 1 && (
                <div className="flex items-center justify-center gap-4 py-8 text-sm text-muted-foreground">
                  <button
                    type="button"
                    disabled={current <= 1}
                    onClick={() => goToPage(current - 1)}
                    className="rounded-md border border-border px-3 py-1.5 transition-colors hover:text-accent disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    上一页
                  </button>
                  <span>
                    第 {current} / {totalPages} 页 · 共 {total} 门
                  </span>
                  <button
                    type="button"
                    disabled={current >= totalPages}
                    onClick={() => goToPage(current + 1)}
                    className="rounded-md border border-border px-3 py-1.5 transition-colors hover:text-accent disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    下一页
                  </button>
                </div>
              )}
            </>
          ) : searching ? (
            <div className="flex flex-col items-center justify-center py-24 text-center">
              <SearchX className="mb-4 h-12 w-12 text-muted-foreground/40" />
              <p className="text-sm font-medium text-muted-foreground">没有找到匹配的课程</p>
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="mt-3 text-sm text-accent transition-colors hover:text-accent/80"
              >
                清空搜索
              </button>
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center py-24 text-center">
              <ShoppingBag className="mb-4 h-12 w-12 text-muted-foreground/40" />
              <p className="text-sm font-medium text-muted-foreground">还没有学习任何课程</p>
              <Link
                href="/home/store"
                className="mt-3 inline-flex items-center gap-1.5 text-sm text-accent transition-colors hover:text-accent/80"
              >
                去课程广场浏览
              </Link>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
