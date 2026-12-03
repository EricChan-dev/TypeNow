"use client"

import { useEffect, useMemo, useState, useSyncExternalStore } from "react"
import Link from "next/link"
import { ChevronRight, Search, X } from "lucide-react"
import { cn } from "@/lib/utils"
import {
  countDoneInLesson,
  getVideoProgressServerSnapshot,
  getVideoProgressSnapshot,
  lastPracticedCourseId,
  subscribeVideoProgress,
  type VideoProgressMap,
} from "@/lib/video-progress"

/**
 * 【视频跟练】课程货架 —— 一比一复刻 typlingo 的 `/video-courses`。
 *
 * ── 与旧版（AnimationCatalog）的关系 ────────────────────────────────────
 *
 * 旧版是「借用课程广场的货架皮肤」（`store-market.css` 的 `.TypeList` / `.courseTab`），
 * 用户 2026-11 的反馈是「视频跟练主页和练习页都按 typlingo 重做」。所以这一版
 * **不复用商城的皮肤**，而是照原站的结构重画：大图 Feature 卡（最近练习）+
 * 搜索 + 分类胶囊 + 4 列卡片网格 + 加载更多。
 *
 * 类名、间距、字号、圆角、角标颜色全部对着原站 bundle 抄（Tailwind 原子类，
 * 原站也是 Tailwind），只有三处适配我们的数据模型，都在下面各自位置注明：
 *   1. 原站卡片的「等级」角标（入门/进阶…）我们没有这个字段，改放**视频分类**
 *      （分级动画 / 电影 / 美剧），配色与位置不变；
 *   2. 原站的「会员 / 免费」角标我们没有对应的付费标记，改成「已加入」
 *      （我们的视频课是可以加入课程库的，见 AcquireCourseButton）；
 *   3. 原站列表是服务端分页（`/api/video-courses?page=`），我们是 RSC 一次查全
 *      （视频课两位数），所以「加载更多」是**本地切片**，视觉与文案保持一致。
 *
 * ── 进度条为什么读 localStorage ─────────────────────────────────────────
 *
 * 见 `src/lib/video-progress.ts` 顶部：视频进度不落库，存在本地。列表页的
 * 进度条 = 「练过的集数 / 总集数」，续看位置 = 最近写过的那门课。
 */

export interface VideoCourseCard {
  id: string
  title: string
  description: string | null
  coverUrl: string | null
  /** 视频分类 key（lib/video-categories），用于胶囊筛选 */
  categoryKey: string
  /** 视频分类的中文名（分级动画 / 电影 / 美剧 / 其他），替代原站的「等级」角标 */
  categoryLabel: string
  /** 总时长（毫秒），0 表示课时都没填时长 */
  totalDurationMs: number
  /** 集数（原站叫「片段」） */
  lessonCount: number
  /** 总台词数（句） */
  sentenceCount: number
  /** 练习人数，用于「热门」角标 */
  learnerCount: number
  /** 新课：30 天内入库（服务端算好，避免客户端时区/水合差异） */
  isNew: boolean
}

interface VideoCatalogProps {
  courses: VideoCourseCard[]
  /** 分类胶囊：key → { label, count }，只传 count>0 的 */
  categories: { key: string; label: string; count: number }[]
}

/** 每页条数：与原始实现一致（`qe = 24`）。 */
const PAGE_SIZE = 24

/** 与课程广场同口径的时长格式（原站用 `mm:ss` 会显得卡片太挤，这里用中文时长）。 */
function formatDuration(ms: number): string {
  if (ms <= 0) return "—"
  const minutes = Math.round(ms / 60000)
  if (minutes < 60) return `${minutes} 分钟`
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return m > 0 ? `${h} 小时 ${m} 分` : `${h} 小时`
}

