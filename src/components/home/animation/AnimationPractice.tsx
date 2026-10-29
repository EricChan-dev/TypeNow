"use client"

/**
 * 动画跟练：边看视频边敲句子。
 *
 * ── 这个组件为什么是「视频从属于练习引擎」而不是「视频上叠一个输入框」──────
 *
 * 句乐部 v1.13.0 的更新日志里有一条「修视频分段暂停的兼容性问题」，这条日志
 * 暴露了它的骨架：视频是**按句切段**的 —— 播到这一句的 endMs 就停住，等你
 * 敲完，再播下一句。本组件照这个模型实现（`handleTimeUpdate` 里的 `>= endMs`
 * 判断就是那个「段」的边界）。
 *
 * 反过来做（视频连续播、输入框浮在上面）有两个死结：
 *   1. 画面比句子快。你在敲第 3 句时画面已经到第 7 句，视觉信息对不上你手上
 *      的动作，等于边看边分心。
 *   2. 无法定义「练到哪了」。连续播放没有「当前句」这个可持久化的位置，
 *      断点续看只能记时间戳，而时间戳落在一句话中间时，恢复出来是半句。
 *
 * 句子是唯一的数据单位：视频只给句子补了一对 {startMs, endMs}，于是
 * 「看」「听写」「中译英」共用同一条时间轴，切模式不需要重新对齐 ——
 * 这也是为什么时间轴挂在 sentences 表上（见 db/migrations/00062）。
 *
 * ── 与文本课练习页的关系 ────────────────────────────────────────────────
 *
 * 复用同一套 CSS 壳（`.practice-shell`）与同一套逐词输入交互，但**不复用**
 * 那个 6000 行的 DictationPractice 组件：它的模式分发是「把 main#practiceContent
 * 的内容整个换掉」的命令式写法，视频需要的是常驻的播放器 + 变化的练习区，
 * 塞进去会把两边都改脏。
 *
 * ── 播放器为什么要自己画控制条 ──────────────────────────────────────────
 *
 * 原生 controls 的进度条上无法挂「句子刻度点」，而句子级定位是这个功能的
 * 核心交互（点任意刻度 = 跳到那一句）。六档变速、三档复读、五个字幕开关也
 * 都没有原生对应物，所以整条控制栏自绘。
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react"

/** 接口下发的句子（只列本组件用到的字段）。 */
interface PracticeWord {
  english: string
  chinese?: string | null
  phonetic?: string | { uk?: string; us?: string } | null
  pos?: string
}

interface PracticeSentence {
  id: string
  english: string
  chinese: string
  words: PracticeWord[] | null
  startMs: number | null
  endMs: number | null
  sortOrder: number
}

interface LessonInfo {
  id: string
  title: string
  summary: string | null
  mediaUrl: string | null
  posterUrl: string | null
  durationMs: number | null
}

type Phase =
  /** 还没开始播，或播到了某句的段首等待播放 */
  | "idle"
  /** 正在播这一句 */
  | "playing"
  /** 这一句播完了，等用户敲 */
  | "typing"
  /** 全课练完 */
  | "finished"

/** 五档字幕开关。句乐部把这五个做成可拆脚手架：全开是零基础，只留英文是练听力。 */
interface SubtitleFlags {
  en: boolean
  zh: boolean
  phonetic: boolean
  pos: boolean
  definition: boolean
}

const PUNCT_ONLY = /^[^A-Za-z0-9'’\-]+$/

/** 六档变速：0.5 起步（启蒙动画语速对初学者仍偏快），2 倍封顶（再快听不清音素）。 */
const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2] as const

/** 三档复读：1 = 不复读，2 = 每句两遍，3 = 每句三遍。 */
const REPEATS = [1, 2, 3] as const

const DEFAULT_SUBS: SubtitleFlags = {
  en: true,
  zh: true,
  phonetic: false,
  pos: false,
  definition: false,
}

function fmtTime(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000))
  const m = Math.floor(total / 60)
  const s = total % 60
  return `${m}:${String(s).padStart(2, "0")}`
}

