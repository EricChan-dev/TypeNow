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
 * 但**能复用的都复用了**（2026-11 用户要求的「别自己再画一套」）：
 *   · 顶栏     —— `.cyber-header` 三层结构，与文本课逐像素同源（见下方 header 处）；
 *   · 完成态   —— `AnnotatedSentence`（听写页回顾屏那个组件），观看模式的正文、
 *                 中译英/听写的「显示答案」都挂它；
 *   · 明暗     —— 同一个 `practice_theme` 偏好、同一个 `data-theme` 机制，默认深色；
 *   · 词卡     —— `WordDetailCard` 与练习页共用（靠 `.clickable-word` 全局点击）。
 *
 * ── 2026-11 用户反馈轮的结论（免得以后又被改回去）────────────────────────
 *
 *   1. 句内「念到第几个词」的透明底色**删掉**：词级时间没有入库，那层底色是按
 *      句首/句尾均摊估出来的，用户的原话是「很不准确」。
 *   2. 观看模式播到**片尾**才停，不是最后一句说完就停（片尾还有 40 秒）。
 *   3. 人离开页面（切标签 / 关页面）就暂停；暂停时必须出现中央播放图标。
 *   4. 右栏句子列表只负责「跳句」，点单词不再弹词卡（整行点哪儿都该跳）。
 *
 * ── 播放器为什么要自己画控制条 ──────────────────────────────────────────
 *
 * 原生 controls 的进度条上无法挂「句子刻度点」，而句子级定位是这个功能的
 * 核心交互（点任意刻度 = 跳到那一句）。六档变速、三档复读、五个字幕开关也
 * 都没有原生对应物，所以整条控制栏自绘。
 */

