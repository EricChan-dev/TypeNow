"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { MimiEmptyState } from "@/components/common/CatBrandMarks"
import {
  BookMarked,
  BookOpen,
  CalendarCheck,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Clock,
  Lightbulb,
  Medal,
  Play,
  Search,
  Trash2,
  X,
  Layers,
} from "lucide-react"

/**
 * 错题本（复习本）。
 *
 * 数据源映射（与 /api/user/mistake-book* 对齐）：
 * - 错题 ← review_queue（status 全态，userWrong 为本次作答原文，无逐词 wrongWords 结构，降级为单条 diff-chip）
 * - 收藏句子    ← sentence_favorites（句子快照文本）
 * - 收藏单词    ← wordbook_items（带来源句上下文）
 *
 * CSS 由 scripts/extract-mistake-book-css.py 生成（mistake-book.css），类名与
 * 版式选择器一致，禁止手改生成文件。
 */

const PAGE_SIZE = 8
const PAGE_BUTTON_SIZE = 5
const SCROLL_STEP = 400
// 分页器：含当前页的 5 页窗口；每页 8 条。

type Kind = "mistake" | "sentence" | "word"
type SourceFilter = "" | Kind

interface MistakeCourse {
  courseId: string
  courseName: string
  coverUrl: string | null
  mistakeCount: number
  dueReviewCount: number
}

interface MistakeLesson {
  lessonId: string
  lessonName: string
  mistakeCount: number
  dueReviewCount: number
}

interface BookStats {
  dueToday: number
  dueTomorrow: number
  mastered: number
  total: number
  todayNew: number
  masteryRate: number
}

interface SourceCounts {
  mistake: number
  sentence: number
  word: number
}

interface BookItem {
  kind: Kind
  key: string
  ts: string
  english: string
  chinese: string
  word: string
  courseTitle: string
  lessonTitle: string
  courseId: string | null
  lessonId: string | null
  userWrong: string | null
  reviewCount: number
  /** 可以拿去复习的原句 id（服务端按 kind 归一；单词取 source_sentence_id）。 */
  sentenceId?: string | null
}

interface ConfirmState {
  title: string
  msg: string
  resolve: (ok: boolean) => void
}

interface AggregateData {
  courses: MistakeCourse[]
  lessons?: MistakeLesson[]
  stats: BookStats
  source: SourceCounts
}

interface ItemsData {
  items: BookItem[]
  total: number
}

const SOURCE_TABS: { val: SourceFilter; label: string }[] = [
  { val: "", label: "全部" },
  { val: "mistake", label: "错题" },
  { val: "sentence", label: "收藏句子" },
  { val: "word", label: "收藏单词" },
]

const TYPE_MAP: Record<Kind, string> = {
  mistake: "错题",
  sentence: "收藏句子",
  word: "收藏单词",
}

function pad2(n: number): string {
  return String(n).padStart(2, "0")
}

