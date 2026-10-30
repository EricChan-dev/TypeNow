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

import Link from "next/link"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { blobToEvaluateWavBase64, pickMimeType, requestEvaluate } from "@/lib/recorder"
import {
  VIDEO_MODE_LABELS,
  modeUsesTyping,
  type VideoPracticeMode,
} from "@/lib/video-practice-mode"
import { PracticeLoading } from "@/components/home/learn/PracticeLoading"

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
  /** 这一句播完了，等用户敲（中译英 / 听写） */
  | "typing"
  /** 这一句播完了，等用户跟读（跟读模式） */
  | "shadowing"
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

/**
 * 空格规则：英文排版不是「每个词一个空格」。
 *
 * 句子是按词切好下发的，逐词拼回去时若一律补空格，就会出现
 * `Chapter 1 : The Monkey`、`time , a rock` 这种脏排版 —— 句乐部那边是
 * 直接输出原文，标点紧贴前词。所以只在这两处补：
 *   · 下一个词是标点 → 不补（标点黏在前词右边）
 *   · 当前词是左括号 / 左引号 → 不补（`"Find out` 而不是 `" Find out`）
 */
const NO_SPACE_BEFORE = /^[,.;:!?%)\]}"”’…]+$/
const NO_SPACE_AFTER = /^[(\[{““‘]+$/

function needsSpace(current: string, next: string | null | undefined): boolean {
  if (!next) return false
  if (NO_SPACE_BEFORE.test(next)) return false
  if (NO_SPACE_AFTER.test(current)) return false
  return true
}

/** 六档变速：0.5 起步（启蒙动画语速对初学者仍偏快），2 倍封顶（再快听不清音素）。 */
const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2] as const

/** 三档复读：1 = 不复读，2 = 每句两遍，3 = 每句三遍。 */
const REPEATS = [1, 2, 3] as const

/** 快捷键说明（顶栏 ⌨ 弹出来的那一屏）。 */
const KEYS: Array<[string, string]> = [
  ["空格", "播放 / 暂停"],
  ["←", "上一句"],
  ["→", "下一句"],
  ["R", "重播本句"],
  ["F", "全屏"],
  ["M", "静音"],
  ["Esc", "关掉浮层"],
]

const DEFAULT_SUBS: SubtitleFlags = {
  // 句乐部观看模式默认全开（音标 / 词性 / 释义都在）。磨语感时这些就是主要信息，
  // 藏起来等于只剩一行英文字幕。用户手动关掉的开关仍走 localStorage。
  en: true,
  zh: true,
  phonetic: true,
  pos: true,
  definition: true,
}

function fmtTime(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000))
  const m = Math.floor(total / 60)
  const s = total % 60
  return `${m}:${String(s).padStart(2, "0")}`
}

/**
 * 输入格宽度按词长给：`a` 不该和 `beginning` 一样宽。
 * 上限 14ch 是给 `characteristically` 这种长词留的余量，再多就该换行了。
 */
