"use client"

/*
 * 视频跟练页 —— 一比一复刻 typlingo `VideoPracticeView`
 *
 * 结构（类名与 typlingo 的 `.vp-*` / `.subtitle-*` / `.tb-*` 完全一致，
 * 样式见 `src/app/home/animation/video-practice.css`，那份文件是整份移植过来的）：
 *
 *   .vp-stage
 *     header.vp-header            topbar：返回 / 课程名 / 进度 / 选集
 *     main.vp-main                两栏：左播放器 + 字幕坞 + 工具条，右台词列表
 *       .vp-viewport > .video-frame > video + 浮层（开始 / 结算 / 缓冲）
 *       .vp-dock                  字幕坞：中文 → 英文输入行（敲字的地方）
 *       .vp-toolbar               上一句 / 播放 / 下一句 / 重听 / 答案 / 字幕 / 倍速 / 全屏
 *       .vp-keys                  快捷键提示行
 *       aside.vp-side             台词列表（可点跳转，显示每句完成态）
 *
 * 与 typlingo 的差异只有数据来源（我们的 `/api/courses/sentences`）和
 * 解析面板（我们有 `analysis` 就用，没有就只显示词性组）。交互、键盘、
 * 时间轴对齐、完成态判定全部照抄。
 */

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react"
import Link from "next/link"
import {
  ArrowLeft, ChevronDown, Loader2, Maximize2, Minimize2, Pause, Play,
  RotateCcw, Settings2, SkipBack, SkipForward, Volume2, VolumeX,
} from "lucide-react"
import { cn } from "@/lib/utils"
import { toast } from "sonner"
import { WordDetailCard } from "@/components/home/learn/WordDetailCard"
import { FreeTimePaywallModal } from "@/components/home/learn/FreeTimePaywallModal"
import {
  getVideoProgressSnapshot,
  readCourseProgress,
  recordLessonProgress,
} from "@/lib/video-progress"
import { getPracticeSettingsSnapshot } from "@/lib/practice-settings"
import { playErrorSound, playKeyboardSound, playSuccessSound } from "@/lib/practice-sound"
import {
  DEFAULT_VIDEO_SETTINGS,
  VideoSettingsPanel,
  getVideoSettingsServerSnapshot,
  getVideoSettingsSnapshot,
  subscribeVideoSettings,
  writeVideoSettings,
  type VideoPracticeSettings,
} from "./VideoSettingsPanel"

interface LessonRow {
  id: string
  title: string
  mediaUrl: string | null
  posterUrl: string | null
  durationMs: number | null
}

interface SentenceRow {
  id: string
  english: string
  chinese: string
  startMs: number | null
  endMs: number | null
  /** 逐词解析（音标 / 词性 / 中文），形状见下方 parseHintWords */
  words?: unknown
}

interface HintToken {
  english: string
  chinese: string
  pos: string
  phonetic: string
}

/**
 * `sentences.words` 在库里出现过两种形状：
 *   · `[{ words: [ {english, chinese, pos, phonetic}, … ] }]`（视频课主流）
 *   · `[{english, chinese, pos, phonetic}, …]`
 * 两种都要认——写死一种的话另一批课就整页没有词性角标。
 */
function parseHintWords(raw: unknown): HintToken[] {
  if (!raw) return []
  let list: unknown = raw
  if (Array.isArray(list) && list.length > 0) {
    const first = list[0] as { words?: unknown } | null
    if (first && typeof first === "object" && Array.isArray(first.words)) list = first.words
  }
  if (!Array.isArray(list)) return []
  const out: HintToken[] = []
  for (const item of list) {
    if (!item || typeof item !== "object") continue
    const row = item as Record<string, unknown>
    const english = typeof row.english === "string" ? row.english.trim() : ""
    if (!english) continue
    out.push({
      english,
      chinese: typeof row.chinese === "string" ? row.chinese : "",
      pos: typeof row.pos === "string" ? row.pos : "",
      phonetic: typeof row.phonetic === "string" ? row.phonetic : "",
    })
  }
  return out
}

/** 词性角标轨道的颜色：按词性首段归类，认不出来就灰 */
function railColor(pos: string): string {
  const head = pos.toLowerCase().replace(/\.$/, "")
  if (head.startsWith("n")) return "rgba(129,140,248,.75)"
  if (head.startsWith("v")) return "rgba(52,211,153,.75)"
  if (head.startsWith("adj")) return "rgba(251,191,36,.75)"
  if (head.startsWith("adv")) return "rgba(196,181,253,.75)"
  if (head.startsWith("prep") || head.startsWith("conj")) return "rgba(148,163,184,.6)"
  if (head.startsWith("pron")) return "rgba(56,189,248,.7)"
  return "rgba(148,163,184,.45)"
}