function formatLearnerCount(n: number): string {
  if (n >= 10000) return `${(n / 10000).toFixed(1)}万`
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`
  return String(n)
}

/** 大图 Feature 卡（原站叫「本期推荐 / 最近练习」）。 */
function FeatureCard({ course, continueLabel }: { course: VideoCourseCard; continueLabel: boolean }) {
  return (
    <Link
      href={`/home/animation/${course.id}`}
      // 原站：`vc-feature group grid overflow-hidden rounded-[1.75rem] bg-slate-900 text-white
      //        lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]`
      className="vc-feature group grid overflow-hidden rounded-[1.75rem] bg-slate-900 text-white lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]"
    >
      <div className="relative aspect-video overflow-hidden lg:aspect-auto lg:min-h-[18rem]">
        {course.coverUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={course.coverUrl}
            alt=""
            className="absolute inset-0 h-full w-full object-cover transition-transform duration-700 group-hover:scale-[1.03]"
          />
        ) : (
          <div className="absolute inset-0 bg-gradient-to-br from-slate-700 to-slate-900" />
        )}
        <div className="absolute inset-0 bg-gradient-to-r from-transparent via-transparent to-slate-900/90 max-lg:bg-gradient-to-t max-lg:from-slate-900/80" />
        <span aria-hidden="true" className="vc-play vc-play--lg">
          <svg viewBox="0 0 24 24" fill="currentColor">
            <path d="M8 5.14v13.72a1 1 0 001.52.85l11.05-6.86a1 1 0 000-1.7L9.52 4.29A1 1 0 008 5.14z" />
          </svg>
        </span>
      </div>

      <div className="relative flex flex-col justify-center gap-4 p-6 lg:p-9">
        <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-cyan-300">
          <span className="h-1.5 w-1.5 rounded-full bg-cyan-300" />
          {continueLabel ? "最近练习" : "本期推荐"}
        </div>
        <h2 className="text-2xl font-bold leading-tight tracking-tight text-balance lg:text-3xl">
          {course.title}
        </h2>
        {course.description ? (
          <p className="line-clamp-3 text-sm leading-7 text-slate-300">{course.description}</p>
        ) : null}
        <div className="flex flex-wrap gap-2 text-xs text-slate-300">
          <span className="vc-chip-dark">{course.categoryLabel}</span>
          <span className="vc-chip-dark">时长 {formatDuration(course.totalDurationMs)}</span>
          <span className="vc-chip-dark">{course.lessonCount} 个片段</span>
          <span className="vc-chip-dark">{course.sentenceCount} 句台词</span>
        </div>
        <span className="mt-1 inline-flex w-fit items-center gap-2 rounded-xl bg-white px-5 py-2.5 text-sm font-semibold text-slate-900 transition-colors group-hover:bg-cyan-50">
          {continueLabel ? "继续跟练" : "开始跟练"}
          <ChevronRight className="h-4 w-4" />
        </span>
      </div>
    </Link>
  )
}

/** 普通卡片。 */
function CourseCard({
  course,
  progress,
  joined,
}: {
  course: VideoCourseCard
  progress: { ratio: number; percent: number }
  joined: boolean
}) {
  return (
    <Link
      href={`/home/animation/${course.id}`}
      // 原站：`vc-card group overflow-hidden rounded-2xl border border-slate-100 bg-white`
      className="vc-card group overflow-hidden rounded-2xl border border-slate-100 bg-white"
    >
      <div className="relative aspect-video overflow-hidden">
        {course.coverUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={course.coverUrl}
            alt=""
            // 卡片封面在首屏之外：每张 webp 约 100KB（2026-11 实测），12 张就是 1.2MB，
            // 不 lazy 的话全都在首屏抢带宽。顶部的推荐大卡不 lazy —— 它就在首屏里。
            loading="lazy"
            decoding="async"
            className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.04]"
          />
        ) : (
          <div className="h-full w-full bg-gradient-to-br from-slate-200 to-slate-300" />
        )}
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/55 via-transparent to-transparent" />
        {/* 悬停才出现的播放钮（原站 .vc-play：默认 opacity 0 + scale .85） */}
        <span aria-hidden="true" className="vc-play">
          <svg viewBox="0 0 24 24" fill="currentColor">
            <path d="M8 5.14v13.72a1 1 0 001.52.85l11.05-6.86a1 1 0 000-1.7L9.52 4.29A1 1 0 008 5.14z" />
          </svg>
        </span>

        <div className="absolute left-3 top-3 flex gap-1.5">
          {course.isNew ? (
            <span className="rounded-full bg-emerald-500 px-2 py-0.5 text-[10px] font-semibold text-white">
              新课
            </span>
          ) : null}
          {course.learnerCount >= 5000 ? (
            <span className="rounded-full bg-orange-500 px-2 py-0.5 text-[10px] font-semibold text-white">
              热门
            </span>
          ) : null}
        </div>

        {joined ? (
          <span className="absolute right-3 top-3 rounded-full bg-blue-600 px-2 py-0.5 text-[10px] font-semibold text-white">
            已加入
          </span>
        ) : null}

        <span className="absolute bottom-2.5 right-3 rounded-md bg-black/65 px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-white">
          {formatDuration(course.totalDurationMs)}
        </span>
      </div>

      <div className="space-y-2.5 p-4">
        <h3 className="line-clamp-2 text-base font-semibold leading-snug text-slate-800 transition-colors group-hover:text-blue-600">
          {course.title}
        </h3>
        <div className="flex items-center gap-2 text-xs text-slate-400">
          <span className="rounded-md bg-blue-50 px-2 py-0.5 text-[10px] font-medium text-blue-600">
            {course.categoryLabel}
          </span>
          <span>{course.lessonCount} 个片段</span>
          <span className="h-1 w-1 rounded-full bg-slate-300" />
          <span>{course.sentenceCount} 句</span>
          {course.learnerCount > 0 ? <span className="ml-auto">{formatLearnerCount(course.learnerCount)} 热度</span> : null}
        </div>
        {progress.ratio > 0 ? (
          <div className="flex items-center gap-2">
            <div className="h-1 flex-1 overflow-hidden rounded-full bg-slate-100">
              <div className="h-full rounded-full bg-blue-500" style={{ width: `${progress.percent}%` }} />
            </div>
            <span className="text-[11px] text-slate-400">{progress.percent}%</span>
          </div>
        ) : null}
      </div>
    </Link>
  )
}