function wordWidth(word: string): string {
  const chars = Array.from(word).length
  return `${Math.min(14, Math.max(3, chars)) + 1.5}ch`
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
  courseTitle,
  mode,
}: {
  courseId: string
  lessonId: string
  /** 课程名，用于顶栏返回按钮；缺省时只显示课时名 */
  courseTitle?: string
  /** 这次练哪种模式，由详情页的模式选择框决定，见 lib/video-practice-mode。 */
  mode: VideoPracticeMode
}) {
  /** 中译英 / 听写要走逐词输入；观看与跟读不走。 */
  const typingMode = modeUsesTyping(mode)
  /** 观看模式是**连续播放**：不按句停，停下来只因为用户自己按了暂停。 */
  const isWatch = mode === "watch"
  const isShadow = mode === "shadowing"
  /**
   * 画面上那层字幕给不给看。
   * 只有「看」和「跟读」需要原文：中译英的英文是答案，听写的原文是答案，
   * 提前显示就等于把题目答案印在卷面上。
   */
  const captionAllowed = isWatch || isShadow
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const stageRef = useRef<HTMLDivElement | null>(null)
  /** 全屏的目标是「视频 + 控制条」这一整块，而不是只有画面 —— 句乐部全屏时
   *  控制条还在（静止 2.5 秒才淡出），只把 video 推进全屏就没有控制条了。 */
  const mainRef = useRef<HTMLDivElement | null>(null)
  /* 句乐部是「整句一个透明 input」接键盘输入，词槽只负责显示。
   * 每词一个 input 在手机上每跳一格就重新弹一次键盘，画面会被顶掉。 */
  const typeRef = useRef<HTMLInputElement | null>(null)
  const itemRefs = useRef<Array<HTMLElement | null>>([])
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
  /** 打开中的下拉菜单：'speed' | 'repeat' | 'subs' | 'keys' | null */
  const [menu, setMenu] = useState<null | "speed" | "repeat" | "subs" | "keys">(null)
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
  /* 手机上句子列表不占页面，收成抽屉：点右上角「句」才拉出来 */
  const [panelOpen, setPanelOpen] = useState(false)

  /** 打字类模式先停在「准备好了吗？点我开始」——句乐部也这样开局：
   *  一进来就自动播、输入框已经在闪，用户还没反应过来。 */
  const [started, setStarted] = useState(false)
  /** 底部「学习时长」；只在开始后计时，暂停也算在用。 */
  const [elapsedMs, setElapsedMs] = useState(0)
  /** 底部「连击积分」：连续几句零失误。 */
  const [combo, setCombo] = useState(0)

  /** 跟读模式的录音机状态：待录 → 录中 → 评分中。 */
  const [recState, setRecState] = useState<"idle" | "recording" | "working">("idle")
  /** 跟读评分结果。`score < 0` 表示没评成（无权限 / 服务异常），文案已备好。 */
  const [shadowResult, setShadowResult] = useState<null | { score: number; comment: string }>(null)
  const recorderRef = useRef<MediaRecorder | null>(null)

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
    // 换句就清掉上一句的跟读结果，否则新句子下面挂着旧分数，像是已经读过。
    setShadowResult(null)
    setRecState("idle")
    playCountRef.current = 0
    // 光标落到第一个需要输入的词上
    const firstTypeable = tokens.findIndex((t) => t.typeable)
    setCursor(firstTypeable === -1 ? 0 : firstTypeable)
  }, [index, current, tokens])

  // ─── 光标跟随：那唯一的输入框始终聚焦，敲哪个词由 cursor 决定 ───────────
  // 换词时**手动**清空输入框再聚焦。之前是给 input 挂 key={cursor} 让它重挂，
  // 重挂等于换了一个 DOM 节点：焦点回到 body，第二个词敲下去没有任何反应。
  const lastCursorRef = useRef<number | null>(null)
  useEffect(() => {
    if (phase !== "typing") return
    const el = typeRef.current
    if (!el) return
    if (lastCursorRef.current !== cursor) {
      el.value = drafts[cursor] ?? ""
      lastCursorRef.current = cursor
    }
    if (document.activeElement !== el) el.focus()
  }, [cursor, phase, index, drafts])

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

      // 观看模式：**不停**。它的产品语义就是「连续看完、磨语感」，
      // 按句停会让你在每句话的缝里等一次点击，一集看下来像在打点。
      // 这里只把句子指针往前推（右栏高亮与进度刻度靠它），画面继续播。
      if (isWatch) {
        playCountRef.current = 0
        if (index < sentences.length - 1) {
          setIndex(index + 1)
          return
        }
        video.pause()
        setPlaying(false)
        setPhase("finished")
        return
      }

      // 其余三种模式都要停在段尾：这是「边看边练」成立的前提 ——
      // 画面与你要处理的那句永远对得上。
      video.pause()
      setPlaying(false)
      setPhase(isShadow ? "shadowing" : "typing")
    }
  }, [current, phase, repeat, isWatch, isShadow, index, sentences.length])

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

  // ─── 跟读：录一段 → 有道评测 → 出分 ─────────────────────────────────────
  /**
   * 提交录音去评分。
   *
   * 复用文本课那套：`lib/recorder` 的 `blobToEvaluateWavBase64` 转 wav →
   * `requestEvaluate` 打 `/api/youdao/evaluate`（额度、扣钻、落库都在那个路由里）。
   * `sentenceId` 传本句 id —— 路由只认它来决定分数挂在哪个练习项上，而且会
   * 按 `baseSentenceId(id) === id` 校验，视频课的句子 id 是裸 uuid，正好合法。
   */
  const submitRecording = useCallback(
    async (blob: Blob, sentence: PracticeSentence) => {
      setRecState("working")
      try {
        const wav = await blobToEvaluateWavBase64(blob)
        const controller = new AbortController()
        const outcome = await requestEvaluate(wav, sentence.english, sentence.id, controller.signal)
        if (outcome.ok) {
          const data = outcome.data as { score?: number | null; comment?: string | null }
          const score = typeof data.score === "number" ? Math.round(data.score) : -1
          setShadowResult({ score, comment: data.comment ?? "" })
          if (score >= 0) setDone((prev) => new Set(prev).add(sentences.indexOf(sentence)))
        } else {
          // 路由已经区分了「额度用完 / 服务未配置 / 超时」，之前一律吞成
          // 「服务暂时不可用」，连额度用完的人都以为是系统坏了。
          const payload = outcome.payload as { error?: string; code?: string } | null
          const reason =
            payload?.code === "quota_exhausted"
              ? "今天的评测次数用完了，可以直接下一句"
              : (payload?.error ?? "评分服务暂时不可用，可以直接下一句")
          setShadowResult({ score: -1, comment: reason })
        }
      } catch {
        setShadowResult({ score: -1, comment: "录音处理失败，请再试一次" })
      } finally {
        setRecState("idle")
      }
    },
    [sentences],
  )

  const toggleRecord = useCallback(async () => {
    if (recState === "working" || !current) return
    // 正在录 → 停止（onstop 里走评分）
    if (recState === "recording") {
      recorderRef.current?.stop()
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const mime = pickMimeType()
      const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined)
      const chunks: Blob[] = []
      const target = current
      rec.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data)
      }
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop())
        recorderRef.current = null
        void submitRecording(new Blob(chunks, { type: mime ?? "audio/webm" }), target)
      }
      recorderRef.current = rec
      rec.start()
      setShadowResult(null)
      setRecState("recording")
    } catch {
      setShadowResult({
        score: -1,
        comment: "拿不到麦克风权限：在地址栏允许麦克风后再点一次",
      })
    }
  }, [recState, current, submitRecording])

  // 组件卸载时把麦克风关掉，否则录音指示灯会一直亮着
  useEffect(() => {
    return () => {
      recorderRef.current?.stream.getTracks().forEach((t) => t.stop())
    }
  }, [])


  const toggleFullscreen = useCallback(() => {
    const target = mainRef.current
    if (!target) return
    if (document.fullscreenElement) {
      void document.exitFullscreen()
    } else {
      void target.requestFullscreen?.().catch(() => {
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
      } else if (e.key === "m" || e.key === "M") {
        e.preventDefault()
        setMuted((v) => !v)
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
  // 学习时长：开始后才走，离开页面自然停（这个页面的时长只用于当场显示）。
  useEffect(() => {
    if (!started) return
    const timer = window.setInterval(() => setElapsedMs((v) => v + 1000), 1000)
    return () => window.clearInterval(timer)
  }, [started])

  const finishSentence = useCallback(
    (mistakeCount: number) => {
      const tone = mistakeCount === 0 ? "perfect" : mistakeCount <= 2 ? "good" : "keep"
      const text = mistakeCount === 0 ? "Perfect" : mistakeCount <= 2 ? "Good" : "Keep trying"
      setResult({ text, tone })
      // 连击积分：零失误才累加，敲错就清零（和句乐部那句「连击积分」一致）。
      setCombo((c) => (mistakeCount === 0 ? c + 1 : 0))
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

  /* 句乐部 dock 里那三个键：提交 / 显示答案 / 播放声音。
   * 我们的输入是每词一个格子，敲完最后一格会自动结算，但句乐部允许敲到一半
   * 主动提交 —— 所以「提交」要能随时把当前内容判一遍。 */
  const submitAnswer = useCallback(() => {
    const mistakes = tokens.reduce((n, t, i) => {
      if (!t.typeable) return n
      return normalizeWord(drafts[i] ?? "") === normalizeWord(t.text) ? n : n + 1
    }, 0)
    finishSentence(mistakes)
  }, [tokens, drafts, finishSentence])

  const revealAnswer = useCallback(() => {
    setDrafts(tokens.map((t) => (t.typeable ? t.text : "")))
    setResult({ text: "已显示答案", tone: "good" })
  }, [tokens])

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

  const handleTypeKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === " " || e.key === "Enter") {
        e.preventDefault()
        commitWord(cursor, typeRef.current?.value ?? drafts[cursor] ?? "")
        return
      }
      if (e.key === "ArrowUp") {
        // 句乐部的「按向上按钮展示答案」。方向键全局被上/下一句占用的是 ←/→，
        // ↑ 空着，正好给它。
        e.preventDefault()
        revealAnswer()
        return
      }
      if (e.key === "Backspace" && !(drafts[cursor] ?? "")) {
        // 当前词还是空的：退格回上一个能敲的词，清掉它接着改
        const prev = tokens.reduce(
          (found, t, i) => (i < cursor && t.typeable && !solved[i] ? i : found),
          -1,
        )
        if (prev >= 0) {
          e.preventDefault()
          const next = [...drafts]
          next[prev] = ""
          setDrafts(next)
          setCursor(prev)
        }
      }
    },
    [cursor, drafts, tokens, solved, commitWord, revealAnswer],
  )

  // ─── 点词：停下来查义 ───────────────────────────────────────────────────
  const showWordCard = useCallback(
    (word: PracticeWord | null, event: React.MouseEvent<HTMLElement>) => {
      // 标点没有词义可查，不弹卡
      if (!word || PUNCT_ONLY.test(word.english)) return
      const video = videoRef.current
      if (video && !video.paused) {
        video.pause()
        setPlaying(false)
        setPhase("typing")
      }
      const rect = stageRef.current?.getBoundingClientRect()
      const box = event.currentTarget.getBoundingClientRect()
      // 卡片是 translate(-50%,-100%)，锚点太靠边会溢出画面：横向夹到 110px 内。
      // 从右栏句子列表点词时锚点本来就在画面外，不夹的话卡片会跑到屏幕外面。
      const rawX = rect ? box.left - rect.left + box.width / 2 : 0
      const x = rect ? Math.min(Math.max(rawX, 110), Math.max(110, rect.width - 110)) : 0
      setPopover({
        word: word.english,
        phonetic: phoneticText(word.phonetic),
        pos: word.pos ?? "",
        definition: word.chinese ?? "",
        x,
        y: rect ? box.top - rect.top : 0,
      })
    },
    [],
  )

  const openWordCard = useCallback(
    (tokenIndex: number, event: React.MouseEvent<HTMLElement>) => {
      showWordCard(tokens[tokenIndex]?.word ?? null, event)
    },
    [tokens, showWordCard],
  )

  /* 逐词跟随进度：按句内时间线性分配（词级音频时间没入库，也不打算重跑
     转写——重跑会改断句，连带弄坏练习记录）。匀速虽然不精确，但作为「这句
     正在被念」的提示足够了，而且永远不会出现某个词乱跳。 */
  const segProgress = current
    ? Math.min(
        1,
        Math.max(0, (positionMs - (current.startMs ?? 0)) / Math.max(1, (current.endMs ?? 0) - (current.startMs ?? 0))),
      )
    : 0
  const spokenIndex = tokens.length > 0 ? Math.floor(segProgress * tokens.length) : -1

  /* 句乐部的「完成态」：一句的词全填上了，词槽就换成完成视图 —— 音标 / 词 /
     词性·释义，和观看模式那一套完全一样。这里不另存 state，直接从 drafts 与
     solved 推：点了「显示答案」会先把正确词写进 drafts，于是自然也算完成。 */
  const allFilled =
    tokens.length > 0 &&
    tokens.every(
      (t, i) => !t.typeable || solved[i] || normalizeWord(drafts[i] ?? "") === normalizeWord(t.text),
    )
  const showBand = Boolean(current) && (isWatch || (typingMode && started && allFilled))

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
      <div className="anim-app">
        <PracticeLoading />
      </div>
    )
  }

  if (loadError) {
    return (
      <div className="anim-app">
        <div className="anim-hint">{loadError}</div>
      </div>
    )
  }

  if (!lesson || sentences.length === 0) {
    return (
      <div className="anim-app">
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
  /**
   * 任何字幕层开着才需要字幕容器。
   * 但中译英 / 听写模式下一概不给（`captionAllowed === false`）——
   * 那两种模式的英文就是答案，画面上提前放出来等于送分。
   */
  const anySub =
    captionAllowed && (subs.en || subs.zh || subs.phonetic || subs.pos || subs.definition)

  /** 句子列表里的词：有词表就用词表（可以点词查义），没有就按空格切。 */
  const rowParts = (s: PracticeSentence) =>
    s.words?.length
      ? s.words.map((w) => ({ text: w.english, word: w as PracticeWord | null }))
      : s.english
          .split(/\s+/)
          .filter(Boolean)
          .map((text) => ({ text, word: null as PracticeWord | null }))

  const title = lesson.title || courseTitle || "动画跟练"

  return (
    <div className="anim-app">
      {/* 顶栏：64px。返回 + 课时名 + 快捷键/字幕/全屏 */}
      <header className="anim-header">
        <div className="anim-header-left">
          <Link
            href={`/home/animation/${courseId}`}
            className="anim-header-back"
            aria-label="返回课时列表"
          >
            ←
          </Link>
          <div className="anim-header-title">{title}</div>
        </div>
        <div className="anim-header-actions">
          <button
            className="anim-hbtn anim-panel-toggle"
            title="句子列表"
            onClick={() => setPanelOpen((v) => !v)}
          >
            ☰
          </button>
          <button
            className="anim-hbtn"
            title="快捷键"
            onClick={() => setMenu((m) => (m === "keys" ? null : "keys"))}
          >
            ⌨
          </button>
          <button
            className="anim-hbtn"
            title="字幕设置"
            onClick={() => setMenu((m) => (m === "subs" ? null : "subs"))}
          >
            ⚙
          </button>
          <button className="anim-hbtn" title="全屏（F）" onClick={toggleFullscreen}>
            {fullscreen ? "⤡" : "⛶"}
          </button>
          {menu === "keys" && (
            <div className="anim-menu is-header" onClick={(e) => e.stopPropagation()}>
              <div className="anim-menu-title">快捷键</div>
              {KEYS.map(([key, label]) => (
                <div className="anim-menu-item" key={key}>
                  <span className="anim-kbd">{key}</span>
                  {label}
                </div>
              ))}
            </div>
          )}
        </div>
      </header>

      <div className={"anim-body" + (isWatch ? " is-watch" : " is-immersive")}>
        {/* 左：视频 + 控制卡 + 练习区 */}
        <div
          className={
            "anim-main" +
            (fullscreen ? " is-fullscreen" : "") +
            (fullscreen && !controlsVisible ? " controls-hidden" : "") +
            // 进入打字阶段后画面要让位：句子输入区占了小半屏，
            // 视频不缩下去就被挤出视口（见 .anim-main.is-typing 的 CSS）。
            // 进入练习阶段后画面要让位：句子输入区占了小半屏，
            // 视频不缩下去就被挤出视口（见 .anim-main.is-typing 的 CSS）。
            // 跟读模式的练习区同样是常驻的，所以也走这一条。
            ((typingMode && (phase === "typing" || phase === "finished")) ||
            (isShadow && phase !== "idle")
              ? " is-typing"
              : "")
          }
          ref={mainRef}
          onMouseMove={bumpControls}
        >
          <div className="anim-material" ref={stageRef}>
            {/* 模糊动态背景：句乐部用 canvas 抓当前帧，我们只能用封面图近似。
                没有封面图时这层是纯黑，视觉上和视频卡融为一体。 */}
            <div
              className="anim-ambient"
              style={
                lesson.posterUrl ? { backgroundImage: `url(${lesson.posterUrl})` } : undefined
              }
            />
            <div className="anim-shade" />

            <div
              className="anim-stage"
              onClick={() => {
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
              {current && anySub && isShadow && (
                <div className="anim-caption" onClick={(e) => e.stopPropagation()}>
                  {subs.en && (
                    <div className="anim-caption-line anim-caption-en">
                      {tokens.map((t, i) => {
                        const word = t.word
                        const showPhonetic = subs.phonetic && word?.phonetic
                        const showPos = subs.pos && word?.pos
                        const showDef = subs.definition && word?.chinese
                        return (
                          <span
                            key={`${current.id}-w${i}`}
                            className={
                              "anim-caption-word" +
                              (solved[i] ? " is-done" : "") +
                              (i === cursor && phase === "typing" ? " is-current" : "") +
                              (word && !PUNCT_ONLY.test(t.text) ? " is-clickable" : "") +
                              // 字幕是 flex + gap 排的，标点与左引号要把那个 gap 抵消掉，
                              // 否则会渲染成「time , a rock」
                              (NO_SPACE_BEFORE.test(t.text) ? " is-tight-left" : "") +
                              (NO_SPACE_AFTER.test(t.text) ? " is-tight-right" : "")
                            }
                            onClick={(e) => {
                              if (!word || PUNCT_ONLY.test(t.text)) return
                              openWordCard(i, e)
                            }}
                          >
                            {showPhonetic && (
                              <span className="anim-word-phonetic">
                                {phoneticText(word!.phonetic)}
                              </span>
                            )}
                            <span className="anim-word-text">{t.text}</span>
                            {showPos && <span className="anim-word-pos">{word!.pos}</span>}
                            {showDef && <span className="anim-word-def">{word!.chinese}</span>}
                          </span>
                        )
                      })}
                    </div>
                  )}
                  {subs.zh && (
                    <div className="anim-caption-line anim-caption-zh">{current.chinese}</div>
                  )}
                </div>
              )}
            </div>

            {/* 中央播放钮：只在「还没开始 / 播放中暂停」时出现。
                打字阶段不出现 —— 那时画面被按钮盖住会看不清要抄的句子。 */}
            {!playing && phase !== "typing" && (
              <button className="anim-bigplay" onClick={togglePlay} aria-label="播放">
                <span>▶</span>
              </button>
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
          </div>

          {/* 观看模式：逐词字幕带（对齐句乐部 watching 的 subtitle-dock）——
              一个词一列：音标 / 词 / 中文释义 / 词性，整句中文另起一行。
              和练习区同一位置：画幅下方、进度条上方。 */}
          {showBand ? (
            <div className="anim-dock">
                <div className="anim-dock-words">
                  {tokens.map((t, i) => {
                    const word = t.word
                    const punct = PUNCT_ONLY.test(t.text)
                    return (
                      <span
                        key={`${current?.id}-d${i}`}
                        className={
                          "anim-dock-word" +
                          (punct ? " is-punct" : "") +
                          (i < spokenIndex ? " is-spoken" : i === spokenIndex ? " is-speaking" : "")
                        }
                        onClick={word ? (e) => openWordCard(i, e) : undefined}
                      >
                        <span className="anim-dock-ph">
                          {subs.phonetic && word ? phoneticText(word.phonetic) : ""}
                        </span>
                        <span className="anim-dock-en">{t.text}</span>
                        <span className="anim-dock-gloss">
                          {subs.definition && word ? word.chinese ?? "" : ""}
                        </span>
                        <span className="anim-dock-pos">
                          {subs.pos && word ? word.pos ?? "" : ""}
                        </span>
                      </span>
                    )
                  })}
                </div>
                <div className="anim-dock-zh">
                  {subs.zh && <span>{current?.chinese}</span>}
                  <button className="anim-cbtn anim-cbtn-text" onClick={replaySentence} title="再听一遍">
                    🔊
                  </button>
                </div>
              </div>
          ) : (
            <div className="anim-drill">
              <div className="anim-drill-head">
                <span className="anim-drill-index">
                  第 {index + 1} / {sentences.length} 句
                </span>
                <span className="anim-drill-mode">{VIDEO_MODE_LABELS[mode]}</span>
                {result && (
                  <span className={`anim-drill-result is-${result.tone}`}>{result.text}</span>
                )}
                <span className="anim-drill-spacer" />
                {typingMode ? (
                  /* 句乐部中译英/听写的 dock 右侧固定这三个键。听写画面上没有原文，
                     「播放声音」就是唯一的线索来源，所以不能藏进快捷键。 */
                  <>
                    <button className="anim-cbtn anim-cbtn-text" onClick={submitAnswer} title="提交（Enter）">
                      提交
                    </button>
                    <button className="anim-cbtn anim-cbtn-text" onClick={revealAnswer} title="显示答案（⌃ ;）">
                      显示答案
                    </button>
                    <button className="anim-cbtn anim-cbtn-text" onClick={replaySentence} title="播放声音">
                      ♪ 播放声音
                    </button>
                  </>
                ) : (
                  <>
                    <button className="anim-cbtn anim-cbtn-text" onClick={replaySentence} title="重听本句（R）">
                      ↻ 重听
                    </button>
                    <button
                      className="anim-cbtn anim-cbtn-text"
                      onClick={() => seekToSentence(Math.min(sentences.length - 1, index + 1))}
                      disabled={index >= sentences.length - 1}
                      title="下一句（→）"
                    >
                      下一句 →
                    </button>
                  </>
                )}
              </div>

              {typingMode ? (
                !started ? (
                  /* 句乐部的开局：先一句「准备好了吗？点我开始」，点了才开播。
                     没有这一步，一进来视频已经在响、输入框已经在闪，很突然。 */
                  <div className="anim-drill-start">
                    <button
                      className="anim-start-btn"
                      onClick={() => {
                        setStarted(true)
                        startPlayback()
                      }}
                    >
                      准备好了吗？ 点我开始
                      <span className="anim-start-sub">按空格键 / 回车键开始游戏</span>
                    </button>
                  </div>
                ) : phase === "typing" || phase === "finished" ? (
                  <>
                    {/* 中译英给中文提示；听写一个字都不给 */}
                    {mode === "c2e" && <div className="anim-drill-prompt">{current?.chinese}</div>}
                    <div className="anim-drill-slots">
                      {tokens.map((t, i) =>
                        t.typeable ? (
                          <span
                            className={
                              "anim-slot" +
                              (solved[i] ? " is-solved" : "") +
                              (i === cursor && !solved[i] ? " is-active" : "")
                            }
                            key={`${current?.id}-in${i}`}
                            style={{ minWidth: wordWidth(t.text) }}
                            onClick={() => {
                              if (solved[i]) return
                              setCursor(i)
                              typeRef.current?.focus()
                            }}
                          >
                            {drafts[i] ?? ""}
                          </span>
                        ) : (
                          // 标点不要求输入，但要在句子里占位 —— 否则「敲出来的句子」
                          // 和「屏幕上的句子」形对不上，用户会以为自己漏打了。
                          <span className="slot-punct" key={`${current?.id}-p${i}`}>
                            {t.text}
                          </span>
                        ),
                      )}
                      {/* 整句就这一个输入框，肉眼看不见但一直聚焦；手机上不会
                          因为「每跳一格换一个 input」而反复弹键盘把画面顶走。 */}
                      <input
                        ref={typeRef}
                        className="anim-type-input"
                        defaultValue=""
                        autoComplete="off"
                        autoCapitalize="off"
                        autoCorrect="off"
                        spellCheck={false}
                        aria-label="输入单词"
                        onChange={(e) => {
                          if (solved[cursor]) return
                          const next = [...drafts]
                          next[cursor] = e.target.value
                          setDrafts(next)
                        }}
                        onKeyDown={handleTypeKeyDown}
                      />
                    </div>
                    {phase === "finished" && (
                      <div className="anim-drill-hint">
                        全课练完了 🎉 可以点右栏任意一句重练那一句。
                      </div>
                    )}
                  </>
                ) : (
                  <div className="anim-drill-hint">
                    {phase === "playing"
                      ? "正在播放这一句…播完就停，然后把它敲出来"
                      : "按空格开始播放；也可以点右栏任意一句直接跳过去"}
                  </div>
                )
              ) : (
                /* 跟读：原文摆出来跟着念，念完出分 */
                <div className="anim-drill-shadow">
                  <div className="anim-drill-prompt">{current?.english}</div>
                  {current?.chinese && <div className="anim-drill-sub">{current.chinese}</div>}
                  <div className="anim-shadow-actions">
                    {/* 句乐部是「按住说话」，不是点一下开始、再点一下结束 —— 按住
                        的手感更接近对讲机，也让「什么时候在录」这件事没有歧义。 */}
                    <button
                      type="button"
                      className={"anim-mic" + (recState === "recording" ? " is-rec" : "")}
                      onPointerDown={() => {
                        if (recState === "idle") void toggleRecord()
                      }}
                      onPointerUp={() => {
                        if (recState === "recording") void toggleRecord()
                      }}
                      onPointerLeave={() => {
                        if (recState === "recording") void toggleRecord()
                      }}
                      disabled={recState === "working"}
                    >
                      <span className="anim-mic-icon" aria-hidden>
                        🎙
                      </span>
                    </button>
                    <div className="anim-mic-label">
                      {recState === "recording"
                        ? "松开结束"
                        : recState === "working"
                          ? "评分中…"
                          : "按住说话 · Space"}
                    </div>
                    {shadowResult && (
                      <span
                        className={
                          "anim-shadow-score" +
                          (shadowResult.score < 0
                            ? " is-error"
                            : shadowResult.score >= 80
                              ? " is-good"
                              : " is-mid")
                        }
                      >
                        {shadowResult.score >= 0 ? `${shadowResult.score} 分` : "未评分"}
                        {shadowResult.comment ? ` · ${shadowResult.comment}` : ""}
                      </span>
                    )}
                  </div>
                  <div className="anim-drill-hint">
                    {phase === "shadowing"
                      ? "这一句播完了，跟着读一遍试试"
                      : phase === "playing"
                        ? "正在播放这一句…播完就可以跟读"
                        : "按空格播放这一句，播完就可以跟读"}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 控制卡：视频下方独立一张卡（不是浮在画面上 —— 全屏时它是靠
              静止淡出隐藏的，浮在画面上的话淡出后就没法调进度了） */}
          <div className="anim-controls" onClick={(e) => e.stopPropagation()}>
            <div className="anim-progress-row">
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
                <div className="anim-thumb" style={{ left: `${progress}%` }} />
              </div>
            </div>

            <div className="anim-ctrl-row">
              <div className="anim-ctrl-left">
                {/* 句乐部听写/中译英的控制条上没有播放键 —— 这几步由「听 → 敲 →
                    下一句」自动推进，留个播放键只会让人误以为要手动点。 */}
                {!typingMode && (
                  <button
                    className="anim-cbtn anim-cbtn-play"
                    onClick={togglePlay}
                    title="播放 / 暂停（空格）"
                  >
                    {playing ? "⏸" : "▶"}
                  </button>
                )}
                <button
                  className="anim-cbtn"
                  onClick={() => seekToSentence(Math.max(0, index - 1))}
                  title="上一句（←）"
                >
                  ⏮
                </button>
                <button
                  className="anim-cbtn"
                  onClick={() => seekToSentence(Math.min(sentences.length - 1, index + 1))}
                  title="下一句（→）"
                >
                  ⏭
                </button>
                <button className="anim-cbtn" onClick={replaySentence} title="重播本句（R）">
                  ↻
                </button>

                {typingMode && (
                  <>
                    <span className="anim-stat">
                      <span className="anim-stat-label">学习时长</span>
                      <span className="anim-stat-value">{fmtTime(elapsedMs)}</span>
                    </span>
                    <span className="anim-stat anim-stat-combo" title="连击积分：连对几句">
                      {combo}
                    </span>
                  </>
                )}

                <div className="anim-volwrap">
                  <button
                    className="anim-cbtn"
                    onClick={() => setMuted((v) => !v)}
                    title={muted ? "取消静音（M）" : "静音（M）"}
                  >
                    {muted || volume === 0 ? "🔇" : "🔊"}
                  </button>
                  <div className="anim-vol">
                    <input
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
                      aria-label="音量"
                    />
                  </div>
                </div>

                <span className="anim-time">
                  {fmtTime(positionMs)} / {fmtTime(totalMs)}
                </span>
              </div>

              {typingMode && (
                <div className="anim-hints">
                  <kbd className="anim-kbd">Enter</kbd>
                  <span className="anim-hint-label">提交</span>
                  <kbd className="anim-kbd">⌃</kbd>
                  <kbd className="anim-kbd">;</kbd>
                  <span className="anim-hint-label">显示答案</span>
                </div>
              )}

              <div className="anim-ctrl-right">
                <span className="anim-counter" title="当前句 / 总句数">
                  {index + 1} / {sentences.length}
                </span>
                <button
                  className="anim-cbtn anim-cbtn-text"
                  onClick={() => setMenu((m) => (m === "speed" ? null : "speed"))}
                  title="播放速度"
                >
                  {speed}×
                </button>
                <span className="anim-sep" />
                <button
                  className="anim-cbtn anim-cbtn-text"
                  onClick={() => setMenu((m) => (m === "repeat" ? null : "repeat"))}
                  title="句子复读"
                >
                  {repeat === 1 ? "不复读" : `${repeat} 遍`}
                </button>
                <button
                  className="anim-cbtn"
                  aria-pressed={anySub}
                  onClick={() => setMenu((m) => (m === "subs" ? null : "subs"))}
                  title="字幕"
                >
                  字
                </button>
                <button
                  className="anim-cbtn"
                  onClick={() => setMenu((m) => (m === "keys" ? null : "keys"))}
                  title="更多"
                >
                  ⋯
                </button>
                <button className="anim-cbtn" onClick={toggleFullscreen} title="全屏（F）">
                  {fullscreen ? "⤡" : "⛶"}
                </button>
              </div>
            </div>

            {/* 浮层菜单：贴在控制卡上沿 */}
            {menu && menu !== "keys" && (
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
                        <span className="anim-menu-check">{s === speed ? "✓" : ""}</span>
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
                        <span className="anim-menu-check">{r === repeat ? "✓" : ""}</span>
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

          {/* 练习区已上移到进度条上方（见本文件 .anim-drill 那段） */}
        </div>

        {/* 右栏：句子列表 */}
        <aside className={"anim-panel" + (panelOpen ? " is-open" : "")}>
          <div className="anim-panel-head">
            <span className="anim-panel-title">句子列表</span>
            <div className="anim-panel-actions">
              <button
                className="anim-cbtn"
                title="字幕设置"
                onClick={() => setMenu((m) => (m === "subs" ? null : "subs"))}
              >
                ⚙
              </button>
              <button
                className="anim-cbtn"
                title="回到当前句"
                onClick={() => seekToSentence(index)}
              >
                ◎
              </button>
            </div>
          </div>
          <div className="anim-panel-list">
            {sentences.map((s, i) => {
              const parts = rowParts(s)
              return (
                <div
                  key={s.id}
                  ref={(el) => {
                    itemRefs.current[i] = el
                  }}
                  className={
                    "anim-row" +
                    (i === index ? " is-current" : "") +
                    (done.has(i) ? " is-done" : "")
                  }
                  onClick={() => seekToSentence(i)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault()
                      seekToSentence(i)
                    }
                  }}
                >
                  <span className="anim-row-time">{fmtTime(s.startMs ?? 0)}</span>
                  <div className="anim-row-body">
                    <p className="anim-row-en">
                      {parts.map((t, k) => (
                        <span
                          key={`${s.id}-${k}`}
                          className={t.word ? "anim-word" : undefined}
                          onClick={
                            t.word
                              ? (e) => {
                                  e.stopPropagation()
                                  showWordCard(t.word, e)
                                }
                              : undefined
                          }
                        >
                          {t.text}
                          {needsSpace(t.text, parts[k + 1]?.text) ? " " : ""}
                        </span>
                      ))}
                    </p>
                    {subs.zh && s.chinese && <p className="anim-row-zh">{s.chinese}</p>}
                  </div>
                </div>
              )
            })}
          </div>
        </aside>
      </div>
    </div>
  )
}