function fmtTime(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ""
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`
}

export function MistakeBookClient() {
  const router = useRouter()

  // ── 数据态 ────────────────────────────────────────────────────────────────
  const [courses, setCourses] = useState<MistakeCourse[]>([])
  const [lessons, setLessons] = useState<MistakeLesson[]>([])
  const [stats, setStats] = useState<BookStats>({
    dueToday: 0, dueTomorrow: 0, mastered: 0, total: 0, todayNew: 0, masteryRate: 0,
  })
  const [source, setSource] = useState<SourceCounts>({ mistake: 0, sentence: 0, word: 0 })
  const [items, setItems] = useState<BookItem[]>([])
  const [totalCount, setTotalCount] = useState(0)

 // ── 筛选态（课程/课节/来源/关键词）────────────────────────────────────────
  const [courseId, setCourseId] = useState("")
  const [lessonId, setLessonId] = useState("")
  const [sourceType, setSourceType] = useState<SourceFilter>("")
  const [q, setQ] = useState("")
  const [inputValue, setInputValue] = useState("")
  const [page, setPage] = useState(1)

  // ── UI 态 ────────────────────────────────────────────────────────────────
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null)
  const [canScrollLeft, setCanScrollLeft] = useState(false)
  const [canScrollRight, setCanScrollRight] = useState(false)
  const [dragging, setDragging] = useState(false)
  const cardsRef = useRef<HTMLDivElement | null>(null)
  const dragRef = useRef<{ startX: number; scrollLeft: number } | null>(null)

  const showConfirmModal = useCallback(
    (title: string, msg: string) =>
      new Promise<boolean>((resolve) => {
        setConfirmState({ title, msg, resolve })
      }),
    [],
  )

  // 手动重拉计数：清空/删除成功后由事件处理器自增，两个 effect 同时重跑
 //（删除成功后 loadMistakes+loadReviewStats+loadSourceTypeStats+loadMistakeCourses 四源全刷）
  const [reloadNonce, setReloadNonce] = useState(0)
  const reloadAll = useCallback(() => setReloadNonce((n) => n + 1), [])

  // ── 聚合数据：课程卡/课节签/统计/分布 ────────────────────────────────────
  // react-hooks/set-state-in-effect 禁止 effect 体内同步 setState；
  // setState 全部放进 fetch 的异步回调（与 store/CourseDetailClient 同一范式）。
  useEffect(() => {
    let cancelled = false
    const params = new URLSearchParams()
    if (courseId) params.set("courseId", courseId)
    if (lessonId) params.set("lessonId", lessonId)
    fetch(`/api/user/mistake-book?${params.toString()}`)
      .then(async (r) => (r.ok ? ((await r.json()) as AggregateData) : null))
      .then((data) => {
        if (cancelled || !data) return
        setCourses(data.courses ?? [])
        setLessons(courseId ? (data.lessons ?? []) : [])
        setStats(data.stats)
        setSource(data.source)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [courseId, lessonId, reloadNonce])

 // ── 列表：服务端分页（pageSize=8）；拉取后勾选/展开一律重置 ──────
  useEffect(() => {
    let cancelled = false
    const params = new URLSearchParams()
    params.set("page", String(page))
    params.set("pageSize", String(PAGE_SIZE))
    if (sourceType) params.set("sourceType", sourceType)
    if (q) params.set("q", q)
    if (courseId) params.set("courseId", courseId)
    if (lessonId) params.set("lessonId", lessonId)
    fetch(`/api/user/mistake-book/items?${params.toString()}`)
      .then(async (r) => (r.ok ? ((await r.json()) as ItemsData) : null))
      .then((data) => {
        if (cancelled || !data) return
        setItems(data.items ?? [])
        setTotalCount(data.total ?? 0)
        setSelected(new Set())
        setExpanded(new Set())
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [courseId, lessonId, sourceType, q, page, reloadNonce])

 // ── 交互：课程/课节/来源/搜索（均回第 1 页，重查语义）────────
  const selectCourse = (id: string) => {
    if (id === courseId) return
    setCourseId(id)
    setLessonId("")
    setPage(1)
  }

  const selectLesson = (id: string) => {
    if (id === lessonId) return
    setLessonId(id)
    setPage(1)
  }

  const selectSource = (val: SourceFilter) => {
    if (val === sourceType) return
    setSourceType(val)
    setPage(1)
  }

  const submitSearch = () => {
    const next = inputValue.trim().slice(0, 100)
    setInputValue(next)
    if (next === q) return
    setQ(next)
    setPage(1)
  }

  const clearSearch = () => {
    setInputValue("")
    if (q !== "") {
      setQ("")
      setPage(1)
    }
  }

  // ── 勾选与批量 ───────────────────────────────────────────────────────────
  const itemKeyOf = (it: BookItem) => `${it.kind}:${it.key}`

  const toggleSelectAll = (master: boolean) => {
    setSelected(master ? new Set(items.map(itemKeyOf)) : new Set())
  }

  const toggleSelected = (it: BookItem) => {
    setSelected((prev) => {
      const next = new Set(prev)
      const k = itemKeyOf(it)
      if (next.has(k)) next.delete(k)
      else next.add(k)
      return next
    })
  }

  const allSelected = items.length > 0 && items.every((it) => selected.has(itemKeyOf(it)))

  const deleteOne = async (it: BookItem) => {
    const isFavorite = it.kind !== "mistake"
    const ok = isFavorite
      ? await showConfirmModal("取消收藏", "确定要取消收藏吗？")
      : await showConfirmModal("删除错题", "确定要删除该错题吗？此操作不可恢复！")
    if (!ok) return
    const params = new URLSearchParams({ kind: it.kind, key: it.key })
    const res = await fetch(`/api/user/mistake-book/items?${params.toString()}`, { method: "DELETE" })
    if (!res.ok) {
      toast.error("操作失败，请稍后重试")
      return
    }
    reloadAll()
  }

  const batchDeleteSelected = async () => {
    if (selected.size === 0) {
      toast.info("请先选择要删除的记录")
      return
    }
    const ok = await showConfirmModal(
      "批量删除",
      `确定要删除选中的 ${selected.size} 条记录吗？此操作不可恢复！`,
    )
    if (!ok) return
    const payload = items
      .filter((it) => selected.has(itemKeyOf(it)))
      .map((it) => ({ kind: it.kind, key: it.key }))
    const res = await fetch("/api/user/mistake-book/batch", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items: payload }),
    })
    if (!res.ok) {
      toast.error("操作失败，请稍后重试")
      return
    }
    reloadAll()
  }

  /**
   * 复习选中：只把选中的记录送进复习页。
   *
   * 送的是**原句 id** 而不是错题本的行 key —— 行 key 随 kind 变（错题是
   * sentence_id，收藏句子是收藏行主键，收藏单词是单词本身），复习页只认句子。
   * 收藏单词也能带过去：它的 source_sentence_id 就是当初收藏它的那句。
   * 去重是必须的：同一句可能既被收藏又被记过错。
   */
  const reviewSelected = () => {
    const ids = Array.from(
      new Set(
        items
          .filter((it) => selected.has(itemKeyOf(it)) && it.sentenceId)
          .map((it) => it.sentenceId as string),
      ),
    )
    if (ids.length === 0) {
      toast.info("选中的记录里没有可以复习的句子")
      return
    }
    router.push(`/home/review/session?ids=${encodeURIComponent(ids.join(","))}`)
  }

  const clearAllMistakes = async () => {
    const scopeParts: string[] = []
    if (courseId) {
      const name = courses.find((c) => c.courseId === courseId)?.courseName ?? "当前课程"
      scopeParts.push(`课程: ${name}`)
    }
    if (lessonId) {
      const name = lessons.find((l) => l.lessonId === lessonId)?.lessonName ?? "当前课节"
      scopeParts.push(`课节: ${name}`)
    }
    if (sourceType) scopeParts.push(`类型: ${TYPE_MAP[sourceType]}`)
    const scopeText = scopeParts.length > 0 ? `（${scopeParts.join(" / ")}）` : "（全部记录）"
    const ok = await showConfirmModal("清空记录", `确定要清空${scopeText}吗？此操作不可恢复！`)
    if (!ok) return
    const params = new URLSearchParams()
    if (sourceType) params.set("sourceType", sourceType)
    if (courseId) params.set("courseId", courseId)
    if (lessonId) params.set("lessonId", lessonId)
    const res = await fetch(`/api/user/mistake-book?${params.toString()}`, { method: "DELETE" })
    if (!res.ok) {
      toast.error("操作失败，请稍后重试")
      return
    }
    reloadAll()
  }

  const startReview = () => {
    if (stats.dueToday > 0) {
      const params = new URLSearchParams()
      if (courseId) params.set("courseId", courseId)
      if (lessonId) params.set("lessonId", lessonId)
      const qs = params.toString()
      router.push(qs ? `/home/review/session?${qs}` : "/home/review/session")
    } else {
      toast.info("暂无待复习项目，继续学习新内容吧！")
    }
  }

 // ── 课程卡横向滚动（拖拽 + 箭头）───────────
  const updateScrollArrows = useCallback(() => {
    const el = cardsRef.current
    if (!el) return
    setCanScrollLeft(el.scrollLeft > 0)
    setCanScrollRight(el.scrollLeft < el.scrollWidth - el.clientWidth - 5)
  }, [])

  useEffect(() => {
    updateScrollArrows()
  }, [courses, updateScrollArrows])

  const scrollCards = (dir: number) => {
    cardsRef.current?.scrollBy({ left: dir * SCROLL_STEP, behavior: "smooth" })
  }

  const onCardsMouseDown = (e: React.MouseEvent) => {
 // 点在卡片上不进入拖拽（保证点击选课），只在空白处拖动
    if ((e.target as HTMLElement).closest(".mb-course")) return
    dragRef.current = { startX: e.clientX, scrollLeft: cardsRef.current?.scrollLeft ?? 0 }
    setDragging(true)
  }

  const onCardsMouseMove = (e: React.MouseEvent) => {
    if (!dragRef.current || !cardsRef.current) return
    const walk = (e.clientX - dragRef.current.startX) * 1.5
    cardsRef.current.scrollLeft = dragRef.current.scrollLeft - walk
  }

  const endDrag = () => {
    dragRef.current = null
    setDragging(false)
  }

 // ── 展开/收起（.ai-btn 或 .tit 空白处点击切换）──────────────────
  const toggleExpanded = (key: string) => {
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  // ── 派生数值 ────────────────────────────────────────────────────────────
  const totalMistakes = courses.reduce((sum, c) => sum + c.mistakeCount, 0)
  const totalDueReview = courses.reduce((sum, c) => sum + c.dueReviewCount, 0)
  const totalAll = source.mistake + source.sentence + source.word
  const pct = (n: number) => `${Math.round((n / (totalAll || 1)) * 100)}%`
  const lastPage = Math.max(1, Math.ceil(totalCount / PAGE_SIZE))
  const winStart = Math.floor((page - 1) / PAGE_BUTTON_SIZE) * PAGE_BUTTON_SIZE + 1
  const winEnd = Math.min(winStart + PAGE_BUTTON_SIZE - 1, lastPage)
  const countSuffix =
    sourceType === "mistake" ? "错题" : sourceType === "sentence" ? "收藏句子" : sourceType === "word" ? "收藏单词" : "记录"
  const emptyText = totalCount === 0 ? `暂无${countSuffix}` : ""
  const pageNumbers: number[] = []
  for (let n = winStart; n <= winEnd; n += 1) pageNumbers.push(n)

  const goPage = (n: number) => {
    if (n < 1 || n > lastPage || n === page) return
    setPage(n)
  }

  return (
    <div className="mainBox">
      <div className="maxWidth mb-page">
        {/* ── 概览 ───────────────────────────────────────────────────────── */}
        <section className="mb-overview">
          <div className="mb-ov-info">
            <div className="mb-ov-title">
              <BookMarked className="mb-ov-icon" aria-hidden="true" />
              <span>错题本</span>
              {stats.todayNew > 0 && <em className="mb-ov-new">今日新增 {stats.todayNew}</em>}
            </div>
            <div className="mb-ov-total">
              <b>{totalAll}</b>
              <span>条收录</span>
            </div>
            <div className="mb-dist">
              <div className="mb-dist-track">
                <i className="is-mistake" style={{ width: pct(source.mistake) }} />
                <i className="is-sentence" style={{ width: pct(source.sentence) }} />
                <i className="is-word" style={{ width: pct(source.word) }} />
              </div>
              <div className="mb-dist-legend">
                <span>
                  <i className="is-mistake" />
                  错题 {source.mistake}
                </span>
                <span>
                  <i className="is-sentence" />
                  句子 {source.sentence}
                </span>
                <span>
                  <i className="is-word" />
                  单词 {source.word}
                </span>
              </div>
            </div>
          </div>

          <div className="mb-ov-stats">
            <div className="mb-stat">
              <label>
                <CalendarCheck aria-hidden="true" />
                今日需复习
              </label>
              <b className={stats.dueToday > 0 ? "is-due" : ""}>{stats.dueToday}</b>
              <span>明日 {stats.dueTomorrow}</span>
            </div>
            <div className="mb-stat">
              <label>
                <Medal aria-hidden="true" />
                已掌握
              </label>
              <b>{stats.mastered}</b>
              <span>掌握率 {stats.masteryRate}%</span>
            </div>
          </div>

          <div className="mb-ov-actions">
            <button className="mb-primary" onClick={startReview}>
              <Play aria-hidden="true" />
              开始智能复习
              {stats.dueToday > 0 && <b>{stats.dueToday}</b>}
            </button>
            <button className="mb-danger-ghost" onClick={clearAllMistakes}>
              <Trash2 aria-hidden="true" />
              清空
            </button>
            <p className="mb-hint">
              <Lightbulb aria-hidden="true" />
              复习计划按艾宾浩斯记忆曲线自动安排
            </p>
          </div>
        </section>

        {/* ── 课程筛选 ───────────────────────────────────────────────────── */}
        <div className="mb-courses">
          <button
            className="mb-course-arrow is-left"
            style={{ display: canScrollLeft ? "grid" : "none" }}
            onClick={() => scrollCards(-1)}
            aria-label="向左"
          >
            <ChevronLeft aria-hidden="true" />
          </button>
          <div
            className={`mb-course-row${dragging ? " is-dragging" : ""}`}
            ref={cardsRef}
            onScroll={updateScrollArrows}
            onMouseDown={onCardsMouseDown}
            onMouseMove={onCardsMouseMove}
            onMouseUp={endDrag}
            onMouseLeave={endDrag}
          >
            <button
              className={`mb-course${courseId === "" ? " is-on" : ""}`}
              onClick={() => selectCourse("")}
            >
              <span className="mb-course-txt">
                <span className="mb-course-name">全部课程</span>
                <span className="mb-course-meta">
                  <span className="mb-course-num">{totalMistakes}</span>
                  {totalDueReview > 0 && (
                    <span className="mb-course-due">{totalDueReview} 待复习</span>
                  )}
                </span>
              </span>
              <span className="mb-course-cover mb-course-cover--all" aria-hidden>
                <Layers />
              </span>
            </button>
            {courses.map((c) => (
              <button
                key={c.courseId}
                className={`mb-course${courseId === c.courseId ? " is-on" : ""}`}
                onClick={() => selectCourse(c.courseId)}
                title={c.courseName}
              >
                <span className="mb-course-txt">
                  <span className="mb-course-name">{c.courseName}</span>
                  <span className="mb-course-meta">
                    <span className="mb-course-num">{c.mistakeCount}</span>
                    {c.dueReviewCount > 0 && (
                      <span className="mb-course-due">{c.dueReviewCount} 待复习</span>
                    )}
                  </span>
                </span>
                {c.coverUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img className="mb-course-cover" src={c.coverUrl} alt="" loading="lazy" />
                ) : (
                  <span className="mb-course-cover mb-course-cover--empty" aria-hidden>
                    {c.courseName.slice(0, 1)}
                  </span>
                )}
              </button>
            ))}
          </div>
          <button
            className="mb-course-arrow is-right"
            style={{ display: canScrollRight ? "grid" : "none" }}
            onClick={() => scrollCards(1)}
            aria-label="向右"
          >
            <ChevronRight aria-hidden="true" />
          </button>
        </div>

        {/* 课节签（选中课程后出现） */}
        {courseId && (
          <div className="mb-lessons">
            <button
              className={`mb-lesson${lessonId === "" ? " is-on" : ""}`}
              onClick={() => selectLesson("")}
            >
              全部课节
            </button>
            {lessons.map((l) => (
              <button
                key={l.lessonId}
                className={`mb-lesson${lessonId === l.lessonId ? " is-on" : ""}`}
                onClick={() => selectLesson(l.lessonId)}
              >
                {l.lessonName}
                <b>{l.mistakeCount}</b>
              </button>
            ))}
          </div>
        )}

        {/* ── 工具条 ─────────────────────────────────────────────────────── */}
        <div className="mb-toolbar">
          <div className="mb-tabs">
            {SOURCE_TABS.map((t) => {
              const num =
                t.val === "mistake"
                  ? source.mistake
                  : t.val === "sentence"
                    ? source.sentence
                    : t.val === "word"
                      ? source.word
                      : totalAll
              return (
                <button
                  key={t.val || "all"}
                  className={`mb-tab${sourceType === t.val ? " is-on" : ""}`}
                  onClick={() => selectSource(t.val)}
                >
                  {t.label}
                  <b>{num}</b>
                </button>
              )
            })}
          </div>
          <div className="mb-search">
            <Search aria-hidden="true" />
            <input
              type="text"
              placeholder="搜索句子或单词"
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && e.nativeEvent.isComposing !== true) submitSearch()
              }}
            />
            {inputValue && (
              <button className="mb-search-clear" onClick={clearSearch} aria-label="清空搜索">
                <X aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        {/* ── 列表 ───────────────────────────────────────────────────────── */}
        <div className="mb-list">
          <div className="mb-listhead">
            <label className="mb-checkall">
              <input
                type="checkbox"
                checked={allSelected}
                onChange={(e) => toggleSelectAll(e.target.checked)}
              />
              <span>全选本页</span>
            </label>
            <span className="mb-count">
              共 {totalCount} 条{countSuffix}
            </span>
            {selected.size > 0 && (
              <div className="mb-batch">
                <span>
                  已选 <b>{selected.size}</b> 项
                </span>
                <button className="mb-batch-review" onClick={reviewSelected}>
                  <Play aria-hidden="true" />
                  复习选中
                </button>
                <button className="mb-batch-del" onClick={batchDeleteSelected}>
                  <Trash2 aria-hidden="true" />
                  删除
                </button>
                <button className="mb-batch-cancel" onClick={() => setSelected(new Set())}>
                  取消
                </button>
              </div>
            )}
          </div>

          <ul className="mb-rows">
            {items.map((it) => {
              const ck = itemKeyOf(it)
              const isOpen = expanded.has(ck)
              const isFavorite = it.kind !== "mistake"
              return (
                <li
                  key={ck}
                  className={`mb-row is-${it.kind}${isOpen ? " is-open" : ""}${selected.has(ck) ? " is-sel" : ""}`}
                >
                  <div className="mb-row-main" onClick={() => toggleExpanded(ck)}>
                    <input
                      type="checkbox"
                      className="mb-row-check"
                      checked={selected.has(ck)}
                      onChange={() => toggleSelected(it)}
                      onClick={(e) => e.stopPropagation()}
                    />
                    <span className={`mb-tag is-${it.kind}`}>
                      {it.kind === "mistake" ? "错题" : TYPE_MAP[it.kind]}
                    </span>
                    <div className="mb-row-body">
                      {it.kind === "word" ? (
                        <>
                          <span className="mb-row-word">{it.word || it.english}</span>
                          <span className="mb-row-ctx">{it.english}</span>
                        </>
                      ) : (
                        <span className="mb-row-sentence">{it.english}</span>
                      )}
                      <div className="mb-row-meta">
                        {it.courseTitle && (
                          <span>
                            <BookOpen aria-hidden="true" />
                            {it.courseTitle}
                          </span>
                        )}
                        {it.lessonTitle && <span>{it.lessonTitle}</span>}
                        <span>
                          <Clock aria-hidden="true" />
                          {fmtTime(it.ts)}
                        </span>
                      </div>
                    </div>
                    <div className="mb-row-actions">
                      <button className="mb-row-toggle" aria-expanded={isOpen}>
                        {isOpen ? "收起" : "详情"}
                        <ChevronDown className={isOpen ? "is-up" : ""} aria-hidden="true" />
                      </button>
                      <button
                        className="mb-row-del"
                        title={isFavorite ? "取消收藏" : "删除"}
                        onClick={(e) => {
                          e.stopPropagation()
                          deleteOne(it)
                        }}
                      >
                        <Trash2 aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                  {isOpen && (
                    <div className="mb-detail">
                      <div className="mb-detail-tr">
                        <span className="mb-detail-label">译</span>
                        <p>{it.chinese || "暂无译文"}</p>
                      </div>
                      {!isFavorite && (
                        <div className="mb-detail-row">
                          <span>错误次数</span>
                          <b>{it.reviewCount}</b>
                        </div>
                      )}
                      {!isFavorite && it.userWrong && (
                        <div className="mb-diff">
                          <span className="is-wrong">{it.userWrong}</span>
                          <ChevronRight aria-hidden="true" />
                          <span className="is-right">{it.english}</span>
                        </div>
                      )}
                    </div>
                  )}
                </li>
              )
            })}
          </ul>

          {totalCount === 0 && (
            <div className="mb-empty">
              <MimiEmptyState
                mood={sourceType === "mistake" ? "sit" : "sleep"}
                title={
                  sourceType === "mistake"
                    ? "错题全消灭啦，小咪为你鼓掌"
                    : emptyText || "暂无记录，小咪先打个盹"
                }
                description={
                  sourceType === "mistake"
                    ? "做完练习后，答错的句子会自动收进这里方便复习"
                    : "练习时收藏的句子或单词都会汇总在这里"
                }
              />
            </div>
          )}
        </div>

        {/* ── 分页 ───────────────────────────────────────────────────────── */}
        {totalCount > 0 && (
          <div className="mb-pager">
            <button className="mb-pg-btn" disabled={page === 1} onClick={() => goPage(1)} aria-label="首页">
              <ChevronsLeft aria-hidden="true" />
            </button>
            <button
              className="mb-pg-btn"
              disabled={page === 1}
              onClick={() => goPage(page - 1)}
              aria-label="上一页"
            >
              <ChevronLeft aria-hidden="true" />
            </button>
            {winStart > 1 && <span className="mb-pg-gap">…</span>}
            {pageNumbers.map((n) => (
              <button
                key={n}
                className={`mb-pg-btn${n === page ? " is-on" : ""}`}
                onClick={() => goPage(n)}
              >
                {n}
              </button>
            ))}
            {winEnd < lastPage && <span className="mb-pg-gap">…</span>}
            <button
              className="mb-pg-btn"
              disabled={page === lastPage}
              onClick={() => goPage(page + 1)}
              aria-label="下一页"
            >
              <ChevronRight aria-hidden="true" />
            </button>
            <button
              className="mb-pg-btn"
              disabled={page === lastPage}
              onClick={() => goPage(lastPage)}
              aria-label="末页"
            >
              <ChevronsRight aria-hidden="true" />
            </button>
            <span className="mb-pg-info">
              第 {page} / {lastPage} 页
            </span>
          </div>
        )}
      </div>

      {/* 自定义确认弹窗（Promise 语义；遮罩点击 = 取消） */}
      {confirmState && (
        <div
          className="mb-modal-overlay"
          onClick={() => {
            confirmState.resolve(false)
            setConfirmState(null)
          }}
        >
          <div className="mb-modal" onClick={(e) => e.stopPropagation()}>
            <div className="mb-modal-title">{confirmState.title}</div>
            <div className="mb-modal-msg">{confirmState.msg}</div>
            <div className="mb-modal-btns">
              <button
                className="mb-btn mb-btn-cancel"
                onClick={() => {
                  confirmState.resolve(false)
                  setConfirmState(null)
                }}
              >
                取消
              </button>
              <button
                className="mb-btn mb-btn-ok"
                onClick={() => {
                  confirmState.resolve(true)
                  setConfirmState(null)
                }}
              >
                确定
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
