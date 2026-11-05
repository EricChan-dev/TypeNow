"use client"

import { useMemo, useState } from "react"
import Link from "next/link"
import { Search, CircleX, Clapperboard, Sparkles, SearchX, Flame } from "lucide-react"
import { cn } from "@/lib/utils"
import { VIDEO_CATEGORIES, videoCategoryLabel } from "@/lib/video-categories"

export interface AnimationCourseCard {
  id: string
  title: string
  description: string | null
  coverUrl: string | null
  subCategoryKey: string | null
  /** 分类 key（见 lib/video-categories），服务端先算好，免得客户端再跑一次映射 */
  categoryKey: string
  lessonCount: number
  /** 总时长（毫秒），0 表示课时都没填时长 */
  totalDurationMs: number
  /** 练习人数（`courses.learner_count`） */
  learnerCount: number
}

interface AnimationCatalogProps {
  courses: AnimationCourseCard[]
  /** 各分类的课程数（含 other），由服务端算好 */
  counts: Record<string, number>
}

/** 与课程广场 `CourseCard` 的 `formatLearnerCount` 同口径（1.2k / 1.3万）。 */
function formatLearnerCount(n: number): string {
  if (n >= 10000) return `${(n / 10000).toFixed(1)}万`
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`
  return String(n)
}

function formatDuration(ms: number): string {
  if (ms <= 0) return ""
  const minutes = Math.round(ms / 60000)
  if (minutes < 60) return `${minutes} 分钟`
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return m > 0 ? `${h} 小时 ${m} 分` : `${h} 小时`
}

/**
 * 【视频跟练】货架。
 *
 * 样式完全复用课程广场那一套（`.store-market-page` / `.market-hero-section` /
 * `.modern-tip-card` / `.courseTab` / `.TypeList` + `.market-course-card`）：
 * 用户对「挑课」这件事已经有一套视觉记忆，视频课另起一套皮肤只会让人以为
 * 走错了地方。差异只表现在卡片内容上 —— 视频课给的是集数与时长，
 * 不是「多少人加入」（我们还没有真实的学习人数）。
 *
 * 筛选是**客户端本地过滤**：视频课总量现在是两位数，一次全查出来比每次
 * 切分类都回服务端要快，也不会出现点了标签先闪一次加载态。课量上千再换接口。
 */
export function AnimationCatalog({ courses, counts }: AnimationCatalogProps) {
  const [category, setCategory] = useState<string>("all")
  const [query, setQuery] = useState("")

  const searching = query.trim().length > 0

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase()
    return courses.filter((c) => {
      if (category !== "all" && c.categoryKey !== category) return false
      if (!q) return true
      return (
        c.title.toLowerCase().includes(q) || (c.description ?? "").toLowerCase().includes(q)
      )
    })
  }, [courses, category, query])

  const total = courses.length
  const categoryTotal = category === "all" ? total : (counts[category] ?? 0)

  // 过滤栏顺序固定，但只显示「有内容的分类」+ 当前选中项（哪怕它是空的）。
  // 全显示会让首屏出现一堆点进去是空白的标签，看起来像坏了。
  const tabs = [
    { key: "all", label: "全部", count: total },
    ...VIDEO_CATEGORIES.map((c) => ({
      key: c.key,
      label: c.label,
      count: counts[c.key] ?? 0,
    })),
    ...(counts.other ? [{ key: "other", label: "其他", count: counts.other }] : []),
  ].filter((t) => t.key === "all" || t.count > 0)

  return (
    <div className="store-market-page anim-catalog">
      <div className="maxWidth">
        {/* ── Hero：标题 + 副标题 + 搜索框（.market-hero-section）── */}
        <div className="market-hero-section">
          <div className="hero-left">
            <h2>视频跟练</h2>
            <span className="hero-subtitle">
              边看边敲：视频一句一句地停下来，播完一句就等你敲完，再播下一句
            </span>
          </div>
          <div className="hero-right">
            <div className="searchInp modern-search">
              <p>
                <i
                  className="search-icon-main"
                  role="button"
                  tabIndex={-1}
                  aria-hidden="true"
                  onClick={() => document.getElementById("anim-search-input")?.focus()}
                >
                  <Search size={20} />
                </i>
                <input
                  id="anim-search-input"
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="搜索视频课程..."
                  aria-label="搜索视频课程"
                />
                <i
                  className={cn("search-clear", searching && "on")}
                  role="button"
                  tabIndex={0}
                  aria-label="清空搜索"
                  onClick={() => setQuery("")}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault()
                      setQuery("")
                    }
                  }}
                >
                  <CircleX size={18} />
                </i>
              </p>
            </div>
          </div>
        </div>

        {/* ── 提示条：课程总数（.modern-tip-card）── */}
        <div className="modern-tip-card">
          <div className="tip-left">
            <i>
              <Sparkles size={16} />
            </i>
            <span>
              共 <strong>{categoryTotal}</strong> 门视频课
              {searching ? ` · 正在搜索「${query.trim()}」` : " · 挑一集开始跟练"}
            </span>
          </div>
        </div>
      </div>

      {/* ── 分类筛选（.fixedTab > .courseTab）：元素名不能换，样式按元素名匹配 ── */}
      {tabs.length > 1 && (
        <div className="maxWidth">
          <div className="fixedTab">
            <div className="courseTab">
              <div className="Tab">
                <p>
                  {tabs.map((t) => (
                    <label
                      key={t.key}
                      role="button"
                      tabIndex={0}
                      onClick={() => setCategory(t.key)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault()
                          setCategory(t.key)
                        }
                      }}
                      className={category === t.key ? "on" : undefined}
                    >
                      {t.label}
                      <b className="course-count">{t.count}</b>
                    </label>
                  ))}
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── 卡片网格（.TypeList）── */}
      <div className="maxWidth">
        <div className="TypeList">
          {visible.length > 0 ? (
            <ul>
              {visible.map((c) => (
                <li key={c.id} className="market-course-card">
                  <Link
                    href={`/home/animation/${c.id}`}
                    aria-label={c.title}
                    className="absolute inset-0 z-10 rounded-xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                  />
                  <div className="img">
                    {c.coverUrl ? (
                      // 封面是外链/CLOUDFRONT 上的 webp，走裸 img：next/image 需要预先
                      // 在 config 里登记 remotePatterns，后台换一次域名就会整页报错。
                      //
                      // `loaded` 不能省：货架那份 CSS 里 `img` 默认 `opacity: 0`，
                      // 靠课程广场的懒加载脚本补 `.loaded` 才显形。这个页面没有那套
                      // 脚本，少这个类名就是「有封面但一片空白」——列表页看起来像没封面。
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={c.coverUrl} alt="" className="loaded" />
                    ) : (
                      <div className="img-placeholder">
                        <i>
                          <Clapperboard size={32} />
                        </i>
                      </div>
                    )}
                    <span className="anim-corner-tag">{videoCategoryLabel(c.categoryKey)}</span>
                  </div>
                  <div className="market-card-info">
                    <h6 title={c.title}>{c.title}</h6>
                    <div className="market-card-footer">
                      {/*
                        练习人数放第一位：它是「这门课值不值得点」最直接的信号，
                        集数/时长是内容量。两个都用 `·` 分隔，与课程广场同一套排版。
                      */}
                      <span className="count" title="热度">
                        <Flame size={12} className="text-[#f97316]" />
                        {formatLearnerCount(c.learnerCount)}
                        <span className="mx-0.5">·</span>
                        <Clapperboard size={12} />
                        {c.lessonCount} 集
                        {formatDuration(c.totalDurationMs) ? (
                          <>
                            <span className="mx-0.5">·</span>
                            {formatDuration(c.totalDurationMs)}
                          </>
                        ) : null}
                      </span>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <div className="flex flex-col items-center justify-center py-24 text-center">
              <SearchX className="mb-4 h-12 w-12 text-muted-foreground/40" />
              <p className="text-sm font-medium text-muted-foreground">
                {searching ? "没有找到匹配的视频课" : "这一类还没有课程"}
              </p>
              <p className="mt-1 text-xs text-muted-foreground/70">
                {searching ? "试试其他关键词" : "换个分类看看"}
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
