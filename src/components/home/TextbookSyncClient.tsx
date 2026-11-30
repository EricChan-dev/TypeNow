"use client"

import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import {
  ArrowRight,
  BookOpen,
  Calendar,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  CircleX,
  FileText,
  Flame,
  GraduationCap,
  History,
  // 别名避开 jsx-a11y/alt-text：lucide 的 <Image> 组件名会被当成图片元素
  Image as ImageIcon,
  ImageOff,
  ListVideo,
  RefreshCw,
  Search,
  X,
  type LucideIcon,
} from "lucide-react"
import { cn } from "@/lib/utils"
import { courseDetailHref, withCourseOrigin } from "@/lib/course-origin"
import type { Course } from "@/types/course"
import { editionLabel, GRADE_LABELS, UNGRADED_STAGE_KEY, versionLabel } from "@/lib/textbook-taxonomy"
import {
  flattenGradeTabs,
  hasActiveFilters,
  MAX_SEARCH_LENGTH,
  normalizeSearchValue,
  pageWindowNumbers,
  pageWindowStart,
  parseTextbookSyncQuery,
  QUERY_EDITION,
  QUERY_GRADE,
  QUERY_PAGE,
  QUERY_SEARCH,
  QUERY_VERSION,
  PAGE_BUTTON_SIZE,
  readLastFilter,
  restoreSummaryText,
  saveLastFilter,
  searchTermError,
  TEXTBOOK_PAGE_SIZE,
  unionVersionTabs,
  type EditionFacet,
  type FacetStage,
  type LastFilter,
  type TextbookSyncQuery,
} from "@/lib/textbook-sync"

/**
 * 课本同步列表页（/home/textbook）。
 *
 * 页面结构与交互：
 *   hero 搜索 → 年级/版本双行筛选卡 → 结果统计栏（chips/上次选择/重置）
 *   → 课程卡片流 → 5 页窗口分页器。
 * 可单测的纯逻辑全部收在 src/lib/textbook-sync.ts，这里只做编排。
 *
 * 实现差异（数据面差异，行为不变）：
 * · 年级/版本标签由 /api/courses/textbook-facets 数据驱动（而非写死）；
 *   · remixicon → lucide（本仓不装 remixicon，CSS 的 i 规则落在 <i> 包装上）；
 * · toast 用 sonner（3s 自动消失的轻提示）。
 */

/** 图标包一层 <i>：CSS 的 `i` 规则（颜色/字号）落在包装上，svg 尺寸由 size 给。 */
const iconWrap: CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  textIndent: 0,
}

function Icon({
  as: Cmp,
  size,
  className,
  title,
  onClick,
}: {
  as: LucideIcon
  size: number
  className?: string
  title?: string
  onClick?: () => void
}) {
  return (
    <i className={className} style={iconWrap} title={title} onClick={onClick}>
      <Cmp size={size} />
    </i>
  )
}