import { type CSSProperties, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react"
import { toast } from "sonner"
import { sentenceIndexAt } from "@/lib/sentence-timeline"
import { PracticeFaqButton } from "@/components/home/learn/PracticeFaq"
import PracticeSettingsPanel from "@/components/home/learn/PracticeSettingsPanel"
import { PracticeHeaderButton } from "@/components/home/learn/PracticeHeaderButton"
import { PracticeShortcutModal } from "@/components/home/learn/PracticeShortcutModal"
import { PracticeConfirmModal } from "@/components/home/learn/PracticeConfirmModal"
import { FeedbackModal } from "@/components/home/FeedbackModal"
import { buildPracticeFeedbackSuffix } from "@/components/home/learn/practice-feedback-context"
import {
  playErrorSound,
  playKeyboardSound,
  playLessonCompleteSound,
  playQuestionSound,
  playSuccessSound,
  preloadPracticeSounds,
} from "@/lib/practice-sound"
import { fireSuccessBurst, startCompletionFireworks } from "@/lib/confetti"
import {
  DEFAULT_SHORTCUTS,
  loadShortcuts,
  matchShortcut,
  resetShortcuts,
  shortcutDisplay,
  shortcutKbdParts,
  type ShortcutBinding,
  type ShortcutId,
} from "@/lib/practice-shortcuts"
import {
  configureMeasureHost,
  disposeMeasureElements,
  dynamicInputWidth,
  inputOverflowWidth,
  invalidateMeasureCache,
  measureWordInputWidth,
  resetInputScroll,
} from "@/lib/dictation-measure"
import {
  applyPersonalization,
  loadDictationInputSettings,
  loadImmersive,
  loadThemeStyle,
  saveImmersive,
  saveThemeStyle,
  type DictationInputSettings,
  type ThemeStyle,
} from "@/lib/practice-prefs"
import {
  VIDEO_MODE_LABELS,
  VIDEO_PRACTICE_MODES,
  modeUsesTyping,
  videoPracticeHref,
  type VideoPracticeMode,
} from "@/lib/video-practice-mode"
import { recordLessonProgress } from "@/lib/video-progress"
import {
  getPracticeSettingsServerSnapshot,
  getPracticeSettingsSnapshot,
  practiceStyleVars,
  subscribePracticeSettings,
  writePracticeSettings,
  type PracticeSettings,
} from "@/lib/practice-settings"
import {
  acceptCommittedPracticeText,
  containsDisallowedEnglishInput,
  createPracticeCompositionState,
  finishPracticeComposition,
  startPracticeComposition,
} from "@/lib/practice-input-compat"
import { AnnotatedSentence } from "@/components/home/learn/AnnotatedSentence"
import { SpeakingPractice } from "@/components/home/learn/SpeakingPractice"
import { ExitPracticeModal } from "@/components/home/learn/ExitPracticeModal"
import { PracticeLoading } from "@/components/home/learn/PracticeLoading"
import { WordDetailCard } from "@/components/home/learn/WordDetailCard"
import type { Sentence, Word } from "@/types"

/** 接口下发的句子（只列本组件用到的字段）。 */
type PracticeWord = Word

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

const KEY_SOUND_MIN_GAP_MS = 40
let lastVideoKeySoundAt = -Infinity

const sfxVideoTyping = () => {
  if (typeof playKeyboardSound !== "function") return
  const now = typeof performance !== "undefined" ? performance.now() : Date.now()
  if (now - lastVideoKeySoundAt < KEY_SOUND_MIN_GAP_MS) return
  lastVideoKeySoundAt = now
  const s = getPracticeSettingsSnapshot()
  playKeyboardSound(s.keyboardSoundId, s.keyboardSoundVolume, s.keyboardSoundEnabled)
}

const sfxVideoSuccess = () => {
  if (typeof playSuccessSound !== "function") return
  const s = getPracticeSettingsSnapshot()
  playSuccessSound(s.successSoundId, s.successSoundVolume, s.successSoundEnabled)
}

const sfxVideoError = () => {
  if (typeof playErrorSound !== "function") return
  const s = getPracticeSettingsSnapshot()
  playErrorSound(s.errorSoundId, s.errorSoundVolume, s.errorSoundEnabled)
}

const sfxVideoLessonComplete = () => {
  if (typeof playLessonCompleteSound !== "function") return
  const s = getPracticeSettingsSnapshot()
  playLessonCompleteSound(s.successSoundVolume, s.successSoundEnabled)
}

const sfxVideoQuestion = () => {
  if (typeof playQuestionSound !== "function") return
  const s = getPracticeSettingsSnapshot()
  playQuestionSound(s.questionSoundId, s.questionSoundVolume, s.questionSoundEnabled)
}

/** 视频跟练页可自定义的快捷键列表（与句子页共用 localStorage.practice_shortcuts）。 */
const VIDEO_EDITABLE_SHORTCUT_IDS: readonly ShortcutId[] = [
  "play",
  "answer",
  "prevSent",
  "nextSent",
]

type ShortcutMap = Record<ShortcutId, ShortcutBinding>

/**
 * 视频页设置面板「快捷键」tab 的展示行。
 *
 * 「显示答案 / 再听一遍 / 上一句 / 下一句」均读 `shortcuts`（用户可改，与句子练习页
 * 同一份 `localStorage.practice_shortcuts`），确保提示与实际按键永远同步。
 */
function videoShortcutRows(shortcuts: ShortcutMap) {
  return [
    { id: "submit", label: "提交整句", parts: ["Enter"] },
    { id: "reveal", label: "显示 / 收起答案", parts: shortcutKbdParts("answer", shortcuts) },
    { id: "replay", label: "再听一遍", parts: shortcutKbdParts("play", shortcuts) },
    { id: "space", label: "播放 / 暂停", parts: ["Space"] },
    { id: "prev", label: "上一句", parts: shortcutKbdParts("prevSent", shortcuts) },
    { id: "next", label: "下一句", parts: shortcutKbdParts("nextSent", shortcuts) },
    { id: "fullscreen", label: "全屏", parts: ["F"] },
    { id: "mute", label: "静音", parts: ["M"] },
  ]
}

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
 * 按用户设置判分（2026-11 用户要求：大小写/撇号/标点/连字符各自可调）。
 *
 * 默认值与改造前的 `normalizeWord` 完全一致：ignoreCase=true、
 * apostropheOptional=false、ignorePunctuation=true、hyphenTolerant=false。
 * 判分只在按键/提交时读一次快照，避免设置面板改完还要等重渲染。
 */
function judgeWord(text: string, settings: PracticeSettings): string {
  let value = text
  if (settings.videoIgnorePunctuation) {
    value = value.replace(/^[^\w'’\-]+|[^\w'’\-]+$/g, "")
  }
  if (settings.videoApostropheOptional) value = value.replace(/['’]/g, "")
  if (settings.videoHyphenTolerant) value = value.replace(/-/g, "")
  if (settings.videoIgnoreCase) value = value.toLowerCase()
  return value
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
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const stageRef = useRef<HTMLDivElement | null>(null)
  /** 全屏的目标是「视频 + 控制条」这一整块，而不是只有画面 —— 句乐部全屏时
   *  控制条还在（静止 2.5 秒才淡出），只把 video 推进全屏就没有控制条了。 */
  const mainRef = useRef<HTMLDivElement | null>(null)
  /* 逐词输入框（与练习页同一套 `input.word-input`）：
     每个可敲的词一个 → 判题、聚焦、Tab 顺序都由浏览器负责，
     不用再自己维护「唯一透明 input + 光标位置」那套状态机。 */
  const slotRefs = useRef<Array<HTMLInputElement | null>>([])
  const itemRefs = useRef<Array<HTMLElement | null>>([])
  const compositionStateRef = useRef(createPracticeCompositionState())
  /** 本句已经播了几遍。放 ref 而不是 state：它在 timeupdate（每 250ms 一次）
   *  里读写，用 state 会拿到旧值，导致复读次数算错。 */
  const playCountRef = useRef(0)
  /** 本句已经提交错了几次（自动显示答案用）。换句时清零。 */
  const attemptsRef = useRef(0)
  /** 答对后的翻句定时器。换句/卸载要清掉，否则会连翻两句。 */
  const advanceTimerRef = useRef<number | null>(null)
  /** 拖动字幕遮罩时的起点（只在松手时提交一次设置）。 */
  const maskDragRef = useRef<null | { startY: number; startTop: number; lastTop: number }>(null)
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
  /**
   * 哪些格子「判过错」（红框 + 抖动）。
   *
   * 句子练习页的 `.word-input.incorrect` 早就有一整套红框 + `shake` 动画，
   * 视频课原来只把错词数记进 `mistakes` 就完事 —— 用户看不到是哪个错了。
   * 这里逐格记一份，渲染时加 `incorrect` 类，CSS 与文本课完全共用。
   * 一改动就清掉（见 handleSlotChange），所以红框是「刚才那次判题」的结论。
   */
  const [wrong, setWrong] = useState<boolean[]>([])
  /** 当前应该聚焦的词下标。 */
  const [cursor, setCursor] = useState(0)
  /** 本句敲错的次数，用于定档 Perfect / Good / Keep trying。 */
  const [mistakes, setMistakes] = useState(0)
  const [result, setResult] = useState<null | { text: string; tone: string }>(null)

  const [volume, setVolume] = useState(1)
  const [muted, setMuted] = useState(false)
  const [fullscreen, setFullscreen] = useState(false)
  const [controlsVisible, setControlsVisible] = useState(true)
  /**
   * 练习页明暗。**和句子练习页共用同一个偏好**（`practice_theme`，默认深色）：
   * 视频课不是另一套皮肤，用户在这里切过浅色，回到文本课也不该又变黑。
   * 值挂在下面那层 `.practice-shell` 的 `data-theme` 上（与文本课同构），
   * 所以 `practice.css` 里所有 `[data-theme="light"]` 覆盖都能直接用。
   */
  const [themeStyle, setThemeStyle] = useState<ThemeStyle>("light")
  /** 「退出」弹窗：四选一（首页 / 课程详情 / 上一课 / 下一课），见 ExitPracticeModal */
  const [exitOpen, setExitOpen] = useState(false)
  /** 意见反馈弹窗（2026-11 与句子页统一后从顶栏进入）。 */
  const [feedbackOpen, setFeedbackOpen] = useState(false)
  const [feedbackSuffix, setFeedbackSuffix] = useState("")
  /**
   * 视频设置面板（与句子练习页同一个组件，`surface="video"` 换 tab 与内容）。
   * 2026-11 用户要求：两页右上角的「设置」都开同一个面板，不再各画一套。
   */
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [shortcutModalOpen, setShortcutModalOpen] = useState(false)
  const [headerMoreOpen, setHeaderMoreOpen] = useState(false)
  const [modeMenuOpen, setModeMenuOpen] = useState(false)
  const [immersive, setImmersive] = useState(false)
  const [completionModalOpen, setCompletionModalOpen] = useState(false)
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false)

  useEffect(() => {
    setImmersive(loadImmersive())
    preloadPracticeSounds()
  }, [])

  const toggleImmersive = useCallback(() => {
    setImmersive((prev) => {
      const next = !prev
      saveImmersive(next)
      return next
    })
  }, [])

  /**
   * 再听一遍 / 显示答案 / 上一句 / 下一句的键位与句子练习页共用一份配置（`localStorage.practice_shortcuts`）。
   *
   * 两张练习页的默认快捷键统一使用物理 Ctrl（默认 Ctrl+A / ↑ / Shift+← / Shift+→），
   * 用户在设置里自定义后两边同步生效。先按默认渲染、挂载后再读存储，避免服务端渲染差异。
   */
  const [shortcuts, setShortcuts] = useState<ShortcutMap>(DEFAULT_SHORTCUTS)
  useEffect(() => {
    setShortcuts(loadShortcuts())
  }, [])

  const replayShortcutText = useMemo(() => shortcutDisplay("play", shortcuts), [shortcuts])
  const answerShortcutText = useMemo(() => shortcutDisplay("answer", shortcuts), [shortcuts])
  const prevShortcutText = useMemo(() => shortcutDisplay("prevSent", shortcuts), [shortcuts])
  const nextShortcutText = useMemo(() => shortcutDisplay("nextSent", shortcuts), [shortcuts])
  const shortcutRows = useMemo(() => videoShortcutRows(shortcuts), [shortcuts])

  /**
   * 是否检测到实体键盘。
   *
   * iPad / Android 平板接了键盘也仍然是 `hover:none + pointer:coarse`，
   * CSS 会把顶栏的 ⌨ 入口藏掉（视为「触屏用不上」）。但这类设备一旦真的按了
   * 修饰键，就说明有物理键盘 —— 把入口放出来，否则用户永远看不到快捷键列表。
   * 用 ref 记录「已经标记过」，避免每次按键都 setState。
   */
  const [hasHardwareKb, setHasHardwareKb] = useState(false)
  const hwKbRef = useRef(false)

  /**
   * 输入框样式（横线 / 方框），与句子练习页共用同一份本地偏好。
   *
   * 这里必须由 React 持有，而不是只让 `applyPersonalization` 往 DOM 上 toggle：
   * `.anim-app` 的 className 是 React 算出来的，`exitOpen` / `settingsOpen` 一变
   * 就会整体重写，命令式加的 `input-style-underline` 会被抹掉 —— 视频课的格子
   * 就从「下划线」退回 `.word-input` 自带的深色方框（用户 2026-11 反馈的
   * 「视频跟练怎么变成一个个框了」）。默认横线，与练习页口径一致。
   */
  const [inputStyle, setInputStyle] = useState<DictationInputSettings["inputStyle"]>("underline")

  /*
    这里**没有**自动全屏：句子练习页有（用户 2026-11 要求），视频课明确要求
    「取消进入即全屏」—— 观众第一件事是看画面，浏览器 UI 突然消失反而让人
    不知道在哪退出。视频课仍然保留顶栏那颗全屏键。
  */
  /**
   * 软键盘上的「✓ 确认」——与句子练习页同一套（`lib/practice-soft-keyboard`）。
   *
   * 为什么视频课也需要：手机上点词格会弹出系统键盘，键盘把练习区整个盖住，
   * 顶部那排「提交」点不到，而软键盘又没有桌面那样的回车习惯。句子练习页早就
   * 有这颗浮动按钮（`DictationPractice` 里的 `.soft-kb-confirm`），视频课此前没有，
   * 结果就是「打完一句提交不了」。
   */
  const [slotFocus, setSlotFocus] = useState<number | null>(null)
  const focusedSlotElRef = useRef<HTMLInputElement | null>(null)
  const [controlsKbDock, setControlsKbDock] = useState<{
    docked: boolean
    bottom: number
    kbOpen: boolean
  }>({
    docked: false,
    bottom: 0,
    kbOpen: false,
  })

  /** 打开中的下拉菜单：'speed' | 'repeat' | 'subs' | 'keys' | null（设置走面板） */
  const [menu, setMenu] = useState<null | "speed" | "repeat" | "subs" | "keys">(null)

  /**
   * 纠错方式：false = 整句提交后纠错（默认，句子练习页一贯的手感），
   * true = 逐词即时纠错。
   *
   * 走 store 而不是 props：设置面板是句子练习页那个（同一个 localStorage 键），
   * 用户在两页之间切换时不该出现「同一项设置两副面孔」。
   * 用 `useSyncExternalStore` 而不是 useState + effect：面板里一改就要立刻生效，
   * 下一次按键读到的必须是新值（`commitWord`/`handleSlotChange` 里都现读快照）。
   */
  /**
   * 视频相关设置的完整快照。
   *
   * 为什么不像 `instantWordCheck` 那样只挑一个字段：判分口径、翻句节奏、布局、
   * HUD、遮罩都要在渲染里读，挑字段会变成七八个 useSyncExternalStore。
   * `getPracticeSettingsSnapshot()` 每次写入都换新对象，引用比较仍然有效。
   */
  const videoSettings = useSyncExternalStore(
    subscribePracticeSettings,
    getPracticeSettingsSnapshot,
    getPracticeSettingsServerSnapshot,
  )
  const settingsRef = useRef(videoSettings)
  settingsRef.current = videoSettings

  /*
    字幕 / 倍速 / 复读直接由全局设置派生，不再各留一份 useState。
    之前是「本地 state + 设置回灌」两套值，既多一个 effect，也容易出现
    「面板改了、控制条还是旧值」的半拍。派生后只有一条数据流：
    控件 → applySettings → store → 这里。
  */
  const subs = useMemo<SubtitleFlags>(
    () => ({
      en: videoSettings.videoSubsEn,
      zh: videoSettings.videoSubsZh,
      phonetic: videoSettings.videoSubsPhonetic,
      pos: videoSettings.videoSubsPos,
      definition: videoSettings.videoSubsDefinition,
    }),
    [
      videoSettings.videoSubsEn,
      videoSettings.videoSubsZh,
      videoSettings.videoSubsPhonetic,
      videoSettings.videoSubsPos,
      videoSettings.videoSubsDefinition,
    ],
  )
  const speed = videoSettings.videoRate
  const repeat = videoSettings.videoRepeat
  /** 「显示答案」是否把本句切成完成态（只读字幕带）。
   *  单独一个开关，而不是像以前那样把正确词直接写进 drafts ——
   *  写进 drafts 会让整句立刻被判成"填完了"，输入区换成只读带，
   *  用户就再也切不回输入模式（2026-11 用户报的 bug）。 */
  const [revealed, setRevealed] = useState(false)

  /**
   * 触屏/窄屏：答案走画幅**下方**的常驻带，而不是压在画面上的浮层。
   *
   * 为什么：浮层是绝对定位在画框底部的 `.anim-band.is-overlay`，靠 z-index
   * 压住 `<video>`。但手机上不少浏览器（微信 X5 / 小米 MIUI / 部分 Android
   * WebView）会把 video 提升成**系统级合成层**，那个层不受 z-index 约束 ——
   * 同一个坑 `animation-practice.css` 顶部注释里记过（设置面板、退出弹窗
   * 当时只能靠 `visibility: hidden` 藏视频绕过）。答案不能藏画面，于是浮层
   * 就被视频盖住，用户点了「显示答案」看到的是「什么也没发生」（2026-11 报）。
   *
   * 口径与 CSS 里那几处触屏规则一致：`(hover: none) and (pointer: coarse)`
   * 或宽度 ≤767px；旋转屏幕 / 改窗口宽度时跟着切。
   */
  const [answerInFlow, setAnswerInFlow] = useState(false)

  useEffect(() => {
    const mq = window.matchMedia("(hover: none) and (pointer: coarse), (max-width: 767px)")
    const sync = () => setAnswerInFlow(mq.matches)
    sync()
    mq.addEventListener("change", sync)
    return () => mq.removeEventListener("change", sync)
  }, [])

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

  /**
   * 标点挂到「相邻的那个输入框」上 —— 与练习页同一套 DOM：
   * 练习页的 `.slot-punct` 是 `position: absolute`，分别用
   * `.slot-punct-prefix`（贴在框左）/ `.slot-punct-suffix`（贴在框右）
   * 锚在 `.word-input-wrapper` 里，而不是在流里占一个格子。
   *
   * 下标与 `tokens` **一一对应**（不是「第几个可输入词」）：本组件的
   * `drafts` / `solved` / `cursor` 全部以 token 下标为准，渲染时只跳过标点，
   * 这样三套下标不会互相错位。
   *   · 词后的标点 → 前一个词的 suffix（`mud,` 的逗号跟 `mud` 走）
   *   · 句首标点（引号等）→ 后一个词的 prefix
   */
  const punctHints = useMemo(() => {
    const hints: Array<{ prefix: string; suffix: string }> = tokens.map(() => ({
      prefix: "",
      suffix: "",
    }))
    let leading = ""
    let last = -1
    tokens.forEach((t, i) => {
      if (t.typeable) {
        hints[i].prefix = leading
        leading = ""
        last = i
      } else if (last >= 0) {
        hints[last].suffix += t.text
      } else {
        leading += t.text
      }
    })
    // 整句没有一个可输入词时，把标点留在最后一个 hint 上，不至于丢字
    if (last === -1 && leading && hints.length > 0) hints[hints.length - 1].suffix = leading
    return hints
  }, [tokens])

  /**
   * 每个输入框的**基准宽度**：与句子练习页同一套测量（`measureWordInputWidth`）。
   *
   * 不能拿 `ch` 估：练习页的宽度是「这段文字的真实像素宽 + 按字号缩放的余量
   * （0.18/0.10/0.45/0.35 那几个 magic number，见 lib/dictation-measure）」，
   * 估出来的框会整体偏宽，一行七八个词就排不下、看着也和练习页不像。
   *
   * 宿主在挂载后的那个 effect 里已经配好（此时 `tokens` 还是空的），
   * 等句子到位再量，量到的就是最终字体/样式。
   */
  const baseWidths = useMemo(
    () => tokens.map((t) => measureWordInputWidth(t.text)),
    [tokens],
  )

  /**
   * 兜底校正后的最小宽度（按槽位记）。
   *
   * 现场（用户反馈，华为平板）：打错词、输入比原词长时框在变宽，但打头的字母会被
   * 顶出下划线，一格只看到「3 个半 / 4 个半」字符。原因是部分内核里 `<input>` 自己
   * 的文字排版比探针 span 宽一点点，探针量出来的宽就短了几像素；框一旦比内容窄，
   * `text-align: center` + 光标在末尾会让浏览器把 `scrollLeft` 推成正数，左侧内容
   * 被挤出可视区。所以这里不再只信探针，用输入框自己的 `scrollWidth` 再核一次。
   * 与句子练习页（`DictationPractice`）同一套兜底，只是这边用 state 存增量。
   */
  const [fitWidths, setFitWidths] = useState<
    Record<number, { value: string; width: number }>
  >({})
  useLayoutEffect(() => {
    if (slotFocus == null) return
    const el = slotRefs.current[slotFocus]
    if (!el) return
    // 无论是否溢出都把横向滚动归零：保证第一个字母一定在横线里露出来
    resetInputScroll(el)
    const needed = inputOverflowWidth(el)
    if (needed == null) return
    const value = el.value
    setFitWidths((prev) => {
      const cur = prev[slotFocus]
      if (cur && cur.value === value && cur.width >= needed) return prev
      return { ...prev, [slotFocus]: { value, width: needed } }
    })
  }, [slotFocus, drafts])

  /**
   * 每个输入框最终用的宽度：探针量出的基准 / 随内容增长 与「自身溢出校正」取大。
   *
   * `fitWidths` 里绑了当时的值：用户删字后 `value` 变了就不再套用旧的兜底宽，
   * 框才会跟着缩回去，而不是一直停在最宽的那次。
   */
  const slotWidths = useMemo(
    () =>
      tokens.map((t, i) => {
        const base = dynamicInputWidth(drafts[i] ?? "", baseWidths[i] ?? 100, t.text)
        const fit = fitWidths[i]
        return fit && fit.value === (drafts[i] ?? "") && fit.width > base ? fit.width : base
      }),
    [tokens, drafts, baseWidths, fitWidths],
  )

  /** 交给练习页那张词卡的「本句词表」：有这一份，卡片里「本句中的意思」
      用的是这句话自己的中文，而不是词典里排第一的那个义项。 */
  const contextWords = useMemo(
    () =>
      tokens
        .map((t) => t.word)
        .filter((w): w is PracticeWord => Boolean(w))
        .map((w) => ({ english: w.english, chinese: w.chinese ?? null, definition: null })),
    [tokens],
  )

  // ─── 载入数据 ───────────────────────────────────────────────────────────
  useEffect(() => {
    let cancelled = false
    async function load() {
      setLoading(true)
      setLoadError(null)
      const minLoadingWait = new Promise<void>((resolve) => {
        window.setTimeout(resolve, 300)
      })
      try {
        // 顺序必须**按时间轴**，不能走练习页那套「课时内混排」：
        // 混排是给文本课防「背下一句」用的，视频课拿混排会直接播错句子。
        const [sentRes, lessonRes] = await Promise.all([
          fetch(`/api/courses/sentences?lessonId=${encodeURIComponent(lessonId)}&order=sequence`),
          fetch(`/api/courses/${encodeURIComponent(courseId)}/lessons`),
          minLoadingWait,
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
    setWrong(tokens.map(() => false))
    setMistakes(0)
    setResult(null)
    playCountRef.current = 0
    // 光标落到第一个需要输入的词上
    const firstTypeable = tokens.findIndex((t) => t.typeable)
    setCursor(firstTypeable === -1 ? 0 : firstTypeable)
    /*
      这里**不能**清空 `slotRefs`：ref 回调在 commit 阶段就执行完了，本 effect
      排在下面的聚焦 effect 之前，清空等于把刚挂上的输入框引用扔掉，聚焦 effect
      随后只能拿到空数组。中译英换句后往往再走一次 playing→typing，第二次聚焦
      时 refs 已被后续渲染补回来；听写停在 typing 时没有第二次机会，就表现为
      「进入下一题不聚焦」。旧槽位由 ref 回调在卸载时 delete 自己清掉。
    */
  }, [index, current, tokens])

  // ─── 焦点：进入 typing 或换句时，落到第一个还没敲对的词 ──────────────────
  // 逐词输入框各自持有焦点，所以**不能**跟着每次击键重设焦点（那等于每敲一个字
  // 就抢一次光标）。只在阶段切换 / 换句时落一次。
  useEffect(() => {
    if (phase !== "typing") return
    const at = tokens.findIndex((t, i) => t.typeable && !solved[i])
    const el = slotRefs.current[at === -1 ? 0 : at] ?? slotRefs.current.find(Boolean) ?? null
    el?.focus()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, index])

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
    const ms = video.currentTime * 1000
    setPositionMs(ms)
    /*
      观看模式的指针推进**不看 phase**：连续播放时「播到哪一句」只由视频当前
      时间决定。挂在 phase 上会漏掉非本组件按钮触发的播放（原生媒体键、
      `video.play()`、自动续播……），那时 phase 还停在 idle，字幕就再也不动了。
      暂停时 timeupdate 本来就不触发，这里不会误推。
    */

    /*
      观看模式：**指针按视频当前时间查表**，不是「到句尾就 +1」。

      原来的写法是「`ms >= current.endMs` 就让下标 +1」，但句中之间大量是静音
      （实测「The Monkey」77 句里 72 个间隔 > 300ms、最大 11.7 秒）。结果是
      **静音一开始字幕就切到下一句**：字幕比声音提前一整个空隙，平均约 1.5 秒，
      最长十秒以上；而 +1 是纯顺序推进，跨过一句就永久差一句，再也回不来。
      用户反馈的原话是「句子进度和实际动画里的进度不一致，字母和动画里的说话
      时间对不上」—— 说的就是这一段。

      改成按时间定位后，字幕停留到下一句真的开口才换，且每次 timeupdate 都
      重新校准（拖进度条、复读回到句首、跳句都能自愈）。口径与下面的进度条
      一致（那边一直是 `sentences.findIndex(s => s.endMs >= at)`）。
    */
    if (isWatch) {
      /*
        观看模式播到**片尾**才停，不是最后一句说完就停。

        2026-11 用户反馈：「it's only mud 之后就停止不再播放，但后面一直到 5:11」。
        原因是这里原先有 `isPastLastSentence(ms) → pause()`：最后一句 4:30 说完，
        后面 40 秒的片尾（打扫、笑声、片尾曲）被判成「练完了」直接掐掉 ——
        观看模式本来就是「看完这一集」，提前结束等于把片子剪短了。

        现在只做一件事：按时间查表定位当前句。最后一句之后的静音里下标停在
        最后一句（字幕停留，符合字幕惯例），视频自己播到 `onEnded` 进 finished。
      */
      const target = sentenceIndexAt(ms, sentences)
      if (target !== index) {
        playCountRef.current = 0
        setIndex(target)
      }
      return
    }

    // 只要视频在播放（哪怕移动端系统控件绕过 startPlayback 恢复播放），都必须严格在段尾停住，
    // 防止视频一路往下播而句子停在原地不同步。
    if (phase !== "playing" && video.paused) return

    if (ms >= current.endMs) {
      // 复读：这一句还没播够遍数就回到段首重来。句乐部的「每句 2/3 遍」
      // 就是这个语义 —— 同一句连听几遍再敲，而不是整段循环。
      if (playCountRef.current + 1 < repeat) {
        playCountRef.current += 1
        video.currentTime = (current.startMs ?? 0) / 1000
        return
      }

      // 其余三种模式都要停在段尾：这是「边看边练」成立的前提 ——
      // 画面与你要处理的那句永远对得上。
      video.pause()
      setPlaying(false)
      setPhase(isShadow ? "shadowing" : "typing")
    }
  }, [current, phase, repeat, isWatch, isShadow, index, sentences])

  // ─── 播放控制 ───────────────────────────────────────────────────────────
  const startPlayback = useCallback(() => {
    const video = videoRef.current
    if (!video) return
    // 非观看模式下，如果视频当前时间落在当前句范围之外（例如刚载入时的 1s 封面帧，
    // 或已经越过本句段尾），开播前自动对齐到本句 startMs，避免画面和句子错位。
    if (!isWatch && current && current.startMs != null && current.endMs != null) {
      const nowMs = video.currentTime * 1000
      if (nowMs < current.startMs - 120 || nowMs >= current.endMs - 80) {
        video.currentTime = current.startMs / 1000
        setPositionMs(current.startMs)
        playCountRef.current = 0
      }
    }
    void video.play().catch(() => {
      // 浏览器可能因为「没有用户手势」拒绝自动播放（尤其是恢复页面进度时）。
      // 这不是错误，退化成「等用户按播放」即可，不要弹提示。
      setPlaying(false)
      setPhase("idle")
    })
    setPlaying(true)
    setPhase("playing")
  }, [isWatch, current])

  const seekToSentence = useCallback(
    (nextIndex: number, autoplay = true) => {
      const video = videoRef.current
      const target = sentences[nextIndex]
      if (!video || !target || target.startMs == null) return
      video.currentTime = target.startMs / 1000
      setPositionMs(target.startMs)
      setIndex(nextIndex)
      playCountRef.current = 0
      // 换句就收起「显示答案」的只读态：那是上一句的答案，带到下一句会看串。
      setRevealed(false)
      // 连错计数与翻句定时器都只属于上一句。
      attemptsRef.current = 0
      if (advanceTimerRef.current != null) {
        window.clearTimeout(advanceTimerRef.current)
        advanceTimerRef.current = null
      }
      // 窄屏下点选句子后自动收起抽屉，避免列表遮挡画面
      if (typeof window !== "undefined" && window.innerWidth <= 1023) {
        setPanelOpen(false)
      }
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
    /*
      打字类模式的「开局」：屏幕上那块「准备好了吗？点我开始」不只是个按钮，
      空格 / 回车 / 点画面上的大播放键都应该等价于点它。
      原来只把 phase 推成 playing、没把 `started` 置真，于是**用键盘开始之后
      那块蓝色按钮还杵在中间**（用户 2026-11 报的就是这个）。
    */
    if (typingMode && !started) {
      setStarted(true)
      playCountRef.current = 0
      video.currentTime = (current.startMs ?? 0) / 1000
      startPlayback()
      return
    }
    if (video.paused) {
      // 已经在本句段尾（敲完了但还没进入下一句）时，按播放应该从头重播本句，
      // 否则会立刻又触发段尾暂停，看起来像「按了没反应」。
      //
      // 只对**打字类模式**回退到段首：观看模式是连续播放，用户暂停在句子中间，
      // 再按播放就该从那里继续；回退到段首等于「按一下倒退十几秒」。
      if (typingMode && current.endMs != null && video.currentTime * 1000 >= current.endMs) {
        video.currentTime = (current.startMs ?? 0) / 1000
        playCountRef.current = 0
      }
      startPlayback()
    } else {
      video.pause()
      setPlaying(false)
      // 手动暂停不算「段播完」，所以要区分：暂停后仍然可以敲（用户可能想
      // 只看不听、或者倒回去看）。
      // 只有打字类模式进 typing —— 那一阶段会画输入格、画面缩到 44vh；观看和
      // 跟读暂停时进 idle，否则画面会莫名其妙缩一截，而且观看模式的字幕定位
      // （handleTimeUpdate 只在 playing 时推进）会从此停住。
      setPhase(typingMode ? "typing" : "idle")
    }
  }, [current, startPlayback, typingMode, started])

  /** 重播本句（不影响复读计数，语义是「我没听清，再来一遍」）。 */
  const replaySentence = useCallback(() => {
    const video = videoRef.current
    if (!video || !current) return
    video.currentTime = (current.startMs ?? 0) / 1000
    playCountRef.current = 0
    startPlayback()
  }, [current, startPlayback])

  // 跟读的录音 / 评测 / 错误文案全部由 `SpeakingPractice` 自己负责
  // （与练习页口语模式同一份实现），这里不再持有 MediaRecorder。

  /**
   * 退出「影院模式」。三条路都要走通，因为移动端没有 Esc：
   *   1. 真的进了 Fullscreen API → 退出去；
   *   2. 浏览器不支持/被拒（iOS Safari 对非 video 元素压根没有 requestFullscreen）
   *      → 只退 CSS 那套 `is-fullscreen`；
   *   3. 无论哪种，都把控制条亮回来。
   */
  const exitCinema = useCallback(() => {
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {})
    }
    setFullscreen(false)
    setControlsVisible(true)
  }, [])

  const toggleFullscreen = useCallback(() => {
    const target = mainRef.current
    if (!target) return
    if (document.fullscreenElement || fullscreen) {
      exitCinema()
      return
    }
    // 先乐观置位：iOS Safari 上 `requestFullscreen` 不存在，若只靠
    // `fullscreenchange` 事件驱动，按钮会「点了没反应」。
    setFullscreen(true)
    setControlsVisible(true)
    void target.requestFullscreen?.().catch(() => {
      // 被拒也保留 CSS 影院模式：画面照样铺满，右上角的退出键照样能退。
    })
  }, [fullscreen, exitCinema])

  useEffect(() => {
    function onChange() {
      const on = document.fullscreenElement != null
      setFullscreen(on)
      setControlsVisible(true)
    }
    document.addEventListener("fullscreenchange", onChange)
    return () => document.removeEventListener("fullscreenchange", onChange)
  }, [])

  /** 练习页明暗：写回与文本课共用的 `practice_theme`，两个练习页同步生效。 */
  const changeThemeStyle = useCallback((next: ThemeStyle) => {
    setThemeStyle(next)
    saveThemeStyle(next)
    // 手动选过就不再「跟随系统」，否则下一次系统变化会把用户的选择盖掉。
    if (getPracticeSettingsSnapshot().followSystemTheme) {
      writePracticeSettings({ ...getPracticeSettingsSnapshot(), followSystemTheme: false })
    }
  }, [])

  /** 设置面板的统一写入口：面板只抛 patch，落盘与订阅通知都在 store 里。 */
  const applySettings = useCallback((patch: Partial<PracticeSettings>) => {
    writePracticeSettings({ ...getPracticeSettingsSnapshot(), ...patch })
    if (patch.inputStyle !== undefined) {
      setInputStyle(patch.inputStyle)
    }
  }, [])

  /**
   * 「跟随系统主题」。
   *
   * 只监听 `prefers-color-scheme`，不改 `followSystemTheme` 本身 —— 用户选
   * 「跟随系统」后，系统切浅色就跟着变浅，切回深色再变回来。手动点顶栏主题
   * 会关掉这个开关（见 toggleTheme），三种选择互斥且可预期。
   */
  useEffect(() => {
    if (!videoSettings.followSystemTheme) return
    const mq = window.matchMedia("(prefers-color-scheme: light)")
    const apply = () => {
      const next: ThemeStyle = mq.matches ? "light" : "dark"
      setThemeStyle(next)
      saveThemeStyle(next)
    }
    apply()
    mq.addEventListener("change", apply)
    return () => mq.removeEventListener("change", apply)
  }, [videoSettings.followSystemTheme])

  /**
   * 移动端防下拉刷新 + 底色同步：
   *   1. 视频跟练页是全屏沉浸壳（fixed inset-0），若不锁 html/body 的
   *      overscroll-behavior-y，手机下滑稍一到顶就会触发浏览器下拉刷新。
   *   2. 把 html/body 底色同步到当前练习主题，避免深色模式下底部安全区或
   *      回弹时露出白边。
   */
  useEffect(() => {
    const html = document.documentElement
    const body = document.body
    const prevHtmlOverscroll = html.style.overscrollBehaviorY
    const prevBodyOverscroll = body.style.overscrollBehaviorY
    const prevHtmlBg = html.style.backgroundColor
    const prevBodyBg = body.style.backgroundColor
    const bg = themeStyle === "dark" ? "#0b0d12" : "#f4f7fb"

    html.style.overscrollBehaviorY = "none"
    body.style.overscrollBehaviorY = "none"
    html.style.backgroundColor = bg
    body.style.backgroundColor = bg

    return () => {
      html.style.overscrollBehaviorY = prevHtmlOverscroll
      body.style.overscrollBehaviorY = prevBodyOverscroll
      html.style.backgroundColor = prevHtmlBg
      body.style.backgroundColor = prevBodyBg
    }
  }, [themeStyle])

  /**
   * 浮层菜单（变速 / 复读 / 字幕 / 更多）：点面板外的任何地方就收起。
   *
   * 为什么要在 document 上监听：这几个菜单是**绝对定位的小面板**，视觉上浮在
   * 控制卡上方，但页面其余部分并不会因为菜单打开而变暗 —— 用户点空白处期望
   * 它消失（用户 2026-11 报的就是「字幕选择框点空白不消失」）。
   * 触发按钮自己挂 `data-menu-trigger`，这里跳过它们，否则「点同一个按钮」
   * 会被本函数关掉、又被 onClick 打开，看着像没反应。
   */
  useEffect(() => {
    if (!menu && !headerMoreOpen && !modeMenuOpen) return
    const onDown = (e: PointerEvent) => {
      const el = e.target as HTMLElement | null
      if (menu && !el?.closest(".anim-menu") && !el?.closest("[data-menu-trigger]")) {
        setMenu(null)
      }
      if (headerMoreOpen && !el?.closest(".header-more-wrapper")) {
        setHeaderMoreOpen(false)
      }
      if (modeMenuOpen && !el?.closest(".mode-dropdown-wrapper")) {
        setModeMenuOpen(false)
      }
    }
    document.addEventListener("pointerdown", onDown, true)
    return () => document.removeEventListener("pointerdown", onDown, true)
  }, [menu, headerMoreOpen, modeMenuOpen])

  // 全屏下鼠标静止 2.5 秒就把控制条收起来 —— 否则悬在画面上挡字幕。
  //
  // 但**只在观看模式收**：打字/跟读模式的控制条上有「提交 / 再听一遍 / 进度条」，
  // 那不是「看电影时的浮层」，收起来等于把操作藏了。2026-11 加了「进页面自动
  // 全屏」之后这条更关键 —— 整页一直在全屏态，鼠标一停 2.5 秒控制条就消失。
  const bumpControls = useCallback(() => {
    setControlsVisible(true)
    if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current)
    hideTimerRef.current = window.setTimeout(() => {
      if (!document.fullscreenElement) return
      if (typingMode || isShadow) return
      setControlsVisible(false)
    }, 2500)
  }, [typingMode, isShadow])

  useEffect(() => {
    return () => {
      if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current)
    }
  }, [])

  // ─── 人离开就暂停（2026-11 用户要求）─────────────────────────────────────
  /* 「退出浏览器要暂停」：视频课是「看到哪算哪」，人不在时继续播等于把进度偷偷
     推走 —— 回来已经错过好几句，还必须自己往回拖。两个事件都要挂：
       · `pagehide`：关标签页、前进/后退、移动端切走（比 unload 可靠，且不阻止 bfcache）
       · `visibilitychange`：切到别的标签页 / 锁屏 / 最小化窗口
     只暂停，不自动恢复：回来按一下播放即可，不会出现「切回来突然开始响」。 */
  useEffect(() => {
    const pauseOnLeave = () => {
      const el = videoRef.current
      if (el && !el.paused) el.pause()
      setPlaying(false)
      if (!typingMode) setPhase("idle")
    }
    const onVisibility = () => {
      if (document.visibilityState === "hidden") pauseOnLeave()
    }
    document.addEventListener("visibilitychange", onVisibility)
    window.addEventListener("pagehide", pauseOnLeave)
    return () => {
      document.removeEventListener("visibilitychange", onVisibility)
      window.removeEventListener("pagehide", pauseOnLeave)
    }
  }, [typingMode])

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

  const completeLesson = useCallback(() => {
    setPhase("finished")
    setCompletionModalOpen(true)
    sfxVideoLessonComplete()
    const currentSettings = getPracticeSettingsSnapshot()
    if (currentSettings.completionConfetti) {
      startCompletionFireworks()
    }
  }, [])

  const finishSentence = useCallback(
    (mistakeCount: number) => {
      const tone = mistakeCount === 0 ? "perfect" : mistakeCount <= 2 ? "good" : "keep"
      const text = mistakeCount === 0 ? "Perfect" : mistakeCount <= 2 ? "Good" : "Keep trying"
      setResult({ text, tone })
      // 全对才响庆祝音 + 礼花（与句子练习页同一套音效与礼花配置）
      const timing = getPracticeSettingsSnapshot()
      if (mistakeCount === 0) {
        sfxVideoSuccess()
        if (timing.confetti) {
          fireSuccessBurst(timing.confettiStyle)
        }
      }
      // 连击积分：零失误才累加，敲错就清零（和句乐部那句「连击积分」一致）。
      setCombo((c) => (mistakeCount === 0 ? c + 1 : 0))
      setPhase("typing")
      setDone((prev) => new Set(prev).add(index))
      recordLessonProgress({
        courseId,
        lessonId,
        index,
        sentenceId: sentences[index]?.id,
      })

      /*
        翻句节奏由设置决定（2026-11 用户要求把节奏做成可调）：
          · 答对停留 `videoAfterCorrect` 秒：先让人看清 Perfect/Good；
            0 = 手动，停在结果上等用户自己按 → 或点下一句。
          · 句间停顿 `videoPauseAfter` 秒：句前的空白，和「答对停留」是两件事。
        定时器存在 ref 上：连按提交/连续两句不能叠出两个 setTimeout，否则会连翻。
      */
      if (advanceTimerRef.current != null) {
        window.clearTimeout(advanceTimerRef.current)
        advanceTimerRef.current = null
      }
      if (timing.videoAfterCorrect <= 0) return
      advanceTimerRef.current = window.setTimeout(() => {
        advanceTimerRef.current = null
        const advance = () => {
          if (index < sentences.length - 1) {
            sfxVideoQuestion()
            seekToSentence(index + 1, true)
          } else {
            completeLesson()
          }
        }
        if (timing.videoPauseAfter > 0) {
          advanceTimerRef.current = window.setTimeout(advance, timing.videoPauseAfter * 1000)
        } else {
          advance()
        }
      }, timing.videoAfterCorrect * 1000)
    },
    [courseId, lessonId, index, sentences, seekToSentence, completeLesson],
  )

  /* 句乐部 dock 里那三个键：提交 / 显示答案 / 播放声音。
   * 我们的输入是每词一个格子，敲完最后一格会自动结算，但句乐部允许敲到一半
   * 主动提交 —— 所以「提交」要能随时把当前内容判一遍。 */
  const submitAnswer = useCallback(() => {
    if (compositionStateRef.current.isComposing) return
    // 逐格判定，并把结果落到 `wrong` 上：**没填的格子也要标红**
    // （用户要求「按 enter 的话，没填的横线也要变红」）。
    const judge = getPracticeSettingsSnapshot()
    const nextWrong = tokens.map((t, i) => {
      if (!t.typeable) return false
      return judgeWord(drafts[i] ?? "", judge) !== judgeWord(t.text, judge)
    })
    setWrong(nextWrong)
    const mistakes = nextWrong.reduce((n, bad) => (bad ? n + 1 : n), 0)
    if (mistakes > 0) {
      /*
        有错就停在本句，只标红，不结算 —— 这一步不能走 `finishSentence`：
        它 800ms 后**无条件**切下一句（那是逐词模式的正确语义，所有词都敲对
        才会走到那里），整句提交时错词的红框还没看清就被下一句顶掉了。
        2026-11 用户报的「整句提交后纠错，纠错后直接进下一句」就是这条路径。
        与句子练习页同一口径：答错留在本句、聚焦第一个错词，改完再提交。
      */
      sfxVideoError()
      setResult({ text: "再试一次", tone: "keep" })
      // 连错计数：到达设置阈值就自动展开答案（0 = 从不）。
      attemptsRef.current += 1
      if (judge.videoAutoRevealAfter > 0 && attemptsRef.current >= judge.videoAutoRevealAfter) {
        setRevealed(true)
        setResult({ text: `连错 ${attemptsRef.current} 次，已显示答案`, tone: "good" })
      }
      const firstWrong = nextWrong.findIndex(Boolean)
      if (firstWrong >= 0) {
        setCursor(firstWrong)
        slotRefs.current[firstWrong]?.focus()
        slotRefs.current[firstWrong]?.select()
      }
      return
    }
    finishSentence(mistakes)
  }, [tokens, drafts, finishSentence])

  /*
    点「提交」时如果输入法还在组词（候选词带下划线），先把候选词上屏再判题。
    软键盘上那颗浮动提交按钮的 `onPointerDown` 会 preventDefault 以保住焦点 ——
    副作用是输入框不会 blur、compositionend 不会来，`submitAnswer` 第一行的
    `isComposing` 守卫就把整次点击静默吞掉了。这正是「带下划线点提交没反应，
    直接敲英文却正常」的原因（2026-11 iPhone 反馈）。
    先 blur 让输入法提交候选词，等 React 把 committed 文本写进 drafts 后再判题。
  */
  const submitRef = useRef(submitAnswer)
  useLayoutEffect(() => {
    submitRef.current = submitAnswer
  }, [submitAnswer])
  const commitAndSubmit = useCallback(() => {
    const el = focusedSlotElRef.current
    if (el && compositionStateRef.current.isComposing) {
      el.blur()
      window.setTimeout(() => submitRef.current(), 0)
      return
    }
    submitAnswer()
  }, [submitAnswer])

  /* 「显示答案」只把本句切成完成态（下面的只读字幕带），**不往 drafts 里写正确词**。
     写了就等于整句已经"填完"，输入区被只读带顶掉，用户既没法再自己敲、
     也切不回输入模式 —— 2026-11 用户报的就是这个。 */
  const revealAnswer = useCallback(() => {
    setRevealed(true)
    setResult({ text: "已显示答案", tone: "good" })
  }, [])

  /** 「回到输入」：收起画面上的答案，恢复逐词输入。drafts 里保留用户自己敲的内容。 */
  const backToInput = useCallback(() => {
    setRevealed(false)
    // 视频可能还在播（phase 不在 typing），那样回来只有一句提示、没有输入格。
    // 和中途点词查义一样，这里直接把局面切回输入态 —— 用户点的就是「我要自己敲」。
    setPhase("typing")
    window.setTimeout(() => {
      const at = tokens.findIndex((t, i) => t.typeable && !solved[i])
      slotRefs.current[at === -1 ? 0 : at]?.focus()
    }, 0)
  }, [tokens, solved])

  /** 答案现在是盖在画面上的一层，所以「显示答案」是可逆开关：再点一次就收起来。 */
  const toggleReveal = useCallback(() => {
    if (revealed) backToInput()
    else revealAnswer()
  }, [revealed, revealAnswer, backToInput])

  const resetLessonProgress = useCallback(() => {
    setDone(new Set())
    setCombo(0)
    setMistakes(0)
    setElapsedMs(0)
    setRevealed(false)
    setResult(null)
    setCompletionModalOpen(false)
    seekToSentence(0, !isWatch)
    toast.info("本课进度已重置回第 1 句", { duration: 2000 })
  }, [seekToSentence, isWatch])

  // ─── 键盘：空格播放/暂停、左右切句、显示答案、F 全屏 ─────────────────────
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (
        shortcutModalOpen ||
        settingsOpen ||
        exitOpen ||
        feedbackOpen ||
        completionModalOpen ||
        resetConfirmOpen
      ) {
        return
      }
      // 软键盘不会发 Meta / Control / Alt，也不会带 metaKey/ctrlKey/altKey ——
      // 这几种事件只可能来自实体键盘，用来把触屏设备上藏掉的 ⌨ 入口放出来。
      if (
        !hwKbRef.current &&
        (e.key === "Meta" ||
          e.key === "Control" ||
          e.key === "Alt" ||
          e.metaKey ||
          e.ctrlKey ||
          e.altKey)
      ) {
        hwKbRef.current = true
        setHasHardwareKb(true)
      }

      const target = e.target as HTMLElement | null
      const inInput = target?.tagName === "INPUT" || target?.tagName === "TEXTAREA"

      // Esc 优先收起菜单，其次收起已展开的答案（与句子练习页一致）
      if (e.key === "Escape") {
        if (menu || headerMoreOpen || modeMenuOpen) {
          e.preventDefault()
          setMenu(null)
          setHeaderMoreOpen(false)
          setModeMenuOpen(false)
          return
        }
        if (revealed) {
          e.preventDefault()
          backToInput()
          return
        }
      }

      // 再听一遍：与句子练习页 `play` 同一份绑定（默认 Ctrl+A，全平台统一物理 Ctrl，
      // Mac 上不再抢占 Command+A 全选）。放在 inInput 判断**之前**：用户在词格里
      // 敲字时按也应该重听，而不是什么都不发生。
      if (matchShortcut(e, "play", shortcuts)) {
        e.preventDefault()
        replaySentence()
        return
      }

      // 显示/收起答案：与句子练习页 `answer` 同一份绑定（默认 ↑，可自定义），
      // 放在 inInput 判断之前，输入框聚焦时与失焦时行为完全一致。
      if (typingMode && matchShortcut(e, "answer", shortcuts)) {
        e.preventDefault()
        toggleReveal()
        return
      }

      /*
        上一句 / 下一句：键位与句子练习页同一份绑定（`practice-shortcuts.ts` 的
        `prevSent` / `nextSent`，默认 Shift + ← / →）。

        为什么必须放在 `inInput` 放行**之前**：切句是页面级的动作，跟「这一格
        里敲什么」无关。原先放在后面，词格一聚焦这两下就被整段 return 吞掉，
        必须先点一下空白处失焦才能翻句（2026-11 用户报的「输入框聚焦时上一句
        下一句没反应」）。带上修饰键也正好避开「← → 在输入框里移光标」的歧义：
        原生行为（整词跳 / 跳到行首）由 preventDefault 拦掉。

        换句后焦点会落到新一句的第一个词格（见切句后的聚焦 effect），
        所以连续按可以一直往下翻，不用来回点。
      */
      if (matchShortcut(e, "prevSent", shortcuts)) {
        e.preventDefault()
        if (index > 0) seekToSentence(index - 1)
        return
      }
      if (matchShortcut(e, "nextSent", shortcuts)) {
        e.preventDefault()
        if (index < sentences.length - 1) seekToSentence(index + 1)
        return
      }

      if (inInput) return

      /*
        三个 dock 键的快捷键（2026-11 用户要求）：Enter 提交 / answer 显示答案 /
        play 再听一遍 —— 与句子练习页 dock 上那组提示同口径。
      */
      if (e.key === "Enter") {
        if (!typingMode) return
        e.preventDefault()
        submitAnswer()
        return
      }
      if (e.key === " ") {
        // 跟读模式的空格属于「按住说话」——交给 `SpeakingPractice` 自己处理，
        // 否则会一边录音一边把视频播起来（两套 document 级监听）。
        if (isShadow) return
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
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [
    togglePlay,
    index,
    sentences.length,
    seekToSentence,
    toggleFullscreen,
    replaySentence,
    isShadow,
    typingMode,
    submitAnswer,
    toggleReveal,
    backToInput,
    shortcuts,
    shortcutModalOpen,
    settingsOpen,
    exitOpen,
    feedbackOpen,
    completionModalOpen,
    resetConfirmOpen,
    menu,
    headerMoreOpen,
    modeMenuOpen,
    revealed,
  ])

  const commitWord = useCallback(
    (at: number, raw: string) => {
      const expected = tokens[at]
      if (!expected || !expected.typeable) return
      const judge = getPracticeSettingsSnapshot()
      const typed = judgeWord(raw, judge)
      const want = judgeWord(expected.text, judge)
      if (!typed) return

      if (typed !== want) {
        attemptsRef.current += 1
        setMistakes((m) => m + 1)
        // 标红 + 抖一下 + 错误音（与句子练习页同一套：`.word-input.incorrect`）
        setWrong((prev) => {
          const next = [...prev]
          next[at] = true
          return next
        })
        sfxVideoError()
        // 逐词模式也会累计连错：用户可能一直改不对同一个词，答案提示该出现。
        if (judge.videoAutoRevealAfter > 0 && attemptsRef.current >= judge.videoAutoRevealAfter) {
          setRevealed(true)
          setResult({ text: `连错 ${attemptsRef.current} 次，已显示答案`, tone: "good" })
        }
        // 不清空输入：让用户看到自己打错的内容再改，比「打错就吞掉」更友好。
        // 也不锁焦点 —— 用户可以直接点下一个词继续敲（自由切换），回来再改。
        return
      }

      // 先在**本地**推进一份 solved，再据此决定「下一个该敲的词」——
      // 不能读 setSolved 之后的 state（同一次事件里读不到新值），
      // 否则最后一个词敲完时 findIndex 还会找到它自己，永远进不了下一句。
      const nextSolved = [...solved]
      nextSolved[at] = true
      setSolved(nextSolved)
      setWrong((prev) => {
        if (!prev[at]) return prev
        const next = [...prev]
        next[at] = false
        return next
      })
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
        slotRefs.current[remaining]?.focus()
        slotRefs.current[remaining]?.select()
      }
    },
    [tokens, solved, mistakes, finishSentence],
  )

  /**
   * 每个词输入框的键盘处理（与练习页的 `handleKeyDown` 同口径）：
   * 空格 / 回车 = 提交这一格并跳到下一个没敲对的词。
   */
  /**
   * 整句纠错模式下的「空格 = 跳到下一个词」。
   *
   * 句子练习页的空格本来就是这个语义（只移动焦点，不判题）；视频课原先空格
   * 顺带判词，是因为它只有逐词一条路。加了纠错方式之后，空格在整句模式下
   * 必须退化成纯移动，否则「整句」就成了空话。
   * 顺序与 Tab 同一套（只走可输入的词格，到头回绕）。
   */
  const focusNextEditable = useCallback(
    (at: number, dir: 1 | -1 = 1) => {
      const order = tokens.map((t, i) => (t.typeable ? i : -1)).filter((i) => i >= 0)
      if (order.length < 2) return
      const pos = order.indexOf(at)
      if (pos < 0) return
      const nextAt = order[(pos + dir + order.length) % order.length]
      slotRefs.current[nextAt]?.focus()
      slotRefs.current[nextAt]?.select()
    },
    [tokens],
  )

  const handleSlotKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>, at: number) => {
      // 安卓英文联想键盘打字时（带下划线），直接按回车键也必须立刻落定并提交，
      // 不要吞掉 Enter 强迫用户先点候选词。
      if (e.key === "Enter" || e.keyCode === 13) {
        if (compositionStateRef.current.isComposing) {
          e.preventDefault()
          commitAndSubmit()
          return
        }
      }
      if (compositionStateRef.current.isComposing) return
      if (e.key === " " || e.key === "Enter") {
        e.preventDefault()
        /*
          纠错方式（设置 → 练习 → 纠错方式，两页共用一项）：
            · 逐词 —— 空格/回车 = 判这一个词（commitWord 的既有行为，标红抖一下）；
            · 整句（默认）—— 空格只跳格、回车直接提交整句；中间既不标红也不标绿，
              判题全部集中在最后那一次，与句子练习页同一套手感。
          现读快照而不是读 `instantWordCheck` 闭包：本回调只绑定一次，
          闭包会停在首渲染那一版（与本文件其它 ref 处理的坑一致）。
        */
        const keySettings = getPracticeSettingsSnapshot()
        if (keySettings.instantWordCheck) {
          commitWord(at, drafts[at] ?? "")
          return
        }
        /*
          空格行为（设置 → 答题）：
            · false（默认，现状）空格 = 跳到下一个词，Enter = 提交整句；
            · true 空格 = 直接提交整句（句乐部「按空格提交答案」那档）。
          只在整句模式生效：逐词模式下空格就是「判这个词」，没有第二种解释。
        */
        if (e.key === "Enter" || keySettings.videoSpaceSubmits) {
          submitAnswer()
          return
        }
        focusNextEditable(at)
        return
      }
      if (e.key === "Tab") {
        // Tab / Shift+Tab = 在词格之间自由切换（哪怕上一个词是错的也能走）。
        // 句子练习页用裸 ←/→ 换格，视频课这里**故意不跟**：词格里的裸 ←/→
        // 要留给光标（改半个词时得能挪），换格走 Tab；手机软键盘也没有 Tab，
        // 所以这只是桌面上的一条便利路径，不承担主交互。
        // （上一句/下一句用的是带修饰键的 ⌘/Ctrl+←/→，见全局 keydown，不冲突。）
        e.preventDefault()
        const order = tokens.map((t, i) => (t.typeable ? i : -1)).filter((i) => i >= 0)
        if (order.length > 1) {
          const pos = order.indexOf(at)
          const nextAt = order[(pos + (e.shiftKey ? order.length - 1 : 1)) % order.length]
          slotRefs.current[nextAt]?.focus()
          slotRefs.current[nextAt]?.select()
        }
        return
      }
      if (e.key === "Backspace" && !(drafts[at] ?? "")) {
        // 当前词还是空的：退格回上一个还能改的词，清掉它接着改
        const prev = tokens.reduce(
          (found, t, i) => (i < at && t.typeable && !solved[i] ? i : found),
          -1,
        )
        if (prev >= 0) {
          e.preventDefault()
          const next = [...drafts]
          next[prev] = ""
          setDrafts(next)
          setCursor(prev)
          slotRefs.current[prev]?.focus()
        }
      }
    },
    [drafts, tokens, solved, commitWord, toggleReveal, focusNextEditable, submitAnswer],
  )

  /** 输入框受控值：只写草稿，判题在空格/回车时做（与练习页一致）。 */
  const handleSlotChange = useCallback(
    (at: number, value: string, committed = false) => {
      /*
        组词（composition）中：**只同步草稿**，不判题、不跳格。

        早前这里是 `if (!committed && isComposing) return`，等于把输入法里的
        半成品文本丢掉。输入框是受控组件（`value={drafts[at]}`），下一次重渲染
        就会把它写回旧值 —— 正在组词的内容被抹掉、输入法会话被打断，用户看到的
        就是「网站打不了字」。部分安卓输入法根本不发 `compositionend`，
        只等它还会永久卡在组词态。
      */
      const composing = !committed && compositionStateRef.current.isComposing
      if (committed) {
        const accepted = acceptCommittedPracticeText(compositionStateRef.current, value)
        value = accepted.text ?? ""
      }
      const inputSettings = settingsRef.current
      if (inputSettings.externalKeyboardEnglishOnly && containsDisallowedEnglishInput(value)) {
        setResult({ text: "请使用英文输入法", tone: "keep" })
        value = value.slice(0, value.search(/[\u3400-\u4dbf\u4e00-\u9fff\u{20000}-\u{2ffff}]/u))
      }
      if (composing) {
        const composingText = value.replace(/\s+/g, "")
        setDrafts((prev) => {
          if (prev[at] === composingText) return prev
          const next = [...prev]
          next[at] = composingText
          return next
        })
        // 没有空白 = 还在组词，到此为止（判题/跳格都在下面的分支里）。
        if (composingText === value) return
        // 出现空白 = 这个词已经上屏（部分输入法不补发 compositionend），
        // 清掉标记后继续走下面的「空格 = 提交」分支。
        compositionStateRef.current = finishPracticeComposition(compositionStateRef.current)
      }
      /*
        手机/平板的软键盘：空格**不会**以 `keydown` 的形式到达（被输入法当组词
        分隔吃掉了），而是直接把一个 U+0020 塞进 input 的 value。于是原来的实现
        只是把空格写进草稿 —— 用户看到的就是「按空格切不到下一个词」（2026-11
        平板/手机反馈）。

        这里按句子练习页 `handleInput` 同一口径兜底：value 里出现任何空白，
        就把空白抹掉，并**当作一次提交**（中间的词跳到下一个，最后一个词触发
        整句结算）。所有空白一起抹，IME 的 nbsp、自动补的尾随空格都算。
      */
      if (/\s/.test(value)) {
        const cleaned = value.replace(/\s+/g, "")
        setDrafts((prev) => {
          const next = [...prev]
          next[at] = cleaned
          return next
        })
        setWrong((prev) => {
          if (!prev[at]) return prev
          const next = [...prev]
          next[at] = false
          return next
        })
        // 软键盘的空格同样按当前纠错方式走：逐词 = 判这一格；
        // 整句 = 只跳格，或按设置直接提交整句（与 handleSlotKeyDown 同口径）。
        const softSettings = getPracticeSettingsSnapshot()
        if (softSettings.instantWordCheck) commitWord(at, cleaned)
        else if (softSettings.videoSpaceSubmits) submitAnswer()
        else focusNextEditable(at)
        return
      }

      if (value.length > 0) sfxVideoTyping()
      setDrafts((prev) => {
        const next = [...prev]
        next[at] = value
        return next
      })
      // 一改动就把这一格的红框清掉：红框表达的是「刚才那次判题错了」，不是永久烙印
      setWrong((prev) => {
        if (!prev[at]) return prev
        const next = [...prev]
        next[at] = false
        return next
      })
    },
    [commitWord, focusNextEditable, submitAnswer],
  )

  // 手机端软键盘弹起时，将底栏控制条贴合在键盘正上方（与句子练习页同一套 visualViewport 算法）
  useEffect(() => {
    if (!typingMode) {
      setControlsKbDock((prev) =>
        prev.docked ? { docked: false, bottom: 0, kbOpen: false } : prev,
      )
      return
    }
    const measure = () => {
      const touch = window.matchMedia("(pointer: coarse)").matches
      if (!touch) {
        setControlsKbDock((prev) =>
          prev.docked ? { docked: false, bottom: 0, kbOpen: false } : prev,
        )
        return
      }
      const vv = window.visualViewport
      const vvBottom = vv ? vv.offsetTop + vv.height : window.innerHeight
      const rawBottom = Math.max(0, Math.round(window.innerHeight - vvBottom))
      const kbOpen = rawBottom >= 80
      const inputFocused =
        slotFocus !== null ||
        (document.activeElement instanceof HTMLInputElement &&
          document.activeElement.classList.contains("word-input"))
      const docked = (kbOpen || inputFocused) && phase !== "finished"
      // 抵消 mobile-density.css 挂在 .practice-shell 上的 zoom: 0.92
      const shellEl = appRef.current?.closest(".practice-shell") as HTMLElement | null
      const rawZoom = shellEl ? Number.parseFloat(window.getComputedStyle(shellEl).zoom || "1") : 1
      const shellZoom = Number.isFinite(rawZoom) && rawZoom > 0.2 ? rawZoom : 1
      const nextBottom = docked && kbOpen ? Math.round(rawBottom / shellZoom) + 6 : 0
      setControlsKbDock((prev) =>
        prev.docked === docked &&
        prev.kbOpen === kbOpen &&
        Math.abs(prev.bottom - nextBottom) <= 2
          ? prev
          : { docked, bottom: nextBottom, kbOpen },
      )
    }
    const onFocusChange = () => window.requestAnimationFrame(measure)
    const raf = window.requestAnimationFrame(measure)
    const vv = window.visualViewport
    vv?.addEventListener("resize", measure)
    vv?.addEventListener("scroll", measure)
    window.addEventListener("resize", measure)
    window.addEventListener("orientationchange", measure)
    document.addEventListener("focusin", onFocusChange)
    document.addEventListener("focusout", onFocusChange)
    return () => {
      window.cancelAnimationFrame(raf)
      vv?.removeEventListener("resize", measure)
      vv?.removeEventListener("scroll", measure)
      window.removeEventListener("resize", measure)
      window.removeEventListener("orientationchange", measure)
      document.removeEventListener("focusin", onFocusChange)
      document.removeEventListener("focusout", onFocusChange)
    }
  }, [slotFocus, typingMode, phase, index])

  // ─── 点词：停下来查义 ───────────────────────────────────────────────────
  /* 词卡用的是练习页那张 `WordDetailCard`，它靠一个全局 click 监听
     `.clickable-word` 来打开 —— 所以光标/字幕带上的词只要挂上
     `clickable-word` + `data-word`，就复用了同一套卡片、同一个 /api/dict/word
     数据源、同一个「加入单词本」。这里只补一件事：点词时把视频停下来。 */
  const pauseForWordCard = useCallback(() => {
    const video = videoRef.current
    if (video && !video.paused) {
      video.pause()
      setPlaying(false)
      if (typingMode) setPhase("typing")
    }
  }, [typingMode])

  /* 句内「念到第几个词」的底色高亮已经删掉（2026-11 用户要求：「句内的进度透明
     底色很不准确」）。原来是 `spokenWordIndex` 按句首句尾均摊估算的 —— 词级时间
     没有入库，而句级窗口里常含大段静音/音效，估出来的位置和真人嘴型对不上，
     看着像字幕在乱跳。现在这一块交给「句子级的真实时间轴」：整句随说话切换，
     句内不再假装知道念到哪个词。 */

  /* 句乐部的「完成态」：**所有可敲的词都判定正确**，词槽才换成完成视图 ——
     音标 / 词 / 词性·释义，和观看模式那一套完全一样。
     这里必须只看 solved，不能看 drafts：2026-11 实测，按「草稿恰好写对」也算
     完成的话，最后一个词敲完最后一个字母、还没按空格结算，练习区就被只读
     字幕带顶掉 —— 用户既没法回车提交，也没法回去补敲，手感就是「输入框没了」。
     现在改成敲完最后一格由 commitWord 自己结算（`remaining === -1` → finishSentence）。 */
  const solvedAll = tokens.length > 0 && tokens.every((t, i) => !t.typeable || solved[i])
  /*
    什么时候显示「完成态」那条带（`.anim-band`）。

    2026-11 用户要求：观看模式的句子、以及其它模式里的「查看答案」，都要**复用
    句子练习页的完成态组件**（`AnnotatedSentence`），别再自己画一套逐词字幕带。
    于是三个场景共用它：
      · 观看模式           —— 一直显示（它就是这一句的正文）
      · 打字类模式敲完一句 —— 显示（原来那种「切成只读带」的完成态）
      · 打字类模式看答案   —— 显示，**且不换掉输入格**：`revealed` 只是往下面多
        加一条带，草稿与光标都还在，可以对着答案继续敲（2026-11 那次「输入框
        没了」的回归就是把它写进 drafts 造成的，见 revealAnswer 的注释）。
  */
  const showBand =
    Boolean(current) && (isWatch || (typingMode && (revealed || (started && solvedAll))))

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
    recordLessonProgress({ courseId, lessonId, index })
  }, [index, sentences.length, STORAGE_KEY, courseId, lessonId])

  // 输入框个性化：字体 / 字号 / 样式（下划线 or 方框）与句子练习页共用同一份偏好。
  //
  // 为什么必须调 `applyPersonalization`：练习页的输入框样式不是写死的 ——
  // 默认是 `.input-style-underline`（透明底 + 3px 底线），只有用户选了「方框」
  // 才用 `.word-input` 自带的那套深色圆角框。那个**类必须挂在壳内部的元素上**
  // （选择器是 `.practice-shell .input-style-underline …`），所以挂到 `.anim-app`。
  // 少了这一步，视频课的输入框会退回套用基础样式 —— 看起来就是「和练习页不一样」。
  //
  // 注意 `applyPersonalization` 是**命令式**改 DOM（classList.toggle），而 `.anim-app`
  // 的 className 由 React 按 `exitOpen` / `settingsOpen` 算出来 —— 一旦开关过设置
  // 面板或退出弹窗，React 会把 className 整个重写，命令式加的类就被抹掉，格子退回
  // 「深色方框」。所以类名必须交给 React：见下面的 `inputStyle` 状态与 render 里的
  // className 拼接。`applyPersonalization` 继续负责 CSS 变量与测量探针。
  useEffect(() => {
    const el = appRef.current
    if (!el) return
    const settings = loadDictationInputSettings()
    applyPersonalization(el, settings)
    // 与 DOM 上的类保持同一事实来源：React 每次重渲染都要把类拼回去
    setInputStyle(settings.inputStyle)
    // 输入框宽度不是 CSS 算的，是量出来的（见 lib/dictation-measure）：
    // 同一个「探针」必须挂在这个带 `.input-style-underline` 的宿主里，
    // 否则量不到本页的字体变量与横线内边距，宽度会整体偏小/偏大。
    configureMeasureHost(el)
    invalidateMeasureCache()
    return () => disposeMeasureElements()
  }, [])

  /*
    看片偏好的初始化与迁移（2026-11 用户要求「偏好全局化」）。

    改造前字幕/倍速是**按课时**存的（`anim_subs_<lessonId>`、`anim_rate_<lessonId>`），
    每换一集都要重设。现在统一进 `tn_practice_settings`：
      · 首次挂载时把当前课时那对旧键读出来，迁移成全局默认（只迁一次，靠
        `videoPrefsMigrated` 标记）；之后旧键不再读取；
      · 课时只保留 `anim_pos_<lessonId>`（看到第几句），这是真正该按课时记的东西；
      · 明暗仍走 `practice_theme`，与句子练习页同一个键。
    一律在 mount 后读 localStorage，不在 render 里读 —— 服务端没有 localStorage，
    写在 render 会让首帧在深/浅之间抖动（hydration mismatch）。
  */
  useEffect(() => {
    let initialTheme = loadThemeStyle()
    try {
      // 用户从未单独设过 practice_theme 时，继承全站深浅主题，避免深色首页进视频页突然变白
      if (
        window.localStorage.getItem("practice_theme") === null &&
        document.documentElement.dataset.siteTheme === "dark"
      ) {
        initialTheme = "dark"
      }
    } catch {
      /* 隐私模式忽略 */
    }
    setThemeStyle(initialTheme)
    const stored = getPracticeSettingsSnapshot()
    let next = stored
    if (!stored.videoPrefsMigrated) {
      const patch: Partial<PracticeSettings> = { videoPrefsMigrated: true }
      try {
        const raw = window.localStorage.getItem(SUBS_KEY)
        if (raw) {
          const legacy = JSON.parse(raw) as Partial<SubtitleFlags>
          patch.videoSubsEn = legacy.en ?? DEFAULT_SUBS.en
          patch.videoSubsZh = legacy.zh ?? DEFAULT_SUBS.zh
          patch.videoSubsPhonetic = legacy.phonetic ?? DEFAULT_SUBS.phonetic
          patch.videoSubsPos = legacy.pos ?? DEFAULT_SUBS.pos
          patch.videoSubsDefinition = legacy.definition ?? DEFAULT_SUBS.definition
        }
        const legacyRate = Number(window.localStorage.getItem(RATE_KEY) ?? "0")
        if (SPEEDS.includes(legacyRate as (typeof SPEEDS)[number])) {
          patch.videoRate = legacyRate
        }
      } catch {
        // 旧数据坏了就按默认值迁移，别把首屏挂死
      }
      next = { ...stored, ...patch }
      writePracticeSettings(next)
    }
    // 只跑一次：旧键只迁一次，之后课时切换不该再把旧值盖回来
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // 卸载时清掉翻句定时器，避免离开页面后还去调已卸载组件的 setState。
  useEffect(() => {
    return () => {
      if (advanceTimerRef.current != null) window.clearTimeout(advanceTimerRef.current)
    }
  }, [])

  // ─── 渲染 ───────────────────────────────────────────────────────────────
  /**
   * 外壳。**本组件自己渲染 `.practice-shell`**（而不是由页面文件里的 wrapper
   * 提供），因为明暗开关要写在这一层的 `data-theme` 上 —— 与
   * `DictationPractice` 同构：`data-theme="light"` 才出现浅色覆盖，缺省即深色，
   * 服务端首帧也是深色，浅色用户刷新时不会先闪一帧黑。
   *
   * `.anim-shell` 是这一页的沉浸层（`position: fixed; inset: 0`），见
   * animation-practice.css 顶部「沉浸层」段。
   */
  const appRef = useRef<HTMLDivElement | null>(null)

  const shell = (children: React.ReactNode) => (
    <div
      className={"practice-shell anim-shell" + (immersive ? " immersive-mode" : "")}
      data-theme={themeStyle === "light" ? "light" : undefined}
      data-custom-accent={videoSettings.accentColor !== "default" ? "true" : undefined}
      data-custom-bg={videoSettings.customBgColor ? "true" : undefined}
      data-custom-text={videoSettings.customTextColor ? "true" : undefined}
      data-custom-answer={videoSettings.customAnswerColor ? "true" : undefined}
      data-answer-color={videoSettings.answerRevealColor ? "true" : undefined}
      style={practiceStyleVars(videoSettings) as CSSProperties}
    >
      {/*
        `exit-modal-open`：退出弹窗打开时把视频藏起来（见 animation-practice.css）。
        小米平板（MIUI 浏览器 / 部分 Android WebView）会把 <video> 提升成
        系统级视频层，那个层**不受 z-index 约束** —— 弹窗会被画面整个盖住。
        与其和设备的合成器搏斗，不如在弹窗期间让画面不可见（用户此刻也不会看片）。
      */}
      <div
        className={
          "anim-app" +
          // 输入框样式类由 React 持有：见上面 `inputStyle` 状态的注释。
          // 只有「横线」需要加类，`.word-input` 的基础样式本来就是方框。
          (inputStyle === "underline" ? " input-style-underline" : "") +
          (exitOpen ? " exit-modal-open" : "") +
          (settingsOpen || shortcutModalOpen || completionModalOpen ? " settings-panel-open" : "")
        }
        ref={appRef}
        data-hw-keyboard={hasHardwareKb ? "true" : undefined}
        onPointerDown={(e) => {
          if (!typingMode || !revealed) return
          const t = e.target as HTMLElement | null
          if (
            t?.closest(".anim-band") ||
            t?.closest(".anim-drill-actions") ||
            t?.closest(".anim-mobile-actions") ||
            t?.closest(".cyber-header") ||
            t?.closest(".word-detail-card") ||
            t?.closest("button") ||
            t?.closest("input")
          ) {
            return
          }
          backToInput()
        }}
      >
        {children}
      </div>
    </div>
  )

  if (loading) {
    return shell(<PracticeLoading />)
  }

  if (loadError) {
    return shell(<div className="anim-hint">{loadError}</div>)
  }

  if (!lesson || sentences.length === 0) {
    return shell(
      <div className="anim-hint">
        这一课还没有可跟练的视频或句子。请确认已在后台导入该集的媒体与时间轴。
      </div>,
    )
  }

  const totalMs = lesson.durationMs ?? sentences[sentences.length - 1].endMs ?? 0
  const progress = totalMs > 0 ? Math.min(100, (positionMs / totalMs) * 100) : 0

  /**
   * 画面上的字幕层已经整个删掉了。
   *
   * 原先它承担三件事：观看模式的正文、中译英/听写的「显示答案」、跟读的原文。
   * 现在三件都有更合适的落点：
   *   · 观看模式与「显示答案」→ 画面下方的完成态带（`AnnotatedSentence`，与练习页同源）
   *   · 跟读 → `SpeakingPractice` 自己就带句子 + 逐词注释
   * 留着它只会把同一句话在画面上再压一遍，还挡住画面。
   */

  /** 句子列表里的词：有词表就用词表（可以点词查义），没有就按空格切。 */
  const rowParts = (s: PracticeSentence) =>
    s.words?.length
      ? s.words.map((w) => ({ text: w.english, word: w as PracticeWord | null }))
      : s.english
          .split(/\s+/)
          .filter(Boolean)
          .map((text) => ({ text, word: null as PracticeWord | null }))

  /** 完成态带认的是 `Sentence` 形状，这里把接口下发的视频句子投影过去。
      它只读 `english / chinese / words` 三个字段（见 lib/annotated-sentence）。 */
  const annotatedSentence: Sentence = {
    id: current?.id ?? "",
    english: current?.english ?? "",
    chinese: current?.chinese ?? "",
    words_count: current?.words?.length ?? 0,
    category: "",
    difficulty: 1,
    tags: [],
    words: current?.words ?? null,
  }

  /**
   * 完成态带（复用句子练习页的 `AnnotatedSentence`）。
   *
   * `overlay` = 盖在**视频画面最下方**的半透明浮层 —— 打字类模式的「显示答案」
   * 走这条（2026-11 用户要求：答案贴在画面上，视线不用在视频和下方卡片之间来回跳）。
   * 观看模式的正文带、以及敲完一句的完成态仍走原来的「画幅下方一条卡」。
   */
  const renderBand = (overlay: boolean) =>
    showBand && current ? (
      <div
        className={
          "anim-band" +
          (overlay ? " is-overlay" : "") +
          (subs.phonetic ? "" : " is-no-phonetic") +
          (subs.pos ? "" : " is-no-pos") +
          (subs.definition ? "" : " is-no-def")
        }
      >
        {subs.en && (
          // 点带子里的词要弹词卡（`.clickable-word` 由全局 WordDetailCard 接管），
          // 顺手把视频停下 —— 不然卡片刚打开，画面还在往下滚。
          <div
            className="anim-band-sentence"
            onClick={(e) => {
              if ((e.target as HTMLElement).closest(".clickable-word")) pauseForWordCard()
            }}
          >
            <AnnotatedSentence sentence={annotatedSentence} />
          </div>
        )}
        <div className={"anim-band-foot" + (mode === "c2e" && revealed ? " is-c2e-revealed" : "")}>
          <span className="anim-band-zh">{subs.zh ? current.chinese : ""}</span>
          {/* 「再听一遍」用文字而不是喇叭图标（2026-11 用户指定）：播放控制
              里已经有一个 🔊, 同一个动作出现两个图标，哪个是「重听」全靠猜。 */}
          <button
            type="button"
            className="anim-cbtn anim-cbtn-text anim-band-replay"
            onClick={replaySentence}
            title={`从本句开头重播（${replayShortcutText}）`}
          >
            再听一遍
          </button>
        </div>
      </div>
    ) : null

  return shell(
    <>
      {/*
        顶栏。类名不是自己起的一套，而是**直接复用句子练习页那套**
        （`DictationPractice` 的 `.cyber-header` + 三层 `.header-top` /
        `.header-progress` / `.header-meta`，样式在 practice.css 与
        practice-ui-tuning.css 里）——2026-11 用户要求「视频课练习页顶部导航栏，
        包括标题栏、右侧按钮区，都要和句子课练习页一致」。

        这样做还白捡了两件事：
          · 浅色主题的所有覆盖（`.practice-shell[data-theme="light"] .cyber-header`
            等）自动生效，不用再抄一份；
          · 左侧「退出」与「课程 > 课节」的字号、间距和文本课永远同源。
        唯一的局部改动是位置：`.cyber-header` 原本是 `position: fixed`（文本课
        靠它盖在滚动内容上），这里由 animation-practice.css 改成静态行 ——
        视频页的外壳本身就是 fixed 的，套一层固定定位只会重复。
      */}
      <header className="cyber-header">
        <div className="header-top">
          <div className="header-left">
            <button
              type="button"
              className="btn-abort"
              title="退出练习（可选择回首页 / 课程详情 / 上下课）"
              onClick={() => setExitOpen(true)}
            >
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              >
                <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                <polyline points="16 17 21 12 16 7" />
                <line x1="21" y1="12" x2="9" y2="12" />
              </svg>
              <span className="btn-abort-text">退出</span>
            </button>
            <div className="header-course-info">
              <div className="header-title-main">
                <span className="unit-name">{lesson.title}</span>
                {sentences.length > 0 ? (
                  <span className="header-title-count">
                    ({index + 1}/{sentences.length})
                  </span>
                ) : null}
              </div>
              <span className="course-sep">&gt;</span>
              <span className="course-name">{courseTitle || "视频跟练"}</span>
            </div>
          </div>

          <div className="header-right">
            <div className="mode-switcher-scope" style={{ display: "contents" }}>
              <div className={`mode-dropdown-wrapper${modeMenuOpen ? " open" : ""}`}>
                <button
                  type="button"
                  className="mode-dropdown-trigger"
                  onClick={() => setModeMenuOpen((v) => !v)}
                  title="切换视频跟练模式"
                >
                  <span className="mdt-text">{VIDEO_MODE_LABELS[mode]}</span>
                  <svg
                    className="mdt-arrow"
                    width="10"
                    height="10"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                  >
                    <polyline points="6 9 12 15 18 9" />
                  </svg>
                </button>
                <div className="mode-dropdown-menu">
                  {VIDEO_PRACTICE_MODES.map((m) => (
                    <button
                      key={m}
                      type="button"
                      className={`mode-dropdown-item${m === mode ? " active" : ""}`}
                      onClick={() => {
                        setModeMenuOpen(false)
                        if (m === mode) return
                        window.location.href = videoPracticeHref(courseId, lessonId, m)
                      }}
                    >
                      <span>{VIDEO_MODE_LABELS[m]}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
            <div className="header-divider" />
            <div className="header-controls">
              <PracticeHeaderButton
                label="句表"
                title="查看本课全部句子并快速跳转"
                pressed={panelOpen}
                className="anim-panel-toggle"
                onClick={() => setPanelOpen((v) => !v)}
                icon={
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                    <line x1="8" y1="6" x2="21" y2="6" />
                    <line x1="8" y1="12" x2="21" y2="12" />
                    <line x1="8" y1="18" x2="21" y2="18" />
                    <line x1="3" y1="6" x2="3.01" y2="6" />
                    <line x1="3" y1="12" x2="3.01" y2="12" />
                    <line x1="3" y1="18" x2="3.01" y2="18" />
                  </svg>
                }
              />
              <PracticeHeaderButton
                label="沉浸"
                pressed={immersive}
                title={immersive ? "退出沉浸模式" : "开启极简沉浸模式"}
                onClick={toggleImmersive}
                icon={
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M4 9V6a2 2 0 0 1 2-2h3" />
                    <path d="M20 9V6a2 2 0 0 0-2-2h-3" />
                    <path d="M4 15v3a2 2 0 0 0 2 2h3" />
                    <path d="M20 15v3a2 2 0 0 1-2 2h-3" />
                    <circle cx="12" cy="12" r="2" />
                  </svg>
                }
              />
              <div className={`header-more-wrapper${headerMoreOpen ? " open" : ""}`}>
                <PracticeHeaderButton
                  label="更多"
                  pressed={headerMoreOpen}
                  title="更多操作（全屏 / 快捷键 / 常见问题 / 反馈 / 重置进度）"
                  onClick={() => setHeaderMoreOpen((v) => !v)}
                  icon={
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <circle cx="12" cy="12" r="1.5" />
                      <circle cx="19" cy="12" r="1.5" />
                      <circle cx="5" cy="12" r="1.5" />
                    </svg>
                  }
                />
                <div className={`header-more-menu${headerMoreOpen ? " show" : ""}`}>
                  <PracticeHeaderButton
                    label={fullscreen ? "退出全屏" : "全屏"}
                    pressed={fullscreen}
                    ariaLabel={fullscreen ? "退出全屏" : "进入全屏"}
                    title={fullscreen ? "退出全屏（F）" : "进入全屏（F）"}
                    onClick={() => {
                      setHeaderMoreOpen(false)
                      toggleFullscreen()
                    }}
                    icon={
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        {fullscreen ? (
                          <>
                            <path d="M8 3v3a2 2 0 0 1-2 2H3" />
                            <path d="M21 8h-3a2 2 0 0 1-2-2V3" />
                            <path d="M3 16h3a2 2 0 0 1 2 2v3" />
                            <path d="M16 21v-3a2 2 0 0 1 2-2h3" />
                          </>
                        ) : (
                          <>
                            <path d="M3 8V5a2 2 0 0 1 2-2h3" />
                            <path d="M16 3h3a2 2 0 0 1 2 2v3" />
                            <path d="M21 16v3a2 2 0 0 1-2 2h-3" />
                            <path d="M8 21H5a2 2 0 0 1-2-2v-3" />
                          </>
                        )}
                      </svg>
                    }
                  />
                  <PracticeHeaderButton
                    label="快捷键"
                    title="查看与自定义快捷键"
                    onClick={() => {
                      setHeaderMoreOpen(false)
                      videoRef.current?.pause()
                      setShortcutModalOpen(true)
                    }}
                    icon={
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                        <rect x="2" y="6" width="20" height="12" rx="2" />
                        <line x1="6" y1="10" x2="6.01" y2="10" />
                        <line x1="10" y1="10" x2="10.01" y2="10" />
                        <line x1="14" y1="10" x2="14.01" y2="10" />
                        <line x1="18" y1="10" x2="18.01" y2="10" />
                        <line x1="8" y1="14" x2="16" y2="14" />
                      </svg>
                    }
                  />
                  <div onClick={() => setHeaderMoreOpen(false)}>
                    <PracticeFaqButton />
                  </div>
                  <PracticeHeaderButton
                    label="意见反馈"
                    title="意见反馈"
                    onClick={() => {
                      setHeaderMoreOpen(false)
                      setFeedbackSuffix(
                        buildPracticeFeedbackSuffix({
                          course: courseTitle,
                          lesson: lesson.title,
                          mode: VIDEO_MODE_LABELS[mode],
                          sentence: current?.english,
                        }),
                      )
                      setFeedbackOpen(true)
                    }}
                    icon={
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" /><line x1="12" y1="7" x2="12" y2="13" /><line x1="9" y1="10" x2="15" y2="10" /></svg>
                    }
                  />
                  <PracticeHeaderButton
                    label="重置本课进度"
                    title="从第 1 句重新开始本课"
                    onClick={() => {
                      setHeaderMoreOpen(false)
                      setResetConfirmOpen(true)
                    }}
                    icon={
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <polyline points="1 4 1 10 7 10" />
                        <path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10" />
                      </svg>
                    }
                  />
                </div>
              </div>
              <PracticeHeaderButton
                label="设置"
                title="练习设置"
                pressed={settingsOpen}
                onClick={() => {
                  // 打开设置先暂停：一是配置时不该放着声音，二是部分手机浏览器
                  // （微信 X5 等）在**播放中**会把 video 提到原生合成层，
                  // 面板会被它盖住。暂停后视频留在文档流里，面板才稳定可见。
                  videoRef.current?.pause()
                  setSettingsOpen(true)
                }}
                icon={
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" /></svg>
                }
              />
            </div>
          </div>
        </div>

        {/* 第二层：整课进度（视频位置 / 总时长），与文本课的课时进度条同一位置 */}
        <div className="header-progress">
          <div className="header-progress-fill" style={{ width: `${progress}%` }} />
        </div>

        {/* 第三层：进度数字。与文本课同一套 `.header-stats` 结构 ——
            左「用时」（这里是播放位置 / 总时长），右「第几句 / 共几句」。 */}
        <div className="header-meta">
          <div className="header-stats">
            {/* HUD 开关（设置 → 视频 → 界面显示）：三处数字分别可关 */}
            {videoSettings.videoHudTime ? (
              <span className="mono-text" title="播放位置 / 本集时长">
                {fmtTime(positionMs)} / {fmtTime(totalMs)}
              </span>
            ) : null}
            {videoSettings.videoHudCounter ? (
              <span className="counter" title="当前句 / 总句数">
                {index + 1}
                <span className="counter-separator">/</span>
                {sentences.length} 句
              </span>
            ) : null}
          </div>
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
              : "") +
            // 左右分栏（设置 → 视频 → 布局）：只在练习时启用，观看模式仍居中。
            (typingMode && videoSettings.videoLayout !== "center"
              ? ` is-split-${videoSettings.videoLayout}`
              : "")
          }
          style={{ ["--anim-video-share" as string]: `${videoSettings.videoShare}%` }}
          ref={mainRef}
          onMouseMove={bumpControls}
        >
          {/*
            影院模式的常驻退出键（2026-11 用户报「口语模式全屏后切不回非全屏」）。
            手机没有 Esc，底部控制条又可能被口语评分弹层/长内容盖住，所以出口放在
            右上角固定位置。
            **必须挂在 `.anim-main` 内部**：真进了 Fullscreen API 之后，浏览器只渲染
            全屏元素及其子树，挂在外面的按钮连画都不画（第一版就这么错了一次，
            实测 elementFromPoint 命中不到它）。
          */}
          {fullscreen ? (
            <button
              type="button"
              className="anim-exit-cinema"
              onClick={exitCinema}
              aria-label="退出全屏"
              title="退出全屏"
            >
              ✕
            </button>
          ) : null}

          <div
            className={"anim-material" + (lesson.posterUrl ? " has-poster" : "")}
            ref={stageRef}
          >
            {/* 模糊动态背景：句乐部用 canvas 抓当前帧，我们只能用封面图近似。
                视频课目前（379 集）**全都没有 poster**，所以这层平时是透明的，
                画幅留边看到的是 `.anim-material` 的主题底色 —— 不再是黑边。 */}
            <div
              className="anim-ambient"
              style={
                lesson.posterUrl ? { backgroundImage: `url(${lesson.posterUrl})` } : undefined
              }
            />
            <div className="anim-shade" />

            <div
              className="anim-stage"
              onClick={(e) => {
                setMenu(null)
                // 点完成态带/词卡上的词是在查词，不该同时被当成「播放 / 暂停」手势。
                if ((e.target as HTMLElement).closest(".clickable-word")) return
                togglePlay()
              }}
            >
              <video
                ref={videoRef}
                src={lesson.mediaUrl ?? undefined}
                poster={lesson.posterUrl ?? undefined}
                preload="metadata"
                playsInline
                disablePictureInPicture
                disableRemotePlayback
                controlsList="nodownload noplaybackrate"
                /*
                  微信 / QQ 的 X5 内核默认把 <video> 抢去原生全屏播放：全屏层是
                  系统级合成层，压在所有 DOM 之上，于是「设置」面板一打开就被
                  视频盖住（2026-11 手机端反馈）。加这三个属性要求它用页面内
                  播放器（h5-page），视频就老老实实待在文档流里。
                */
                {...{
                  "webkit-playsinline": "true",
                  "x5-playsinline": "true",
                  "x5-video-player-type": "h5-page",
                }}
                onTimeUpdate={handleTimeUpdate}
                /*
                  画幅比例跟着**片源**走，而不是写死 16/9：库里既有 16:9 的佩奇，
                  也有 4:3 的老片源；写死比例就会在另一边上留边（2026-11 用户
                  反馈的「黑边」）。CSS 用这个变量同时算 max-width / max-height。
                */
                onLoadedMetadata={(e) => {
                  const el = e.currentTarget
                  if (el.videoWidth > 0 && el.videoHeight > 0) {
                    mainRef.current?.style.setProperty(
                      "--anim-video-ratio",
                      (el.videoWidth / el.videoHeight).toFixed(4),
                    )
                  }
                  /*
                    首帧：`preload="metadata"` 下浏览器只拿到时长/尺寸，**不解码画面**，
                    所以新用户第一次进来是一块黑屏（2026-11 用户反馈）。
                    往后挪一点触发一次 seek，浏览器会解码并画出那一帧。

                    为什么是 1s 而不是 0.04s：实测这批剧集前 0.5s 是黑场淡入
                    （0.04 / 0.3 秒取到的画面仍然是黑的，1s 才是片头标题卡）。
                    取 1s 得到的才是用户认知里的「封面帧」；代价是首次播放从 1s 起，
                    对 5 分钟的剧集可以忽略。

                    不自动播放；有断点续看存档时，下面那个 effect 会再 seek 到存档位置，
                    这次封面 seek 就被覆盖掉。
                  */
                  if (el.currentTime < 0.01) {
                    try {
                      const cover = Math.min(1, Math.max(0, (el.duration || 2) - 0.1))
                      el.currentTime = cover
                    } catch {
                      /* 某些 WebView 在 metadata 阶段拒绝 seek，黑屏就黑屏，不抛 */
                    }
                  }
                }}
                onEnded={() => {
                  setPlaying(false)
                  setPhase("finished")
                }}
                onPause={() => setPlaying(false)}
                onPlay={() => {
                  setPlaying(true)
                  if (!isWatch) {
                    setPhase("playing")
                    // 若由系统播放器/手势在句尾之外恢复播放，自动同步到对应句，避免画句错位
                    const el = videoRef.current
                    if (el && current?.endMs != null && el.currentTime * 1000 >= current.endMs + 250) {
                      const synced = sentenceIndexAt(el.currentTime * 1000, sentences)
                      if (synced >= 0 && synced !== index) {
                        playCountRef.current = 0
                        setIndex(synced)
                        setRevealed(false)
                      }
                    }
                  }
                }}
              />

              {/*
                遮挡原片硬字幕（设置 → 视频 → 遮挡字幕）。
                很多片源自带烧录字幕，叠在我们的双语字幕上会糊成两层。遮罩只是
                画面上的一层纯色，不改视频本身；按住上下拖可以挪位置，高度在
                设置里调。pointer 事件必须 stopPropagation，否则会被下面
                `.anim-stage` 的「点一下播放/暂停」吃掉。
              */}
              {videoSettings.videoMaskEnabled ? (
                <div
                  className="anim-subtitle-mask"
                  style={{
                    top: `${videoSettings.videoMaskTop}%`,
                    height: `${videoSettings.videoMaskHeight}%`,
                  }}
                  title="遮住原片字幕，按住上下拖动可调整位置"
                  onClick={(e) => e.stopPropagation()}
                  onPointerDown={(e) => {
                    e.stopPropagation()
                    e.currentTarget.setPointerCapture(e.pointerId)
                    maskDragRef.current = {
                      startY: e.clientY,
                      startTop: videoSettings.videoMaskTop,
                      lastTop: videoSettings.videoMaskTop,
                    }
                  }}
                  onPointerMove={(e) => {
                    const drag = maskDragRef.current
                    if (!drag) return
                    const rect = stageRef.current?.getBoundingClientRect()
                    const height = rect?.height || 1
                    const nextTop = Math.min(
                      95,
                      Math.max(0, drag.startTop + ((e.clientY - drag.startY) / height) * 100),
                    )
                    drag.lastTop = nextTop
                    e.currentTarget.style.top = `${nextTop}%`
                  }}
                  onPointerUp={(e) => {
                    const drag = maskDragRef.current
                    maskDragRef.current = null
                    if (!drag) return
                    e.currentTarget.releasePointerCapture(e.pointerId)
                    // 拖动过程中不写 store（每帧落盘太重），松手才提交一次。
                    applySettings({ videoMaskTop: Math.round(drag.lastTop) })
                  }}
                />
              ) : null}
            </div>

            {/* 中央播放钮：只要处于暂停态就出现（2026-11 用户要求「动画暂停要显示
                播放图标」）。唯一例外是打字阶段 —— 那时画面被按钮盖住会看不清
                要抄的句子，而暂停是段尾的自动行为、不是用户点的。

                观看模式暂停后 `phase` 是 idle（见 togglePlay），所以这里能出现；
                此前暂停会把 phase 写成 typing，于是「暂停了却没有任何图标」。 */}
            {!playing && phase !== "typing" && (
              <button className="anim-bigplay" onClick={togglePlay} aria-label="播放">
                <span>▶</span>
              </button>
            )}

            {/* 「显示答案」的浮层：贴在画面最下方，半透明，盖不住人脸也不会把
                练习区顶下去（用户 2026-11 要求）。
                触屏/窄屏上不用浮层 —— 那里的 video 可能是系统级合成层，会把它
                整个盖掉，改走画框下方那条常驻带（见 `answerInFlow`）。 */}
            {typingMode && revealed && !answerInFlow ? renderBand(true) : null}

            {/* 词卡由练习页那张 `WordDetailCard` 统一接管（见文件末尾的挂载点），
                这里只留播放器自己的浮层与播放钮。 */}
          </div>

          {/* 练习区（中译英 / 听写 / 跟读）。观看模式没有练习区，正文全在下面的
              完成态带里。 */}
          {!isWatch && (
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
                <div className="anim-drill-actions">
                  {typingMode ? (
                    /* 句乐部中译英/听写的 dock 右侧固定这三个键。听写画面上没有原文，
                       「播放声音」就是唯一的线索来源，所以不能藏进快捷键。 */
                    <>
                      <button
                        type="button"
                        className="anim-cbtn anim-cbtn-text anim-cbtn-primary"
                        onPointerDown={(e) => e.preventDefault()}
                        onClick={commitAndSubmit}
                        title="确认提交（Enter）"
                      >
                        <span>✓ 确认</span>
                        <kbd className="anim-btn-kbd">Enter</kbd>
                      </button>
                      <button
                        className="anim-cbtn anim-cbtn-text"
                        onClick={toggleReveal}
                        aria-pressed={revealed}
                        title={
                          revealed
                            ? `收起答案，接着自己敲（${answerShortcutText}）`
                            : `显示答案（${answerShortcutText}）`
                        }
                      >
                        <span>{revealed ? "隐藏答案" : "显示答案"}</span>
                        <kbd className="anim-btn-kbd">{answerShortcutText}</kbd>
                      </button>
                      <button
                        className="anim-cbtn anim-cbtn-text"
                        onClick={replaySentence}
                        title={`从本句开头重播（${replayShortcutText}）`}
                      >
                        <span>再听一遍</span>
                        <kbd className="anim-btn-kbd">{replayShortcutText}</kbd>
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        className="anim-cbtn anim-cbtn-text"
                        onClick={replaySentence}
                        title={`从本句开头重播（${replayShortcutText}）`}
                      >
                        <span>再听一遍</span>
                        <kbd className="anim-btn-kbd">{replayShortcutText}</kbd>
                      </button>
                      <button
                        className="anim-cbtn anim-cbtn-text"
                        onClick={() => seekToSentence(Math.min(sentences.length - 1, index + 1))}
                        disabled={index >= sentences.length - 1}
                        title={`下一句（${nextShortcutText}）`}
                      >
                        <span>下一句</span>
                        <kbd className="anim-btn-kbd">{nextShortcutText}</kbd>
                      </button>
                    </>
                  )}
                </div>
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
                        playCountRef.current = 0
                        if (videoRef.current && current?.startMs != null) {
                          videoRef.current.currentTime = current.startMs / 1000
                          setPositionMs(current.startMs)
                        }
                        startPlayback()
                      }}
                    >
                      准备好了吗？ 点我开始
                      <span className="anim-start-sub">按空格键 / 回车键开始游戏</span>
                    </button>
                  </div>
                ) : (
                  <>
                    {/* 中译英给中文提示；听写一个字都不给 */}
                    {mode === "c2e" && <div className="anim-drill-prompt">{current?.chinese}</div>}
                    {/*
                      输入区**直接用练习页那一套组件标记**（2026-11 用户要求
                      「中译英/听写也要复用句子练习页的组件」）：
                        `.input-container`（换行栅格）
                        `.word-input-wrapper`（每词一格）
                        `input.word-input`（真·输入框，逐词判题）
                        `.slot-punct`（不参与判题的标点）
                      这些类都在 practice.css 里，本页已经 import，所以字号、边框、
                      聚焦光晕、正确/错误态与文本课**同一份**，不再自己造 `.anim-slot`。
                    */}
                    <div
                      className="input-container anim-drill-slots"
                      /*
                        组词标记的兜底清理，和句子练习页（DictationPractice 的
                        onFocusCapture/onBlurCapture）同一套：iOS/部分安卓输入法
                        会丢 compositionend，标记一旦残留成「永久组词中」，
                        submitAnswer 第一行就直接 return —— 按钮和 Enter 全部
                        静默失效，表现正是「提交时灵时不灵」。
                      */
                      onFocusCapture={() => {
                        compositionStateRef.current = finishPracticeComposition(compositionStateRef.current)
                      }}
                      onBlurCapture={() => {
                        compositionStateRef.current = finishPracticeComposition(compositionStateRef.current)
                      }}
                    >
                      {tokens.map((t, i) => {
                        if (!t.typeable) return null
                        const hint = punctHints[i]
                        return (
                          <div
                            className={"word-input-wrapper" + (wrong[i] ? " incorrect" : "")}
                            key={`${current?.id}-in${i}`}
                          >
                            {/* 标点与练习页同构：绝对定位贴在输入框左右，不占格子 */}
                            {hint?.prefix ? (
                              <span className="slot-punct slot-punct-prefix" aria-hidden="true">
                                {hint.prefix}
                              </span>
                            ) : null}
                            <input
                              ref={(el) => {
                                if (el) slotRefs.current[i] = el
                                else delete slotRefs.current[i]
                              }}
                              className={
                                "word-input" +
                                (solved[i] ? " correct" : "") +
                                (wrong[i] ? " incorrect" : "") +
                                (i === cursor && !solved[i] ? " typing" : "")
                              }
                              style={{
                                // 与练习页同一个公式：打字超出原词长时按内容放宽，
                                // 删回原词长时收回基准宽。
                                width: `${slotWidths[i] ?? 100}px`,
                              }}
                              value={drafts[i] ?? ""}
                              type="text"
                              autoComplete="off"
                              autoCapitalize="off"
                              autoCorrect="off"
                              spellCheck={false}
                              lang="en"
                              inputMode="text"
                              enterKeyHint="send"
                              aria-label={`第 ${i + 1} 个词`}
                              onChange={(e) => handleSlotChange(i, e.target.value)}
                              onCompositionStart={() => {
                                 compositionStateRef.current = startPracticeComposition(compositionStateRef.current)
                               }}
                               onCompositionEnd={(e) => {
                                 compositionStateRef.current = finishPracticeComposition(compositionStateRef.current)
                                 handleSlotChange(i, e.currentTarget.value, true)
                               }}
                               onKeyDown={(e) => handleSlotKeyDown(e, i)}
                              onFocus={(e) => {
                                setCursor(i)
                                setSlotFocus(i)
                                focusedSlotElRef.current = e.currentTarget
                              }}
                              onBlur={() => {
                                setSlotFocus(null)
                                focusedSlotElRef.current = null
                              }}
                            />
                            {hint?.suffix ? (
                              <span className="slot-punct slot-punct-suffix" aria-hidden="true">
                                {hint.suffix}
                              </span>
                            ) : null}
                          </div>
                        )
                      })}
                    </div>
                    {/*
                      输入格**不随播放隐藏**（2026-11 用户要求加「再听一遍」快捷键时暴露的）：
                      原先 phase 一进 playing 就把输入区换成一句提示，于是按 ⌘P 重听时
                      正在敲的那一格会整个被卸载 —— 焦点丢失、光标也没了。
                      句子练习页的听写是「音频在放、格子一直在」，这里对齐它：
                      播放中只多一行提示，格子与草稿都留着，可以边听边敲。
                    */}
                    {phase === "playing" && (
                      <div className="anim-drill-hint">
                        正在播放这一句…播完就停，可以边听边敲
                      </div>
                    )}
                    {phase === "finished" && (
                      <div className="anim-drill-hint">
                        全课练完了 🎉 可以点右栏任意一句重练那一句。
                      </div>
                    )}
                  </>
                )
              ) : (
                /*
                  跟读 = **直接复用句子练习页的口语模式组件**（2026-11 用户要求）。
                  `SpeakingPractice` 是听写页 `mode === "speaking"` 时挂的那个组件：
                  句子逐词音标、按住说话、频谱、有道评测、分数卡、次数限制全在里面，
                  视频课这边只需要把「当前句」和「读完怎么走」两张回调接上。
                  之前这套是自己写的（MediaRecorder + 一个紫圆麦克风），
                  和练习页的口语模式是两套 UI、两套错误文案 —— 已删除。
                */
                <div className="anim-drill-shadow">
                  <SpeakingPractice
                    // key 按句：换句就重挂，上一句的评分/逐词结果自然归零
                    // （否则下一句进来看到的还是上一句的词与分数）。
                    key={current?.id ?? index}
                    // 评分卡走弹层：视频课的练习区只有画面下方一条，原地展开会把
                    // 句子/频谱挤成一团（用户 2026-11 反馈）。
                    feedbackMode="modal"
                    text={current?.english ?? ""}
                    translation={current?.chinese ?? ""}
                    sentenceId={current?.id ?? ""}
                    sentenceWords={current?.words}
                    showPhonetics={subs.phonetic}
                    onReplay={replaySentence}
                    onRecordingStart={() => {
                      videoRef.current?.pause()
                      setPlaying(false)
                      setPhase("shadowing")
                    }}
                    onResult={(score) => {
                      // 阈值口径与练习页一致：≥70 记「这句完成」，<70 只是评了分、不记完成
                      if (score >= 70) setDone((prev) => new Set(prev).add(index))
                    }}
                    onAdvance={() => {
                      if (index < sentences.length - 1) {
                        sfxVideoQuestion()
                        seekToSentence(index + 1, true)
                      } else {
                        completeLesson()
                      }
                    }}
                  />
                  <div className="anim-drill-hint">
                    {phase === "shadowing"
                      ? "这一句播完了，按住说话跟着读一遍"
                      : phase === "playing"
                        ? "正在播放这一句…播完就可以跟读"
                        : "按空格播放这一句，播完就可以跟读"}
                  </div>
                </div>
              )}
            </div>
          )}

          {/*
            完成态带：观看模式的正文、以及打字类模式「敲完一句」的完成态。
            打字类模式的「显示答案」在桌面上浮在画面上（见 .anim-material 里
            那句 `renderBand(true)`），不在这里重复渲染；触屏/窄屏上浮层会被
            视频的系统合成层盖住，于是反过来让答案落在这里（`answerInFlow`）。
          */}
          {!(typingMode && revealed && !answerInFlow) ? renderBand(false) : null}

          {/* 控制卡：视频下方独立一张卡；手机端软键盘弹起时自动贴合在键盘正上方 */}
          <div
            className={`anim-controls${controlsKbDock.docked ? " kb-docked" : ""}`}
            style={
              controlsKbDock.docked
                ? {
                    bottom: controlsKbDock.kbOpen
                      ? controlsKbDock.bottom
                      : "calc(6px + env(safe-area-inset-bottom))",
                  }
                : undefined
            }
            onPointerDown={(e) => {
              if (controlsKbDock.docked) e.preventDefault()
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* 移动端专属拇指热区操作栏（≤767px 显示，桌面端隐藏）：
                把原练习卡顶部的「再听一遍 / 显示答案 / ✓ 确认」下沉到底部，
                单手即可点到，且软键盘弹起时随控制卡一起贴合键盘上方。 */}
            {!isWatch && (!typingMode || started) ? (
              <div className="anim-mobile-actions">
                {typingMode ? (
                  <>
                    <button
                      type="button"
                      className="anim-cbtn anim-cbtn-text anim-mobile-act-btn"
                      onPointerDown={(e) => e.preventDefault()}
                      onClick={replaySentence}
                    >
                      再听一遍
                    </button>
                    <button
                      type="button"
                      className={
                        "anim-cbtn anim-cbtn-text anim-mobile-act-btn" +
                        (revealed ? " is-active" : "")
                      }
                      aria-pressed={revealed}
                      onPointerDown={(e) => e.preventDefault()}
                      onClick={toggleReveal}
                    >
                      {revealed ? "隐藏答案" : "显示答案"}
                    </button>
                    <button
                      type="button"
                      className="anim-cbtn anim-cbtn-text anim-cbtn-primary anim-mobile-act-btn anim-mobile-act-submit"
                      onPointerDown={(e) => e.preventDefault()}
                      onClick={commitAndSubmit}
                    >
                      ✓ 确认
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      className="anim-cbtn anim-cbtn-text anim-mobile-act-btn"
                      onClick={replaySentence}
                    >
                      再听一遍
                    </button>
                    <button
                      type="button"
                      className="anim-cbtn anim-cbtn-text anim-cbtn-primary anim-mobile-act-btn anim-mobile-act-submit"
                      onClick={() => seekToSentence(Math.min(sentences.length - 1, index + 1))}
                      disabled={index >= sentences.length - 1}
                    >
                      下一句 →
                    </button>
                  </>
                )}
              </div>
            ) : null}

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
                  title={`上一句（${prevShortcutText}）`}
                >
                  ⏮
                </button>
                <button
                  className="anim-cbtn"
                  onClick={() => seekToSentence(Math.min(sentences.length - 1, index + 1))}
                  title={`下一句（${nextShortcutText}）`}
                >
                  ⏭
                </button>
                <button
                  className="anim-cbtn"
                  onClick={replaySentence}
                  title={`重播本句（${replayShortcutText} / R）`}
                >
                  ↻
                </button>

                {typingMode && (
                  <>
                    {videoSettings.videoHudStudy ? (
                      <span className="anim-stat">
                        <span className="anim-stat-label">学习时长</span>
                        <span className="anim-stat-value">{fmtTime(elapsedMs)}</span>
                      </span>
                    ) : null}
                    {videoSettings.videoHudCombo ? (
                      <span className="anim-stat anim-stat-combo" title="连击积分：连对几句">
                        {combo}
                      </span>
                    ) : null}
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

                {videoSettings.videoHudTime ? (
                  <span className="anim-time">
                    {fmtTime(positionMs)} / {fmtTime(totalMs)}
                  </span>
                ) : null}
              </div>

              {typingMode && (
                <div className="anim-hints">
                  <kbd className="anim-kbd">Enter</kbd>
                  <span className="anim-hint-label">提交</span>
                  <kbd className="anim-kbd">{answerShortcutText}</kbd>
                  <span className="anim-hint-label">显示答案</span>
                  <kbd className="anim-kbd">{replayShortcutText}</kbd>
                  <span className="anim-hint-label">再听一遍</span>
                </div>
              )}

              <div className="anim-ctrl-right">
                {typingMode && started && controlsKbDock.docked ? (
                  <button
                    type="button"
                    className="anim-cbtn anim-cbtn-text anim-cbtn-primary anim-kb-submit-fallback"
                    onPointerDown={(e) => e.preventDefault()}
                    onClick={commitAndSubmit}
                    title="确认提交（Enter）"
                  >
                    ✓ 确认
                  </button>
                ) : null}
                {videoSettings.videoHudCounter ? (
                  <span className="anim-counter" title="当前句 / 总句数">
                    {index + 1} / {sentences.length}
                  </span>
                ) : null}
                <button
                  className="anim-cbtn anim-cbtn-text"
                  data-menu-trigger
                  onClick={() => setMenu((m) => (m === "speed" ? null : "speed"))}
                  title="播放速度"
                >
                  {speed}×
                </button>
                <span className="anim-sep" />
                <button
                  className="anim-cbtn anim-cbtn-text"
                  data-menu-trigger
                  onClick={() => setMenu((m) => (m === "repeat" ? null : "repeat"))}
                  title="句子复读"
                >
                  {repeat === 1 ? "不复读" : `${repeat} 遍`}
                </button>
                <button
                  className="anim-cbtn"
                  aria-pressed={
                    subs.en || subs.zh || subs.phonetic || subs.pos || subs.definition
                  }
                  data-menu-trigger
                  onClick={() => setMenu((m) => (m === "subs" ? null : "subs"))}
                  title="字幕"
                >
                  字
                </button>
              </div>
            </div>

            {/* 浮层菜单：贴在控制卡上沿。只留倍速 / 复读 / 字幕三个跟
                「这一刻怎么播」相关的菜单；设置在顶栏（开独立面板）。 */}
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
                          // 全局偏好：写 store，课时切换后仍是这个速度
                          applySettings({ videoRate: s })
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
                          applySettings({ videoRepeat: r })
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
                        onClick={() => {
                          // 字幕开关也全局化：写进 store，下一集不用重新勾
                          const next = { ...subs, [key]: !subs[key] }
                          applySettings({
                            videoSubsEn: next.en,
                            videoSubsZh: next.zh,
                            videoSubsPhonetic: next.phonetic,
                            videoSubsPos: next.pos,
                            videoSubsDefinition: next.definition,
                          })
                        }}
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
            {/*
              2026-11 用户要求去掉右侧两个按钮（字幕设置 ⚙ / 回到当前句 ◎）：
              字幕开关在底部控制条的「字」里已经有了，同一个动作两个入口；
              「回到当前句」在整行可点的列表里也没有存在感。
              （后来底部控制条又加了一个 ⚙，但它是「纠错方式」，不是字幕 ——
              底部已经有「字」，所以那个齿轮里绝不能出现字幕项，否则又回到
              「一个动作两个入口」。）
            */}
            <span className="anim-panel-title">句子列表</span>
            <button
              type="button"
              className="anim-panel-close"
              onClick={() => setPanelOpen(false)}
              aria-label="关闭句子列表"
            >
              ✕
            </button>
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
                    {/*
                      右栏的单词**不做成查词入口**（2026-11 用户要求）。
                      这一栏的职责是「跳句」：整行是一个按钮，点哪儿都该跳过去。
                      之前每个词还挂着 `.clickable-word`，点词会弹词卡、同时要
                      `stopPropagation` 才不误触跳句 —— 结果整行一半面积点下去没反应。
                      查词的入口留在完成态带和画面上（那里才是精读的地方）。
                    */}
                    <p className="anim-row-en">
                      {parts.map((t, k) => (
                        <span key={`${s.id}-${k}`}>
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

      {/* 点画面字幕 / 完成态带里的任意单词，弹的就是练习页那张词卡：
          它自己挂在 .practice-shell 上、自己监听 .clickable-word 的点击，这里只把它渲染出来。 */}
      <WordDetailCard sentenceId={current?.id} words={contextWords} />

      {/* 退出确认弹窗：与句子练习页同一个组件、同一套去处 */}
      <ExitPracticeModal
        open={exitOpen}
        onClose={() => setExitOpen(false)}
        courseId={courseId}
        lessonId={lessonId}
        kind="video"
        mode={mode}
      />

      {/*
        练习设置面板：与句子练习页**同一个组件**，只是 `surface="video"`。
        两页共用一份 `tn_practice_settings`，所以倍速/字幕/纠错方式在两页之间
        不会各说各话。面板是 portal，挂在这里不参与页面布局。
      */}
      <PracticeSettingsPanel
        open={settingsOpen}
        surface="video"
        settings={videoSettings}
        onChange={applySettings}
        themeStyle={themeStyle}
        onThemeStyleChange={changeThemeStyle}
        onClose={() => setSettingsOpen(false)}
        shortcutRows={shortcutRows}
        onEditShortcuts={() => {
          setSettingsOpen(false)
          setShortcutModalOpen(true)
        }}
        onResetShortcuts={() => {
          setShortcuts(resetShortcuts())
          toast.info("快捷键已恢复默认")
        }}
      />

      {/* 快捷键录制弹窗：与句子练习页共用同一套存储与校验 */}
      <PracticeShortcutModal
        open={shortcutModalOpen}
        shortcuts={shortcuts}
        onShortcutsChange={setShortcuts}
        onClose={() => setShortcutModalOpen(false)}
        actionIds={VIDEO_EDITABLE_SHORTCUT_IDS}
      />

      {/* 全课完成庆祝弹窗（与句子练习页 `.celebration-container` 同源风格） */}
      {completionModalOpen ? (
        <div
          className="anim-celebration-overlay"
          role="dialog"
          aria-modal="true"
          aria-label="本课练习完成"
          onClick={(e) => {
            if (e.target === e.currentTarget) setCompletionModalOpen(false)
          }}
        >
          <div className="celebration-container">
            <div className="celebration-icon">🎉</div>
            <div className="celebration-title">恭喜完成！</div>
            <div className="celebration-message">
              已完成《{lesson.title}》全部 {sentences.length} 句视频跟练
            </div>
            <div className="celebration-stats">
              <div className="celebration-stat-item">
                <div className="celebration-stat-value">{done.size || sentences.length}</div>
                <div className="celebration-stat-label">完成句数</div>
              </div>
              <div className="celebration-stat-item">
                <div className="celebration-stat-value">{fmtTime(elapsedMs)}</div>
                <div className="celebration-stat-label">练习用时</div>
              </div>
              <div className="celebration-stat-item">
                <div className="celebration-stat-value">{combo}</div>
                <div className="celebration-stat-label">当前连击</div>
              </div>
            </div>
            <div className="celebration-buttons">
              <button
                type="button"
                className="celebration-button next-lesson-btn"
                onClick={resetLessonProgress}
              >
                再练一遍
              </button>
              <button
                type="button"
                className="celebration-button secondary-btn"
                onClick={() => {
                  window.location.href = `/home/animation/${courseId}`
                }}
              >
                返回课程详情
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* 意见反馈：与句子页共用弹窗；上下文在点开那一刻已固化进 feedbackSuffix */}
      <FeedbackModal
        open={feedbackOpen}
        onClose={() => setFeedbackOpen(false)}
        context={feedbackSuffix}
      />

      {/* 重置本课进度确认弹窗（替代会打断全屏的原生 window.confirm） */}
      <PracticeConfirmModal
        open={resetConfirmOpen}
        title="重置本课进度"
        message="确定要将本课进度重置回第 1 句吗？当前连击与已完成标记将被清空。"
        confirmLabel="确认重置"
        onConfirm={() => {
          setResetConfirmOpen(false)
          resetLessonProgress()
        }}
        onCancel={() => setResetConfirmOpen(false)}
      />
    </>,
  )
}