/** 去掉标点前后残留的比较用形式：大小写与首尾标点都不该影响判分。 */
function normalizeWord(text: string): string {
  return text.toLowerCase().replace(/^[^\w'’\-]+|[^\w'’\-]+$/g, "")
}

/** 词的音标既可能是字符串，也可能是 {uk,us} 两套；统一取一套显示。 */
function phoneticText(value: PracticeWord["phonetic"]): string {
  if (!value) return ""
  if (typeof value === "string") return value.trim()
  if (typeof value === "object") return (value.uk || value.us || "").trim()
  return ""
}

export function AnimationPractice({
  courseId,
  lessonId,
}: {
  courseId: string
  lessonId: string
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const stageRef = useRef<HTMLDivElement | null>(null)
  const inputRefs = useRef<Array<HTMLInputElement | null>>([])
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([])
  /** 本句已经播了几遍。放 ref 而不是 state：它在 timeupdate（每 250ms 一次）
   *  里读写，用 state 会拿到旧值，导致复读次数算错。 */
  const playCountRef = useRef(0)
  const hideTimerRef = useRef<number | null>(null)

  const [lesson, setLesson] = useState<LessonInfo | null>(null)
  const [sentences, setSentences] = useState<PracticeSentence[]>([])
  const [loadError, setLoadError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  const [index, setIndex] = useState(0)
  const [phase, setPhase] = useState<Phase>("idle")
  const [playing, setPlaying] = useState(false)
  const [positionMs, setPositionMs] = useState(0)

  /** 每个输入框的当前内容；长度与当前句的词数一致。 */
  const [drafts, setDrafts] = useState<string[]>([])
  /** 每个词是否已确认正确。 */
  const [solved, setSolved] = useState<boolean[]>([])
  /** 当前应该聚焦的词下标。 */
  const [cursor, setCursor] = useState(0)
  /** 本句敲错的次数，用于定档 Perfect / Good / Keep trying。 */
  const [mistakes, setMistakes] = useState(0)
  const [result, setResult] = useState<null | { text: string; tone: string }>(null)

  const [subs, setSubs] = useState<SubtitleFlags>(DEFAULT_SUBS)
  const [speed, setSpeed] = useState<number>(1)
  const [repeat, setRepeat] = useState<number>(1)
  const [volume, setVolume] = useState(1)
  const [muted, setMuted] = useState(false)
  const [fullscreen, setFullscreen] = useState(false)
  const [controlsVisible, setControlsVisible] = useState(true)
  /** 打开中的下拉菜单：'speed' | 'repeat' | 'subs' | null */
  const [menu, setMenu] = useState<null | "speed" | "repeat" | "subs">(null)
  /** 点词弹出的释义卡；anchor 是相对 stage 的像素坐标。 */
  const [popover, setPopover] = useState<null | {
    word: string
    phonetic: string
    pos: string
    definition: string
    x: number
    y: number
  }>(null)

  /** 已练完（敲过）的句子下标集合 —— 句子列表里用来置灰。 */
  const [done, setDone] = useState<Set<number>>(new Set())

  const current = sentences[index] as PracticeSentence | undefined

  /** 当前句的词表：标点自成一项，且不要求输入。 */
  const tokens = useMemo(() => {
    if (!current) return [] as Array<{ text: string; typeable: boolean; word: PracticeWord | null }>
    const fromData = current.words?.length ? current.words : null
    if (fromData) {
      return fromData.map((w) => ({
        text: w.english,
        typeable: !PUNCT_ONLY.test(w.english),
        word: w,
      }))
    }
    return current.english
      .split(/\s+/)
      .filter(Boolean)
      .map((text) => ({ text, typeable: !PUNCT_ONLY.test(text), word: null }))
  }, [current])

  // ─── 载入数据 ───────────────────────────────────────────────────────────
  useEffect(() => {
    let cancelled = false
    async function load() {
      setLoading(true)
      setLoadError(null)
      try {
        // 顺序必须**按时间轴**，不能走练习页那套「课时内混排」：
        // 混排是给文本课防「背下一句」用的，视频课拿混排会直接播错句子。
        const [sentRes, lessonRes] = await Promise.all([
          fetch(`/api/courses/sentences?lessonId=${encodeURIComponent(lessonId)}&order=sequence`),
          fetch(`/api/courses/${encodeURIComponent(courseId)}/lessons`),
        ])
        const sentJson = await sentRes.json()
        if (!sentRes.ok) {
          if (!cancelled) setLoadError(sentJson?.error ?? "加载句子失败")
          return
        }
        const lessonJson = await lessonRes.json()
        const rows = (sentJson.sentences ?? []) as PracticeSentence[]
        const found = ((lessonJson.data ?? []) as LessonInfo[]).find((l) => l.id === lessonId) ?? null

        if (cancelled) return
        setSentences(rows.filter((s) => s.startMs != null && s.endMs != null))
        setLesson(found)
      } catch {
        if (!cancelled) setLoadError("网络异常，请刷新重试")
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    load()
    return () => {
      cancelled = true
    }
  }, [courseId, lessonId])

  // ─── 每换一句：重置输入状态与复读计数 ───────────────────────────────────
  useEffect(() => {
    if (!current) return
    const initial = tokens.map(() => "")
    setDrafts(initial)
    setSolved(tokens.map((t) => !t.typeable))
    setMistakes(0)
    setResult(null)
    playCountRef.current = 0
    // 光标落到第一个需要输入的词上
    const firstTypeable = tokens.findIndex((t) => t.typeable)
    setCursor(firstTypeable === -1 ? 0 : firstTypeable)
  }, [index, current, tokens])

  // ─── 光标跟随：输入框永远是「当前该敲的那个」在聚焦 ─────────────────────
  useEffect(() => {
    if (phase !== "typing") return
    const el = inputRefs.current[cursor]
    if (el && document.activeElement !== el) el.focus()
  }, [cursor, phase, index])

  // ─── 视频属性同步 ───────────────────────────────────────────────────────
  useEffect(() => {
    const video = videoRef.current
    if (!video) return
    video.playbackRate = speed
  }, [speed, index])

  useEffect(() => {
    const video = videoRef.current
    if (!video) return
    video.volume = volume
    video.muted = muted
  }, [volume, muted, index])

  // ─── 视频：播到段尾就停（或按复读设置重播）────────────────────────────
  const handleTimeUpdate = useCallback(() => {
    const video = videoRef.current
    if (!video || !current || current.endMs == null) return
    setPositionMs(video.currentTime * 1000)
    if (phase !== "playing") return

    if (video.currentTime * 1000 >= current.endMs) {
      // 复读：这一句还没播够遍数就回到段首重来。句乐部的「每句 2/3 遍」
      // 就是这个语义 —— 同一句连听几遍再敲，而不是整段循环。
      if (playCountRef.current + 1 < repeat) {
        playCountRef.current += 1
        video.currentTime = (current.startMs ?? 0) / 1000
        return
      }
      // 停在这一句的**段尾**，而不是继续播。这是「边看边敲」成立的前提：
      // 画面与你要敲的句子永远对得上。
      video.pause()
      setPlaying(false)
      setPhase("typing")
    }
  }, [current, phase, repeat])

  // ─── 播放控制 ───────────────────────────────────────────────────────────
  const startPlayback = useCallback(() => {
    const video = videoRef.current
    if (!video) return
    void video.play().catch(() => {
      // 浏览器可能因为「没有用户手势」拒绝自动播放（尤其是恢复页面进度时）。
      // 这不是错误，退化成「等用户按播放」即可，不要弹提示。
      setPlaying(false)
      setPhase("idle")
    })
    setPlaying(true)
    setPhase("playing")
  }, [])

  const seekToSentence = useCallback(
    (nextIndex: number, autoplay = true) => {
      const video = videoRef.current
      const target = sentences[nextIndex]
      if (!video || !target || target.startMs == null) return
      video.currentTime = target.startMs / 1000
      setPositionMs(target.startMs)
      setIndex(nextIndex)
      playCountRef.current = 0
      setPopover(null)
      if (autoplay) {
        startPlayback()
      } else {
        setPlaying(false)
        setPhase("idle")
      }
    },
    [sentences, startPlayback],
  )

  const togglePlay = useCallback(() => {
    const video = videoRef.current
    if (!video || !current) return
    if (video.paused) {
      // 已经在本句段尾（敲完了但还没进入下一句）时，按播放应该从头重播本句，
      // 否则会立刻又触发段尾暂停，看起来像「按了没反应」。
      if (current.endMs != null && video.currentTime * 1000 >= current.endMs) {
        video.currentTime = (current.startMs ?? 0) / 1000
        playCountRef.current = 0
      }
      startPlayback()
    } else {
      video.pause()
      setPlaying(false)
      // 手动暂停不算「段播完」，所以要区分：暂停后仍然可以敲（用户可能想
      // 只看不听、或者倒回去看）。这里统一进 typing，把控制权交给用户。
      setPhase("typing")
    }
  }, [current, startPlayback])

  /** 重播本句（不影响复读计数，语义是「我没听清，再来一遍」）。 */
  const replaySentence = useCallback(() => {
    const video = videoRef.current
    if (!video || !current) return
    video.currentTime = (current.startMs ?? 0) / 1000
    playCountRef.current = 0
    startPlayback()
  }, [current, startPlayback])

  // ─── 全屏 ───────────────────────────────────────────────────────────────
  const toggleFullscreen = useCallback(() => {
    const stage = stageRef.current
    if (!stage) return
    if (document.fullscreenElement) {
      void document.exitFullscreen()
    } else {
      void stage.requestFullscreen?.().catch(() => {
        // 某些浏览器/嵌入环境禁止全屏，静默忽略
      })
    }
  }, [])

  useEffect(() => {
    function onChange() {
      const on = document.fullscreenElement != null
      setFullscreen(on)
      setControlsVisible(true)
    }
    document.addEventListener("fullscreenchange", onChange)
    return () => document.removeEventListener("fullscreenchange", onChange)
  }, [])

  // 全屏下鼠标静止 2.5 秒就把控制条收起来 —— 否则悬在画面上挡字幕。
  const bumpControls = useCallback(() => {
    setControlsVisible(true)
    if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current)
    hideTimerRef.current = window.setTimeout(() => {
      if (document.fullscreenElement) setControlsVisible(false)
    }, 2500)
  }, [])

  useEffect(() => {
    return () => {
      if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current)
    }
  }, [])

  // ─── 键盘：空格播放/暂停、左右切句、F 全屏 ──────────────────────────────
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null
      const inInput = target?.tagName === "INPUT" || target?.tagName === "TEXTAREA"
      if (inInput) return

      if (e.key === " ") {
        e.preventDefault()
        togglePlay()
        return
      }
      if (e.key === "f" || e.key === "F") {
        e.preventDefault()
        toggleFullscreen()
      } else if (e.key === "r" || e.key === "R") {
        e.preventDefault()
        replaySentence()
      } else if (e.key === "Escape") {
        setPopover(null)
        setMenu(null)
      } else if (e.key === "ArrowRight") {
        e.preventDefault()
        if (index < sentences.length - 1) seekToSentence(index + 1)
      } else if (e.key === "ArrowLeft") {
        e.preventDefault()
        if (index > 0) seekToSentence(index - 1)
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [togglePlay, index, sentences.length, seekToSentence, toggleFullscreen, replaySentence])

  // ─── 句子列表跟随当前句 ─────────────────────────────────────────────────
  useEffect(() => {
    const el = itemRefs.current[index]
    el?.scrollIntoView({ block: "nearest", behavior: "smooth" })
  }, [index])

  // ─── 逐词输入 ───────────────────────────────────────────────────────────
  const finishSentence = useCallback(
    (mistakeCount: number) => {
      const tone = mistakeCount === 0 ? "perfect" : mistakeCount <= 2 ? "good" : "keep"
      const text = mistakeCount === 0 ? "Perfect" : mistakeCount <= 2 ? "Good" : "Keep trying"
      setResult({ text, tone })
      setPhase("typing")
      setDone((prev) => new Set(prev).add(index))
      // 敲完后自动播下一句。留 800ms 让人看见结果 —— 和文本课练习页的
      // 0.5 秒同量级，但视频还要多等一点：下一句一开播就有声音，
      // 太快会盖住「Perfect」的反馈。
      window.setTimeout(() => {
        if (index < sentences.length - 1) {
          seekToSentence(index + 1, true)
        } else {
          setPhase("finished")
        }
      }, 800)
    },
    [index, sentences.length, seekToSentence],
  )

  const commitWord = useCallback(
    (at: number, raw: string) => {
      const expected = tokens[at]
      if (!expected || !expected.typeable) return
      const typed = normalizeWord(raw)
      const want = normalizeWord(expected.text)
      if (!typed) return

      if (typed !== want) {
        setMistakes((m) => m + 1)
        // 不清空输入：让用户看到自己打错的内容再改，比「打错就吞掉」更友好
        return
      }

      // 先在**本地**推进一份 solved，再据此决定「下一个该敲的词」——
      // 不能读 setSolved 之后的 state（同一次事件里读不到新值），
      // 否则最后一个词敲完时 findIndex 还会找到它自己，永远进不了下一句。
      const nextSolved = [...solved]
      nextSolved[at] = true
      setSolved(nextSolved)
      setDrafts((prev) => {
        const next = [...prev]
        next[at] = expected.text
        return next
      })

      const remaining = tokens.findIndex((t, i) => t.typeable && !nextSolved[i])
      if (remaining === -1) {
        finishSentence(mistakes)
      } else {
        setCursor(remaining)
      }
    },
    [tokens, solved, mistakes, finishSentence],
  )

  const handleInputKeyDown = useCallback(
    (at: number) => (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === " " || e.key === "Enter") {
        e.preventDefault()
        commitWord(at, e.currentTarget.value)
      } else if (e.key === "Backspace" && e.currentTarget.value === "" && at > 0) {
        // 空输入框上退格 = 回到上一个词继续改
        e.preventDefault()
        setCursor((c) => Math.max(0, c - 1))
      }
    },
    [commitWord],
  )

  // ─── 点字幕里的词：停下来查义 ───────────────────────────────────────────
  const openWordCard = useCallback(
    (tokenIndex: number, event: React.MouseEvent<HTMLSpanElement>) => {
      const token = tokens[tokenIndex]
      const word = token?.word
      // 标点没有词义可查，不弹卡
      if (!word || PUNCT_ONLY.test(word.english)) return
      const video = videoRef.current
      if (video && !video.paused) {
        video.pause()
        setPlaying(false)
        setPhase("typing")
      }
      const stage = stageRef.current
      const rect = stage?.getBoundingClientRect()
      const box = event.currentTarget.getBoundingClientRect()
      setPopover({
        word: word.english,
        phonetic: phoneticText(word.phonetic),
        pos: word.pos ?? "",
        definition: word.chinese ?? "",
        x: rect ? box.left - rect.left + box.width / 2 : 0,
        y: rect ? box.top - rect.top : 0,
      })
    },
    [tokens],
  )

  // ─── 断点续看 ───────────────────────────────────────────────────────────
  const STORAGE_KEY = `anim_pos_${lessonId}`
  const SUBS_KEY = `anim_subs_${lessonId}`
  const RATE_KEY = `anim_rate_${lessonId}`

  useEffect(() => {
    if (sentences.length === 0) return
    const saved = Number(window.localStorage.getItem(STORAGE_KEY) ?? "0")
    if (Number.isFinite(saved) && saved > 0 && saved < sentences.length) {
      // 只恢复位置，不自动播放：没经过用户手势的 autoplay 会被浏览器拦掉，
      // 拦掉后画面停在黑帧上，看起来像坏了。
      seekToSentence(saved, false)
    }
    // 只在数据首次就绪时恢复一次
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sentences.length])

  useEffect(() => {
    if (sentences.length === 0) return
    window.localStorage.setItem(STORAGE_KEY, String(index))
  }, [index, sentences.length, STORAGE_KEY])

  // 字幕开关、变速、复读都是「看片偏好」，跨句保持、跨访问保持
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(SUBS_KEY)
      if (raw) setSubs({ ...DEFAULT_SUBS, ...(JSON.parse(raw) as Partial<SubtitleFlags>) })
      const rate = Number(window.localStorage.getItem(RATE_KEY) ?? "0")
      if (SPEEDS.includes(rate as (typeof SPEEDS)[number])) setSpeed(rate)
    } catch {
      // 坏数据就当没有
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    try {
      window.localStorage.setItem(SUBS_KEY, JSON.stringify(subs))
      window.localStorage.setItem(RATE_KEY, String(speed))
    } catch {
      // 隐私模式下写不进去，忽略
    }
  }, [subs, speed, SUBS_KEY, RATE_KEY])

  // ─── 渲染 ───────────────────────────────────────────────────────────────
  if (loading) {
    return (
      <div className="anim-root">
        <div className="anim-hint">正在载入视频课…</div>
      </div>
    )
  }

  if (loadError) {
    return (
      <div className="anim-root">
        <div className="anim-hint">{loadError}</div>
      </div>
    )
  }

  if (!lesson || sentences.length === 0) {
    return (
      <div className="anim-root">
        <div className="anim-hint">
          这一课还没有可跟练的视频或句子。请确认已在后台导入该集的媒体与时间轴。
        </div>
      </div>
    )
  }

  const totalMs = lesson.durationMs ?? sentences[sentences.length - 1].endMs ?? 0
  const progress = totalMs > 0 ? Math.min(100, (positionMs / totalMs) * 100) : 0
  const solvedAll = tokens.length > 0 && tokens.every((t, i) => !t.typeable || solved[i])

  /** 任何字幕层开着才需要字幕容器 */
  const anySub = subs.en || subs.zh || subs.phonetic || subs.pos || subs.definition

  return (
    <div className="anim-root">
      <div className="anim-main">
        {/* 视频 + 自绘控制条 + 字幕层 */}
        <div
          className={
            "anim-stage" +
            (fullscreen ? " is-fullscreen" : "") +
            (fullscreen && !controlsVisible ? " controls-hidden" : "")
          }
          ref={stageRef}
          onMouseMove={bumpControls}
          onClick={() => {
            // 点画面空白处 = 播放/暂停（YouTube 的心智模型），点在控件上不算
            setMenu(null)
            if (popover) {
              setPopover(null)
              return
            }
            togglePlay()
          }}
        >
          <video
            ref={videoRef}
            src={lesson.mediaUrl ?? undefined}
            poster={lesson.posterUrl ?? undefined}
            preload="metadata"
            playsInline
            onTimeUpdate={handleTimeUpdate}
            onEnded={() => {
              setPlaying(false)
              setPhase("finished")
            }}
            onPause={() => setPlaying(false)}
            onPlay={() => setPlaying(true)}
          />

          {/* 字幕层：五个开关各自独立，点词弹卡。
              整层不吃指针事件，只有词本身吃 —— 否则点空白处点不到视频。 */}
          {current && anySub && (
            <div className="anim-caption" onClick={(e) => e.stopPropagation()}>
              <div className="anim-caption-line anim-caption-en">
                {tokens.map((t, i) => {
                  const word = t.word
                  const showPhonetic = subs.phonetic && (word?.phonetic ?? null)
                  const showPos = subs.pos && word?.pos
                  const showDef = subs.definition && word?.chinese
                  return (
                    <span
                      key={`${current.id}-w${i}`}
                      className={
                        "anim-caption-word" +
                        (solved[i] ? " is-done" : "") +
                        (i === cursor && phase === "typing" ? " is-current" : "") +
                        (word && !PUNCT_ONLY.test(t.text) ? " is-clickable" : "")
                      }
                      onClick={(e) => {
                        if (!word || PUNCT_ONLY.test(t.text)) return
                        openWordCard(i, e)
                      }}
                    >
                      {showPhonetic && (
                        <span className="anim-word-phonetic">{phoneticText(word!.phonetic)}</span>
                      )}
                      <span className="anim-word-text">{t.text}</span>
                      {showPos && <span className="anim-word-pos">{word!.pos}</span>}
                      {showDef && <span className="anim-word-def">{word!.chinese}</span>}
                    </span>
                  )
                })}
                {!subs.en && <span className="anim-caption-ghost">字幕已关闭</span>}
              </div>
              {subs.zh && <div className="anim-caption-line anim-caption-zh">{current.chinese}</div>}
            </div>
          )}

          {/* 词卡 */}
          {popover && (
            <div
              className="anim-wordcard"
              style={{ left: popover.x, top: popover.y }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="anim-wordcard-head">
                <strong>{popover.word}</strong>
                {popover.phonetic && <span className="anim-wordcard-ph">{popover.phonetic}</span>}
                {popover.pos && <span className="anim-wordcard-pos">{popover.pos}</span>}
              </div>
              {popover.definition && <div className="anim-wordcard-def">{popover.definition}</div>}
              <button className="anim-wordcard-close" onClick={() => setPopover(null)}>
                知道了
              </button>
            </div>
          )}

          {/* 控制条 */}
          <div className="anim-bar" onClick={(e) => e.stopPropagation()}>
            <button className="anim-btn" onClick={() => seekToSentence(Math.max(0, index - 1))} title="上一句（←）">
              ⏮
            </button>
            <button className="anim-btn anim-btn-play" onClick={togglePlay} title="播放 / 暂停（空格）">
              {playing ? "⏸" : "▶"}
            </button>
            <button
              className="anim-btn"
              onClick={() => seekToSentence(Math.min(sentences.length - 1, index + 1))}
              title="下一句（→）"
            >
              ⏭
            </button>
            <button className="anim-btn" onClick={replaySentence} title="重播本句（R）">
              ↻
            </button>

            <span className="anim-counter">
              {index + 1} / {sentences.length}
            </span>

            <div
              className="anim-track"
              onClick={(e) => {
                // 拖动到任意位置：换算成该位置所属的句子，而不是裸 seek ——
                // 裸 seek 会让「当前句」指向一句已经播过的句子，输入区与画面对不上。
                const rect = e.currentTarget.getBoundingClientRect()
                const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width))
                const at = totalMs * ratio
                const target = sentences.findIndex((s) => (s.endMs ?? 0) >= at)
                seekToSentence(target === -1 ? sentences.length - 1 : target)
              }}
            >
              <div className="anim-track-rail" />
              <div className="anim-track-fill" style={{ width: `${progress}%` }} />
              {sentences.map((s, i) => {
                const left = totalMs > 0 ? ((s.startMs ?? 0) / totalMs) * 100 : 0
                return (
                  <div
                    key={s.id}
                    className={
                      "anim-tick" + (i === index ? " is-current" : done.has(i) ? " is-done" : "")
                    }
                    style={{ left: `${left}%` }}
                  />
                )
              })}
            </div>

            <span className="anim-time">
              {fmtTime(positionMs)} / {fmtTime(totalMs)}
            </span>

            <button
              className="anim-btn anim-btn-text"
              aria-pressed={subs.en || subs.zh || subs.phonetic || subs.pos || subs.definition}
              onClick={() => setMenu((m) => (m === "subs" ? null : "subs"))}
              title="字幕设置"
            >
              字幕
            </button>

            <button
              className="anim-btn anim-btn-text"
              onClick={() => setMenu((m) => (m === "speed" ? null : "speed"))}
              title="播放速度"
            >
              {speed}×
            </button>

            <button
              className="anim-btn anim-btn-text"
              onClick={() => setMenu((m) => (m === "repeat" ? null : "repeat"))}
              title="句子复读"
            >
              {repeat === 1 ? "不复读" : `${repeat} 遍`}
            </button>

            <button
              className="anim-btn"
              onClick={() => setMuted((v) => !v)}
              title={muted ? "取消静音" : "静音"}
            >
              {muted || volume === 0 ? "🔇" : "🔊"}
            </button>
            <input
              className="anim-volume"
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={muted ? 0 : volume}
              onChange={(e) => {
                const v = Number(e.target.value)
                setVolume(v)
                setMuted(v === 0)
              }}
              title="音量"
            />

            <button className="anim-btn" onClick={toggleFullscreen} title="全屏（F）">
              {fullscreen ? "⤢" : "⛶"}
            </button>
          </div>

          {/* 控制条上方的浮层菜单 */}
          {menu && (
            <div className="anim-menu" onClick={(e) => e.stopPropagation()}>
              {menu === "speed" && (
                <>
                  <div className="anim-menu-title">播放速度</div>
                  {SPEEDS.map((s) => (
                    <button
                      key={s}
                      className={"anim-menu-item" + (s === speed ? " is-active" : "")}
                      onClick={() => {
                        setSpeed(s)
                        setMenu(null)
                      }}
                    >
                      {s}×
                    </button>
                  ))}
                </>
              )}
              {menu === "repeat" && (
                <>
                  <div className="anim-menu-title">句子复读</div>
                  {REPEATS.map((r) => (
                    <button
                      key={r}
                      className={"anim-menu-item" + (r === repeat ? " is-active" : "")}
                      onClick={() => {
                        setRepeat(r)
                        playCountRef.current = 0
                        setMenu(null)
                      }}
                    >
                      {r === 1 ? "不复读" : `每句 ${r} 遍`}
                    </button>
                  ))}
                </>
              )}
              {menu === "subs" && (
                <>
                  <div className="anim-menu-title">字幕</div>
                  {(
                    [
                      ["en", "英文原文"],
                      ["zh", "中文翻译"],
                      ["phonetic", "音标"],
                      ["pos", "词性"],
                      ["definition", "词义"],
                    ] as Array<[keyof SubtitleFlags, string]>
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      className={"anim-menu-item" + (subs[key] ? " is-active" : "")}
                      onClick={() => setSubs((s) => ({ ...s, [key]: !s[key] }))}
                    >
                      <span className="anim-menu-check">{subs[key] ? "✓" : ""}</span>
                      {label}
                    </button>
                  ))}
                </>
              )}
            </div>
          )}
        </div>

        {/* 练习区 */}
        <div className="anim-drill">
          <div className="anim-sentence-index">
            第 {index + 1} / {sentences.length} 句
            {phase === "finished" && " · 全课完成 🎉"}
          </div>

          {phase !== "typing" ? (
            <div className="anim-hint">
              {phase === "playing" ? "正在播放这一句…播完就停，然后把它敲出来" : "按空格开始播放"}
            </div>
          ) : (
            <>
              <div className="chinese-prompt">{current?.chinese}</div>
              <div className="input-slots-container">
                {tokens.map((t, i) =>
                  t.typeable ? (
                    <span
                      className={"word-input-wrapper" + (solved[i] ? " solved" : "")}
                      key={`${current?.id}-in${i}`}
                    >
                      <input
                        ref={(el) => {
                          inputRefs.current[i] = el
                        }}
                        className={"word-input" + (solved[i] ? " correct" : "")}
                        value={drafts[i] ?? ""}
                        readOnly={solved[i]}
                        autoComplete="off"
                        autoCapitalize="off"
                        spellCheck={false}
                        onChange={(e) => {
                          if (solved[i]) return
                          const next = [...drafts]
                          next[i] = e.target.value
                          setDrafts(next)
                        }}
                        onKeyDown={handleInputKeyDown(i)}
                      />
                    </span>
                  ) : (
                    // 标点不要求输入，但要在句子里占位 —— 否则「敲出来的句子」
                    // 和「屏幕上的句子」形对不上，用户会以为自己漏打了。
                    <span className="slot-punct" key={`${current?.id}-p${i}`}>
                      {t.text}
                    </span>
                  ),
                )}
              </div>

              {result && (
                <div className={`anim-result is-${result.tone}`}>
                  {result.text}
                  {solvedAll && <span className="anim-hint"> · {current?.english}</span>}
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* 句子列表 */}
      <div className="anim-list">
        <div className="anim-list-title">
          <span>{lesson.title}</span>
          <span>
            {done.size}/{sentences.length}
          </span>
        </div>
        {sentences.map((s, i) => (
          <button
            key={s.id}
            ref={(el) => {
              itemRefs.current[i] = el
            }}
            className={
              "anim-item" + (i === index ? " is-current" : "") + (done.has(i) ? " is-done" : "")
            }
            onClick={() => seekToSentence(i)}
          >
            <span className="anim-item-time">{fmtTime(s.startMs ?? 0)}</span>
            <span>
              <span className="anim-item-en">{s.english}</span>
              <br />
              <span className="anim-item-zh">{s.chinese}</span>
            </span>
          </button>
        ))}
      </div>
    </div>
  )
}