export function TextbookSyncClient() {
  const router = useRouter()
  const [stages, setStages] = useState<FacetStage[]>([])
  /** 可选的教材年份（facets 只返回真有已发布课程的那些）。 */
  const [editionTabs, setEditionTabs] = useState<EditionFacet[]>([])
  /** 数据算出来的默认年份；用户没做任何选择且 URL 无参数时套用。 */
  const defaultEditionRef = useRef("")
  const [booted, setBooted] = useState(false)
  const [filters, setFilters] = useState<TextbookSyncQuery>({
    gradeCode: "",
    publisherId: "",
    courseName: "",
    page: 1,
    edition: "",
  })
  /** 输入框的原始值（未提交）；提交后的词在 filters.courseName 里。 */
  const [searchText, setSearchText] = useState("")
  const [list, setList] = useState<Course[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [lastFilter, setLastFilter] = useState<LastFilter | null>(null)
  const [brokenCovers, setBrokenCovers] = useState<Record<string, true>>({})
  const inputRef = useRef<HTMLInputElement>(null)
  const toolbarRef = useRef<HTMLDivElement>(null)
  /** popstate 恢复时校验 URL 参数用的键域（facets 加载后更新）。 */
  const keysRef = useRef({ grades: [] as string[], versions: [] as string[] })

  const gradeTabs = flattenGradeTabs(stages)
  const versionTabs = unionVersionTabs(stages)
  const totalPages = Math.max(1, Math.ceil(total / TEXTBOOK_PAGE_SIZE))
  const gradeName =
    gradeTabs.find((t) => t.key === filters.gradeCode)?.label ??
    GRADE_LABELS[filters.gradeCode] ??
    filters.gradeCode
  const versionName = versionLabel(filters.publisherId)
  /**
   * 年份 chip 文案：优先用 facets 给的 label（与筛选条上的按钮逐字一致），
   * 兜底用 taxonomy 的 editionLabel —— 直接显示 `older` 这种内部 key 会很难看。
   */
  const editionName = filters.edition
    ? (editionTabs.find((e) => e.key === filters.edition)?.label ?? editionLabel(filters.edition))
    : ""
  const hasFilter = Boolean(filters.gradeCode || filters.publisherId || filters.edition)
  const showRestore =
    Boolean(lastFilter) &&
    !hasActiveFilters(filters.gradeCode, filters.publisherId, filters.courseName, filters.edition)

  // ── 启动：拉筛选面 → 解析 URL（replaceState 语义）→ 回填输入框与「上次选择」──
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const res = await fetch("/api/courses/textbook-facets", { cache: "no-store" })
        const json = (await res.json()) as {
          stages?: FacetStage[]
          editions?: EditionFacet[]
          defaultEdition?: string
        }
        if (cancelled) return
        const nextStages = Array.isArray(json.stages) ? json.stages : []
        setStages(nextStages)
        setEditionTabs(Array.isArray(json.editions) ? json.editions : [])
        defaultEditionRef.current = json.defaultEdition ?? ""

        const q = parseTextbookSyncQuery(
          new URLSearchParams(window.location.search),
          flattenGradeTabs(nextStages).map((t) => t.key),
          unionVersionTabs(nextStages).map((v) => v.key),
        )
        /**
         * 默认选中年份的规则：**只在 URL 里一个参数都没带时**套用。
         *
         * 两件事同时成立才套，否则会把用户主动的选择冲掉：
         *   · URL 完全没有筛选参数 —— 刷新/收藏的带参页面一律以参数为准；
         *   · 服务端算出了默认值 —— facets 只在 2026 真有已发布课程时才给
         *     （见该路由的 defaultEdition），所以它必然也在 editions 列表里。
         * 不必再叠「page=1 且无搜索词」：页码/搜索词与年份是正交维度。
         */
        const hadAnyParam = window.location.search.length > 1
        const fallbackEdition =
          !hadAnyParam && defaultEditionRef.current ? { ...q, edition: defaultEditionRef.current } : q
        setFilters(fallbackEdition)
        setSearchText(q.courseName)
        setLastFilter(readLastFilter())
      } catch {
        if (!cancelled) toast.error("加载筛选条件失败")
      } finally {
        if (!cancelled) setBooted(true)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

 // ── 列表拉取：默认排序「热门推荐」= most_used ──────────────────────────────
  useEffect(() => {
    if (!booted) return
    let cancelled = false
    ;(async () => {
      setLoading(true)
      try {
        const params = new URLSearchParams({
          current: String(filters.page),
          pageSize: String(TEXTBOOK_PAGE_SIZE),
          sortMode: "most_used",
        })
        // 教材同步的范围 = category_key='school_sync'，必须显式带上：
        //   · textbook-facets 接口只统计 school_sync（见该路由的 where 条件），
        //     漏掉本参数时 /api/courses/list 会退回「全部已发布课程」，
        //     于是标签上的数字与列表对不上、页面上出现课程广场的全部课程
        //     （2026-10-27 线上反馈「教材同步里所有课程都在」）。
        params.set("categoryKey", "school_sync")
        if (filters.gradeCode) {
          // 未分级走 stage 参数（list 路由识别后转 isNull(subCategoryKey)），
          // 具体年级直接用 subCategoryKey。
          if (filters.gradeCode === UNGRADED_STAGE_KEY) params.set("stage", filters.gradeCode)
          else params.set("subCategoryKey", filters.gradeCode)
        }
        if (filters.publisherId) params.set("textbookVersion", filters.publisherId)
        // 年份只在显式选了才带：不传 = 全部年份（新旧混排），
        // 这正是「尚未全部上线」阶段期望的默认行为。
        if (filters.edition) params.set("edition", filters.edition)
        if (filters.courseName) params.set("search", filters.courseName)
        const res = await fetch(`/api/courses/list?${params.toString()}`, { cache: "no-store" })
        const json = (await res.json()) as { data?: Course[]; total?: number }
        if (cancelled) return
        setList(Array.isArray(json.data) ? json.data : [])
        setTotal(typeof json.total === "number" ? json.total : 0)
      } catch {
        if (!cancelled) {
          toast.error("加载课程列表失败")
          setList([])
          setTotal(0)
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [booted, filters])

 // ── 浏览器前进/后退：popstate 恢复筛选并重拉 ─────────────────────────
  useEffect(() => {
    const onPop = () => {
      const q = parseTextbookSyncQuery(
        new URLSearchParams(window.location.search),
        keysRef.current.grades,
        keysRef.current.versions,
      )
      setFilters(q)
      setSearchText(q.courseName)
    }
    window.addEventListener("popstate", onPop)
    return () => window.removeEventListener("popstate", onPop)
  }, [])

  useEffect(() => {
    keysRef.current = { grades: gradeTabs.map((t) => t.key), versions: versionTabs.map((v) => v.key) }
  })

 /** 把筛选写进 URL（query 参数）。 */
  const syncUrl = useCallback((q: TextbookSyncQuery, mode: "replace" | "push") => {
    const params = new URLSearchParams()
    if (q.gradeCode) params.set(QUERY_GRADE, q.gradeCode)
    if (q.publisherId) params.set(QUERY_VERSION, q.publisherId)
    if (q.edition) params.set(QUERY_EDITION, q.edition)
    if (q.courseName) params.set(QUERY_SEARCH, q.courseName)
    if (q.page > 1) params.set(QUERY_PAGE, String(q.page))
    const qs = params.toString()
    const url = `${window.location.pathname}${qs ? `?${qs}` : ""}`
    if (mode === "push") window.history.pushState({}, "", url)
    else window.history.replaceState({}, "", url)
  }, [])

  /**
 * 「上次选择」记忆：每次点年级/版本（含 chip 移除）都把
   * **当前筛选结果**存进去，两个维度全空则移除记忆。
   */
  const persistSelection = useCallback(
    (q: Pick<TextbookSyncQuery, "gradeCode" | "publisherId">) => {
      const gLabel = gradeTabs.find((t) => t.key === q.gradeCode)?.label ?? GRADE_LABELS[q.gradeCode] ?? ""
      saveLastFilter({
        gradeCode: q.gradeCode,
        gradeName: gLabel,
        publisherId: q.publisherId,
        publisherName: q.publisherId ? versionLabel(q.publisherId) : "",
      })
      setLastFilter(readLastFilter())
    },
    [gradeTabs],
  )

  /** 用户操作的统一入口：更新 state + pushState + 更新记忆。 */
  const applyFilters = useCallback(
    (next: TextbookSyncQuery) => {
      setFilters(next)
      syncUrl(next, "push")
      persistSelection(next)
    },
    [syncUrl, persistSelection],
  )

  const selectGrade = (gradeCode: string) => applyFilters({ ...filters, gradeCode, page: 1 })
  const selectVersion = (publisherId: string) => applyFilters({ ...filters, publisherId, page: 1 })
  const selectEdition = (edition: string) => applyFilters({ ...filters, edition, page: 1 })

 /** 提交搜索：单字符 toast 提示并聚焦，不发请求。 */
  const commitSearch = () => {
    const term = normalizeSearchValue(searchText)
    const err = searchTermError(term)
    if (err) {
      toast.info(err)
      inputRef.current?.focus()
      return
    }
    if (term !== searchText) setSearchText(term)
    applyFilters({ ...filters, courseName: term, page: 1 })
  }

 /** 清除图标：清空输入 + 重新搜索。 */
  const clearSearch = () => {
    setSearchText("")
    applyFilters({ ...filters, courseName: "", page: 1 })
  }

  /**
   * 重置：清筛选+搜索。刻意**不**动「上次选择」记忆 —— 重置后按钮可一键恢复，
 * 重置按钮也刻意不清除 localStorage。
   */
  const resetAll = () => {
    // 年份也一起清空（= 全部年份），而不是回到「默认 2026」：
    // 重置的语义是「回到最全的视图」，若重置后反而只剩 2026 那几百门，
    // 用户会以为旧课没了。
    const next: TextbookSyncQuery = {
      gradeCode: "",
      publisherId: "",
      courseName: "",
      page: 1,
      edition: "",
    }
    setFilters(next)
    setSearchText("")
    syncUrl(next, "push")
  }

  const restoreLast = () => {
    if (!lastFilter) return
    applyFilters({
      ...filters,
      gradeCode: lastFilter.gradeCode,
      publisherId: lastFilter.publisherId,
      page: 1,
    })
  }

  const gotoPage = (page: number) => {
    if (page === filters.page || page < 1 || page > totalPages) return
    applyFilters({ ...filters, page })
 // 筛选应用完成后把结果栏滚回视口
    toolbarRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })
  }

  const markBroken = (id: string) => setBrokenCovers((prev) => ({ ...prev, [id]: true }))

  const restoreTitle = lastFilter
    ? `点击恢复上次选择：${[lastFilter.gradeName, lastFilter.publisherName].filter(Boolean).join(" · ")}`
    : ""

  return (
    <div className="textbook-sync-page course-market sync-market-page">
      {/* ── hero：标题 + 徽章 + 副标题 + 搜索框 ── */}
      <div className="maxWidth">
        <div className="market-hero-section sync-hero">
          <div className="hero-left">
            <div className="hero-title-row">
              <h2>课本同步</h2>
              <span className="hero-sync-badge">
                <Icon as={BookOpen} size={13} /> 教材同步学习
              </span>
            </div>
            <span className="hero-subtitle">按主流教材的单元词汇范围编排，非官方授权、非教材原文，让课后练习更有针对性</span>
          </div>
          <div className="hero-right">
            <div className="searchInp modern-search">
              <p>
                <i
                  className="search-icon-main"
                  style={iconWrap}
                  title="点击搜索"
                  onClick={commitSearch}
                >
                  <Search size={20} />
                </i>
                <input
                  ref={inputRef}
                  type="text"
                  placeholder="搜索课本名称..."
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value.slice(0, MAX_SEARCH_LENGTH))}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") commitSearch()
                  }}
                />
                <i className={cn("search-clear", searchText && "on")} onClick={clearSearch}>
                  <CircleX size={18} />
                </i>
              </p>
            </div>
          </div>
        </div>
      </div>

 {/* ── 筛选卡 + 结果统计栏（同层：sync-filter-wrapper > maxWidth）── */}
      <div className="sync-filter-wrapper">
        <div className="maxWidth">
          <div className="sync-filter-card">
            <div className="filter-row filter-row-grade">
              <div className="filter-label">
                <Icon as={GraduationCap} size={16} />
                <span>年级</span>
              </div>
              <div className="filter-body">
                <div className="textbook-grades-tab">
                  <label
                    data-val=""
                    className={cn(filters.gradeCode === "" && "on")}
                    onClick={() => selectGrade("")}
                  >
                    全部年级
                  </label>
                  {gradeTabs.map((t) => (
                    <label
                      key={t.key}
                      data-val={t.key}
                      className={cn(filters.gradeCode === t.key && "on")}
                      onClick={() => selectGrade(t.key)}
                    >
                      {t.label}
                    </label>
                  ))}
                </div>
              </div>
            </div>
            <div className="filter-row-divider" />
            <div className="filter-row filter-row-publisher">
              <div className="filter-label">
                <Icon as={BookOpen} size={16} />
                <span>版本</span>
              </div>
              <div className="publisher-tags">
                <em
                  data-val=""
                  className={cn(filters.publisherId === "" && "on")}
                  onClick={() => selectVersion("")}
                >
                  全部版本
                </em>
                {versionTabs.map((v) => (
                  <em
                    key={v.key}
                    data-val={v.key}
                    className={cn(filters.publisherId === v.key && "on")}
                    onClick={() => selectVersion(v.key)}
                  >
                    {v.label}
                  </em>
                ))}
              </div>
            </div>
            {/*
              年份行：**可选的年份不足两个时整行不渲染**。
              facets 接口只返回真有已发布课程的年份，所以：
                · 只剩一个桶时这一行毫无意义（选什么都等于全量）；
                · 现在（2026 课尚未发布）是「往年版 + 2025版」两个桶——维度是通的，
                  只是暂时没有 2026 可点；
                · 2026 课程发布后自动多出「2026版」，前端还会按 defaultEdition
                  把它设为默认选中（见启动 effect）。
              渲染一个点了结果不变的按钮，比暂时少一个筛选项糟得多。
            */}
            {editionTabs.length > 1 && (
              <>
                <div className="filter-row-divider" />
                <div className="filter-row filter-row-edition">
                  <div className="filter-label">
                    <Icon as={Calendar} size={16} />
                    <span>年份</span>
                  </div>
                  <div className="publisher-tags">
                    <em
                      data-val=""
                      className={cn(filters.edition === "" && "on")}
                      onClick={() => selectEdition("")}
                    >
                      全部年份
                    </em>
                    {editionTabs.map((e) => (
                      <em
                        key={e.key}
                        data-val={e.key}
                        className={cn(filters.edition === e.key && "on")}
                        onClick={() => selectEdition(e.key)}
                      >
                        {e.label}
                      </em>
                    ))}
                  </div>
                </div>
              </>
            )}
          </div>

          <div className="sync-status-toolbar" ref={toolbarRef}>
            <div className="status-left">
              <span className="result-count">
                <Icon as={FileText} size={14} />
                共找到 <b>{total}</b> 门相关课程
              </span>
 {/* 容器在 有筛选 || 有搜索词 时可见（此时可能没有任何 chip） */}
              {(hasFilter || filters.courseName) && (
                <div className="active-filter-chips">
                  <span className="chip-divider">|</span>
                  <span className="chip-label">已选：</span>
                  {filters.gradeCode && (
                    <span className="filter-chip">
                      <span className="chip-text">{gradeName}</span>
                      {/* chip 移除 = 清掉该维度并重新筛选 */}
                      <Icon as={X} size={13} title="清除此条件" onClick={() => selectGrade("")} />
                    </span>
                  )}
                  {filters.publisherId && (
                    <span className="filter-chip">
                      <span className="chip-text">{versionName}</span>
                      <Icon as={X} size={13} title="清除此条件" onClick={() => selectVersion("")} />
                    </span>
                  )}
                  {filters.edition && (
                    <span className="filter-chip">
                      <span className="chip-text">{editionName}</span>
                      <Icon as={X} size={13} title="清除此条件" onClick={() => selectEdition("")} />
                    </span>
                  )}
                </div>
              )}
            </div>
            <div className="status-right">
              {showRestore && (
                <button type="button" className="btn-restore-last" title={restoreTitle} onClick={restoreLast}>
                  <Icon as={History} size={13} /> <span className="restore-text">{restoreSummaryText(lastFilter)}</span>
                </button>
              )}
              {hasActiveFilters(filters.gradeCode, filters.publisherId, filters.courseName, filters.edition) && (
                <button type="button" className="btn-clear-all" onClick={resetAll}>
                  <Icon as={RefreshCw} size={13} />重置筛选
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* ── 课程卡片流 + 空态 ── */}
      <div className="maxWidth">
        <div className="TypeList">
          <ul>
            {list.map((course) => {
              const broken = Boolean(brokenCovers[course.id]) || !course.coverUrl
              return (
                <li
                  key={course.id}
                  className="market-course-card sync-textbook-card"
                  onClick={() =>
                    router.push(
                      // 已加入我的课程 → 学习详情（有「继续学习」）；否则去商城详情走获取流程
                      // 两种情况都带上 from=textbook：详情页的返回条据此回到教材同步，
                      // 而不是把用户扔回她没去过的课程列表。
                      course.owned
                        ? courseDetailHref(course.id, "textbook")
                        : withCourseOrigin(`/home/store/${course.id}?source=textbook-sync`, "textbook"),
                    )
                  }
                >
                  <div className="img img-wrap">
                    <div className="img-placeholder">
                      <i style={broken ? { ...iconWrap, animation: "none" } : iconWrap}>
                        {broken ? <ImageOff size={32} /> : <ImageIcon size={32} />}
                      </i>
                    </div>
                    {course.coverUrl && (
                      // 封面是任意外域 URL，next/image 需要逐域配置，这里与 CourseCard 同口径用原生 img
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        className="course-cover-img"
                        src={course.coverUrl}
                        alt={course.title}
                        loading="lazy"
                        onLoad={(e) => {
 // 图就绪 → 隐藏占位
                          e.currentTarget.classList.add("loaded")
                          e.currentTarget.previousElementSibling?.classList.add("hidden")
                        }}
                        onError={() => markBroken(course.id)}
                      />
                    )}
                  </div>
                  <div className="card-main-content">
                    <h6 className="book-title" title={course.title}>
                      {course.title}
                    </h6>
                    <div className="card-meta-row">
                      <div className="meta-left">
                        <span className="meta-item" title="热度">
                          <Icon as={Flame} size={13} className="!text-[#f97316]" />
                          {course.learnerCount}
                        </span>
                        {(course.lessonCount ?? 0) > 0 && (
                          <>
                            <span className="meta-dot">·</span>
                            <span className="meta-item">
                              <Icon as={ListVideo} size={13} /> {course.lessonCount}课时
                            </span>
                          </>
                        )}
                      </div>
                      <span className="btn-enter-study">
                        <span>去学习</span>
                        <Icon as={ArrowRight} size={13} />
                      </span>
                    </div>
                  </div>
                </li>
              )
            })}
          </ul>
          {!loading && total === 0 && (
            <div className="sync-empty-state">
              <div className="empty-icon-box">
                <i style={iconWrap}>
                  <BookOpen size={32} />
                </i>
              </div>
              <h4 className="empty-title">暂无符合条件的教材课程</h4>
              <p className="empty-desc">未找到与当前筛选条件匹配的课本，建议尝试切换其他年级、版本或重置筛选</p>
              <div className="empty-actions">
                <button type="button" className="btn-empty-reset" onClick={resetAll}>
                  <Icon as={RefreshCw} size={13} /> 重置筛选条件
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

 {/* ── 分页器：5 页窗口 ── */}
      {total > 0 && (
        <div className="pages" id="divPager">
          <a onClick={() => gotoPage(1)}>
            <Icon as={ChevronsLeft} size={18} />
          </a>
          <a
            id="previous"
            className="perv"
            style={filters.page === 1 ? { cursor: "not-allowed" } : undefined}
            onClick={filters.page > 1 ? () => gotoPage(filters.page - 1) : undefined}
          >
            <Icon as={ChevronLeft} size={18} />
          </a>
          {pageWindowNumbers(totalPages, filters.page).map((p) => (
            <a key={p} className={cn(p === filters.page && "on")} onClick={() => gotoPage(p)}>
              <span>{p}</span>
            </a>
          ))}
          {pageWindowStart(filters.page) + PAGE_BUTTON_SIZE <= totalPages && (
            <a>
              <span>...</span>
            </a>
          )}
          <a
            id="next"
            className="next"
            style={filters.page >= totalPages ? { cursor: "not-allowed" } : undefined}
            onClick={filters.page < totalPages ? () => gotoPage(filters.page + 1) : undefined}
          >
            <Icon as={ChevronRight} size={18} />
          </a>
          <a onClick={() => gotoPage(totalPages)}>
            <Icon as={ChevronsRight} size={18} />
          </a>
        </div>
      )}
    </div>
  )
}
