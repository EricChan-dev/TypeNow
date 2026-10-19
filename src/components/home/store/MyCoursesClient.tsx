"use client"

import { useState, useEffect, useRef } from "react"
import Link from "next/link"
import { CircleX, Search, SearchX, ShoppingBag } from "lucide-react"
import type { Course } from "@/types/course"
import { cn } from "@/lib/utils"
import { CourseCard, type CourseCardStats } from "./CourseCard"

/** 每页条数。个人课单一屏看得完，12 张（4×3 网格）正合适。 */
const PAGE_SIZE = 12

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
 * 排序在服务端做死（未学习完的排最前 → 上次学习时间倒序），前端不提供排序切换；
 * 搜索框与分页条为「我的课程」新增，搜索语义与广场一致（标题模糊匹配，服务端防抖 300ms）。
 */
export function MyCoursesClient() {
  const [searchQuery, setSearchQuery] = useState("")
  // 防抖后的搜索词：只有它变化才触发请求，输入框每敲一个字符不至于打一次接口
  const [search, setSearch] = useState("")
  const [current, setCurrent] = useState(1)
  const [myCourses, setMyCourses] = useState<MyCourse[]>([])
  const [total, setTotal] = useState(0)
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

  // 取数：search / 翻页变化时重取；上一请求没回来就 abort 掉，避免旧结果覆盖新结果
  useEffect(() => {
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller

    setLoading(true)
    setLoadError(false)
    const params = new URLSearchParams({ current: String(current), pageSize: String(PAGE_SIZE) })
    if (search) params.set("search", search)
    fetch(`/api/courses/mine?${params.toString()}`, { signal: controller.signal })
      .then((r) => r.json())
      .then((json: { data?: MyCourse[]; total?: number }) => {
        if (controller.signal.aborted) return
        if (json.data) {
          setMyCourses(json.data)
          setTotal(json.total ?? 0)
        } else {
          setLoadError(true)
        }
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === "AbortError") return
        setLoadError(true)
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })

    return () => controller.abort()
  }, [search, current, retryTick])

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
