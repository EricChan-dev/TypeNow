"use client"

/**
 * 学习计划：选课 → 三 Tab（概览 / 生词本 / 学习记录）→ 听写练习 → 到期复习。
 *
 * 流程口径（与会话里确认的范围一致）：
 *   · 一人一份计划（api 层 UNIQUE，重复创建回 409）；
 *   · 听写会话：自动播词 → 用户拼词 → 判分；答错当场亮答案，并把该词
 *     「本轮末重排一次」（重排再错不再重排，避免死循环）；
 *   · 正确率只统计「首次作答」——重排后的再答不算，否则答错的词
 *     重答对了反而拉高正确率，数字就失真了；
 *   · 概览页「全书复习与强化」提供四种主动练习：到期复习 / 错词强化 /
 *     自由练习 / 智能逐单元学习。主动练习不写打卡与金币流水，所以不占每日任务。
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react"
import Link from "next/link"
import { toast } from "sonner"
import {
  BookOpen,
  Check,
  ChevronRight,
  Eraser,
  Flame,
  GraduationCap,
  Loader2,
  RefreshCw,
  Repeat,
  Search,
  Shuffle,
  Sparkles,
  Target,
  Trash2,
  Volume2,
  X,
  type LucideIcon,
} from "lucide-react"
import { cn } from "@/lib/utils"
import { globalSpeak } from "@/lib/hooks/useTTSSettings"

// ─── API 契约（与 /api/study-plan* 各路由一一对应）──────────────────────────

interface PlanInfo {
  id: string
  courseId: string
  courseTitle: string
  createdAt: string
}

interface CourseItem {
  id: string
  title: string
  learnerCount: number
}

type UnitStatus = "empty" | "new" | "learning" | "done"

interface UnitItem {
  lessonId: string
  title: string
  sortOrder: number
  total: number
  touched: number
  mastered: number
  accuracy: number | null
  /** 该单元当前到期词数（/api/study-plan/units 现算，供「待复习」筛选与角标）。 */
  due: number
  status: UnitStatus
}

interface UnitsResponse {
  plan: PlanInfo
  stats: {
    totalWords: number
    touchedWords: number
    masteredWords: number
    dueNow: number
    /** 学习中且答错过的词数：错词强化入口的可用性判断。 */
    wrongNow: number
    unitCount: number
  }
  units: UnitItem[]
}

interface SessionWord {
  word: string
  phonetic: { us: string; uk: string }
  translation: string | null
  lessonId?: string
}

type SessionMode = "unit" | "review" | "wrong" | "free"

/** 会话模式的用户可读名（会话头 / 结束屏 / 学习记录共用一套词，别各写各的）。 */
const MODE_LABEL: Record<SessionMode, string> = {
  unit: "单元练习",
  review: "到期复习",
  wrong: "错词强化",
  free: "自由练习",
}

interface SessionResponse {
  mode: SessionMode
  unit?: { lessonId: string; title: string }
  items: SessionWord[]
  totalNew?: number
  dueTotal?: number
}

// 生词本（/api/study-plan/words）
type WordStatus = "learning" | "mastered"

interface WordItem {
  word: string
  phonetic: { us: string; uk: string }
  translation: string | null
  reviewCount: number
  correctCount: number
  wrongCount: number
  status: WordStatus
  nextReviewAt: string | null
  lastAnsweredAt: string | null
}

interface WordsResponse {
  items: WordItem[]
}

// 学习记录（/api/study-plan/record）
interface RecordAnswer {
  word: string
  /** MySQL tinyint：0 错 / 1 对。 */
  isCorrect: number
  mode: SessionMode
  createdAt: string
}

interface RecordResponse {
  answers: RecordAnswer[]
  summary: { total: number; correct: number; accuracy: number | null }
}

// ─── 组件 ───────────────────────────────────────────────────────────────────

export function StudyPlanClient() {
  const [phase, setPhase] = useState<"loading" | "picker" | "overview">("loading")
  const [overview, setOverview] = useState<UnitsResponse | null>(null)

  const loadOverview = useCallback(async () => {
    const res = await fetch("/api/study-plan/units")
    if (!res.ok) throw new Error("units failed")
    const data = (await res.json()) as UnitsResponse
    setOverview(data)
    setPhase("overview")
  }, [])

  // 首屏：有计划 → 概览；没有 → 选课
  useEffect(() => {
    void (async () => {
      try {
        const res = await fetch("/api/study-plan")
        const data = (await res.json()) as { plan: PlanInfo | null }
        if (data.plan) await loadOverview()
        else setPhase("picker")
      } catch {
        toast.error("加载失败，请刷新重试")
        setPhase("picker")
      }
    })()
  }, [loadOverview])

  async function deletePlan() {
    try {
      const res = await fetch("/api/study-plan", { method: "DELETE" })
      if (!res.ok) throw new Error()
      setOverview(null)
      setPhase("picker")
      toast.success("已删除学习计划")
    } catch {
      toast.error("删除失败")
    }
  }

  if (phase === "loading") {
    return (
      <div className="flex h-full items-center justify-center text-muted-foreground">
        <Loader2 className="h-5 w-5 animate-spin" />
      </div>
    )
  }

  if (phase === "picker") {
    return <CoursePicker onCreated={() => void loadOverview()} />
  }

  if (!overview) return null

  return (
    <Overview
      overview={overview}
      onRefresh={async () => {
        try {
          await loadOverview()
        } catch {
          toast.error("刷新失败")
        }
      }}
      onDeleted={() => void deletePlan()}
    />
  )
}

// ─── 选课器 ─────────────────────────────────────────────────────────────────