const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2]

const CAPTION_LABEL: Record<VideoPracticeSettings["captions"], string> = {
  both: "中英双语",
  en: "仅英文",
  zh: "仅中文",
  off: "关闭",
}

/** 句子按空白切词，标点跟着前一个词 —— 敲字的最小单位是「词」 */
function splitWords(text: string): string[] {
  return text.trim().split(/\s+/).filter(Boolean)
}

/** 比较用的归一：弯引号统一、连续空格压平 */
function normalize(text: string): string {
  return text.replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim()
}

export function VideoPractice({
  courseId,
  lessonId,
  courseTitle,
  backHref,
  lessonsHref,
}: {
  courseId: string
  lessonId: string
  courseTitle: string
  backHref: string
  lessonsHref: string
}) {
  const [lessons, setLessons] = useState<LessonRow[]>([])
  const [lesson, setLesson] = useState<LessonRow | null>(null)
  const [sentences, setSentences] = useState<SentenceRow[]>([])
  const [loadState, setLoadState] = useState<"loading" | "ready" | "error">("loading")
  /** 免费时长用完（服务端 403 free_time_exhausted）；有值就说明这节课一句都没下发 */
  const [paywall, setPaywall] = useState<{ trialAvailable: boolean } | null>(null)
  /** 用户手动关掉付费墙弹窗后，留在「额度用完」屏上，不把他扔回空播放器 */
  const [paywallDismissed, setPaywallDismissed] = useState(false)

  const [index, setIndex] = useState(0)
  /** 断点续看恢复出来的 index：等视频元数据到位后再 seek 一次，之后不再干预 */
  const pendingSeekRef = useRef(false)
  const [playing, setPlaying] = useState(false)
  const [posMs, setPosMs] = useState(0)
  const [started, setStarted] = useState(false)
  const [finished, setFinished] = useState(false)
  const [buffering, setBuffering] = useState(false)

  /** 已敲完的句子 id（完成态画在字幕与台词列表上） */
  const [solved, setSolved] = useState<Set<string>>(new Set())
  /** 当前句子已经敲出来的文本 */
  const [typed, setTyped] = useState("")
  /** 敲错时闪一下红（250ms 后自动清掉） */
  const [wrong, setWrong] = useState(false)
  const [showAnswer, setShowAnswer] = useState(false)

  // 播放设置：唯一来源是 VideoSettingsPanel 那份（落 localStorage）。
  // 工具条上的「字幕」「倍速」按钮只是往同一份设置里写值，不另立 state ——
  // 两处各存一份一定会不同步（typlingo 也是单一 store）。
  const settings = useSyncExternalStore(
    subscribeVideoSettings,
    getVideoSettingsSnapshot,
    getVideoSettingsServerSnapshot
  )
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [settingsTab, setSettingsTab] = useState<"caption" | "play" | "practice" | "look">("caption")
  const [muted, setMuted] = useState(false)
  const [fullscreen, setFullscreen] = useState(false)
  const [lessonPop, setLessonPop] = useState(false)

  const videoRef = useRef<HTMLVideoElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const wrongTimer = useRef<number | null>(null)

  const current = sentences[index] ?? null
  const total = sentences.length
  const doneCount = solved.size
  const progress = total > 0 ? Math.round((doneCount / total) * 100) : 0

  /* ── 载入课时与句子 ─────────────────────────────────────────────────── */

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const [lessonsRes, sentencesRes] = await Promise.all([
          fetch(`/api/courses/${encodeURIComponent(courseId)}/lessons`),
          fetch(`/api/courses/sentences?lessonId=${encodeURIComponent(lessonId)}&order=sequence`),
        ])
        if (!lessonsRes.ok) throw new Error("lessons")
        const lessonsBody = (await lessonsRes.json()) as { data?: LessonRow[] }
        const rows = Array.isArray(lessonsBody.data) ? lessonsBody.data : []
        const sentencesBody = (await sentencesRes.json().catch(() => ({}))) as {
          sentences?: SentenceRow[]
          code?: string
          trialAvailable?: boolean
        }
        const lines = Array.isArray(sentencesBody.sentences) ? sentencesBody.sentences : []
        if (cancelled) return
        setLessons(rows)
        setLesson(rows.find((row) => row.id === lessonId) ?? rows[0] ?? null)
        setSentences(lines)
        if (lines.length === 0 && sentencesBody.code === "free_time_exhausted") {
          // 额度用完：句子一行都没下发，直接走付费墙（A 口径：不按句数试看）
          setPaywall({ trialAvailable: !!sentencesBody.trialAvailable })
        } else {
          // 断点续看：同一节课上次看到第几句就回到第几句
          const progress = readCourseProgress(getVideoProgressSnapshot(), courseId)
          if (progress && progress.lessonId === lessonId && progress.index > 0 && progress.index < lines.length) {
            setIndex(progress.index)
            pendingSeekRef.current = true
            const done = Object.keys(progress.done ?? {})
            if (done.length > 0) {
              const ids = new Set(lines.map((line) => line.id))
              setSolved(new Set(done.filter((id) => ids.has(id))))
            }
          }
        }
        setLoadState("ready")
      } catch {
        if (!cancelled) setLoadState("error")
      }
    })()
    return () => {
      cancelled = true
    }
  }, [courseId, lessonId])

  /* ── 断点续看：落盘 + 恢复后定位 ─────────────────────────────────────── */

  useEffect(() => {
    const line = sentences[index]
    if (!line) return
    // 列表页读的就是这份记录（「继续跟练」按钮）。
    // 这里**不带** sentenceId：done 只由答对写入，看过不等于做过。
    recordLessonProgress({ courseId, lessonId, index })
  }, [courseId, lessonId, index, sentences])

  useEffect(() => {
    if (!pendingSeekRef.current) return
    const video = videoRef.current
    const ms = sentences[index]?.startMs
    if (!video || ms == null) return
    const apply = () => {
      video.currentTime = ms / 1000
      pendingSeekRef.current = false
    }
    if (video.readyState >= 1) {
      apply()
      return
    }
    video.addEventListener("loadedmetadata", apply, { once: true })
    return () => video.removeEventListener("loadedmetadata", apply)
  }, [sentences, index])

  /* ── 逐词提示（vp-hint）数据 ─────────────────────────────────────────── */

  const hintWords = useMemo(() => parseHintWords(current?.words), [current])

  /* ── 播放设置 ───────────────────────────────────────────────────────── */

  /** 付费墙上的「领取体验会员」：领到就整页重载，让服务端重新判定额度 */
  const claimTrial = useCallback(async () => {
    try {
      const res = await fetch("/api/trial/claim", { method: "POST" })
      if (res.ok) {
        toast.success("已领取体验会员")
        window.location.reload()
        return
      }
      const data = (await res.json().catch(() => null)) as { error?: string } | null
      toast.error(data?.error ?? "领取失败，请稍后再试")
    } catch {
      toast.error("网络异常，请稍后再试")
    }
  }, [])

  const updateSettings = useCallback(
    (patch: Partial<VideoPracticeSettings>) => {
      const next = { ...getVideoSettingsSnapshot(), ...patch }
      writeVideoSettings(next)
      const video = videoRef.current
      if (video && next.rate !== settings.rate) video.playbackRate = next.rate
    },
    [settings.rate]
  )

  // 首帧拿到的 rate 可能不是 1（上次设置过倍速），video 元素挂载后同步一次
  useEffect(() => {
    const video = videoRef.current
    if (video) video.playbackRate = settings.rate
  }, [settings.rate])

  /* ── 播放控制 ───────────────────────────────────────────────────────── */

  const seekToSentence = useCallback(
    (nextIndex: number, autoplay: boolean) => {
      const video = videoRef.current
      const line = sentences[nextIndex]
      if (!video || !line || line.startMs == null) return
      video.currentTime = Math.max(0, line.startMs / 1000)
      setPosMs(line.startMs)
      if (autoplay) {
        void video.play().then(() => setPlaying(true)).catch(() => setPlaying(false))
      }
    },
    [sentences]
  )

  const goto = useCallback(
    (nextIndex: number, opts?: { autoplay?: boolean }) => {
      if (nextIndex < 0 || nextIndex >= sentences.length) return
      setIndex(nextIndex)
      setTyped("")
      setShowAnswer(false)
      // 自动播放遵循 typlingo：「先敲后播」打开时切句不播，敲对后再播。
      const autoplay = opts?.autoplay ?? !settings.typeBeforePlay
      seekToSentence(nextIndex, autoplay)
    },
    [sentences.length, seekToSentence, settings.typeBeforePlay]
  )

  const togglePlay = useCallback(() => {
    const video = videoRef.current
    if (!video) return
    if (video.paused) {
      void video.play().then(() => setPlaying(true)).catch(() => setPlaying(false))
    } else {
      video.pause()
      setPlaying(false)
    }
  }, [])

  /** 播到本句尾巴就停下，把镜头交给敲字（typlingo 的「停下看解析」默认行为） */
  const onTimeUpdate = useCallback(() => {
    const video = videoRef.current
    if (!video) return
    const ms = video.currentTime * 1000
    setPosMs(ms)
    const line = sentences[index]
    if (!line || line.endMs == null) return
    if (ms >= line.endMs - 30 && !video.paused) {
      video.pause()
      setPlaying(false)
    }
  }, [index, sentences])

  /* ── 敲字 ───────────────────────────────────────────────────────────── */

  const target = current ? normalize(current.english) : ""

  const flashWrong = useCallback(() => {
    setWrong(true)
    if (wrongTimer.current) window.clearTimeout(wrongTimer.current)
    wrongTimer.current = window.setTimeout(() => setWrong(false), 260)
    const s = getPracticeSettingsSnapshot()
    playErrorSound(s.errorSoundId, s.errorSoundVolume, s.errorSoundEnabled)
  }, [])

  const advance = useCallback(() => {
    // 不在 setIndex 的 updater 里做副作用（StrictMode 会跑两遍，
    // seekToSentence 会被执行两次、视频跳两下）。这里直接读 index。
    const nextIndex = index + 1
    if (nextIndex >= sentences.length) {
      setFinished(true)
      return
    }
    setIndex(nextIndex)
    setTyped("")
    setShowAnswer(false)
    seekToSentence(nextIndex, !settings.typeBeforePlay)
  }, [index, sentences.length, seekToSentence, settings.typeBeforePlay])

  /** 整句敲完：记完成态、出声、按「答对后」的设置决定停/走 */
  const finishSentence = useCallback(
    (line: SentenceRow) => {
      const s = getPracticeSettingsSnapshot()
      setSolved((prev) => new Set(prev).add(line.id))
      // 答对才记 done —— 列表页的完成度读的就是它
      recordLessonProgress({ courseId, lessonId, index, sentenceId: line.id })
      playSuccessSound(s.successSoundId, s.successSoundVolume, s.successSoundEnabled)
      if (settings.afterCorrect === "next" || settings.typeBeforePlay) {
        // 「答对再播一遍」优先：先把本句重播，播完再走（这里只做跳句，
        // 重播交给 seekToSentence 在下一句入口处做，避免两条时间线打架）
        window.setTimeout(() => advance(), 600)
      }
    },
    [advance, courseId, index, lessonId, settings.afterCorrect, settings.typeBeforePlay]
  )

  const onKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLInputElement>) => {
      if (!current || loadState !== "ready") return
      const key = event.key

      if (key === "Enter") {
        event.preventDefault()
        // 「关闭逐词校验」时，对错只在回车这一刻判定 —— 允许用户中途敲错再改
        const ok = normalize(typed).toLowerCase() === target.toLowerCase()
        if (ok && target.length > 0) {
          finishSentence(current)
        } else {
          flashWrong()
          setShowAnswer(true)
        }
        return
      }

      if (key === "Backspace") {
        event.preventDefault()
        setTyped((prev) => prev.slice(0, -1))
        return
      }

      if (key === " ") {
        event.preventDefault()
        // 空格补齐当前词剩下的字母，再补一个空格 —— 整句重敲太累，
        // 但完全不补又变成盲打比赛（typlingo 同款手感）
        setTyped((prev) => {
          const rest = target.slice(prev.length)
          const wordRest = rest.match(/^[^\s]*/)?.[0] ?? ""
          const next = prev + wordRest + (rest[wordRest.length] === " " ? " " : "")
          return next.slice(0, target.length)
        })
        const s = getPracticeSettingsSnapshot()
        playKeyboardSound(s.keyboardSoundId, s.keyboardSoundVolume, s.keyboardSoundEnabled)
        return
      }

      if (key.length !== 1 || event.metaKey || event.ctrlKey || event.altKey) return
      event.preventDefault()

      const s = getPracticeSettingsSnapshot()
      playKeyboardSound(s.keyboardSoundId, s.keyboardSoundVolume, s.keyboardSoundEnabled)

      if (!settings.instantWordCheck) {
        // 自由输入：先都收下，回车时统一判
        setTyped((prev) => (prev + key).slice(0, Math.max(target.length, prev.length + 1)))
        return
      }

      const expected = target[typed.length]
      if (!expected) return
      if (key.toLowerCase() !== expected.toLowerCase()) {
        flashWrong()
        return
      }

      const next = typed + key
      setTyped(next)
      if (next.length >= target.length) finishSentence(current)
    },
    [current, finishSentence, flashWrong, loadState, settings.instantWordCheck, target, typed]
  )

  /* ── 快捷键：空格播放/暂停、Tab 重听、Esc 退出全屏 ──────────────────── */

  useEffect(() => {
    function onWindowKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && fullscreen) {
        setFullscreen(false)
        return
      }
      if (event.key === "Tab") {
        event.preventDefault()
        const video = videoRef.current
        if (video && current?.startMs != null) {
          video.currentTime = Math.max(0, current.startMs / 1000)
          void video.play().catch(() => undefined)
        }
      }
    }
    window.addEventListener("keydown", onWindowKeyDown)
    return () => window.removeEventListener("keydown", onWindowKeyDown)
  }, [current, fullscreen])

  /* ── 进入页面自动聚焦输入（敲字就是这个页面的主行为）──────────────── */

  useEffect(() => {
    if (loadState !== "ready") return
    const id = window.setTimeout(() => inputRef.current?.focus(), 120)
    return () => window.clearTimeout(id)
  }, [loadState])

  useEffect(() => () => {
    if (wrongTimer.current) window.clearTimeout(wrongTimer.current)
  }, [])

  const words = useMemo(() => (current ? splitWords(target) : []), [current, target])

  /* ── 渲染 ───────────────────────────────────────────────────────────── */

  if (loadState === "error") {
    return (
      <div className="vp-stage">
        <div className="mx-auto max-w-5xl px-4 py-20 text-center text-rose-300">
          <p className="text-sm">视频加载失败，请刷新页面重试</p>
          <Link href={lessonsHref} className="vp-link mt-3 inline-block text-xs">
            返回课程
          </Link>
        </div>
      </div>
    )
  }

  /* ── 免费时长用完（A 口径：整节课都能看，只在额度耗尽时弹墙） ──────── */

  if (loadState === "ready" && sentences.length === 0 && paywall) {
    return (
      <div className="vp-stage" data-theme="dark">
        <div className="mx-auto flex min-h-[70vh] max-w-md flex-col items-center justify-center gap-4 px-6 py-16 text-center">
          <div className="text-lg font-semibold text-white">今天的免费练习时长已用完</div>
          <p className="text-sm leading-6 text-slate-400">
            整节课都可以练，但非会员每天有 30 分钟免费额度。开通畅学版可以继续，也可以先领体验会员。
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <Link
              href="/membership"
              className="rounded-xl bg-white px-5 py-2.5 text-sm font-semibold text-slate-900 hover:bg-cyan-50"
            >
              开通畅学版
            </Link>
            {paywall.trialAvailable && (
              <button
                type="button"
                onClick={() => void claimTrial()}
                className="rounded-xl border border-white/20 px-5 py-2.5 text-sm text-slate-200 hover:border-white/40"
              >
                领取体验会员
              </button>
            )}
          </div>
          <Link href={lessonsHref} className="vp-link text-xs">
            返回课程
          </Link>
        </div>

        <FreeTimePaywallModal
          open={!paywallDismissed}
          trialAvailable={paywall.trialAvailable}
          onClose={() => setPaywallDismissed(true)}
          onClaimTrial={claimTrial}
        />
      </div>
    )
  }

  return (
    <div
      ref={stageRef}
      className={cn("vp-stage", fullscreen && "vp-stage--fullscreen")}
      data-theme="dark"
    >
      <header className="vp-header">
        <div className="vp-header__bar mx-auto flex h-14 max-w-[1600px] items-center gap-1.5 px-3 sm:gap-3 sm:px-4 lg:px-6">
          <Link
            href={backHref}
            aria-label="返回课程"
            className="tb-btn shrink-0"
            title="返回课程"
          >
            <ArrowLeft className="h-5 w-5" />
          </Link>

          <div className="flex min-w-0 flex-1 items-center gap-2 text-sm">
            <span className="hidden truncate text-slate-400 sm:inline">{courseTitle}</span>
            <span className="hidden text-slate-600 sm:inline">/</span>
            <span className="truncate font-medium text-slate-100">
              {lesson?.title ?? "加载中…"}
            </span>
          </div>

          <span className="hidden items-center gap-3 sm:flex">
            <span className="text-xs tabular-nums text-slate-400">
              {doneCount}/{total}
            </span>
            <span className="h-1.5 w-36 overflow-hidden rounded-full bg-white/10">
              <span
                className="block h-full rounded-full bg-cyan-400 transition-all"
                style={{ width: `${progress}%` }}
              />
            </span>
          </span>

          <div className="relative">
            <button
              type="button"
              onClick={() => setLessonPop((v) => !v)}
              aria-expanded={lessonPop}
              className="tb-btn gap-1.5"
              title="切换片段"
            >
              <span className="hidden sm:inline">选集</span>
              <span className="sm:hidden tabular-nums">
                {lessons.findIndex((row) => row.id === lesson?.id) + 1}/{lessons.length || 0}
              </span>
              <ChevronDown className="h-4 w-4" />
            </button>

            {lessonPop && (
              <div className="vp-lesson-pop">
                <div className="vp-lesson-pop__head">
                  <span className="text-slate-500">共 {lessons.length} 个片段</span>
                </div>
                <div className="vp-lesson-pop__list">
                  {lessons.map((row) => (
                    <Link
                      key={row.id}
                      href={`${lessonsHref}?lesson=${row.id}`}
                      className={cn("vp-lesson", row.id === lesson?.id && "vp-lesson--on")}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm">{row.title}</span>
                        {row.durationMs ? (
                          <span className="block text-xs text-slate-500">
                            {Math.round(row.durationMs / 60000)} 分钟
                          </span>
                        ) : null}
                      </span>
                    </Link>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </header>

      <main className="vp-main mx-auto grid max-w-[1600px] gap-3 px-3 pb-6 pt-2 sm:gap-5 sm:px-4 sm:pb-8 sm:pt-4 lg:grid-cols-[minmax(0,1fr)_21rem] lg:px-6 xl:grid-cols-[minmax(0,1fr)_23rem]">
        <div className="min-w-0">
          <div className="vp-viewport">
            <div className="video-frame">
              <video
                ref={videoRef}
                src={lesson?.mediaUrl ?? undefined}
                poster={lesson?.posterUrl ?? undefined}
                playsInline
                preload="auto"
                disablePictureInPicture
                disableRemotePlayback
                className="h-full w-full"
                onPlay={() => setPlaying(true)}
                onPause={() => setPlaying(false)}
                onTimeUpdate={onTimeUpdate}
                onWaiting={() => setBuffering(true)}
                onPlaying={() => setBuffering(false)}
                onEnded={() => setFinished(true)}
                onClick={togglePlay}
              />

              {/* 逐词提示：暂停时把这一句的词性 / 释义摊在画面上（typlingo vp-hint） */}
              {hintWords.length > 0 && !playing && started && !finished && settings.captions !== "off" && (
                <div className="vp-hint-pos">
                  <div className="vp-hint">
                    <div className="vp-hint__grid">
                      {hintWords.map((token, tokenIndex) => (
                        <div className="vp-hint__token" key={`${index}-hint-${tokenIndex}`}>
                          <span className="vp-hint__role">{token.pos || "·"}</span>
                          <button
                            type="button"
                            className="vp-hint__word clickable-word"
                            data-word={token.english}
                            title={token.phonetic || undefined}
                            onMouseDown={(event) => event.preventDefault()}
                          >
                            {token.english}
                          </button>
                          <span className="vp-hint__rail" style={{ background: railColor(token.pos) }} />
                        </div>
                      ))}
                    </div>
                    {current?.chinese ? <div className="vp-hint__meaning">{current.chinese}</div> : null}
                  </div>
                </div>
              )}

              {buffering && !finished && (
                <div className="vp-buffering" role="status">
                  <span className="vp-buffering__spin" />
                  缓冲中…
                </div>
              )}

              {!started && !finished && (
                <div className="video-overlay flex-col gap-3 px-3 text-center sm:gap-4 sm:px-4">
                  <div className="vp-start-title text-sm font-semibold sm:text-lg">
                    选择模式，从第 {index + 1} 句开始
                  </div>
                  <div className="grid w-full max-w-lg grid-cols-2 gap-2 sm:gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        setStarted(true)
                        if (current?.startMs != null) seekToSentence(index, true)
                        inputRef.current?.focus()
                      }}
                      className="vp-mode-card"
                    >
                      <span className="vp-mode-card__title">观看模式</span>
                      <span className="vp-mode-card__desc">
                        连续播放，显示中英字幕，先熟悉剧情
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setStarted(true)
                        if (current?.startMs != null) seekToSentence(index, true)
                        inputRef.current?.focus()
                      }}
                      className="vp-mode-card vp-mode-card--primary"
                    >
                      <span className="vp-mode-card__title">中译英模式</span>
                      <span className="vp-mode-card__desc">
                        每句自动暂停，看中文、听台词，敲出英文
                      </span>
                    </button>
                  </div>
                </div>
              )}

              {finished && (
                <div className="video-overlay">
                  <div className="vp-finish">
                    <div className="vp-finish__eyebrow text-xs font-semibold uppercase tracking-[0.18em] text-cyan-300">
                      本片段完成
                    </div>
                    <div className="grid grid-cols-3 gap-2 text-center">
                      <div className="vp-finish__stat">
                        <b>{doneCount}</b>
                        <span>台词</span>
                      </div>
                      <div className="vp-finish__stat">
                        <b>{doneCount}</b>
                        <span>独立答对</span>
                      </div>
                      <div className="vp-finish__stat">
                        <b>{total - doneCount}</b>
                        <span>看过答案</span>
                      </div>
                    </div>
                    <div className="flex flex-wrap justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setFinished(false)
                          setSolved(new Set())
                          setTyped("")
                          goto(0, { autoplay: false })
                        }}
                        className="vp-finish__btn"
                      >
                        再练一遍
                      </button>
                      <Link href={backHref} className="vp-finish__btn vp-finish__btn--ghost">
                        返回课程
                      </Link>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* 字幕坞：中文题干 + 英文输入行。typlingo 把这块叫 dock，
                播放器下方常驻，手机上高度受限（见 CSS 的 max-height 计算）。 */}
            <div
              id="vp-dock"
              className="vp-dock"
              onPointerDown={(event) => {
                // 点字幕区任何地方都算「我要继续敲」：手机上不点输入框就不会
                // 弹键盘，而输入框在视觉上是隐形的（同 typlingo 的 key-trap）
                if ((event.target as HTMLElement).closest("button,a")) return
                inputRef.current?.focus()
              }}
            >
              {settings.captions !== "off" && current && (
                <div
                  className={cn(
                    "subtitle-band",
                    playing ? "subtitle-band--watch" : "subtitle-band--analysis",
                    settings.subtitleBg !== "solid" && `subtitle-band--bg-${settings.subtitleBg}`,
                    wrong && "subtitle-band--wrong"
                  )}
                  style={{ fontSize: `${settings.subtitleScale}em` }}
                >
                  {settings.captions !== "en" && current.chinese ? (
                    <div className="subtitle-band__zh">{current.chinese}</div>
                  ) : null}

                  {settings.captions !== "zh" && (
                    <div className="subtitle-band__line" onMouseDown={(e) => e.preventDefault()}>
                      {words.map((word, wordIndex) => {
                        const before = words.slice(0, wordIndex).join(" ")
                        const start = before ? before.length + 1 : 0
                        const typedPart = typed.slice(start, start + word.length)
                        const isActive = typed.length >= start && typed.length < start + word.length
                        return (
                          <span
                            key={`${index}-${wordIndex}`}
                            className={cn(
                              "subtitle-slot",
                              isActive && "subtitle-slot--active",
                              wrong && isActive && "subtitle-slot--wrong",
                              typedPart === word && "subtitle-slot--done"
                            )}
                          >
                            <span className="subtitle-slot__text">
                              {typedPart}
                              <span className={typedPart ? "opacity-45" : undefined}>
                                {word.slice(typedPart.length)}
                              </span>
                            </span>
                          </span>
                        )
                      })}
                    </div>
                  )}

                  {/* 真正接键的输入框：不可见，但必须存在且被聚焦 ——
                      移动端没有它就不会弹键盘，桌面端拿不到 IME 事件。 */}
                  <input
                    ref={inputRef}
                    value={typed}
                    onChange={() => undefined}
                    onKeyDown={onKeyDown}
                    aria-label="输入台词"
                    autoComplete="off"
                    autoCorrect="off"
                    autoCapitalize="off"
                    spellCheck={false}
                    data-form-type="other"
                    data-lpignore="true"
                    data-1p-ignore="true"
                    className="subtitle-input"
                  />

                  {showAnswer && (
                    <div className="subtitle-slot__text mt-1 text-xs text-amber-300">
                      答案：{current.english}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="vp-toolbar">
            <div className="vp-track" role="list" aria-label="台词进度">
              {sentences.map((line, lineIndex) => (
                <button
                  key={line.id}
                  type="button"
                  role="listitem"
                  title={`第 ${lineIndex + 1} 句`}
                  onClick={() => goto(lineIndex, { autoplay: false })}
                  className={cn(
                    "vp-track__seg",
                    solved.has(line.id) && "vp-track__seg--done",
                    lineIndex === index && "vp-track__seg--on"
                  )}
                />
              ))}
            </div>

            <div className="vp-toolbar__row">
              <button
                type="button"
                onClick={() => goto(index - 1, { autoplay: false })}
                disabled={index === 0}
                className="tb-btn"
                aria-label="上一句"
                title="上一句"
              >
                <SkipBack className="h-5 w-5" />
              </button>

              <button
                type="button"
                onClick={togglePlay}
                className="tb-btn tb-main"
                aria-label={playing ? "暂停" : "播放"}
                title={playing ? "暂停" : "播放"}
              >
                {playing ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5" />}
              </button>

              <button
                type="button"
                onClick={() => goto(index + 1, { autoplay: false })}
                disabled={index >= total - 1}
                className="tb-btn"
                aria-label="下一句"
                title="下一句"
              >
                <SkipForward className="h-5 w-5" />
              </button>

              <button
                type="button"
                onClick={() => {
                  if (current?.startMs != null) seekToSentence(index, true)
                }}
                className="tb-btn"
                aria-label="重听本句"
                title="重听本句（Tab）"
              >
                <RotateCcw className="h-5 w-5" />
              </button>

              <span className="vp-toolbar__sep" />

              <button
                type="button"
                onClick={() => setShowAnswer((v) => !v)}
                aria-pressed={showAnswer}
                className={cn("tb-btn", showAnswer && "tb-btn--on")}
                aria-label="显示答案"
                title="显示答案"
              >
                <span className="tb-label">答案</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const order = ["both", "en", "zh", "off"] as const
                  const at = order.indexOf(settings.captions)
                  updateSettings({ captions: order[(at + 1) % order.length] })
                }}
                className="tb-btn"
                aria-label="字幕"
                title={CAPTION_LABEL[settings.captions]}
              >
                <span className="tb-caption__label">{CAPTION_LABEL[settings.captions]}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const video = videoRef.current
                  const next = !muted
                  if (video) video.muted = next
                  setMuted(next)
                }}
                className="tb-btn"
                aria-label={muted ? "取消静音" : "静音"}
                title={muted ? "取消静音" : "静音"}
              >
                {muted ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}
              </button>

              <button
                type="button"
                onClick={() => {
                  const next = SPEEDS[(SPEEDS.indexOf(settings.rate) + 1) % SPEEDS.length]
                  updateSettings({ rate: next })
                }}
                className="tb-btn tabular-nums"
                aria-label="播放速度"
                title="播放速度"
              >
                {settings.rate}x
              </button>

              <button
                type="button"
                data-vs-trigger
                onClick={() => setSettingsOpen((v) => !v)}
                aria-expanded={settingsOpen}
                className={cn("tb-btn", settingsOpen && "tb-btn--on")}
                aria-label="播放设置"
                title="播放设置"
              >
                <Settings2 className="h-5 w-5" />
              </button>

              <span className="vp-toolbar__trail">
                <span className="hidden text-xs tabular-nums text-slate-400 sm:inline">
                  {Math.floor(posMs / 60000)}:
                  {String(Math.floor((posMs % 60000) / 1000)).padStart(2, "0")}
                </span>
                <button
                  type="button"
                  onClick={() => setFullscreen((v) => !v)}
                  className="tb-btn"
                  aria-label={fullscreen ? "退出全屏" : "全屏"}
                  title={fullscreen ? "退出全屏" : "全屏"}
                >
                  {fullscreen ? <Minimize2 className="h-5 w-5" /> : <Maximize2 className="h-5 w-5" />}
                </button>
              </span>
            </div>
          </div>

          <div className="vp-keys mt-3 hidden flex-wrap items-center justify-center gap-x-4 gap-y-1.5 text-xs text-slate-500 sm:flex">
            <span><kbd>空格</kbd> 补齐当前词</span>
            <span><kbd>Enter</kbd> 下一句</span>
            <span><kbd>Tab</kbd> 重听本句</span>
            <span><kbd>⌫</kbd> 删除</span>
          </div>
        </div>

        <aside className="vp-side">
          <div className="vp-side__head">
            <span className="vp-side__title">台词</span>
            <span className="text-xs tabular-nums text-slate-500">
              {index + 1}/{total}
            </span>
          </div>
          <div className="vp-lines">
            {sentences.map((line, lineIndex) => (
              <button
                key={line.id}
                type="button"
                onClick={() => goto(lineIndex, { autoplay: false })}
                className={cn(
                  "vp-line",
                  lineIndex === index && "vp-line--on",
                  solved.has(line.id) && "vp-line--done"
                )}
              >
                <span className="vp-line__idx">{lineIndex + 1}</span>
                <span className="vp-line__zh">{line.chinese}</span>
                <span className="vp-line__time">
                  {line.startMs != null
                    ? `${Math.floor(line.startMs / 60000)}:${String(
                        Math.floor((line.startMs % 60000) / 1000)
                      ).padStart(2, "0")}`
                    : "--:--"}
                </span>
              </button>
            ))}
          </div>
        </aside>
      </main>

      {!lesson && loadState === "ready" && (
        <div className="mx-auto max-w-5xl px-4 py-20 text-center text-slate-400">
          <Loader2 className="mx-auto h-5 w-5 animate-spin" />
        </div>
      )}

      <WordDetailCard words={hintWords.map((token) => ({ english: token.english, chinese: token.chinese }))} />

      <VideoSettingsPanel
        open={settingsOpen}
        tab={settingsTab}
        onTabChange={setSettingsTab}
        settings={settings}
        onChange={updateSettings}
        onClose={() => setSettingsOpen(false)}
        onReset={() => {
          updateSettings(DEFAULT_VIDEO_SETTINGS)
          const video = videoRef.current
          if (video) video.playbackRate = DEFAULT_VIDEO_SETTINGS.rate
        }}
        dark={settings.theme === "dark"}
      />
    </div>
  )
}
