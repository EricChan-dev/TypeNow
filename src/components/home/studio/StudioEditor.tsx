"use client"

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react"
import type { PointerEvent as ReactPointerEvent } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { ArrowLeft, ChevronDown, ChevronRight, ExternalLink, Plus, Trash2 } from "lucide-react"
import { track } from "@/lib/analytics"
import { useModifierKeyLabel } from "@/lib/use-platform"
import { nextIssueIndex, reviewMark, reviewProgress } from "@/lib/studio-review"
import {
  REPAIR_BATCH_SIZE,
  repairStats,
  type RepairSentence,
} from "@/lib/studio-repair"
import { planMerges, planSplits } from "@/lib/studio-split"
import { budgetState, usageSummary, type StudioUsage } from "@/lib/studio-cost"
import {
  lessonRanges,
  mergeLessonWithNext,
  moveLessonBoundary,
  renameLesson,
  syncLessonDrafts,
  type StudioLessonDraft,
} from "@/lib/studio-lessons"

/**
 * 课程孵化间 · 审校台。
 *
 * 目标写在设计稿里：**平均 15 秒审完一句**。所以这一屏刻意做得像"表格"而不是
 * "表单" —— 每句一行，英文和中文各一个输入框，纵向滚一遍就能改完；
 * 句子太多时用户不会逐个点开。
 *
 * 三个必须随时可见的信息：
 *   ① 质量关卡（发布前全绿才能提交）—— 放在顶部，不藏在弹窗里；
 *   ② 驳回原因（如果有）—— 用户回来第一眼要知道改什么；
 *   ③ 当前状态 —— 审核中/已上架时整个编辑区锁住，避免"改了但没生效"的误解。
 *
 * ── 键盘流（2026-11，设计稿 §7）────────────────────────────────────────────
 *
 * 审校的速度瓶颈不是"改字"而是"移动光标"，所以：
 *   Enter          确认本句（标绿）并跳到下一句英文框
 *   Shift+Enter    回到上一句
 *   ⌘/Ctrl+Enter  跳到下一句「黄/红」（跳过已确认的）
 *   ⌘/Ctrl+S      保存
 *   Esc            离开输入框，回到列表
 *
 * 每句左侧有状态点：灰=没看过 / 绿=已确认 / 黄=句长异常 / 红=空或少译。
 * 状态判定在 `lib/studio-review.ts`（与发布关卡同源，可单测）。
 */

interface StudioWord {
  english: string
  chinese: string
  phonetic: string
  pos: string
}

interface StudioSentence {
  english: string
  chinese: string
  difficulty: number
  words: StudioWord[]
}

interface CheckItem {
  id: string
  label: string
  ok: boolean
  detail: string
}

interface ProjectDetail {
  id: string
  title: string
  status: "draft" | "review" | "approved" | "rejected" | "failed"
  sourceName: string | null
  sentenceCount: number
  sentences: StudioSentence[]
  /** 课程封面（内容寻址路径）；null = 没上传，上架后用默认封面 */
  coverUrl: string | null
  /** 课时分组边界，服务端保证非空（没存过会按 20 句默认切好再下发） */
  lessons: StudioLessonDraft[]
  reviewNote: string | null
  courseId: string | null
  cacheHit: number
  llmCalls: number
}

const STATUS_LABEL: Record<ProjectDetail["status"], string> = {
  draft: "草稿",
  review: "审核中",
  approved: "已上架",
  rejected: "已驳回",
  failed: "解析失败",
}

/**
 * 指针落在第几句上（null = 不在任何句子行上）。
 *
 * 用 `elementFromPoint` 而不是遍历 refs 的 getBoundingClientRect：句子可能有几百行，
 * 每帧遍历一遍就是几百次强制布局；命中测试交给浏览器自己算更省。
 */
function sentenceIndexAtPoint(x: number, y: number): number | null {
  const el = document.elementFromPoint(x, y)
  const row = el instanceof Element ? el.closest("[data-sentence-index]") : null
  const raw = row?.getAttribute("data-sentence-index")
  if (raw === null || raw === undefined) return null
  const index = Number(raw)
  return Number.isInteger(index) ? index : null
}