function CoursePicker({ onCreated }: { onCreated: () => void }) {
  const [courses, setCourses] = useState<CourseItem[] | null>(null)
  const [query, setQuery] = useState("")
  const [creating, setCreating] = useState<string | null>(null)

  useEffect(() => {
    void (async () => {
      try {
        const res = await fetch("/api/study-plan/courses")
        const data = (await res.json()) as { items: CourseItem[] }
        setCourses(data.items)
      } catch {
        toast.error("课程列表加载失败")
        setCourses([])
      }
    })()
  }, [])

  async function createPlan(courseId: string) {
    setCreating(courseId)
    try {
      const res = await fetch("/api/study-plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ courseId }),
      })
      if (res.status === 409) {
        toast.error("你已有一份学习计划")
        return
      }
      if (!res.ok) throw new Error()
      toast.success("学习计划已创建")
      onCreated()
    } catch {
      toast.error("创建失败，请重试")
    } finally {
      setCreating(null)
    }
  }

  const filtered = (courses ?? []).filter((c) =>
    c.title.toLowerCase().includes(query.trim().toLowerCase())
  )

  return (
    <div className="h-full overflow-y-auto scrollbar-none">
      <div className="w-full max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-16 space-y-5">
        <div className="flex items-center gap-2.5">
          <GraduationCap className="h-5 w-5 text-sky-400" />
          <h1 className="text-lg font-bold text-foreground/80">创建学习计划</h1>
          <span className="text-xs text-foreground/40">选一门课 · 逐单元听写 · 自动安排复习</span>
        </div>

        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索课程"
            className="w-full rounded-lg border border-border bg-card py-2.5 pl-9 pr-3 text-sm text-foreground placeholder:text-muted-foreground/60 focus:outline-none focus:ring-1 focus:ring-sky-400/60"
          />
        </div>

        {courses === null ? (
          <div className="flex justify-center py-16 text-muted-foreground">
            <Loader2 className="h-5 w-5 animate-spin" />
          </div>
        ) : filtered.length === 0 ? (
          <p className="py-16 text-center text-sm text-muted-foreground">没有匹配的课程</p>
        ) : (
          <ul className="space-y-2">
            {filtered.map((c) => (
              <li key={c.id}>
                <button
                  onClick={() => void createPlan(c.id)}
                  disabled={creating !== null}
                  className={cn(
                    "w-full flex items-center justify-between gap-3 rounded-lg border border-border bg-card px-4 py-3 text-left transition-colors",
                    "hover:border-sky-400/50 disabled:opacity-60"
                  )}
                >
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium text-foreground">{c.title}</span>
                    <span className="flex items-center gap-1 text-xs text-muted-foreground" title="热度">
                      <Flame className="h-3 w-3 text-[#f97316]" aria-hidden="true" />
                      {c.learnerCount}
                    </span>
                  </span>
                  {creating === c.id ? (
                    <Loader2 className="h-4 w-4 shrink-0 animate-spin text-muted-foreground" />
                  ) : (
                    <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                  )}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}

// ─── Tab 分段控件（视觉对齐存档 plan-v2 的 btnTab：灰底胶囊，激活白底+主色）──

const PLAN_TABS = [
  { key: "overview", label: "概览" },
  { key: "vocab", label: "生词本" },
  { key: "record", label: "学习记录" },
] as const

type PlanTabKey = (typeof PLAN_TABS)[number]["key"]

function PlanTabs({ value, onChange }: { value: PlanTabKey; onChange: (t: PlanTabKey) => void }) {
  // 尺寸/圆角/字重对齐存档 .btnTab：外层 padding 0.25rem + radius-lg，
  // 按钮 0.5rem/1.25rem + radius 0.75rem，激活态白底+主色+shadow-sm+600 字重。
  return (
    <div className="inline-flex rounded-xl bg-muted p-1">
      {PLAN_TABS.map((t) => (
        <button
          key={t.key}
          onClick={() => onChange(t.key)}
          className={cn(
            "rounded-xl px-5 py-2 text-sm transition-all",
            value === t.key
              ? "bg-card font-semibold text-[#2c5af4] shadow-sm"
              : "font-medium text-muted-foreground hover:text-foreground"
          )}
        >
          {t.label}
        </button>
      ))}
    </div>
  )
}

// ─── 概览 ───────────────────────────────────────────────────────────────────

function Overview({
  overview,
  onRefresh,
  onDeleted,
}: {
  overview: UnitsResponse
  onRefresh: () => Promise<void>
  onDeleted: () => void
}) {
  const { plan, stats, units } = overview
  const [session, setSession] = useState<SessionState | null>(null)
  const [tab, setTab] = useState<PlanTabKey>("overview")
  const [deleteArmed, setDeleteArmed] = useState(false)
  const [freeOpen, setFreeOpen] = useState(false)
  const [freeBusy, setFreeBusy] = useState(false)

  // 智能逐单元：第一个有词表且未学完的单元（units 已按 sortOrder 升序返回）。
  const smartTarget = units.find((u) => u.total > 0 && u.status !== "done")

  // 三种「整轮取词」共用一条加载路径：拿会话 → 空则提示并刷新（可能刚被练空）。
  async function startSession(params: string, emptyHint: string) {
    try {
      const res = await fetch(`/api/study-plan/session?${params}`)
      if (!res.ok) throw new Error()
      const data = (await res.json()) as SessionResponse
      if (data.items.length === 0) {
        toast(emptyHint)
        onRefresh()
        return
      }
      setSession({ data, refresh: onRefresh })
    } catch {
      toast.error("加载练习失败")
    }
  }

  const startUnit = (u: UnitItem) =>
    startSession(`mode=unit&lessonId=${u.lessonId}`, "这个单元的新词都学完了")
  const startReview = () => startSession("mode=review", "当前没有到期的单词")
  const startWrong = () => startSession("mode=wrong", "错词都已纠正，保持住！")

  function smartNext() {
    if (smartTarget) void startUnit(smartTarget)
    else if (stats.dueNow > 0) void startReview()
    else toast("全部单元已完成，可用自由练习巩固")
  }

  // 自由练习：范围/数量/顺序由弹层收集，取词失败不清空用户的选择（弹层不关）。
  async function startFree(count: number, order: FreeOrderKind, unitIds: string[]) {
    setFreeBusy(true)
    try {
      const ids = unitIds.length ? `&unitIds=${unitIds.join(",")}` : ""
      const res = await fetch(`/api/study-plan/session?mode=free&count=${count}&order=${order}${ids}`)
      if (!res.ok) throw new Error()
      const data = (await res.json()) as SessionResponse
      if (data.items.length === 0) {
        toast("这个范围内没有可练的词")
        return
      }
      setFreeOpen(false)
      setSession({ data, refresh: onRefresh })
    } catch {
      toast.error("加载练习失败")
    } finally {
      setFreeBusy(false)
    }
  }

  if (session) {
    return (
      <DictationSession
        state={session}
        onExit={async () => {
          await session.refresh()
          setSession(null)
        }}
      />
    )
  }

  return (
    <div className="h-full overflow-y-auto scrollbar-none">
      <div className="w-full max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-16 space-y-5">
        {/* 计划头 */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5">
              <GraduationCap className="h-5 w-5 shrink-0 text-sky-400" />
              <h1 className="text-lg font-bold text-foreground/80 truncate">{plan.courseTitle}</h1>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              {stats.unitCount} 个单元 · 词表 {stats.totalWords} 词 · 已学 {stats.touchedWords} ·
              已掌握 {stats.masteredWords}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              onClick={() => void onRefresh()}
              title="刷新"
              className="rounded-lg p-2 text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <RefreshCw className="h-4 w-4" />
            </button>
            <button
              onClick={() => (deleteArmed ? onDeleted() : setDeleteArmed(true))}
              onBlur={() => setDeleteArmed(false)}
              className={cn(
                "flex items-center gap-1 rounded-lg px-2.5 py-2 text-xs transition-colors",
                deleteArmed
                  ? "bg-red-500/15 text-red-400"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground"
              )}
            >
              <Trash2 className="h-4 w-4" />
              {deleteArmed ? "再点一次确认删除" : "换课程"}
            </button>
          </div>
        </div>

        {/* 三 Tab */}
        <PlanTabs value={tab} onChange={setTab} />

        {tab === "overview" && (
          <OverviewTab
            overview={overview}
            currentLessonId={smartTarget?.lessonId ?? null}
            onStartUnit={(u) => void startUnit(u)}
            onStartReview={() => void startReview()}
            onStartWrong={() => void startWrong()}
            onSmart={smartNext}
            onOpenFree={() => setFreeOpen(true)}
          />
        )}
        {tab === "vocab" && <VocabTab />}
        {tab === "record" && <RecordTab />}
      </div>

      {freeOpen && (
        <FreePracticeModal
          units={units}
          busy={freeBusy}
          onClose={() => {
            if (!freeBusy) setFreeOpen(false)
          }}
          onStart={(count, order, unitIds) => void startFree(count, order, unitIds)}
        />
      )}
    </div>
  )
}

// ─── 概览 Tab：全书复习与强化 + 单元学习 ─────────────────────────────────────

interface PracticeMode {
  key: string
  title: string
  desc: string
  icon: LucideIcon
  iconCls: string
  enabled: boolean
  emptyHint: string
  onClick: () => void
}

function OverviewTab({
  overview,
  currentLessonId,
  onStartUnit,
  onStartReview,
  onStartWrong,
  onSmart,
  onOpenFree,
}: {
  overview: UnitsResponse
  currentLessonId: string | null
  onStartUnit: (u: UnitItem) => void
  onStartReview: () => void
  onStartWrong: () => void
  onSmart: () => void
  onOpenFree: () => void
}) {
  const { stats, units } = overview
  const [unitFilter, setUnitFilter] = useState<UnitFilterKey>("all")

  // 四种主动练习入口。禁用态不隐藏、只换成绿色的「✔ 已无可练」提示——
  // 让用户知道功能存在、只是当前没东西可练（存档同款交互）。
  const modes: PracticeMode[] = [
    {
      key: "review",
      title: "全书到期复习",
      desc: "按记忆曲线安排，今天该见的面",
      icon: Repeat,
      iconCls: "border border-[#ffedd5] bg-[#fff7ed] text-[#ea580c]",
      enabled: stats.dueNow > 0,
      emptyHint: "当前暂无到期词",
      onClick: onStartReview,
    },
    {
      key: "wrong",
      title: "错词强化",
      desc: "背错过、还没记牢的词",
      icon: Eraser,
      iconCls: "border border-[#ffe4e6] bg-[#fff1f2] text-[#e11d48]",
      enabled: stats.wrongNow > 0,
      emptyHint: "错词均已纠正",
      onClick: onStartWrong,
    },
    {
      key: "free",
      title: "自由练习",
      desc: "按范围、数量和顺序练习",
      icon: Shuffle,
      iconCls: "border border-[#ede9fe] bg-[#f5f3ff] text-[#7c3aed]",
      enabled: stats.touchedWords > 0,
      emptyHint: "先学几个词再来",
      onClick: onOpenFree,
    },
    {
      key: "smart",
      title: "智能逐单元学习",
      desc: "从未完成单元开始，自动安排学习或巩固",
      icon: Sparkles,
      iconCls: "border border-[#dbeafe] bg-[#eff6ff] text-[#2563eb]",
      enabled: units.some((u) => u.total > 0),
      emptyHint: "课程暂无可学单元",
      onClick: onSmart,
    },
  ]

  const doneCount = units.filter((u) => u.status === "done").length
  const dueUnitCount = units.filter((u) => u.due > 0).length
  const visibleUnits = units.filter((u) => matchUnitFilter(u, unitFilter))

  return (
    <div className="space-y-5">
      {/* 全书复习与强化：外框/间距/按钮形态对齐存档 .vt-practice-hub */}
      <section className="rounded-[18px] border border-[#e5eaf3] bg-card p-[22px] shadow-[0_4px_20px_-4px_rgba(0,0,0,0.04)]">
        <div className="mb-4 flex items-start justify-between gap-4">
          <div>
            <h3 className="mb-1 text-lg font-semibold text-[#1e293b]">全书复习与强化</h3>
            <p className="text-[13px] text-[#64748b]">
              正式到期复习会更新记忆曲线；主动练习用于额外巩固。
            </p>
          </div>
          <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-[#a7f3d0] bg-[#ecfdf5] px-3 py-1 text-xs font-medium text-[#047857]">
            主动练习不占每日任务
          </span>
        </div>

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {modes.map((m) => (
            <button
              key={m.key}
              onClick={m.onClick}
              disabled={!m.enabled}
              className={cn(
                "relative flex items-center gap-3 rounded-[14px] border p-3.5 text-left transition-all duration-200",
                m.enabled
                  ? "border-[#e5eaf3] bg-card hover:-translate-y-0.5 hover:border-[#93c5fd] hover:shadow-[0_8px_22px_rgba(44,90,244,0.08)]"
                  : "cursor-default border-[#edf2f7] bg-[#f8fafc]"
              )}
            >
              <span
                className={cn(
                  "grid h-10 w-10 shrink-0 place-items-center rounded-xl transition-transform duration-200",
                  m.iconCls,
                  !m.enabled && "opacity-70"
                )}
              >
                <m.icon className="h-5 w-5" />
              </span>
              <span className="min-w-0">
                <strong
                  className={cn(
                    "block text-sm font-semibold",
                    m.enabled ? "text-[#1e293b]" : "text-[#475569]"
                  )}
                >
                  {m.title}
                </strong>
                <small
                  className={cn(
                    "mt-[3px] block text-xs",
                    // 禁用态用绿色小字给出「已无可练」的成就感，而不是灰掉看不清
                    m.enabled ? "text-[#64748b]" : "font-medium text-[#10b981]"
                  )}
                >
                  {m.enabled ? m.desc : `✔ ${m.emptyHint}`}
                </small>
              </span>
            </button>
          ))}
        </div>

        <ModeDifference />
      </section>

      {/* 单元学习 */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-foreground">单元学习</h3>
            <p className="mt-0.5 text-xs text-muted-foreground">
              按课本顺序学习，系统会分别记录每个单元的掌握情况
            </p>
          </div>
          <p className="text-xs text-muted-foreground">
            <span className="font-semibold text-[#2c5af4]">{units.length}</span> 个单元 ·{" "}
            <span className="font-semibold text-[#2c5af4]">{doneCount}</span> 已学完 ·{" "}
            <span className="font-semibold text-[#2c5af4]">{dueUnitCount}</span> 待复习
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {UNIT_FILTERS.map((f) => (
            <button
              key={f.key}
              onClick={() => setUnitFilter(f.key)}
              className={cn(
                "rounded-full border px-3 py-1 text-xs transition-colors",
                unitFilter === f.key
                  ? "border-[#2c5af4] bg-blue-50 font-medium text-[#2c5af4]"
                  : "border-border bg-card text-muted-foreground hover:border-sky-300"
              )}
            >
              {f.label}
            </button>
          ))}
        </div>

        {visibleUnits.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border py-12 text-center text-sm text-muted-foreground">
            {unitFilter === "all" ? "课程暂无单元" : "这个筛选下没有单元"}
          </div>
        ) : (
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {visibleUnits.map((u) => (
              <UnitCard
                key={u.lessonId}
                unit={u}
                index={units.indexOf(u) + 1}
                isCurrent={u.lessonId === currentLessonId}
                onStart={() => onStartUnit(u)}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  )
}

// ─── 单元卡 ─────────────────────────────────────────────────────────────────

const UNIT_FILTERS = [
  { key: "all", label: "全部" },
  { key: "learning", label: "学习中" },
  { key: "review", label: "待复习" },
  { key: "done", label: "已学完" },
] as const

type UnitFilterKey = (typeof UNIT_FILTERS)[number]["key"]

function matchUnitFilter(u: UnitItem, f: UnitFilterKey): boolean {
  if (f === "all") return true
  if (f === "learning") return u.status === "learning"
  // 「待复习」= 有到期词，与已学完互不排斥（学完的单元照样会再到期）。
  if (f === "review") return u.due > 0
  return u.status === "done"
}

/** 角标口径：无词表 > 已学完 > 待复习(有到期词) > 学习中 > 未开始。 */
function deriveUnitBadge(u: UnitItem): { label: string; cls: string } {
  if (u.total === 0) return { label: "无词表", cls: "bg-muted text-muted-foreground" }
  if (u.status === "done") return { label: "已学完", cls: "bg-emerald-50 text-emerald-600" }
  if (u.due > 0) return { label: "待复习", cls: "bg-orange-50 text-orange-600" }
  if (u.status === "learning") return { label: "学习中", cls: "bg-blue-50 text-blue-600" }
  return { label: "未开始", cls: "bg-muted text-muted-foreground" }
}

function UnitCard({
  unit,
  index,
  isCurrent,
  onStart,
}: {
  unit: UnitItem
  index: number
  isCurrent: boolean
  onStart: () => void
}) {
  const badge = deriveUnitBadge(unit)
  const done = unit.status === "done"
  const clickable = unit.total > 0
  const cta = !clickable
    ? { label: "无词表", cls: "bg-muted text-muted-foreground" }
    : done
      ? { label: "巩固单元", cls: "bg-blue-50 text-[#2c5af4]" }
      : unit.touched === 0
        ? { label: "开始本单元", cls: "bg-[#2c5af4] text-white" }
        : { label: "继续学习", cls: "border border-[#2c5af4]/40 bg-card text-[#2c5af4]" }

  return (
    <button
      onClick={() => clickable && onStart()}
      disabled={!clickable}
      className={cn(
        "flex flex-col rounded-xl border bg-card p-4 text-left transition-colors",
        isCurrent
          ? "border-sky-400 shadow-[inset_3px_0_0_0_#3b82f6]"
          : clickable
            ? "border-border hover:border-sky-400/50"
            : "border-border opacity-70"
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-[#2c5af4]">
          Unit {index}
        </span>
        <span className={cn("rounded-full px-2 py-0.5 text-[11px]", badge.cls)}>{badge.label}</span>
      </div>
      <h4 className="mt-2 truncate text-sm font-semibold text-foreground">{unit.title}</h4>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
        <div
          className={cn(
            "h-full rounded-full bg-gradient-to-r transition-all",
            done ? "from-emerald-400 to-emerald-500" : "from-sky-400 to-blue-500"
          )}
          style={{ width: unit.total > 0 ? `${(unit.touched / unit.total) * 100}%` : "0%" }}
        />
      </div>
      <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
        <span className="rounded-full bg-muted px-2 py-0.5">
          正确率 {unit.accuracy === null ? "--" : `${unit.accuracy}%`}
        </span>
        <span className="rounded-full bg-muted px-2 py-0.5">掌握 {unit.mastered}</span>
        {unit.due > 0 && (
          <span className="rounded-full bg-orange-50 px-2 py-0.5 text-orange-600">到期 {unit.due}</span>
        )}
      </div>
      <div className="mt-3 flex-1" />
      <span className={cn("block rounded-lg py-1.5 text-center text-xs font-medium", cta.cls)}>
        {cta.label}
      </span>
    </button>
  )
}

/** 「这几个有什么区别？」折叠说明：外观对齐存档 .vt-practice-tip（默认收起）。 */
function ModeDifference() {
  return (
    <details className="group mt-3.5 rounded-xl border border-[#e5eaf3] bg-[#fafbfc]">
      <summary className="flex cursor-pointer list-none items-center gap-1.5 px-3.5 py-2.5 text-[13px] font-semibold text-[#2c5af4]">
        这几个有什么区别？
        <span className="ml-auto font-normal transition-transform duration-200 group-open:rotate-180">
          ▾
        </span>
      </summary>
      <div className="space-y-2.5 border-t border-[#eef1f6] px-3.5 pb-3 pt-2.5 text-[12.5px] leading-relaxed text-[#64748b]">
        <p>
          <b className="text-[#1f2937]">全书到期复习</b>：系统安排的今天该复习的词。
        </p>
        <p>
          <b className="text-[#1f2937]">错词强化</b>：你背错过、还没记牢的词，随时能练。
        </p>
        <p>
          <b className="text-[#1f2937]">自由练习</b>：自己选单元和词数，想练就练。
        </p>
        <p>
          <b className="text-[#1f2937]">智能逐单元学习</b>：未完成单元会正式学习；已完成单元会练习该单元全部已学词。
        </p>
        <p className="border-t border-dashed border-[#e5eaf3] pt-2.5">
          刚背错的词两边都会出现，这是正常的。练对几次后它就不再出现在错词里。
        </p>
      </div>
    </details>
  )
}

// ─── 自由练习弹层（存档同款 520px 弹层：范围 chips / 数量 / 出词顺序）────────

type FreeOrderKind = "weak" | "textbook" | "random"

const FREE_COUNTS = [20, 50, 100] as const

const FREE_ORDERS: Array<{ key: FreeOrderKind; label: string }> = [
  { key: "weak", label: "薄弱优先" },
  { key: "textbook", label: "课本顺序" },
  { key: "random", label: "随机" },
]

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  // 对齐存档 .vt-practice-options span：padding 8/12、1px #dbe2ec、radius 10、13px；
  // 选中态换主色边框 + #eef3ff 底 + 600 字重（而非纯色填充）。
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "inline-flex rounded-[10px] border px-3 py-2 text-[13px] transition-colors",
        on
          ? "border-[#2c5af4] bg-[#eef3ff] font-semibold text-[#2c5af4]"
          : "border-[#dbe2ec] text-[#64748b] hover:border-[#93c5fd]"
      )}
    >
      {children}
    </button>
  )
}

function FreePracticeModal({
  units,
  busy,
  onClose,
  onStart,
}: {
  units: UnitItem[]
  busy: boolean
  onClose: () => void
  onStart: (count: number, order: FreeOrderKind, unitIds: string[]) => void
}) {
  const learnable = units.filter((u) => u.total > 0)
  const [range, setRange] = useState<Set<string>>(() => new Set())
  const [count, setCount] = useState<number>(20)
  const [order, setOrder] = useState<FreeOrderKind>("weak")

  function toggleUnit(id: string) {
    setRange((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[rgba(15,23,42,0.48)] p-4"
      onClick={onClose}
    >
      <div
        className="max-h-[88vh] w-[520px] max-w-full space-y-[17px] overflow-y-auto rounded-[20px] bg-card p-[22px] shadow-[0_24px_70px_rgba(15,23,42,0.25)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h3 className="text-[19px] font-semibold text-foreground">自由练习设置</h3>
          <button
            onClick={onClose}
            disabled={busy}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#f1f5f9] text-[#475569] transition-colors hover:bg-[#e2e8f0] hover:text-[#0f172a]"
            title="关闭"
            aria-label="关闭"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <section>
          <label className="mb-2 block text-[13px] font-semibold text-[#475569]">
            练习范围（不选单元即整本已学词）
          </label>
          {learnable.length === 0 ? (
            <p className="rounded-lg border border-dashed border-border px-3 py-4 text-center text-xs text-muted-foreground">
              还没有可练的词，先学一个单元吧
            </p>
          ) : (
            <div className="grid max-h-[190px] grid-cols-2 gap-2 overflow-auto">
              {learnable.map((u) => (
                <Chip key={u.lessonId} on={range.has(u.lessonId)} onClick={() => toggleUnit(u.lessonId)}>
                  <span className="flex w-full items-center justify-between gap-1.5">
                    <span className="truncate">{u.title}</span>
                    {range.has(u.lessonId) && <Check className="h-3.5 w-3.5 shrink-0" />}
                  </span>
                </Chip>
              ))}
            </div>
          )}
        </section>

        <section>
          <label className="mb-2 block text-[13px] font-semibold text-[#475569]">单词数量</label>
          <div className="flex flex-wrap gap-2">
            {FREE_COUNTS.map((n) => (
              <Chip key={n} on={count === n} onClick={() => setCount(n)}>
                {n === 100 ? "全部（最多100）" : `${n} 词`}
              </Chip>
            ))}
          </div>
        </section>

        <section>
          <label className="mb-2 block text-[13px] font-semibold text-[#475569]">出词顺序</label>
          <div className="flex flex-wrap gap-2">
            {FREE_ORDERS.map((o) => (
              <Chip key={o.key} on={order === o.key} onClick={() => setOrder(o.key)}>
                {o.label}
              </Chip>
            ))}
          </div>
        </section>

        <button
          onClick={() => onStart(count, order, [...range])}
          disabled={busy || learnable.length === 0}
          className="w-full rounded-xl bg-[#2c5af4] py-3 text-sm font-semibold text-white transition-colors hover:bg-[#2450d8] disabled:opacity-55"
        >
          {busy ? <Loader2 className="mx-auto h-4 w-4 animate-spin" /> : "开始练习"}
        </button>
      </div>
    </div>
  )
}

// ─── 生词本 Tab（/api/study-plan/words，切到本 Tab 才拉取）───────────────────

const VOCAB_FILTERS = [
  { key: "all", label: "全部" },
  { key: "learning", label: "学习中" },
  { key: "mastered", label: "已掌握" },
  { key: "wrong", label: "有错词" },
] as const

type VocabFilterKey = (typeof VOCAB_FILTERS)[number]["key"]

function VocabTab() {
  const [filter, setFilter] = useState<VocabFilterKey>("all")
  // 结果连同「属于哪个筛选」一起存：加载中 = 存的结果不是当前筛选，
  // 这样无需在 effect 里同步 setState(null) 清空（会触发级联渲染）。
  const [loaded, setLoaded] = useState<{ filter: VocabFilterKey; items: WordItem[] } | null>(null)

  useEffect(() => {
    let alive = true
    void (async () => {
      try {
        const res = await fetch(`/api/study-plan/words?filter=${filter}`)
        if (!res.ok) throw new Error()
        const data = (await res.json()) as WordsResponse
        if (alive) setLoaded({ filter, items: data.items })
      } catch {
        if (alive) {
          toast.error("生词本加载失败")
          setLoaded({ filter, items: [] })
        }
      }
    })()
    return () => {
      alive = false
    }
  }, [filter])

  const items = loaded?.filter === filter ? loaded.items : null

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-1.5">
        {VOCAB_FILTERS.map((f) => (
          <button
            key={f.key}
            onClick={() => setFilter(f.key)}
            className={cn(
              "rounded-full border px-3 py-1 text-xs transition-colors",
              filter === f.key
                ? "border-[#2c5af4] bg-blue-50 font-medium text-[#2c5af4]"
                : "border-border bg-card text-muted-foreground hover:border-sky-300"
            )}
          >
            {f.label}
          </button>
        ))}
      </div>

      {items === null ? (
        <div className="flex justify-center py-16 text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin" />
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border py-14 text-center text-sm text-muted-foreground">
          还没有生词，先去学一个单元吧
        </div>
      ) : (
        <div className="grid gap-2.5 sm:grid-cols-2">
          {items.map((w) => (
            <WordCard key={w.word} item={w} />
          ))}
        </div>
      )}
    </div>
  )
}

function WordCard({ item }: { item: WordItem }) {
  const mastered = item.status === "mastered"
  const phonetic = item.phonetic.us || item.phonetic.uk || null
  return (
    <div className="rounded-2xl border border-border bg-card p-5">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-xl font-bold text-foreground">{item.word}</p>
          {phonetic && <p className="mt-0.5 font-mono text-xs text-muted-foreground">{phonetic}</p>}
        </div>
        <span
          className={cn(
            "shrink-0 rounded-full px-2 py-0.5 text-[11px]",
            mastered ? "bg-emerald-50 text-emerald-600" : "bg-amber-50 text-amber-600"
          )}
        >
          {mastered ? "已掌握" : "学习中"}
        </span>
      </div>
      {item.translation && (
        <p className="mt-1.5 line-clamp-2 text-sm text-muted-foreground">{item.translation}</p>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-2.5 text-[11px] text-muted-foreground">
        <span className="text-emerald-600">答对 {item.correctCount}</span>
        {item.wrongCount > 0 && <span className="text-red-500">答错 {item.wrongCount}</span>}
        <span>复习 {item.reviewCount} 次</span>
        {item.nextReviewAt && <span>下次复习 {formatShortDate(item.nextReviewAt)}</span>}
      </div>
    </div>
  )
}

// ─── 学习记录 Tab（/api/study-plan/record，切到本 Tab 才拉取）────────────────

function StatCard({
  icon,
  label,
  value,
  cls,
}: {
  icon: ReactNode
  label: string
  value: string
  cls: string
}) {
  return (
    <div className="rounded-xl border border-border bg-card p-4">
      <span className={cn("flex h-9 w-9 items-center justify-center rounded-lg", cls)}>{icon}</span>
      <p className="mt-2 text-2xl font-bold leading-none text-foreground">{value}</p>
      <p className="mt-1.5 text-xs text-muted-foreground">{label}</p>
    </div>
  )
}

function formatGroupDate(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number)
  return y === new Date().getFullYear() ? `${m}月${d}日` : `${y}年${m}月${d}日`
}

/** 生词本里「下次复习」用短日期：今天/明天/月日，超远日期退回 月日。 */
function formatShortDate(iso: string): string {
  const target = new Date(iso)
  const today = new Date()
  const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const diffDays = Math.round((dayStart(target) - dayStart(today)) / 86_400_000)
  if (diffDays <= 0) return "今天"
  if (diffDays === 1) return "明天"
  return `${target.getMonth() + 1}月${target.getDate()}日`
}

function formatTime(iso: string): string {
  const t = new Date(iso)
  return `${String(t.getHours()).padStart(2, "0")}:${String(t.getMinutes()).padStart(2, "0")}`
}

function RecordTab() {
  const [data, setData] = useState<RecordResponse | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let alive = true
    void (async () => {
      try {
        const res = await fetch("/api/study-plan/record")
        if (!res.ok) throw new Error()
        const json = (await res.json()) as RecordResponse
        if (alive) setData(json)
      } catch {
        if (alive) {
          toast.error("学习记录加载失败")
          setFailed(true)
        }
      }
    })()
    return () => {
      alive = false
    }
  }, [])

  if (data === null) {
    return failed ? (
      <div className="rounded-xl border border-dashed border-border py-14 text-center text-sm text-muted-foreground">
        记录加载失败，刷新重试
      </div>
    ) : (
      <div className="flex justify-center py-16 text-muted-foreground">
        <Loader2 className="h-5 w-5 animate-spin" />
      </div>
    )
  }

  // answers 已按 createdAt DESC 排好；相邻同日并入一组。展示分组按浏览器本地日即可
  //（统计口径的上海日历日在服务端，展示层不重复处理时区）。
  const groups: Array<{ date: string; items: RecordAnswer[] }> = []
  for (const a of data.answers) {
    const date = a.createdAt.slice(0, 10)
    const last = groups[groups.length - 1]
    if (last && last.date === date) last.items.push(a)
    else groups.push({ date, items: [a] })
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-2.5">
        <StatCard
          icon={<Repeat className="h-4 w-4" />}
          label="累计作答"
          value={String(data.summary.total)}
          cls="bg-blue-50 text-blue-600"
        />
        <StatCard
          icon={<Check className="h-4 w-4" />}
          label="答对"
          value={String(data.summary.correct)}
          cls="bg-emerald-50 text-emerald-600"
        />
        <StatCard
          icon={<Target className="h-4 w-4" />}
          label="正确率"
          value={data.summary.accuracy === null ? "--" : `${Math.round(data.summary.accuracy * 100)}%`}
          cls="bg-violet-50 text-violet-600"
        />
      </div>

      {groups.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border py-14 text-center text-sm text-muted-foreground">
          今天还没有练习记录
        </div>
      ) : (
        groups.map((g) => (
          <div key={g.date} className="overflow-hidden rounded-xl border border-border bg-card">
            <div className="border-b border-border bg-muted/40 px-4 py-2.5 text-xs font-semibold text-muted-foreground">
              {formatGroupDate(g.date)} · {g.items.length} 次作答
            </div>
            <ul className="divide-y divide-border">
              {g.items.map((a, i) => (
                <li key={i} className="flex items-center justify-between gap-3 px-4 py-2.5">
                  <span className="flex min-w-0 items-center gap-2.5">
                    <span
                      className={cn(
                        "h-1.5 w-1.5 shrink-0 rounded-full",
                        a.isCorrect ? "bg-emerald-500" : "bg-red-400"
                      )}
                    />
                    <span className="truncate text-sm font-medium text-foreground">{a.word}</span>
                    <span className="shrink-0 text-[11px] text-muted-foreground">
                      {MODE_LABEL[a.mode] ?? a.mode}
                    </span>
                  </span>
                  <span
                    className={cn(
                      "shrink-0 text-xs",
                      a.isCorrect ? "text-emerald-600" : "text-red-500"
                    )}
                  >
                    {a.isCorrect ? "答对" : "答错"} · {formatTime(a.createdAt)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ))
      )}
    </div>
  )
}

// ─── 听写会话 ───────────────────────────────────────────────────────────────

interface SessionState {
  data: SessionResponse
  /** 离开会话前先重取概览，避免回到页面仍显示进入前的快照。 */
  refresh: () => Promise<void>
}

interface QueueEntry {
  word: SessionWord
  isRetry: boolean
}

function DictationSession({ state, onExit }: { state: SessionState; onExit: () => void | Promise<void> }) {
  const { data } = state
  const [queue, setQueue] = useState<QueueEntry[]>(() => data.items.map((w) => ({ word: w, isRetry: false })))
  const [idx, setIdx] = useState(0)
  const [stage, setStage] = useState<"typing" | "revealed">("typing")
  const [input, setInput] = useState("")
  const [wasCorrect, setWasCorrect] = useState(false)
  const [busy, setBusy] = useState(false)
  const [ended, setEnded] = useState(false)

  // 首次正确率：答错的词重排后再对不算（用 state，结束屏要在渲染期读它）
  const [firstTry, setFirstTry] = useState({ correct: 0, total: 0 })
  const requeued = useRef(new Set<string>())
  const [retryCount, setRetryCount] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const ttsHintShown = useRef(false)

  const current = queue[idx]

  const speak = useCallback(async (text: string) => {
    const ok = await globalSpeak(text, { count: 1 })
    // false = 浏览器自动播放策略拦截 —— 每轮只如实提示一次，别刷屏
    if (!ok && !ttsHintShown.current) {
      ttsHintShown.current = true
      toast("浏览器未允许自动播放，点击页面后重试")
    }
  }, [])

  // 换词即播 + 聚焦输入框
  useEffect(() => {
    if (ended || !current) return
    void speak(current.word.word)
    inputRef.current?.focus()
  }, [idx, ended, current, speak])

  const advance = useCallback(() => {
    setInput("")
    setStage("typing")
    setIdx((i) => {
      const next = i + 1
      if (next >= queue.length) {
        setEnded(true)
        return i
      }
      return next
    })
  }, [queue.length])

  async function submit() {
    if (!current || busy || stage !== "typing") return
    const answer = input.trim().toLowerCase()
    if (!answer) return
    const correct = answer === current.word.word.toLowerCase()
    setBusy(true)
    setWasCorrect(correct)

    // 进度入库；失败不拦流程——词下轮还会以新词身份出现，最多重学一次
    try {
      const res = await fetch("/api/study-plan/answer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          word: current.word.word,
          correct,
          lessonId: current.word.lessonId ?? data.unit?.lessonId ?? "",
          // 流水按会话模式记账（错词强化/自由练习的作答要能在学习记录里区分出来）
          mode: data.mode,
        }),
      })
      if (!res.ok) toast.error("进度保存失败")
    } catch {
      toast.error("进度保存失败")
    }

    if (!current.isRetry) {
      setFirstTry((s) => ({ total: s.total + 1, correct: s.correct + (correct ? 1 : 0) }))
    }
    // 答错：亮答案 + 本轮末重排一次
    if (!correct && !requeued.current.has(current.word.word)) {
      requeued.current.add(current.word.word)
      setRetryCount((n) => n + 1)
      setQueue((q) => [...q, { word: current.word, isRetry: true }])
    }
    setStage("revealed")
    setBusy(false)
  }

  // ── 结束屏 ──────────────────────────────────────────────────────────────
  if (ended) {
    const accuracy =
      firstTry.total > 0 ? Math.round((firstTry.correct / firstTry.total) * 100) : null
    return (
      <div className="h-full overflow-y-auto scrollbar-none">
        <div className="w-full max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-16 space-y-5 text-center">
          <div className="mx-auto mt-10 flex h-16 w-16 items-center justify-center rounded-full bg-emerald-500/15">
            <Check className="h-8 w-8 text-emerald-400" />
          </div>
          <h2 className="text-lg font-bold text-foreground">本轮完成</h2>
          <p className="text-sm text-muted-foreground">
            {MODE_LABEL[data.mode]} · 共 {queue.length} 次作答
            {retryCount > 0 && ` · ${retryCount} 个词重排过`}
          </p>
          <div className="mx-auto max-w-xs rounded-xl border border-border bg-card p-5">
            <p className="text-3xl font-bold text-foreground">{accuracy === null ? "—" : `${accuracy}%`}</p>
            <p className="mt-1 text-xs text-muted-foreground">
              首次正确率（{firstTry.correct}/{firstTry.total}）
            </p>
          </div>
          <div className="flex justify-center gap-2.5 pt-2">
            <button
              onClick={onExit}
              disabled={busy}
              className="rounded-lg bg-sky-500 px-5 py-2.5 text-sm font-medium text-white hover:bg-sky-400"
            >
              返回概览
            </button>
          </div>
        </div>
      </div>
    )
  }

  if (!current) return null

  const pair = current.word.phonetic
  const phonetic = pair.us || pair.uk ? (pair.us || pair.uk) : null

  // 会话头图标/标题随模式走：unit 显示单元名，其余显示模式名
  const ModeIcon =
    data.mode === "unit" ? BookOpen : data.mode === "review" ? Repeat : data.mode === "wrong" ? Eraser : Shuffle
  const modeIconCls =
    data.mode === "unit"
      ? "text-sky-400"
      : data.mode === "review"
        ? "text-amber-400"
        : data.mode === "wrong"
          ? "text-rose-400"
          : "text-violet-400"

  return (
    <div className="h-full overflow-y-auto scrollbar-none">
      <div className="w-full max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-16 space-y-5">
        {/* 会话头 */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <ModeIcon className={cn("h-5 w-5 shrink-0", modeIconCls)} />
            <h1 className="truncate text-sm font-medium text-foreground/80">
              {data.mode === "unit" ? data.unit?.title : MODE_LABEL[data.mode]}
            </h1>
          </div>
          <button
            onClick={onExit}
            disabled={busy}
            className="shrink-0 rounded-lg p-2 text-muted-foreground hover:bg-muted hover:text-foreground"
            title="结束本轮"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* 进度条 */}
        <div className="flex items-center gap-3">
          <div className="h-1 flex-1 overflow-hidden rounded-full bg-muted">
            <div
              className="h-full rounded-full bg-sky-400 transition-all"
              style={{ width: `${(idx / queue.length) * 100}%` }}
            />
          </div>
          <span className="shrink-0 text-xs text-muted-foreground">
            {idx + 1} / {queue.length}
          </span>
        </div>

        {/* 听写卡 */}
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (stage === "typing") void submit()
            else advance()
          }}
          className="rounded-xl border border-border bg-card p-6 space-y-4"
        >
          <div className="flex flex-col items-center gap-2 py-4">
            <button
              type="button"
              onClick={() => void speak(current.word.word)}
              className="flex h-14 w-14 items-center justify-center rounded-full bg-sky-500/15 text-sky-400 transition-colors hover:bg-sky-500/25"
              title="再听一遍"
            >
              <Volume2 className="h-7 w-7" />
            </button>
            {phonetic && <p className="text-sm text-muted-foreground">{phonetic}</p>}
          </div>

          <input
            ref={inputRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            disabled={stage === "revealed"}
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            placeholder="听音拼词，回车提交"
            className="w-full rounded-lg border border-border bg-muted/40 px-4 py-3 text-center text-lg text-foreground placeholder:text-muted-foreground/60 focus:outline-none focus:ring-1 focus:ring-sky-400/60 disabled:opacity-70"
          />

          {stage === "revealed" && (
            <div
              className={cn(
                "rounded-lg px-4 py-3 text-center",
                wasCorrect ? "bg-emerald-500/10" : "bg-red-500/10"
              )}
            >
              {wasCorrect ? (
                <p className="flex items-center justify-center gap-1.5 text-sm font-medium text-emerald-400">
                  <Check className="h-4 w-4" /> 正确
                </p>
              ) : (
                <>
                  <p className="flex items-center justify-center gap-1.5 text-sm font-medium text-red-400">
                    <X className="h-4 w-4" /> 正确拼写
                  </p>
                  <p className="mt-1 text-lg font-bold tracking-wide text-foreground">{current.word.word}</p>
                  {current.word.translation && (
                    <p className="mt-0.5 text-xs text-muted-foreground">{current.word.translation}</p>
                  )}
                  <p className="mt-1.5 text-[11px] text-muted-foreground">本轮结束时再出现一次</p>
                </>
              )}
            </div>
          )}

          <button
            type="submit"
            disabled={busy || (stage === "typing" && !input.trim())}
            className={cn(
              "w-full rounded-lg py-2.5 text-sm font-medium transition-colors",
              stage === "typing"
                ? "bg-sky-500 text-white hover:bg-sky-400 disabled:opacity-50"
                : "border border-border bg-muted text-foreground hover:bg-accent"
            )}
          >
            {busy ? (
              <Loader2 className="mx-auto h-4 w-4 animate-spin" />
            ) : stage === "typing" ? (
              "提交"
            ) : (
              "下一个"
            )}
          </button>
        </form>

        <p className="text-center text-xs text-muted-foreground">
          <Link href="/home/dictionary" className="hover:text-foreground">
            查这个词的完整释义
          </Link>
        </p>
      </div>
    </div>
  )
}