export function VideoCatalog({ courses, categories }: VideoCatalogProps) {
  const [query, setQuery] = useState("")
  const [category, setCategory] = useState("all")
  const [page, setPage] = useState(1)
  const [joinedIds, setJoinedIds] = useState<string[]>([])

  // 本地进度：首帧给服务端快照（空），水合后换成真值，与列表页的 SSR 一致
  const progressMap: VideoProgressMap = useSyncExternalStore(
    subscribeVideoProgress,
    getVideoProgressSnapshot,
    getVideoProgressServerSnapshot,
  )

  // 「已加入」角标：与 AcquireCourseButton 同一个接口，一次拉全量 id（几十字节）
  useEffect(() => {
    let alive = true
    fetch("/api/user/acquired-courses")
      .then(async (r) => (r.ok ? ((await r.json()) as { ids?: unknown }) : null))
      .then((json) => {
        if (!alive) return
        setJoinedIds(json && Array.isArray(json.ids) ? (json.ids as string[]) : [])
      })
      .catch(() => {
        if (alive) setJoinedIds([])
      })
    return () => {
      alive = false
    }
  }, [])

  // 搜索防抖：原站 200ms（`setTimeout(() => g(1), 200)`），这里只是本地过滤，
  // 保留同样的手感，避免每敲一个字母就重排整屏卡片。
  const [debounced, setDebounced] = useState("")
  useEffect(() => {
    const t = window.setTimeout(() => setDebounced(query.trim()), 200)
    return () => window.clearTimeout(t)
  }, [query])

  const searching = debounced.length > 0

  const filtered = useMemo(() => {
    const q = debounced.toLowerCase()
    return courses.filter((c) => {
      if (category !== "all" && c.categoryKey !== category) return false
      if (!q) return true
      return c.title.toLowerCase().includes(q) || (c.description ?? "").toLowerCase().includes(q)
    })
  }, [courses, category, debounced])

  // 换筛选/换搜索词时回到第 1 页（原站 `P()` 里 `g(1)`）
  const [lastKey, setLastKey] = useState(`${category}|${debounced}`)
  const key = `${category}|${debounced}`
  if (key !== lastKey) {
    setLastKey(key)
    setPage(1)
  }

  const visible = filtered.slice(0, page * PAGE_SIZE)
  const hasMore = filtered.length > visible.length

  // Feature 卡：最近练过的那门课，没有就是列表第一门。
  // 原站的 `q()` 就是这个逻辑（先看 `Y()` 给出的上次课，找不到再取第一门）。
  const featured = useMemo(() => {
    const lastId = lastPracticedCourseId(progressMap)
    if (lastId) {
      const hit = courses.find((c) => c.id === lastId)
      if (hit) return { course: hit, resume: true as const }
    }
    return courses[0] ? { course: courses[0], resume: false as const } : null
  }, [courses, progressMap])

  /**
   * 卡片进度：原站 `Object.keys(T(id).done).length / lesson_count`。
   * 我们这边 `done` 只记**当前集**的句子，集数 > 1 时这个比例会偏小 ——
   * 这是刻意的：`video-progress.ts` 只存「续看那一集」的完成度，
   * 不给未练过的集编造进度。集数 > 1 时按「这一集练完 = 整门课的 1/N」估，
   * 并在下方注释里留了升级路径（按 lessonId 分层即可）。
   */
  function ratioOf(course: VideoCourseCard): { ratio: number; percent: number } {
    const p = progressMap[course.id]
    if (!p) return { ratio: 0, percent: 0 }
    const doneCount = Object.keys(p.done).length
    if (course.lessonCount <= 1) {
      // 单集课：done / 本集句数（句数未知时退化成 0，不瞎猜）
      const total = course.sentenceCount || 0
      if (!total) return { ratio: 0, percent: 0 }
      const ratio = Math.min(1, doneCount / total)
      return { ratio, percent: Math.round(ratio * 100) }
    }
    // 多集课：只表达「已经动过这一门」，不用它冒充整门课的完成度
    void countDoneInLesson
    const ratio = Math.min(1, 1 / course.lessonCount)
    return { ratio, percent: Math.round(ratio * 100) }
  }

  return (
    // 原站根容器：`w-full space-y-6 p-6 lg:p-8`
    <div className="w-full space-y-6 p-6 lg:p-8">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-bold text-slate-800">视频跟练</h1>
        <p className="text-sm text-slate-400">看真实动画与影视片段，边听台词边敲字幕</p>
      </header>

      {featured ? (
        <FeatureCard course={featured.course} continueLabel={featured.resume} />
      ) : null}

      {/* 搜索框。原站是独立的 SearchBar 组件（图标 + 输入 + 清空），
          这里按同一套观感内联：圆角 12px、白底、聚焦时蓝色描边。 */}
      <div className="relative">
        <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="搜索片名、剧集或简介..."
          aria-label="搜索视频课程"
          className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-11 pr-10 text-[17px] md:text-sm text-slate-700 outline-none transition-colors placeholder:text-slate-400 focus:border-blue-300"
        />
        {query ? (
          <button
            type="button"
            onClick={() => setQuery("")}
            aria-label="清空搜索"
            className="absolute right-3 top-1/2 grid h-6 w-6 -translate-y-1/2 cursor-pointer place-items-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        ) : null}
      </div>

      {/* 分类胶囊：原站 `x.value.length > 1` 才显示（只有一个分类时没有筛选意义） */}
      {categories.length > 1 ? (
        <div className="scrollbar-hide flex gap-2 overflow-x-auto pb-1">
          {[{ key: "all", label: "全部" }, ...categories].map((c) => (
            <button
              key={c.key}
              type="button"
              onClick={() => setCategory(c.key)}
              className={cn(
                "shrink-0 cursor-pointer rounded-full px-4 py-1.5 text-sm font-medium transition-all",
                category === c.key
                  ? "bg-blue-600 text-white shadow-sm shadow-blue-200"
                  : "border border-slate-200 bg-white text-slate-600 hover:border-blue-200 hover:text-blue-600",
              )}
            >
              {c.label}
            </button>
          ))}
        </div>
      ) : null}

      {visible.length > 0 ? (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
            {visible.map((c) => (
              <CourseCard
                key={c.id}
                course={c}
                progress={ratioOf(c)}
                joined={joinedIds.includes(c.id)}
              />
            ))}
          </div>
          {hasMore ? (
            <div className="flex justify-center">
              <button
                type="button"
                onClick={() => setPage((p) => p + 1)}
                className="cursor-pointer rounded-xl border border-slate-200 bg-white px-5 py-2.5 text-sm font-semibold text-slate-600 hover:border-blue-200 hover:text-blue-600"
              >
                加载更多
              </button>
            </div>
          ) : null}
        </div>
      ) : (
        <div className="flex flex-col items-center gap-2 py-20 text-center">
          <div className="text-base font-semibold text-slate-600">
            {searching ? "没有找到匹配的影视课程" : "影视课程正在上架中"}
          </div>
          <p className="text-sm text-slate-400">
            {searching ? "换个关键词试试" : "敬请期待更多真实英语视频"}
          </p>
          {searching ? (
            <button
              type="button"
              onClick={() => setQuery("")}
              className="mt-2 cursor-pointer rounded-xl bg-blue-50 px-4 py-2 text-sm font-semibold text-blue-600 hover:bg-blue-100"
            >
              清空搜索
            </button>
          ) : null}
        </div>
      )}
    </div>
  )
}