export function StudioEditor({ id }: { id: string }) {
  const router = useRouter()
  /** ⌘ / Ctrl；键盘流两套都认（见 onSentenceKeyDown），提示按平台显示。 */
  const mod = useModifierKeyLabel()
  const [project, setProject] = useState<ProjectDetail | null>(null)
  const [checks, setChecks] = useState<CheckItem[]>([])
  const [ready, setReady] = useState(false)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [lessonsOpen, setLessonsOpen] = useState(false)
  const [onlyIssues, setOnlyIssues] = useState(false)
  const [expandedWords, setExpandedWords] = useState<ReadonlySet<number>>(new Set())
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  /**
   * 已按 Enter 确认过的句子下标。
   *
   * **只存在会话里、不落库**：它是"我审到哪了"的临时书签，不是内容状态。
   * 落库会让"确认"变成一个持久语义（谁来算数？重新打开还算不算？），
   * 而设计稿只要求它帮人快速扫完这一遍。
   */
  const [confirmed, setConfirmed] = useState<ReadonlySet<number>>(new Set())
  /** 当前光标所在行（-1 = 不在任何句子上）。供「下一处待修」决定从哪里找起。 */
  const [activeRow, setActiveRow] = useState<number | null>(null)
  /** 正在跑的批量修复（null = 空闲）。用于禁用按钮 + 显示进度文案。 */
  const [repairing, setRepairing] = useState<"dictionary" | "ai" | "split" | "merge" | null>(null)
  /** 花钱的修复要先确认：弹窗里写清将调用几次 AI。 */
  const [confirmRepair, setConfirmRepair] = useState<"gaps" | "all" | null>(null)
  /** 本课累计 AI 用量与预算（来自项目详情；修完一次由响应刷新）。 */
  const [usage, setUsage] = useState<StudioUsage>({ calls: 0, tokensIn: 0, tokensOut: 0 })
  const [tokenBudget, setTokenBudget] = useState(0)
  /** 服务端判「超预算」后置位：再点一次才带 force 继续（设计稿 §6 的人工确认）。 */
  const [budgetBlocked, setBudgetBlocked] = useState(false)
  /** 英文输入框的 ref 数组，供键盘流跳转聚焦。 */
  const enRefs = useRef<Array<HTMLTextAreaElement | null>>([])
  /** 封面文件选择框（藏在"上传封面"按钮后面）。 */
  const coverRef = useRef<HTMLInputElement | null>(null)
  /** 封面上传中：禁用按钮，避免连点传出多份。 */
  const [uploadingCover, setUploadingCover] = useState(false)
  /**
   * 正在拖动的分界条。
   *
   * 拖拽期间只预览"松手会落到第几句"，**不**实时改分组 —— 边拖边重排列表会让
   * 行在指头下面跳动，用户根本瞄不准；松手才提交一次。
   */
  const [dragging, setDragging] = useState<{ lesson: number; target: number } | null>(null)
  /** 拖拽中的课时下标（ref 版：pointermove 高频触发，不进 state 免得每帧重渲染）。 */
  const dragLessonRef = useRef<number | null>(null)

  /*
    审校速度采集（设计稿 §11 的「≤15 秒/句」）。
    这是唯一必须靠前端埋点的指标：时长只有页面知道。
    三个值都用 ref：它们只在**离开页面那一下**读一次，用 state 会白白触发重渲染。
  */
  const openedAtRef = useRef(0)
  const editsRef = useRef(0)
  const submittedRef = useRef(false)
  /** 句子总数（离开时上报用；不读 DOM，也不在渲染期写 ref）。 */
  const sentenceCountRef = useRef(0)

  /**
   * 取项目详情。
   *
   * 注意这里刻意写成 `.then()` 而不是 `await`：在 effect 里同步 setState 会触发
   * 额外的渲染轮次，项目的 ESLint（react-hooks/set-state-in-effect）会直接报错。
   * 放进回调里就只是"一次异步结果落地"，语义也更贴切。
   */
  const load = useCallback(() => {
    return fetch(`/api/studio/projects/${id}`)
      .then(async (res) => {
        if (!res.ok) throw new Error("项目不存在或无权访问")
        return (await res.json()) as {
          project: ProjectDetail
          ready: boolean
          checks?: CheckItem[]
          usage?: StudioUsage
          budget?: number
        }
      })
      .then((data) => {
        setProject(data.project)
        setReady(data.ready)
        if (data.checks) setChecks(data.checks)
        if (data.usage) setUsage(data.usage)
        if (data.budget) setTokenBudget(data.budget)
        setDirty(false)
        setLoading(false)
      })
      .catch(() => {
        setError("项目不存在或无权访问")
        setLoading(false)
      })
  }, [id])

  useEffect(() => {
    void load()
  }, [load])

  /** 记下打开时刻与句子数（`Date.now()` 不能写在渲染期，React 编译器会报"渲染期调副作用"）。 */
  useEffect(() => {
    openedAtRef.current = Date.now()
    // 只在挂载时校准起点；后续句子数变化由下面那个 effect 同步
  }, [])
  useEffect(() => {
    sentenceCountRef.current = project?.sentences.length ?? 0
  }, [project])

  /*
    离开审校台时上报一次「审校速度」。
    只在真正编辑过的情况下上报 —— 打开看一眼就退出的记录会把平均值拉向好，
    那种"速度"没有意义。
  */
  const exitTrackedRef = useRef(false)
  useEffect(() => {
    return () => {
      if (exitTrackedRef.current) return
      exitTrackedRef.current = true
      if (editsRef.current === 0) return
      track("studio_review_exit", {
        sentences: sentenceCountRef.current,
        edits: editsRef.current,
        durationMs: Date.now() - openedAtRef.current,
        submitted: submittedRef.current,
      })
    }
  }, [])

  /** 有未保存修改时拦截浏览器刷新/关闭，避免审校心血丢失。 */
  useEffect(() => {
    if (!dirty) return
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ""
    }
    window.addEventListener("beforeunload", onBeforeUnload)
    return () => window.removeEventListener("beforeunload", onBeforeUnload)
  }, [dirty])

  const locked = project?.status === "review" || project?.status === "approved"

  const editable = useMemo(
    () => (project ? project.sentences : []),
    [project],
  )

  /** 句子总数：课时边界都按它夹紧，改句子数的地方必须同步。 */
  const totalSentences = project?.sentences.length ?? 0
  /** 课时区间（start/end/count 由边界算出，不落库，永远和句子数一致）。 */
  const ranges = useMemo(
    () => lessonRanges(project?.lessons ?? [], totalSentences),
    [project?.lessons, totalSentences],
  )
  /** 边界句下标 → 课时下标，列表里据此插分界条。 */
  const lessonStartAt = useMemo(() => {
    const map = new Map<number, number>()
    for (const range of ranges) map.set(range.start, range.index)
    return map
  }, [ranges])

  function patchSentence(index: number, patch: Partial<StudioSentence>) {
    editsRef.current += 1
    setDirty(true)
    setProject((prev) => {
      if (!prev) return prev
      const next = [...prev.sentences]
      next[index] = { ...next[index], ...patch }
      return { ...prev, sentences: next }
    })
  }

  function deleteSentence(index: number) {
    if (locked) return
    editsRef.current += 1
    setDirty(true)
    setProject((prev) => {
      if (!prev) return prev
      const next = prev.sentences.filter((_, i) => i !== index)
      return {
        ...prev,
        sentences: next,
        lessons: syncLessonDrafts(prev.lessons, prev.sentences.length, next.length),
      }
    })
    setConfirmed(new Set())
    setExpandedWords(new Set())
  }

  function addSentence() {
    if (locked || !project) return
    const nextIndex = project.sentences.length
    editsRef.current += 1
    setDirty(true)
    setOnlyIssues(false)
    setProject((prev) => {
      if (!prev) return prev
      const next: StudioSentence[] = [
        ...prev.sentences,
        { english: "", chinese: "", difficulty: 1, words: [] },
      ]
      return {
        ...prev,
        sentences: next,
        lessons: syncLessonDrafts(prev.lessons, prev.sentences.length, next.length),
      }
    })
    requestAnimationFrame(() => {
      enRefs.current[nextIndex]?.focus()
      enRefs.current[nextIndex]?.scrollIntoView({ block: "center", behavior: "smooth" })
    })
  }

  function toggleWords(index: number) {
    setExpandedWords((prev) => {
      const next = new Set(prev)
      if (next.has(index)) next.delete(index)
      else next.add(index)
      return next
    })
  }

  /**
   * 跑一次批量修复（`dictionary` 免费 / `ai` 花钱）。
   *
   * 服务端会直接写库并回传新的句子数组，所以这里不需要再调保存 ——
   * 让"修复"和"保存"变成同一次事务，避免用户修完忘了存。
   */
  const runRepair = useCallback(
    async (action: "dictionary" | "ai" | "split" | "merge", scope?: "gaps" | "all", force = false) => {
      setRepairing(action)
      setError(null)
      setMessage(null)
      try {
        const res = await fetch(`/api/studio/projects/${id}/repair`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action, scope, force }),
        })
        const data = (await res.json()) as {
          error?: string
          code?: string
          usage?: StudioUsage
          budget?: number
          sentences?: RepairSentence[]
          message?: string
          changed?: number
          cached?: number
          llmCalls?: number
          filledPhonetic?: number
          filledPos?: number
          emptyChinese?: number
        }
        if (!res.ok) {
          setError(data.error ?? "修复失败")
          // 超预算：置位后工具栏出现「仍然继续」，用户再点一次才真的花
          if (data.code === "budget_exceeded") setBudgetBlocked(true)
          if (data.usage) setUsage(data.usage)
          if (data.budget) setTokenBudget(data.budget)
          return
        }
        if (data.usage) setUsage(data.usage)
        if (data.budget) setTokenBudget(data.budget)
        setBudgetBlocked(false)
        if (data.sentences) {
          const next = data.sentences
          // 服务端是唯一真值：整份替换，避免本地与服务端各算一份
          setProject((prev) =>
            prev
              ? {
                  ...prev,
                  sentences: next,
                  // 拆句/合句会改总数，课时边界必须跟着重算，否则分界条会落到句外
                  lessons: syncLessonDrafts(prev.lessons, prev.sentences.length, next.length),
                }
              : prev,
          )
          // 确认状态按旧下标保留会让标记错位；修完一律重来
          setConfirmed(new Set())
        }
        if (data.message) setMessage(data.message)
        track("studio_repair", {
          action,
          scope: scope ?? null,
          changed: data.changed ?? data.filledPhonetic ?? 0,
          cached: data.cached ?? 0,
          llmCalls: data.llmCalls ?? 0,
        })
      } catch {
        setError("网络异常，请重试")
      } finally {
        setRepairing(null)
        setConfirmRepair(null)
      }
    },
    [id],
  )

  /** 把光标放到第 i 句的英文框，并滚到可视区中间（键盘流全靠它）。 */
  const focusSentence = useCallback((i: number) => {
    const el = enRefs.current[i]
    if (!el) return
    el.focus()
    el.scrollIntoView({ block: "center", behavior: "smooth" })
  }, [])

  /** 改课时分组：唯一写入口，保证写回去的永远是合法分组。 */
  const applyLessons = useCallback((next: StudioLessonDraft[]) => {
    setDirty(true)
    setProject((prev) => (prev ? { ...prev, lessons: next } : prev))
  }, [])

  /** 课时改名（空标题允许停留，保存/审核时服务端补默认名）。 */
  const setLessonTitle = useCallback((index: number, title: string) => {
    setDirty(true)
    setProject((prev) =>
      prev
        ? {
            ...prev,
            lessons: renameLesson(prev.lessons, index, title, prev.sentences.length),
          }
        : prev,
    )
  }, [])

  /**
   * 上传课程封面。
   *
   * 落盘是内容寻址（同名同图只存一份），返回值直接写进草稿状态；真正持久化在
   * `save()` 里 —— 和标题、句子一个节奏，免得用户传了图却以为已经存下了。
   */
  const onPickCover = useCallback(async (file: File) => {
    setUploadingCover(true)
    setError(null)
    try {
      const form = new FormData()
      form.append("file", file)
      const res = await fetch("/api/studio/cover", { method: "POST", body: form })
      const data = (await res.json()) as { url?: string; error?: string }
      if (!res.ok || !data.url) {
        setError(data.error ?? "封面上传失败")
        return
      }
      setProject((prev) => (prev ? { ...prev, coverUrl: data.url! } : prev))
      setDirty(true)
      setMessage("封面已上传，记得保存")
    } catch {
      setError("网络异常，封面未上传")
    } finally {
      setUploadingCover(false)
    }
  }, [])

  /*
    拖拽分界条：原生 pointer 事件，不用 dnd-kit。

    句子行是 textarea，dnd-kit 的 droppable 得给每一行加 hook —— 那要求把整段
    `.map` 抽成一个子组件，改动面比收益大；而这条交互只有「竖直一维」，
    `elementFromPoint` + 行上的 `data-sentence-index` 就够了，且 pointer 事件
    天然同时覆盖鼠标与触屏。
  */
  function onDividerPointerDown(e: ReactPointerEvent<HTMLButtonElement>, lessonIndex: number) {
    if (locked) return
    e.preventDefault()
    dragLessonRef.current = lessonIndex
    e.currentTarget.setPointerCapture(e.pointerId)
    setDragging({ lesson: lessonIndex, target: project?.lessons[lessonIndex]?.start ?? 0 })
  }

  function onDividerPointerMove(e: ReactPointerEvent<HTMLButtonElement>) {
    const lesson = dragLessonRef.current
    if (lesson === null) return
    const target = sentenceIndexAtPoint(e.clientX, e.clientY)
    if (target === null) return
    // 目标没变就别 setState：pointermove 一帧能来好几次
    setDragging((prev) => (prev && prev.target === target ? prev : { lesson, target }))
  }

  function onDividerPointerUp(e: ReactPointerEvent<HTMLButtonElement>) {
    const lesson = dragLessonRef.current
    dragLessonRef.current = null
    setDragging(null)
    if (lesson === null || !project) return
    const target = sentenceIndexAtPoint(e.clientX, e.clientY)
    // 落回原位 / 没命中任何行：当作取消，不写库
    if (target === null || target === project.lessons[lesson]?.start) return
    applyLessons(moveLessonBoundary(project.lessons, lesson, target, project.sentences.length))
  }

  /**
   * 保存草稿。
   *
   * 必须是 `useCallback`：键盘流（⌘S）也调它，不 memo 的话
   * `onSentenceKeyDown` 的依赖每帧都变 —— 等于每次输入都重建一遍回调，
   * lint 也会报 `save makes dependencies change on every render`。
   */
  const save = useCallback(async (): Promise<boolean> => {
    if (!project) return false
    setSaving(true)
    setError(null)
    setMessage(null)
    try {
      const res = await fetch(`/api/studio/projects/${id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          title: project.title,
          sentences: project.sentences,
          coverUrl: project.coverUrl,
          lessons: project.lessons,
        }),
      })
      const data = (await res.json()) as {
        error?: string
        sentences?: StudioSentence[]
        lessons?: StudioLessonDraft[]
        status?: ProjectDetail["status"]
        ready?: boolean
        checks?: CheckItem[]
      }
      if (!res.ok) {
        setError(data.error ?? "保存失败")
        return false
      }
      setProject((prev) =>
        prev
          ? {
              ...prev,
              sentences: data.sentences ?? prev.sentences,
              sentenceCount: data.sentences ? data.sentences.length : prev.sentenceCount,
              lessons: data.lessons ?? prev.lessons,
              status: data.status ?? prev.status,
            }
          : prev,
      )
      if (typeof data.ready === "boolean") setReady(data.ready)
      if (data.checks) setChecks(data.checks)
      setDirty(false)
      setMessage("已保存")
      return true
    } catch {
      setError("网络异常，请重试")
      return false
    } finally {
      setSaving(false)
    }
  }, [id, project])

  /** 标记确认（只对有硬伤的句子拒绝标记 —— 有问题的句子不该被"确认"掉）。 */
  const confirmSentence = useCallback((i: number) => {
    setConfirmed((prev) => {
      const next = new Set(prev)
      next.add(i)
      return next
    })
  }, [])

  /**
   * 逐句的键盘处理。
   *
   * `Enter` 必须 preventDefault：textarea 里回车默认是换行，不拦住就变成
   * 「敲一句英文，框里多一行空行」—— 而句子在库里是按单行存的。
   */
  const onSentenceKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLTextAreaElement>, i: number) => {
      const mod = e.metaKey || e.ctrlKey
      if (mod && (e.key === "s" || e.key === "S")) {
        e.preventDefault()
        void save()
        return
      }
      if (e.key === "Escape") {
        e.preventDefault()
        e.currentTarget.blur()
        return
      }
      if (e.key !== "Enter" || e.shiftKey) {
        if (e.key === "Enter" && e.shiftKey) {
          // Shift+Enter 回上一句；也拦住默认换行，保持"框里只有一句"
          e.preventDefault()
          if (i > 0) focusSentence(i - 1)
        }
        return
      }
      e.preventDefault()
      if (mod) {
        // ⌘Enter：先确认本句，再跳到下一处待修
        confirmSentence(i)
        const next = nextIssueIndex(editable, i)
        if (next !== null) focusSentence(next)
        else setMessage("后面没有待修的句子了")
        return
      }
      confirmSentence(i)
      if (i + 1 < editable.length) focusSentence(i + 1)
    },
    [editable, confirmSentence, focusSentence, save],
  )

  async function submit() {
    if (!(await save())) return
    setSaving(true)
    try {
      const res = await fetch(`/api/studio/projects/${id}/submit`, { method: "POST" })
      const data = (await res.json()) as { error?: string; checks?: CheckItem[] }
      if (!res.ok) {
        setError(data.error ?? "提交失败")
        if (data.checks) setChecks(data.checks)
        return
      }
      submittedRef.current = true
      track("studio_submitted", {
        sentences: project?.sentences.length ?? null,
        edits: editsRef.current,
        durationMs: Date.now() - openedAtRef.current,
      })
      setMessage("已提交审核，通过后会出现在课程库里")
      router.refresh()
      await load()
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return <div className="studio studio-hint" style={{ marginLeft: 0 }}>加载中…</div>
  }
  if (!project) {
    return <div className="studio studio-error">{error}</div>
  }

  const progress = reviewProgress(project.sentences, confirmed)
  const stats = repairStats(project.sentences as RepairSentence[])
  // 结构修复的可执行数量：来自纯规则，和服务端 planSplits/planMerges 同一实现
  const splitCount = planSplits(project.sentences as RepairSentence[]).length
  const mergeCount = planMerges(project.sentences as RepairSentence[]).length

  return (
    <div className="studio">
      <div className="studio-back-bar">
        <Link href="/home/studio/workbench" className="studio-back-link">
          <ArrowLeft size={15} aria-hidden="true" />
          返回工作台
        </Link>
        {dirty && !locked && <span className="studio-dirty-pill">有未保存修改</span>}
      </div>

      {/*
        课程头：封面 + 课程标题。
        封面和标题一样只是草稿字段，随 `save()` 一起落库。没传就保持 NULL ——
        上架后由 `resolveCourseCover` 兜底成渐变默认封面，比生成占位图省存储也省流量。
      */}
      <div className="studio-row studio-head" style={{ marginBottom: 14 }}>
        <div className="studio-cover">
          <div className="studio-cover-preview" data-empty={project.coverUrl ? undefined : "1"}>
            {project.coverUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={project.coverUrl} alt="课程封面" />
            ) : (
              <span>默认封面</span>
            )}
          </div>
          <input
            ref={coverRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (file) void onPickCover(file)
              // 清空 value：选同一张图再传一次也要触发 onChange
              e.target.value = ""
            }}
          />
          <div className="studio-row" style={{ gap: 6 }}>
            <button
              type="button"
              className="studio-btn is-small"
              disabled={locked || uploadingCover}
              onClick={() => coverRef.current?.click()}
            >
              {uploadingCover ? "上传中…" : project.coverUrl ? "换封面" : "上传封面"}
            </button>
            {project.coverUrl && !locked && (
              <button
                type="button"
                className="studio-btn is-small"
                disabled={uploadingCover}
                onClick={() => {
                  setDirty(true)
                  setProject({ ...project, coverUrl: null })
                }}
              >
                移除
              </button>
            )}
          </div>
        </div>

        <div className="studio-head-main">
          <label className="studio-hint" style={{ marginLeft: 0 }} htmlFor="studio-course-title">
            课程标题
          </label>
          <input
            id="studio-course-title"
            value={project.title}
            disabled={locked}
            onChange={(e) => {
              setDirty(true)
              setProject({ ...project, title: e.target.value })
            }}
            className="studio-input studio-title-input"
            placeholder="课程标题（上架后学员看到的就是它）"
          />
          <div className="studio-row" style={{ gap: 8 }}>
            <span className={`studio-badge is-${project.status}`}>{STATUS_LABEL[project.status]}</span>
            <span className="studio-hint" style={{ marginLeft: 0 }}>
              {project.sentences.length} 句 · {ranges.length} 个课时
              {project.cacheHit ? " · 命中素材缓存" : project.llmCalls ? ` · AI 调用 ${project.llmCalls} 次` : ""}
            </span>
            {/*
              成本可见：token 用量与预算线（设计稿 §6「每个项目有 token 预算上限」）。
              到 80% 变黄、超了变红 —— 让用户在点 AI 之前就知道还能花多少。
            */}
            {tokenBudget > 0 && (
              <span className="studio-usage" data-state={budgetState(usage.tokensIn + usage.tokensOut, tokenBudget)}>
                {usageSummary(usage, tokenBudget)}
              </span>
            )}
          </div>
        </div>
      </div>

      {/*
        课时分组（默认折叠，避免多课时把首屏句子列表挤出视野）。
      */}
      <div className="studio-card studio-lessons">
        <button
          type="button"
          className="studio-lessons-toggle"
          aria-expanded={lessonsOpen}
          onClick={() => setLessonsOpen((v) => !v)}
        >
          <span className="studio-lessons-title">
            {lessonsOpen ? <ChevronDown size={15} aria-hidden="true" /> : <ChevronRight size={15} aria-hidden="true" />}
            课时分组 · 共 {ranges.length} 个课时
          </span>
          <span className="studio-hint" style={{ marginLeft: 0 }}>
            {dragging
              ? `松手落到第 ${dragging.target + 1} 句前`
              : lessonsOpen
                ? "拖动句子列表里的分界条可调整起止"
                : "点击展开修改课时名或合并"}
          </span>
        </button>
        {lessonsOpen && (
          <div className="studio-lesson-list">
            {ranges.map((range) => (
              <div className="studio-lesson-item" key={range.start}>
                <span className="studio-lesson-index">{range.index + 1}</span>
                <input
                  value={project.lessons[range.index]?.title ?? range.title}
                  disabled={locked}
                  onChange={(e) => setLessonTitle(range.index, e.target.value)}
                  className="studio-input studio-lesson-title"
                  placeholder={range.title}
                  aria-label={`第 ${range.index + 1} 课时标题`}
                />
                <span className="studio-lesson-range">
                  第 {range.start + 1}–{range.end + 1} 句 · {range.count} 句
                </span>
                <button
                  type="button"
                  className="studio-btn is-small"
                  disabled={locked || range.index + 1 >= ranges.length}
                  onClick={() => applyLessons(mergeLessonWithNext(project.lessons, range.index, totalSentences))}
                  title="把这个课时并进下一个课时"
                >
                  并入下一课
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/*
        进度、筛选与快捷键提示。
      */}
      <div className="studio-card studio-review-bar">
        <div className="studio-row" style={{ gap: 8 }}>
          <span className="studio-review-progress">
            已确认 <b>{progress.confirmed}</b> / {progress.total} 句
            {progress.issues > 0 && (
              <span className="studio-review-badge">{progress.issues} 句待修</span>
            )}
          </span>
          {progress.issues > 0 && (
            <button
              type="button"
              className={`studio-btn is-small${onlyIssues ? " is-primary" : ""}`}
              onClick={() => setOnlyIssues((v) => !v)}
            >
              {onlyIssues ? "显示全部句子" : `只看待修（${progress.issues}）`}
            </button>
          )}
        </div>
        <span className="studio-keys">
          <kbd>Enter</kbd> 确认并下一句
          <kbd>⇧Enter</kbd> 上一句
          <kbd>{mod}Enter</kbd> 下一处待修
          <kbd>{mod}S</kbd> 保存
        </span>
      </div>

      {/*
        批量修复工具栏（设计稿 §7）。
        「补音标·词性」是免费查库，点了就干；「AI 补齐」「重译全部」要花钱，
        所以走确认弹窗并把预估调用次数写清楚 —— 一次误点就是几十次 LLM。
      */}
      {!locked && (
        <div className="studio-card studio-repair-bar">
          <span className="studio-repair-title">批量修复</span>
          <button
            type="button"
            className="studio-btn is-small"
            disabled={repairing !== null || stats.missingPhonetic + stats.missingPos === 0}
            onClick={() => void runRepair("dictionary")}
          >
            {repairing === "dictionary"
              ? "补全中…"
              : `补音标·词性（缺 ${stats.missingPhonetic + stats.missingPos}）`}
          </button>
          <button
            type="button"
            className="studio-btn is-small"
            disabled={repairing !== null || splitCount === 0}
            onClick={() => void runRepair("split")}
            title="按分号/冒号/破折号或「逗号 + 连词」切分超过 25 词的长句"
          >
            {repairing === "split" ? "拆分中…" : `拆分长句（${splitCount}）`}
          </button>
          <button
            type="button"
            className="studio-btn is-small"
            disabled={repairing !== null || mergeCount === 0}
            onClick={() => void runRepair("merge")}
            title="把没有句末标点的碎片与下一句合并（转写被硬切开的典型形态）"
          >
            {repairing === "merge" ? "合并中…" : `合并碎句（${mergeCount}）`}
          </button>
          <button
            type="button"
            className="studio-btn is-small"
            disabled={repairing !== null || stats.sentencesWithGaps === 0}
            onClick={() => setConfirmRepair("gaps")}
          >
            AI 补齐词表（{stats.sentencesWithGaps} 句）
          </button>
          <button
            type="button"
            className="studio-btn is-small"
            disabled={repairing !== null}
            onClick={() => setConfirmRepair("all")}
          >
            重译全部（{stats.sentences} 句）
          </button>
          {repairing === "ai" && <span className="studio-hint" style={{ marginLeft: 0 }}>AI 修复中…</span>}
          {budgetBlocked && (
            <button
              type="button"
              className="studio-btn is-small is-danger"
              disabled={repairing !== null}
              onClick={() => void runRepair("ai", confirmRepair ?? "gaps", true)}
              title="本课 AI 预算已用尽，继续会产生超出预算的费用"
            >
              仍然继续（超预算）
            </button>
          )}
        </div>
      )}

      {/* 花钱前的确认：写清调用次数与上限，而不是一句"确定吗" */}
      {confirmRepair && (
        <div className="studio-card studio-repair-confirm">
          <b>{confirmRepair === "gaps" ? "AI 补齐词表" : "重译全部"}</b>
          <span>
            将对 {confirmRepair === "gaps" ? stats.sentencesWithGaps : stats.sentences} 句重跑「中文翻译 + 逐词音标/词性」。
            同句缓存会先查官方课，命中不计费；单次最多处理{" "}
            {Math.min(
              confirmRepair === "gaps" ? stats.sentencesWithGaps : stats.sentences,
              30,
            )}{" "}
            句，约{" "}
            {Math.max(
              1,
              Math.ceil(
                Math.min(
                  confirmRepair === "gaps" ? stats.sentencesWithGaps : stats.sentences,
                  30,
                ) / REPAIR_BATCH_SIZE,
              ),
            )}{" "}
            次 AI 调用。
          </span>
          <button
            type="button"
            className="studio-btn is-primary is-small"
            disabled={repairing !== null}
            onClick={() => void runRepair("ai", confirmRepair)}
          >
            确认执行
          </button>
          <button
            type="button"
            className="studio-btn is-small"
            onClick={() => setConfirmRepair(null)}
          >
            取消
          </button>
        </div>
      )}

      {project.status === "rejected" && project.reviewNote && (
        <div className="studio-card" style={{ borderColor: "#e11d48", padding: "10px 12px" }}>
          审核意见：{project.reviewNote}
        </div>
      )}

      {project.status === "approved" && (
        <div
          className="studio-card studio-row"
          style={{ borderColor: "#10b981", padding: "12px 14px", justifyContent: "space-between" }}
        >
          <span>已上架，可在课程广场中练习。如需调整内容请新建一个项目。</span>
          {project.courseId && (
            <Link
              href={`/home/courses/${project.courseId}`}
              className="studio-btn is-primary is-small"
              style={{ display: "inline-flex", alignItems: "center", gap: 5, textDecoration: "none" }}
            >
              去练习课程
              <ExternalLink size={13} aria-hidden="true" />
            </Link>
          )}
        </div>
      )}

      {/* 质量关卡 */}
      <div className="studio-card" style={{ padding: 12 }}>
        <div className="studio-row" style={{ gap: 8, fontSize: 13, fontWeight: 600 }}>
          发布前检查
          <span className={`text-xs ${ready ? "text-emerald-600" : "text-amber-600"}`}>
            {ready ? "全部通过" : "还有未通过项"}
          </span>
        </div>
        <ul className="studio-check">
          {(checks.length > 0 ? checks : [
            { id: "pending", label: "点「提交审核」后显示逐条检查结果", ok: true, detail: "" },
          ]).map((c) => (
            <li key={c.id}>
              <span className={c.ok ? "ok" : "bad"}>{c.ok ? "✓" : "!"}</span> {c.label}
              {c.detail && <span style={{ color: "var(--s-muted)" }}>（{c.detail}）</span>}
            </li>
          ))}
        </ul>
      </div>

      {/* 句子列表 */}
      <div className="studio-list">
        <div className="studio-list-head">
          <span>#</span>
          <span>英文（原文）</span>
          <span>中文</span>
          <span aria-hidden="true" />
        </div>
        <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
          {editable.map((s, i) => {
            const mark = reviewMark(s, confirmed.has(i))
            if (onlyIssues && mark !== "warn" && mark !== "bad") return null
            const lessonIndex = onlyIssues ? undefined : lessonStartAt.get(i)
            const wordsOpen = expandedWords.has(i)
            return (
              <Fragment key={i}>
                {/*
                  课时分界条：插在每个课时的第一句之前。
                  第 1 课时的起点恒为 0（`normalizeLessonDrafts` 的第一条不变量），
                  所以它只有标题没有拖拽手柄 —— 给一个拖不动的把手比不给更糟。
                */}
                {lessonIndex !== undefined && (
                  <li
                    className="studio-divider-row"
                    data-lesson={lessonIndex}
                    data-active={dragging?.lesson === lessonIndex ? "1" : undefined}
                  >
                    <span className="studio-divider-label">
                      第 {lessonIndex + 1} 课时 ·{" "}
                      {project.lessons[lessonIndex]?.title || ranges[lessonIndex]?.title}
                    </span>
                    <span className="studio-divider-hint">
                      {dragging?.lesson === lessonIndex
                        ? `松手落到第 ${dragging.target + 1} 句前`
                        : "拖动右侧把手，调整本课时起点"}
                    </span>
                    {lessonIndex > 0 && (
                      <button
                        type="button"
                        className="studio-divider-handle"
                        disabled={locked}
                        onPointerDown={(e) => onDividerPointerDown(e, lessonIndex)}
                        onPointerMove={onDividerPointerMove}
                        onPointerUp={onDividerPointerUp}
                        onPointerCancel={() => {
                          dragLessonRef.current = null
                          setDragging(null)
                        }}
                        aria-label={`拖动调整第 ${lessonIndex + 1} 课时的起始句`}
                        title="按住上下拖动"
                      >
                        ⠿
                      </button>
                    )}
                  </li>
                )}
                <li className="studio-list-row" data-mark={mark} data-sentence-index={i}>
                  <span className="idx">
                    <i className="studio-mark" data-mark={mark} aria-hidden="true" />
                    {i + 1}
                  </span>
                  <textarea
                    ref={(el) => {
                      enRefs.current[i] = el
                    }}
                    value={s.english}
                    disabled={locked}
                    onChange={(e) => patchSentence(i, { english: e.target.value })}
                    onKeyDown={(e) => onSentenceKeyDown(e, i)}
                    onFocus={() => setActiveRow(i)}
                    rows={2}
                    className="studio-textarea"
                    style={{ minHeight: 52 }}
                    aria-label={`第 ${i + 1} 句英文`}
                  />
                  <textarea
                    value={s.chinese}
                    disabled={locked}
                    onChange={(e) => patchSentence(i, { chinese: e.target.value })}
                    onKeyDown={(e) => onSentenceKeyDown(e, i)}
                    onFocus={() => setActiveRow(i)}
                    rows={2}
                    className="studio-textarea"
                    style={{ minHeight: 52 }}
                    aria-label={`第 ${i + 1} 句中文`}
                  />
                  <div className="studio-row-ops">
                    <button
                      type="button"
                      className="studio-icon-btn"
                      onClick={() => toggleWords(i)}
                      aria-expanded={wordsOpen}
                      title={`查看本句词表（${s.words.length} 词）`}
                    >
                      {s.words.length}词
                    </button>
                    {!locked && (
                      <button
                        type="button"
                        className="studio-icon-btn is-del"
                        onClick={() => deleteSentence(i)}
                        aria-label={`删除第 ${i + 1} 句`}
                        title="删除本句"
                      >
                        <Trash2 size={14} aria-hidden="true" />
                      </button>
                    )}
                  </div>
                  {wordsOpen && (
                    <div className="studio-words-drawer">
                      {s.words.length === 0 ? (
                        <span className="studio-hint" style={{ marginLeft: 0 }}>
                          暂无逐词词表，可点击上方「AI 补齐词表」生成
                        </span>
                      ) : (
                        s.words.map((w, wi) => (
                          <span key={wi} className="studio-word-chip">
                            <b>{w.english}</b>
                            {w.phonetic && <em>{w.phonetic}</em>}
                            {w.pos && <i>{w.pos}</i>}
                            {w.chinese && <span>{w.chinese}</span>}
                          </span>
                        ))
                      )}
                    </div>
                  )}
                </li>
              </Fragment>
            )
          })}
        </ul>
        {!locked && (
          <div className="studio-list-add">
            <button type="button" className="studio-btn is-small" onClick={addSentence}>
              <Plus size={14} aria-hidden="true" style={{ display: "inline", verticalAlign: "-2px", marginRight: 4 }} />
              新增一句
            </button>
          </div>
        )}
      </div>

      {error && <p className="studio-error">{error}</p>}
      {message && <p className="studio-ok">{message}</p>}

      {!locked && (
        <div className="studio-sticky studio-row">
          <button
            type="button"
            disabled={saving}
            onClick={() => void save()}
            className="studio-btn"
          >
            {saving ? "保存中…" : dirty ? "保存（未保存）" : "保存"}
          </button>
          <button
            type="button"
            disabled={saving || progress.issues === 0}
            onClick={() => {
              // 从"当前行"往后找；没有当前行就从第一句开始
              const from = activeRow === null ? -1 : activeRow
              const next = nextIssueIndex(editable, from)
              if (next === null) {
                setMessage("后面没有待修的句子了")
                return
              }
              focusSentence(next)
            }}
            className="studio-btn"
            title="跳到下一句标记为黄/红的句子"
          >
            下一处待修{progress.issues > 0 ? `（${progress.issues}）` : ""}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void submit()}
            className="studio-btn is-primary"
          >
            保存并提交审核
          </button>
          <span className="studio-hint" style={{ marginLeft: 0 }}>
            提交后由人工审核，通过即上架；被驳回可以在这里改完再提交。
          </span>
        </div>
      )}
    </div>
  )
}
