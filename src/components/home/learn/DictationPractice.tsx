"use client"

import { PracticeFaqButton } from "@/components/home/learn/PracticeFaq"
import { PracticeHeaderButton } from "@/components/home/learn/PracticeHeaderButton"
import { useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react"
import type { CSSProperties, ReactNode } from "react"
import type { Sentence, Word } from "@/types"
import { MISTAKE_THRESHOLD_FOR_REVIEW } from "@/lib/review-rules"
import { createReviewSubmission } from "@/lib/review-submission"
import { resolvePracticeImage } from "@/lib/practice-image"
import { courseImageTier, type CourseImageTier } from "@/lib/course-image-tier"
import { practiceImageUrls, prefetchImageSequence, shouldPrefetchImages } from "@/lib/practice-image-prefetch"
import { useSentenceImageIndex } from "@/lib/sentence-images-store"
import { PracticeImage } from "@/components/home/learn/PracticeImage"
import {
  buildSlotHints,
  dictationTokens,
  isAutoFilledToken,
  normalizeQuotes,
} from "@/lib/dictation-tokens"
import { buildWordPhoneticMap, phoneticForToken } from "@/lib/slot-phonetics"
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
  DEFAULT_DICTATION_INPUT_SETTINGS,
  DICTATION_FONT_LABELS,
  DICTATION_FONT_MODAL_LABELS,
  DICTATION_FONT_OPTIONS,
  loadAudioVisualizer,
  loadConfetti,
  loadDictationInputSettings,
  loadFragmentImage,
  loadFragmentMode,
  loadLoopCount,
  loadNextPreview,
  loadImmersive,
  loadSentenceImage,
  loadShowChinese,
  loadFingeringEnabled,
  saveFingeringEnabled,
  loadShowPhonetics,
  loadSlotPhonetics,
  loadSlotHint,
  loadSuccessPlayCount,
  MAX_SUCCESS_PLAY,
  DEFAULT_SUCCESS_PLAY,
  loadThemeStyle,
  loadToolbarDensity,
  saveAutoNext,
  saveAudioVisualizer,
  saveConfetti,
  saveDictationInputSettings,
  saveFragmentImage,
  saveFragmentMode,
  saveLoopCount,
  saveNextPreview,
  hasSentenceImagePref,
  saveSentenceImage,
  saveShowChinese,
  saveShowPhonetics,
  saveSlotPhonetics,
  SPLIT_SENTENCE_LABEL,
  saveSlotHint,
  saveSuccessPlayCount,
  saveThemeStyle,
  saveImmersive,
  saveToolbarDensity,
  applyImmersive,
  type DictationInputSettings,
  type ThemeStyle,
  type ToolbarDensity,
} from "@/lib/practice-prefs"
import {
  getSfxEnabledSnapshot,
  getSfxEnabledServerSnapshot,
  setSfxEnabled,
  subscribeSfxEnabled,
} from "@/lib/sfx"
import { PRACTICE_MODE_LABELS, type PracticeMode } from "@/lib/practice-mode"
import {
  acceptCommittedPracticeText,
  containsDisallowedEnglishInput,
  createPracticeCompositionState,
  finishPracticeComposition,
  startPracticeComposition,
} from "@/lib/practice-input-compat"
import { FeedbackModal } from "@/components/home/FeedbackModal"
// 意见反馈的上下文登记（2026-11 用户要求：反馈自动带上当前练习内容）。
// 弹窗在壳层、句子在深层子组件，走单例读取而不是 props 穿透 —— 见模块注释。
import {
  buildPracticeFeedbackSuffix,
  getPracticeFeedbackContext,
  setPracticeFeedbackContext,
} from "@/components/home/learn/practice-feedback-context"
import { ModeSwitcher } from "./ModeSwitcher"
import { FingeringPractice } from "./FingeringPractice"
// 练习页键盘（2026-11-07 起）：默认是「分区·海军蓝」，用户可在「设置 → 键盘风格」
// 里换皮肤。它原本是 `.fg-*` 那块键盘的副本 —— 用户先要求「复制一套做新风格」，
// 后来决定直接换掉默认外观，所以这里渲染的是副本；原来那个 `FingeringGuide`
// 组件与 `fingering-practice.css` 原样留在仓库里（指法练习模式仍在用同一套样式），
// 只是练习页不再有入口。
import { PracticeKeyboard } from "./PracticeKeyboard"
import {
  getPkbSkinServerSnapshot,
  getPkbSkinSnapshot,
  PKB_SKIN_LIST,
  pkbSkinMeta,
  type PracticeKeyboardSkin,
  setPkbSkin,
  subscribePkbSkin,
} from "@/lib/practice-keyboard-skin"
import {
  DEFAULT_SHORTCUTS,
  VISIBLE_SHORTCUT_IDS,
  isDefaultShortcuts,
  loadShortcuts,
  matchShortcut,
  resetShortcuts,
  saveShortcuts,
  shortcutKbdParts,
  validateCombo,
  type ShortcutBinding,
  type ShortcutId,
} from "@/lib/practice-shortcuts"
import { useIsMacPlatform } from "@/lib/use-platform"
import { normalizeSentences, isExpandedIndexSpace, mapExpandedIndexToRawIndex } from "@/lib/sentence-expand"
import { decideResume } from "@/lib/practice-session"
import { baseSentenceId } from "@/lib/sentence-id"
import { findNextLesson } from "@/lib/course-nav"
import { getCurrentAudioElement, globalSpeak, isSpeaking, stopSpeaking, subscribeSpeaking, waitForSpeechEnd, useTTSSettings, YOUDAO_EN_VOICES } from "@/lib/hooks/useTTSSettings"
import { prefetchTtsAudio } from "@/lib/tts-client"
import {
  attachVisualizer,
  setVisualizerPrepareHook,
  setVisualizerStyle,
  startVisualizer,
  stopVisualizer,
  unlockAudioContext,
} from "@/lib/audio-visualizer"
import { primeSfxAudio } from "@/lib/sfx"
import { fireSuccessBurst, startCompletionFireworks, resetConfetti, type SuccessBurstStyle } from "@/lib/confetti"
import { toast } from "sonner"
import {
  track,
  trackLessonExit,
  trackLessonStart,
  trackPracticeComplete,
  trackPaywallShown,
  trackTrialClaimed,
} from "@/lib/analytics"
import { isTouchPrimaryNow } from "@/lib/desktop-only"
import {
  isAppleTouchDevice,
  isSoftKeyboardOpen,
  revealScrollDelta,
  shouldAutoFocusPracticeInput,
} from "@/lib/practice-soft-keyboard"
import {
  focusPracticeInput,
  focusPracticeInputOnGesture,
  isInteractiveTarget,
  isPinched,
} from "@/lib/practice-focus"
import { InlineSpeakingBar } from "@/components/home/learn/InlineSpeakingBar"
import { SpeakingPractice } from "@/components/home/learn/SpeakingPractice"
import { PuzzlePractice } from "@/components/home/learn/PuzzlePractice"
import { SentenceDirectoryDrawer } from "@/components/home/learn/SentenceDirectoryDrawer"
import { LetterPuzzlePractice } from "@/components/home/learn/LetterPuzzlePractice"
import { WordDetailCard } from "@/components/home/learn/WordDetailCard"
import { SentenceExplainPanel } from "@/components/home/learn/SentenceExplainPanel"
import { StructuredAnswerView } from "@/components/home/learn/StructuredAnswerView"
import { AnnotatedSentence } from "@/components/home/learn/AnnotatedSentence"
import { ExitPracticeModal } from "@/components/home/learn/ExitPracticeModal"
import { armAutoFullscreen } from "@/lib/practice-auto-fullscreen"
import { FreeTimePaywallModal } from "@/components/home/learn/FreeTimePaywallModal"
import { PracticeLoading } from "@/components/home/learn/PracticeLoading"
import { buildStructuredAnswer } from "@/lib/structured-answer"
import { fragmentsForSentence, mergedFragmentGroups } from "@/lib/fragment-practice"
import { BRAND } from "@/lib/brand"
import { TRIAL_DAYS } from "@/lib/trial-days"
import { PLANS, formatYuan } from "@/lib/pricing"
import {
  FREE_PRACTICE_MINUTES_PER_DAY,
  FREE_TIME_BEAT_SECONDS,
  formatRemainingSeconds,
  type FreeTimeInfo,
} from "@/lib/free-time"
import PracticeSettingsPanel from "@/components/home/learn/PracticeSettingsPanel"
import {
  SENTENCE_IMAGE_SCALE_LABELS,
  SENTENCE_IMAGE_SCALE_VALUES,
  loadSentenceImageScale,
  saveSentenceImageScale,
  type SentenceImageScaleKey,
} from "@/lib/practice-prefs"
import {
  FONT_OPTIONS,
  getPracticeSettingsServerSnapshot,
  getPracticeSettingsSnapshot,
  practiceStyleVars,
  subscribePracticeSettings,
  writePracticeSettings,
  type PracticeSettings,
} from "@/lib/practice-settings"
import {
  playErrorSound,
  playKeyboardSound,
  playLessonCompleteSound,
  playQuestionSound,
  playRecordStartSound,
  playSuccessSound,
  preloadPracticeSounds,
} from "@/lib/practice-sound"

/**
 * 音效调用一律包一层守卫：先判 `typeof playTypingSound === 'function'` 再调用。
 *
 * 不要把这层守卫当「可有可无的防御」删掉。音频模块是**独立 chunk**，dev 下
 * Turbopack 内存触顶会自动重启（日志：`Server is approaching the used memory
 * threshold, restarting`），此时浏览器缓存里那份 sfx chunk 与新的模块图对不上，
 * 导出对象上根本没有 playTyping。裸调用会抛 `TypeError: ...playTyping is not a
 * function`，把它**下面那行真正干活的语句**一起带走：
 *   · 打字音效处抛错 → 字符虽已入槽但后续逻辑中断；
 *   · 跳格处音效抛错 → `focusSlot(index, 1)` 永不执行 → **空格/右箭头无法跳到下一词**。
 * 用户看到的就是「打字报错 + 空格不能切词」两个症状，其实是同一个异常。
 * 加守卫后音效失效只会静音，输入路径不受影响。
 */
/**
 * 生成一轮练习的幂等凭证。
 *
 * `crypto.randomUUID` 只在安全上下文（https / localhost）可用，内网 http 访问
 * 时会 undefined —— 那里退化成「时间戳 + 随机串」，仍然够用（只是不再是标准
 * uuid 形态）。长度压在 36 以内：服务端列宽就是 36，超长会被当垃圾值丢掉。
 */
function newRoundId(): string {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return crypto.randomUUID()
    }
  } catch {
    /* 某些老 WebView 上 randomUUID 会抛，往下走兜底 */
  }
  return `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`
}

/**
 * 音效落地：全部走 `@/lib/practice-sound`（照抄 typlingo 的合成参数与素材），
 * 四组音色 / 音量 / 开关都由设置面板下发。
 *
 * 为什么在这里现读 store、而不是闭包捕获 settings：
 * 这三个包装函数在**模块作用域**，被几十个 handler 直接调用。读
 * `getPracticeSettingsSnapshot()` 既不用把 settings 一层层透传到每个调用点，
 * 也不会出现「面板里换了音色、这次练习还是老声音」的闭包滞后。
 */
const KEY_SOUND_MIN_GAP_MS = 40
let lastKeySoundAt = -Infinity

const sfxTyping = () => {
  const f = playKeyboardSound
  if (typeof f !== "function") return
  // 40ms 节流：连打/长按不叠成噪音（原 playTyping 的那层，语速快的人一秒 10~15 击）
  const now = typeof performance !== "undefined" ? performance.now() : Date.now()
  if (now - lastKeySoundAt < KEY_SOUND_MIN_GAP_MS) return
  lastKeySoundAt = now
  const s = getPracticeSettingsSnapshot()
  f(s.keyboardSoundId, s.keyboardSoundVolume, s.keyboardSoundEnabled)
}
const sfxError = () => {
  const f = playErrorSound
  if (typeof f !== "function") return
  const s = getPracticeSettingsSnapshot()
  f(s.errorSoundId, s.errorSoundVolume, s.errorSoundEnabled)
}
const sfxChime = () => {
  const f = playSuccessSound
  if (typeof f !== "function") return
  const s = getPracticeSettingsSnapshot()
  f(s.successSoundId, s.successSoundVolume, s.successSoundEnabled)
}
/** 进入下一题（切句成功、新题已就位）。 */
const sfxQuestion = () => {
  const f = playQuestionSound
  if (typeof f !== "function") return
  const s = getPracticeSettingsSnapshot()
  f(s.questionSoundId, s.questionSoundVolume, s.questionSoundEnabled)
}
/** 开始录音。音量在原站被硬乘 0.4，别在这里再调小。 */
const sfxRecordStart = () => {
  const f = playRecordStartSound
  if (typeof f !== "function") return
  const s = getPracticeSettingsSnapshot()
  f(s.recordStartSoundVolume, s.recordStartSoundEnabled)
}

/**
 * 听写模式（键盘打字）。
 *
 * 为什么另起一个组件而不是改 LearnClient：听写模式与旧版练习页在
 * 结构、判题口径、键盘行为上几乎没有一处重合（旧版空格确认单词、0.5s 自动跳转，
 * 听写模式空格移动焦点、无自动跳转、答对后必进答案回顾屏）。在 2,569 行的旧组件里
 * 改会造成两套语义互相污染，所以新写一份，旧组件保留给其余三种模式。
 *
 * 数据层（取句、恢复进度、上报、金币、分析）全部复用既有接口，避免两套实现
 * 在「进度写到哪里」上分叉。
 */

/**
 * 复习屏的「AI 讲解」入口是否显示。
 *
 * 2026-10-24 用户要求隐藏，置为 false。
 *
 * **隐藏 ≠ 删除**：`SentenceExplainPanel`、接口 `/api/knowledge/analyze`、
 * `sentence_knowledge` 缓存表、埋点 `explain_requested` 全部原样保留，
 * 改回 `true` 即恢复，不需要改别处。
 */
const SHOW_AI_EXPLAIN = false

/**
 * 「继续下一课」是整页跳转，硬件键盘的判定状态带不过去。
 *
 * iPad 上如果只是触屏点「继续下一课」，新页面里 `hardwareKeyboardRef` 是空的；
 * 自动聚焦会误判成「屏幕键盘用户」而不抢焦点。用一次性标记把这次导航的意图
 * 带过去，只影响下一课的第一句，不改后面换句的逻辑。
 */
const NEXT_LESSON_AUTOFOCUS_KEY = "typenow:practice:next-lesson-autofocus"

/**
 * 中日韩字符（含中文标点外的假名/谚文）。用来识别「用户当前是中文输入法」。
 *
 * 网页**没有办法**切换用户系统的输入法 —— 这是浏览器刻意不给的权限
 * （`inputmode="latin"` 只影响移动端软键盘，桌面端物理键盘完全无视它，
 * 老的 `ime-mode` CSS 只有 IE 支持）。所以能做的只有两件事：
 *   1. 别让拼音/中文被打进答案里（打进去就是莫名其妙判错）；
 *   2. 第一次检测到时明确告诉用户「按 Shift 切英文」，而不是让他自己猜。
 */

/**
 * 一次会话只提示一次：每句都弹会变成新的烦人来源。
 *
 * 用 sessionStorage 而不只是模块变量 —— 切换模式是整页跳转，模块会重新加载，
 * 只靠变量的话每进一次练习页都会弹一回，反而更烦。
 */
let imeHintShown = false
function showImeHintOnce() {
  if (imeHintShown) return
  imeHintShown = true
  try {
    if (sessionStorage.getItem("ime_hint_shown") === "1") return
    sessionStorage.setItem("ime_hint_shown", "1")
  } catch {
    /* 隐私模式禁用 sessionStorage：那就每个会话弹一次，可以接受 */
  }
  toast.info("检测到中文输入法：打字前按 Shift 切到英文", { duration: 4000 })
}

type Status = "input" | "review" | "complete"

interface SlotInput {
  value: string
  /** 期望值（小写 token）；只读槽位与它永远相等 */
  expected: string
  readonly: boolean
  wasIncorrect: boolean
}

/**
 * iPad/iPhone 上禁用 Web Audio 频谱接线。
 *
 * 为什么宁可不要频谱：短单词（几百毫秒）经 `createMediaElementSource`
 * 接进 AudioContext 后，iOS 会丢掉开头一小段，用户听到的是「只念了后半」。
 * 发音完整性优先于动画；安卓/桌面保持原样。
 */
function isAppleTouchNow(): boolean {
  if (typeof navigator === "undefined") return false
  return isAppleTouchDevice({
    userAgent: navigator.userAgent,
    platform: navigator.platform,
    maxTouchPoints: navigator.maxTouchPoints,
  })
}

/**
 * 直接把宽度写到输入框的行内样式上（不经过 React 渲染）。
 *
 * 用在「宽度兜底校正」里：`useLayoutEffect` 在 DOM 提交后、绘制前跑，这时候直接改
 * 行内样式可以保证这一帧就够宽，不会先闪一下被裁的画面。state 仍然会同步一次，
 * 免得下一次渲染把宽度改回探针量出的窄值。
 */
function setInputWidth(el: HTMLInputElement, width: number): void {
  const next = `${Math.ceil(width)}px`
  if (el.style.width !== next) el.style.width = next
}

/**
 * `/api/review/queue` 的一条待复习项。
 *
 * 字段与 `src/components/home/ReviewClient.tsx` 里的 `ReviewItem` 同源，
 * 但那边是本组件被取代后**只用于列表页**的数据形状，别把两边的字段名
 * 各自演进 —— `/api/review/queue` 是唯一契约。
 */
interface ReviewQueueItem {
  reviewId: string
  sentenceId: string
  reviewCount: number
  consecutiveOk: number
  intervalDays: number
  english: string
  chinese: string
  words: Word[] | null
  chunks: Array<{ order: number; text: string; chinese: string }> | null
}

/**
 * 复习队列项 → 练习页认的 `Sentence`。
 *
 * 队列里只有句子文本/词表/分块，没有分类、难度、标签这些**练习页并不使用**
 * 的元数据（它们只影响列表展示与筛选），所以这里给中性默认值而不是去回查
 * 句子表 —— 复习页不该为了三个用不到的字段多打一次库。
 */
function reviewItemToSentence(item: ReviewQueueItem): Sentence {
  return {
    id: item.sentenceId,
    english: item.english,
    chinese: item.chinese,
    words: item.words,
    chunks: item.chunks,
    words_count: item.english.split(/\s+/).filter(Boolean).length,
    category: "",
    difficulty: 2,
    tags: [],
  }
}

/**
 * 错误数 → SM-2 评级。
 *
 * 与旧 `ReviewClient` 的三档手选（再次巩固 2 / 记住了 4 / 很熟练 5）对齐，
 * 只是把手动选择换成本句的**实际错误次数**：
 *   - 0 次错误（一遍过）→ 5「很熟练」
 *   - 1~2 次 → 4「记住了」
 *   - 3 次及以上 → 2「再次巩固」
 * 阈值 3 与 `MISTAKE_THRESHOLD_FOR_REVIEW`（错题入队阈值）一致 —— 同一个
 * 错误数在「入队」和「评级」两侧不该给相反结论。
 */
function reviewGradeForMistakes(mistakes: number): number {
  if (mistakes <= 0) return 5
  if (mistakes < 3) return 4
  return 2
}

/**
 * 音色试听句。
 *
 * 原来每个音色都念 "Hello"：一个词听不出美式/英式的元音差别，也听不出
 * 音色的性格（用户 2026-11 反馈）。换成一句完整的话，且包含 r/l、长短音
 * 与连读，试听时能直接判断要不要换。
 */
const VOICE_SAMPLE_TEXT = "Learning English opens a whole new world."

export function DictationPractice({
  courseId,
  lessonId,
  mode = "dictation",
  reviewMode = false,
  reviewSentenceIds = "",
}: {
  courseId: string
  lessonId: string
  /**
   * 复习模式（2026-11）：错题本 / 收藏的「句子复习」不再走独立练习页
   * （原 `ReviewClient`），而是**复用这一个练习页**，只把句子的来源换成
   * `/api/review/queue`（间隔重复队列），答对时按错误数折算 SM-2 评级
   * 回写 `/api/review/complete`。
   *
   * 为什么复用而不是另开一页：两个页面各自维护判题/音效/设置/快捷键，
   * 已经漂过一次（复习页不认练习设置、音效参数两份）。复用的是外壳 +
   * 判题 + 设置，**只有数据源和交卷目标不同**。
   */
  reviewMode?: boolean
  /**
   * 错题本多选后「复习选中」：逗号分隔的原句 id。
   *
   * 传了它就按**用户点选**取句（不看到期时间、不受 20 条上限），
   * 与「今日待复习」是两条取数分支，见 `/api/review/queue` 里的注释。
   */
  reviewSentenceIds?: string
  /**
   * 当前练习模式。**外壳（顶栏 / 进度条 / 计时器 / 底部工具栏）四种模式共用**
   * —— 口语等模式只把 `main#practiceContent` 的内容换掉，外壳不动。所以这里
   * 也只用 `mode` 决定 `main` 里渲染哪一套内容，而不是另起一个满屏组件
   * （那会让顶栏、模式切换器、底栏全部消失）。
   *
   * 默认 `"dictation"`：本组件最初就是听写模式专用，保留默认值让既有调用点
   * （以及只关心听写的测试/探针）无需改动。
   */
  mode?: PracticeMode
}) {
  /** 修饰键名称按平台显示：Mac 是 Option/Command，其它平台是 Alt/Win。 */
  const isMac = useIsMacPlatform()

  // ── 数据状态 ────────────────────────────────────────────────────────────────
  const [sentences, setSentences] = useState<Sentence[]>([])
  const [loadState, setLoadState] = useState<"loading" | "ready" | "error" | "exhausted">("loading")
  /** 非会员的免费时长状态（会员为 null —— 服务端不下发，客户端也无需展示）。 */
  const [freeTime, setFreeTime] = useState<FreeTimeInfo | null>(null)
  const [trialAvailable, setTrialAvailable] = useState(false)
  /**
   * 免费时长用完、用户想推进到下一句时弹出的付费墙。
   *
   * 为什么不在时长耗尽的一瞬就弹：那时用户可能正在回顾本句（听原音、看结构），
   * 立刻盖一层收费弹窗等于把刚建立的节奏打断。推进动作（Enter / 底栏
   * 「下一句」/ 自动下一句）才是「我要继续」的真实意图，那一下再拦。
   */
  const [paywallOpen, setPaywallOpen] = useState(false)
  const [currentIndex, setCurrentIndex] = useState(0)
  const [status, setStatus] = useState<Status>("input")
  const [completed, setCompleted] = useState<Set<number>>(new Set())
  const [mistaken, setMistaken] = useState<Set<number>>(new Set())
  const [timer, setTimer] = useState(0)
  const [paused, setPaused] = useState(false)
  const [nextLesson, setNextLesson] = useState<{ id: string; title?: string } | null>(null)
  const [courseTitle, setCourseTitle] = useState("")
  const [lessonTitle, setLessonTitle] = useState("")

  // ── 界面偏好（全部来自 localStorage，挂载后读取） ─────────────────────────────
  const [showChinese, setShowChinese] = useState(true)
  const [autoNext, setAutoNext] = useState(false)
  const [successPlayCount, setSuccessPlayCount] = useState(DEFAULT_SUCCESS_PLAY)
  const [personalization, setPersonalization] = useState<DictationInputSettings>(
    DEFAULT_DICTATION_INPUT_SETTINGS,
  )
  // 「更多设置」里的开关。默认全开；
  // 首帧用默认值、挂载后再读 localStorage，避免水合不一致。
  const [showPhonetics, setShowPhonetics] = useState(true)
  /**
   * 输入框下方逐词音标（键 `slot_phonetics`）。听写 / 学习 / 口语共用同一个
   * 开关；默认关 —— 线上只有约四分之一的词条带音标，缺的留白。
   */
  const [slotPhonetics, setSlotPhonetics] = useState(false)
  /**
   * 学习模式「隐藏答案」：把英文打字行整体模糊。**会话级**状态，不落库 ——
   * 底栏按钮切换，刷新/换课回到「显示」。只影响英文，不动中文提示。
   */
  const [learningAnswerHidden, setLearningAnswerHidden] = useState(false)
  const [nextPreview, setNextPreview] = useState(true)
  /**
   * 答案视图的偏好：**默认语法结构视图**，用户在某一句亲手切回单词视图后，
   * 只对那一句生效。
   *
   * 2026-11 用户改了方向（原话）：「默认就显示语法结构，而不是单词视图」。
   * 之前是反过来的（「不管哪个模式，练习完都要默认先展示单词视图」），
   * 所以这里从「记哪句切到了结构」翻成「记哪句切回了单词」。
   *
   * 按句绑定（带 `sid`），`sid` 对不上就自动回到默认（结构视图）——
   * 用派生值代替「在每条推进路径上重置」，自动下一句 / K 键 / 底栏 / 裸 Enter
   * 全都覆盖得到，也不会漏。
   *
   * 注意「结构视图」只在**这句有结构数据**时才真的显示：结构数据全库覆盖
   * 约 29%，没有数据的句子由 ReviewScreen 内部回落单词视图（见 `showStructure`）。
   */
  const [viewForSentence, setViewForSentence] = useState<{ sid: string; view: "word" | "structure" } | null>(null)
  const [confetti, setConfetti] = useState(true)
  const [audioVisualizer, setAudioVisualizer] = useState(true)
  const [sentenceImage, setSentenceImage] = useState(false)
  /*
    课程热度档（hot/cold）与用户显式偏好，见 lib/course-image-tier（2026-12-02）。
    `courseImageTierState` 为 null = 课程信息（learner_count）还没回来；
    `imagePref` 为 null = 用户从没拨过「显示配图」开关。生效值不回写 state，
    由下面的 `effectiveSentenceImage` **派生**（用户显式设置 > 课程档默认 >
    维持旧行为）—— 用派生值代替 effect 里的同步 setState，避免级联渲染。
  */
  const [courseImageTierState, setCourseImageTierState] = useState<CourseImageTier | null>(null)
  /** 是否为单词课（`courses.category_key === "vocabulary"`）。只有单词课才允许使用词图；句子课只用句图、绝不混用词图兜底（2026-12-04 用户定）。 */
  const [isWordCourse, setIsWordCourse] = useState(false)
  const [imagePref, setImagePref] = useState<boolean | null>(null)
  /** 「显示配图」的生效开关：用户显式拨过 > 课程热度档默认（hot 开 / cold 关）。
   *  两者都没落定时维持 `sentenceImage`（初始 false = 旧行为的「先不显示」，
   *  用户在课程信息回来前拨过的开关也记在这上面）。 */
  const effectiveSentenceImage =
    imagePref !== null ? imagePref : courseImageTierState === null ? sentenceImage : courseImageTierState === "hot"
  // 拆句重组配图开关。纯偏好，没有功能依赖，所以可以完整实现。键值是 'true'/'false' 字符串。
  const [fragmentImage, setFragmentImage] = useState(true)
  /**
   * 「标点 + 人名」提示总开关，默认 **开**（键 `slot_hint`）。
   *
   * 开着时：输入框之间按原句显示标点；人名直接填好并只读。关掉回到旧形态。
   * 首帧用默认值、挂载后再读 localStorage，避免水合不一致（与其它偏好一致）。
   */
  const [slotHint, setSlotHint] = useState(true)
  /**
   * 「拆句重组」总开关，默认 **OFF**。
   *
   * **全局偏好、按句生效**：打开后当前句立即进入，之后每一句进入时都按
   * 「逐段 → 3 段合并 → 整句」练，直到用户关掉；刷新/换课/第二天仍是开。
   */
  const [fragmentMode, setFragmentMode] = useState(false)
  /**
   * 当前练到第几段。**按句绑定**（带 `sid`），这样切句时无需 effect 重置 ——
   * `sid` 对不上就自动回到 0。用派生代替在十几个调用点手工重置，杜绝漏调。
   */
  // `phase`：拆句重组阶梯内的档位 —— "single" 逐段听写，"merged" 相邻 3 段
  // 合并档（mergedFragmentGroups 的产物）。塞进 fragmentPos 而不是独立 state，
  // 是为了「切句后 sid 对不上 → 自动回单段第 0 段」这条既有兜底同时覆盖档位。
  const [fragmentPos, setFragmentPos] = useState<{
    sid: string
    index: number
    phase: "single" | "merged"
  } | null>(null)
  /**
   * 本句的拆句重组是否已「跳过」或「已结束」。
   *
   * 一个**按句**的锁：点「跳过 →」、或答完全部片段、或中途关掉开关都会置位，
   * 置位后本句不再进入拆句重组。同样按句绑定，切句自动失效。
   */
  const [fragmentDoneFor, setFragmentDoneFor] = useState<string | null>(null)
  /**
   * 指法提示开关。
   *
   * 默认值**按设备分叉**：PC 默认开（保持老行为），触屏设备默认关。
   * 理由不是审美，是事实错配 —— 平板上用户敲的是系统软键盘，而这块
   * 777px 宽的假键盘 + 双手姿势图画的是物理键盘的落指位置，手下的键
   * 一个都对不上；它还挂在 fixed 底栏里，一句话的功夫吃掉半屏高度，
   * 把真正的输入槽挤到屏幕中段。用户仍可在顶栏开关里手动打开（按课时记忆）。
   * 首帧给 true 只是 SSR 占位，effect 里写入真实值。
   */
  const [fingeringEnabled, setFingeringEnabled] = useState(false)
  const [fingeringErrorKey, setFingeringErrorKey] = useState<string | null>(null)
  /**
   * 键盘风格（2026-11）：默认 `"frost"`（磨砂玻璃），可选糖果 / 彩虹 / 馒头等
   * 几套。皮肤只影响视觉，不参与任何输入与判题。
   *
   * 为什么用 `useSyncExternalStore` 而不是 useState + effect：风格开关在
   * 设置面板里（一级）、键盘本体在内容区，两处必须读同一个值（与 sfx 开关
   * 同一套理由）。服务端快照恒为 `DEFAULT_PKB_SKIN`（磨砂玻璃），所以 SSR
   * 与客户端首帧画的是同一块键盘 —— 不会出现「先画一套、再跳成另一套」的闪烁。
   */
  const keyboardSkin = useSyncExternalStore(
    subscribePkbSkin,
    getPkbSkinSnapshot,
    getPkbSkinServerSnapshot,
  )
  /** `#fragmentResultMessage` 的状态：答错是 `error` + 「请再试一次」。 */
  const [fragmentResult, setFragmentResult] = useState<"" | "error">("")
  const [loopCount, setLoopCount] = useState(1)
  const [toolbarDensity, setToolbarDensity] = useState<ToolbarDensity>("normal")
  // 初值同时来自 SSR（cookie）与本地存储：SSR 那份决定首帧，本地那份纠正
  // 「cookie 被浏览器拦了 / 在别的标签页改过」这类偏差 —— 见下面挂载后的订阅。
  const [themeStyle, setThemeStyle] = useState<ThemeStyle>("light")
  /* TTS 音色设置（voiceCard）。此前这卡是死的：value 硬编码「美式男声」、
     onClick 空操作，YOUDAO_EN_VOICES 全仓零引用 —— 用户反馈 m22433
     「切换不了」。现在接上 useTTSSettings：有道音色 + 系统英文语音，
     选中即写 localStorage（typenow_tts_settings）并试听一次。 */
  const { settings: ttsSettings, updateSettings: updateTtsSettings, enVoices: ttsBrowserVoices } = useTTSSettings()
  const ttsVoiceShort =
    ttsSettings.source === "youdao"
      ? (YOUDAO_EN_VOICES.find((v) => v.name === ttsSettings.youdaoVoice)?.label ?? ttsSettings.youdaoVoice).split(" ")[0]
      : ttsSettings.voice || "系统默认"
 // 极简沉浸模式。默认关闭。
  const [immersive, setImmersive] = useState(false)
 // 全屏状态跟随浏览器（fullscreenchange 事件同步图标）
  const [fullscreen, setFullscreen] = useState(false)
  // 键盘音效直接复用全局 SFX 开关（同一件事，不另起一个键）。
  const sfxEnabled = useSyncExternalStore(
    subscribeSfxEnabled,
    getSfxEnabledSnapshot,
    getSfxEnabledServerSnapshot,
  )
  /**
   * 「此刻有没有朗读在响」。拿到它才能让频谱条跟着实际播放起停，而不是
   * 跟着「用户点了播放按钮」—— 播放会被打断、会失败、会自动结束，
   * 只有这条订阅流才反映真实状态。
   */
  const speaking = useSyncExternalStore(subscribeSpeaking, isSpeaking, () => false)

  /**
   * 音效解锁：在挂载时就挂好「第一次手势 → 建/恢复 AudioContext」的监听。
   *
   * 移动端只允许在手势里启动音频上下文。如果等到用户敲第一个字母才创建，
   * 那时早过了手势的时限，上下文会一直是 suspended，表现为「完全没有按键音」。
   * 桌面端没这个限制，多这一步也无害（不播放任何声音）。
   */
  useEffect(() => {
    primeSfxAudio()
  }, [])

  // ── 菜单/面板开合 ───────────────────────────────────────────────────────────
  // 模式下拉与切换确认弹窗的状态都随组件移进 `ModeSwitcher` 了，
  // 这里不再持有 `modeMenuOpen` / `pendingMode`。
  const [settingsOpen, setSettingsOpen] = useState(false)
  // 句图大小：存档位名，倍数在 CSS 侧由变量乘进 width（见 practice-ui-tuning.css）。
  const [sentenceImageScale, setSentenceImageScale] = useState<SentenceImageScaleKey>("standard")
  useEffect(() => {
    setSentenceImageScale(loadSentenceImageScale())
  }, [])

  /* ── 四 tab 设置面板（一比一复刻 typlingo）────────────────────────────────
     面板本身是受控纯组件，只抛 patch；「改完要顺带做什么」全在这里收口 ——
     落盘、切练习页主题、同步全局音效开关与 TTS 语速、落到练习壳的 CSS 变量。

     TypeNow 独有的项（键盘风格 / 自动播放次数 / 答对播放次数 / 拆句配图 /
     标点与人名 / 自动下一句 / 个性化 / 会员与体验）没有第 5 个 tab，
     仍走原来的「更多设置」/个性化弹窗 —— 这是和用户确认过的口径。
  */
  const [practicePanelOpen, setPracticePanelOpen] = useState(false)

  /**
   * 设置本体走 `useSyncExternalStore`，和 sfx / 键盘皮肤同一套理由：
   * 值来自 localStorage（只有客户端可读），但首帧必须与 SSR 一致 —— 服务端快照
   * 恒为默认值，客户端订阅时才换成真值。用 `useState + useEffect` 补水会在
   * effect 里同步 setState，触发级联渲染（react-hooks/set-state-in-effect）。
   */
  const practiceSettings: PracticeSettings = useSyncExternalStore(
    subscribePracticeSettings,
    getPracticeSettingsSnapshot,
    getPracticeSettingsServerSnapshot,
  )

  // 预热音效素材：第一声键盘音不该等解码。
  useEffect(() => {
    preloadPracticeSounds()
  }, [])

  /**
   * 直播绿幕模式：`chroma-safe` 类挂在 `documentElement` 上，而不是只挂练习壳。
   *
   * 设置面板、词卡、退出确认、模式切换器都 `createPortal` 到 body，挂在
   * `.practice-shell` 上的类一条都覆盖不到它们；覆盖面靠
   * `practice-chroma-safe.css` 里统一的 `html.chroma-safe` 前缀，其余路由没有
   * 这份样式表，所以类本身不会漏染别的页面。卸载时摘掉，换课/后退不会把整站
   * 留在绿幕配色里。
   */
  const chromaSafe = practiceSettings.greenScreenSafe
  useEffect(() => {
    const root = document.documentElement
    root.classList.toggle("chroma-safe", chromaSafe)
    return () => root.classList.remove("chroma-safe")
  }, [chromaSafe])

  /**
   * 切换练习页明暗 —— **唯一入口**。
   *
   * 主题只有一个来源：`practice_theme`（见 practice-prefs）。这里既更新壳的
   * `data-theme`，也把值写回 localStorage；齿轮面板与设置面板的「显示风格」
   * 都走它，不再各自写一份。
   *
   * 历史上设置面板写的是 `tn_practice_settings.theme`（四档、缺省浅色），
   * 壳读的是 `practice_theme`（两档、缺省深色）—— 同一个「练习页是深还是浅」
   * 有两份状态，于是默认进练习页是黑的、打开面板却是浅色的。现在合并掉了。
   */
  const changeThemeStyle = useCallback((next: ThemeStyle) => {
    setThemeStyle(next)
    saveThemeStyle(next)
  }, [])

  /**
   * 设置变更的唯一入口。
   *
   * 刻意不在 `setPracticeSettings(prev => …)` 的 updater 里做副作用 —— StrictMode
   * 下 updater 会被跑两遍（会写两次盘、切两次主题），所以先算出 next 再落。
   */
  const updatePracticeSettings = useCallback(
    (patch: Partial<PracticeSettings>) => {
      const next = { ...practiceSettings, ...patch }
      writePracticeSettings(next)

      // 键盘音效就是全局 SFX 开关（同一件事，不另起一个键）
      if (patch.keyboardSoundEnabled !== undefined) setSfxEnabled(patch.keyboardSoundEnabled)
      if (patch.immersiveMode !== undefined) setImmersive(patch.immersiveMode)
       if (patch.puzzleAutoAdvance !== undefined) {
         setAutoNext(patch.puzzleAutoAdvance)
         saveAutoNext(patch.puzzleAutoAdvance)
       }
      if (patch.showBlankPhonetic !== undefined) setSlotPhonetics(patch.showBlankPhonetic)
      if (patch.segmentPracticeEnabled !== undefined) setFragmentMode(patch.segmentPracticeEnabled)
      if (patch.showCourseImage !== undefined) { setImagePref(patch.showCourseImage); setSentenceImage(patch.showCourseImage); saveSentenceImage(patch.showCourseImage) }
      if (patch.showChinese !== undefined) { setShowChinese(patch.showChinese); saveShowChinese(lessonId, patch.showChinese) }
      if (patch.showPhonetics !== undefined) { setShowPhonetics(patch.showPhonetics); saveShowPhonetics(patch.showPhonetics) }
      if (patch.slotPhonetics !== undefined) { setSlotPhonetics(patch.slotPhonetics); saveSlotPhonetics(patch.slotPhonetics) }
      if (patch.nextPreview !== undefined) { setNextPreview(patch.nextPreview); saveNextPreview(patch.nextPreview) }
      if (patch.confetti !== undefined) { setConfetti(patch.confetti); saveConfetti(patch.confetti) }
      if (patch.audioVisualizer !== undefined) { setAudioVisualizer(patch.audioVisualizer); saveAudioVisualizer(patch.audioVisualizer) }
      if (patch.toolbarDensity !== undefined) { setToolbarDensity(patch.toolbarDensity); saveToolbarDensity(patch.toolbarDensity) }
      if (patch.speechRate !== undefined) updateTtsSettings({ rate: patch.speechRate })

      /**
       * 字号 / 字体族 / 输入样式写回「个性化」那一套状态，并**落盘**。
       *
       * 这三项**只有一个主人**：`applyPersonalization` 负责把它们写到壳元素上，
       * 并触发宽度重算。这里若另外往壳上写一套 `--practice-font-*`，
       * 每次渲染都会把个性化弹窗的设置覆盖掉，两个入口互相打架。
       * 所以只改 `personalization`，让 effect（约 1787 行）统一落地。
       *
       * ⚠️ 落盘是 2026-11 修的 bug：原来这里只 `setPersonalization`，而
       * `saveDictationInputSettings` 只有「更多设置 → 个性化」弹窗的保存按钮
       * （约 6413 行）才调。于是从齿轮面板改输入样式 / 字号 / 字体，
       * **界面当下变了、刷新就丢** —— 用户反馈「设置不真正生效」包含这一条。
       * 现在两个入口共用同一条持久化路径。
       */
      if (
        patch.fontSize !== undefined ||
        patch.fontFamily !== undefined ||
        patch.inputStyle !== undefined
      ) {
        const size = Math.min(40, Math.max(16, Math.round(next.fontSize * 8)))
        const fontFamilyOverride =
          FONT_OPTIONS.find((o) => o.id === next.fontFamily)?.family ?? null
        // 先算出合并结果再落 —— 不在 updater 里写盘，理由同上（StrictMode 跑两遍）。
        const merged = {
          ...personalization,
          size: patch.fontSize !== undefined ? size : personalization.size,
          inputStyle: patch.inputStyle !== undefined ? next.inputStyle : personalization.inputStyle,
          fontFamilyOverride:
            patch.fontFamily !== undefined ? fontFamilyOverride : personalization.fontFamilyOverride,
        }
        setPersonalization(merged)
        saveDictationInputSettings(merged)
      }
    },
    [practiceSettings, personalization, setSfxEnabled, updateTtsSettings, setPersonalization],
  )

  /**
   * 设置面板「发音偏好」的选项：直接把 TTS 的真实音色摊平给它。
   *
   * 为什么不复用面板里那对「男声/女声」：那只是 typlingo 的写法，它家音色就是
   * 固定的双音源；我们的朗读走有道 TTS + 浏览器语音两套来源、十几个音色，
   * 「男声/女声」既选不出具体音色，也接不回播放链路（写进 practiceSettings
   * 之后没有任何消费者，等于死设置）。所以这里把 voiceCard 那份清单原样搬过去。
   *
   * 编码：`youdao:<name>` / `browser:`（系统默认）/ `browser:<name>`。
   */
  const voiceChoice = useMemo(() => {
    // 2026-11 用户要求：设置里的「发音偏好」只留有道这四档。
    // 系统语音仍保留为朗读兜底（TTS 失败时 hook 自己会退），但不再出现在
    // 这个选择器里 —— 几十个「Microsoft xxx」对用户只是噪音。
    const options = YOUDAO_EN_VOICES.map((v) => ({ id: `youdao:${v.name}`, label: v.label }))
    const value =
      ttsSettings.source === "youdao" ? `youdao:${ttsSettings.youdaoVoice}` : `browser:${ttsSettings.voice ?? ""}`
    return { options, value }
  }, [ttsSettings.source, ttsSettings.youdaoVoice, ttsSettings.voice])

  /** 选中即持久化，并试听一句 —— 与 voiceCard 下拉里的行为保持一致。 */
  const changeVoice = useCallback(
    (id: string) => {
      const sep = id.indexOf(":")
      const source = id.slice(0, sep)
      const name = id.slice(sep + 1)
      if (source === "youdao") {
        updateTtsSettings({ source: "youdao", youdaoVoice: name })
        void globalSpeak(VOICE_SAMPLE_TEXT, { source: "youdao", youdaoVoice: name })
      } else {
        updateTtsSettings({ source: "browser", voice: name })
        void globalSpeak(VOICE_SAMPLE_TEXT, { source: "browser", voice: name })
      }
    },
    [updateTtsSettings],
  )
  /**
   * 「退出」不再是直接跳转（2026-11 用户要求）：
   * 点退出先弹一个四选一的去处（首页 / 课程详情 / 上一课 / 下一课）。
   * 练习页是全屏状态机，误触退出的代价是丢掉敲了一半的句子。
   */
  const [exitOpen, setExitOpen] = useState(false)

  /**
   * 进入练习页自动全屏（2026-11 用户要求）。
   *
   * 浏览器不允许「页面一加载就全屏」（requestFullscreen 必须由用户手势触发），
   * 所以这里：先真试一次，失败就等用户在本页的第一次点击/按键补上；
   * 用户自己按 Esc 退出后，本次会话不再自动进。细节见 lib/practice-auto-fullscreen。
   *
   * **手机端不自动全屏**（2026-11 用户要求，原话「练习页手机端进去不默认全屏」）：
   * 触屏设备上 shouldSkipAutoFullscreen 直接返回 true，armAutoFullscreen 变成
   * 空操作，连手势监听都不挂。桌面保持原行为。
   */
  useEffect(() => {
    if (loadState !== "ready") return
    return armAutoFullscreen()
  }, [loadState])
  /** 意见反馈弹窗（2026-11 用户要求：练习页随时可反馈，自动附带当前练习内容）。 */
  const [feedbackOpen, setFeedbackOpen] = useState(false)
  /** 打开弹窗那一刻固化的上下文后缀 —— 之后继续换句不影响已打开的弹窗。 */
  const [feedbackSuffix, setFeedbackSuffix] = useState("")
  const [showHint, setShowHint] = useState(false)
  /**
   * 底部「已加入错题本」通知。
   *
   * 保持单实例：连续两次错误不叠层，用 `mistakeNoticeEpoch` 自增重启时间线（旧通知先收、
   * 再重新滑入），节奏一致且不会叠层。epoch 归 0 表示通知已卸载。
   */
  const [mistakeNoticeEpoch, setMistakeNoticeEpoch] = useState(0)
  /** 通知的 `.show` 相位（滑入/滑出） */
  const [mistakeNoticeShow, setMistakeNoticeShow] = useState(false)
  /**
   * 结果条的类名状态。每次提交先清掉旧类名，答错时置 error。
   * 听写模式答对会直接进复习屏、不写文本；`success show` 只出现在
   * **学习模式**分支，听写走不到，所以这里只有 `error` 一种置位。
   */
  const [resultMessage, setResultMessage] = useState<"" | "error">("")
  /** 设置面板里展开的卡片下拉（显示风格 / 发音偏好 / 自动播放次数） */
  const [openDropdown, setOpenDropdown] = useState<"voice" | "loop" | "skin" | null>(null)
  /** 个性化设置模态框 */
  const [personalizationOpen, setPersonalizationOpen] = useState(false)
  /**
   * 模态框里的草稿。在模态框内先改草稿，只有点「应用设置」才写盘并落到页面上。
   * 用独立 state 而不是直接改 `personalization`，是为了让「关闭」能真正丢弃改动。
   */
  const [personalizationDraft, setPersonalizationDraft] = useState<DictationInputSettings>(
    DEFAULT_DICTATION_INPUT_SETTINGS,
  )
  /** 更多设置模态框 */

  /**
   * 快捷键设置弹窗（设置面板「自定义快捷键」卡片点开）。
   * 快捷键是用户可改的，配置存 localStorage（见 src/lib/practice-shortcuts.ts），这里保存运行时的那一份。
   */
  const [shortcuts, setShortcuts] = useState<Record<ShortcutId, ShortcutBinding>>(DEFAULT_SHORTCUTS)
  const [shortcutModalOpen, setShortcutModalOpen] = useState(false)
  const [directoryOpen, setDirectoryOpen] = useState(false)
  const [headerMoreOpen, setHeaderMoreOpen] = useState(false)
  /**
   * 正在录制按键的动作 id。用 state 驱动（要重渲染出录制态那一行），
   * 同时镜像到 ref 给全局 keydown 处理器读 —— 它挂在 effect 闭包里，
   * 拿不到最新的 state。
   */
  const [recordingId, setRecordingId] = useState<ShortcutId | null>(null)
  /** 录制态的行内警示文案（例如「⚠ 与「播放语音」冲突，请按其他键…」）。 */
  const [recordingWarning, setRecordingWarning] = useState<string | null>(null)
  /**
   * 录制时累积按下的纯修饰键个数，用来区分「单按 Control」和「Control 作为组合键的前缀」。
   */
  const modifiersPressedRef = useRef(0)

  /**
   * 本课「练完了几轮」（服务端 completed_rounds）—— 完成页显示「第 N 次完成」。
   *
   * 只在上报完成的响应里拿到：轮次是服务端 upsert 时算的（幂等闸门是
   * `completed_at IS NULL`），客户端不去猜。拉取失败就保持 0，完成页不显示那一行。
   */
  const [completedRounds, setCompletedRounds] = useState(0)

  /**
   * 本轮凭证 —— 进一次练习页 = 一轮。
   *
   * 服务端靠它判断「这次完成是不是新一轮」：同一轮的重复上报凭证相同，不重复
   * 计数；单句课节重练时唯一一次上报就是 completed，只有凭证能区分两轮
   *（`completed_at` 那时还留着上一轮的值）。
   */
  const roundIdRef = useRef("")

  /**
   * 上报练习进度 —— 顺手记下服务端算出来的完成轮次。
   *
   * 为什么不再 `void fetch(...)` 一发了之：完成页要显示「这是你第 N 次完成本课」，
   * 而 N 只有响应里才有。计数是锦上添花，任何失败都静默，绝不影响练习主流程。
   */
  const postPracticeSession = useCallback((body: Record<string, unknown>) => {
    if (!roundIdRef.current) roundIdRef.current = newRoundId()
    return fetch("/api/practice/sessions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...body, roundId: roundIdRef.current }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        const rounds = Number(json?.session?.completedRounds ?? 0)
        if (Number.isFinite(rounds) && rounds > 0) setCompletedRounds(rounds)
      })
      .catch((e) => { console.error(e) })
  }, [])

  // ── 收藏当前句（底栏星标） ──────────────────────────────────────────────────
  const [favorited, setFavorited] = useState(false)
  const [favoriteBusy, setFavoriteBusy] = useState(false)

  // ── 输入槽状态 ──────────────────────────────────────────────────────────────
  const [slots, setSlots] = useState<SlotInput[]>([])
  const [baseWidths, setBaseWidths] = useState<number[]>([])
  /**
   * 每个输入槽当前的**实际宽度**。
   *
   * 基准宽 `baseWidths` 是按「正确的那个词」量出来的；用户敲错时往往会打出一串
   * 比原词更长的字符（`becuase` / `tommorrow`），固定宽度会把后半截裁掉 ——
   * 用户既看不到自己打错在哪，也看不出到底打了什么。所以宽度要跟着当前内容走：
   * 只涨不缩（删字回落到基准），见 lib/dictation-measure 的 dynamicInputWidth。
   */
  const [slotWidths, setSlotWidths] = useState<number[]>([])
  /**
   * 正在发音的单词槽下标（用于 `.word-speak-btn.playing` 的脉冲动画）。
   * 播放时给按钮加 `.playing` 类、播完再摘掉。
   */
  const [speakingWordIndex, setSpeakingWordIndex] = useState<number | null>(null)
  /**
   * 当前聚焦的输入槽下标，用来给 `.word-input` 打 `typing` 类。
   *
   * focus 时打上 `typing`、blur 时移除，提交判题时再统一摘掉。
   *
   * `.typing` 没有对应 CSS 规则、JS 也不读它，纯粹是 DOM 状态；但它是「这一格正在被输入」的唯一标记，保留它便于 DOM 层面对照调试。
   *
   * 为什么用 state 而不是直接 `classList`：React 掌着 `className`，
   * 下一次重渲染会把手改的类名冲掉，状态必须走 React。
   */
  const [focusedSlot, setFocusedSlot] = useState<number | null>(null)

  /**
   * === 手机端软键盘弹起时，将底部快捷键栏贴合在键盘正上方 ===
   *
   * 触屏设备在听写或学习模式聚焦输入框时，普通流底栏（.cyber-footer）会被系统软键盘盖住。
   * 监听 visualViewport + focusin/focusout：
   *   - iOS Safari / 微信 & Android resizes-visual：`window.innerHeight - (vv.offsetTop + vv.height)`
   *     精确等于键盘顶部到布局视口底边的距离，`position: fixed; bottom: <bottom>px` 紧贴键盘上沿；
   *   - Android resizes-content：`bottom === 0`，`position: fixed; bottom: 0` 同样紧贴键盘上沿。
   * 键盘收起且失焦后自动还原回普通流。
   */
  const [footerKbDock, setFooterKbDock] = useState<{ docked: boolean; top: number }>({
    docked: false,
    top: 0,
  })
  useEffect(() => {
    const isPracticeInput = (el: Element | null) =>
      el instanceof HTMLInputElement &&
      (el.classList.contains("word-input") || el.classList.contains("fg-mobile-input"))

    let t1: number | null = null
    let t2: number | null = null

    const measure = () => {
      const touch = window.matchMedia("(pointer: coarse)").matches
      if (!touch) {
        setFooterKbDock((prev) => (prev.docked ? { docked: false, top: 0 } : prev))
        return
      }
      const vv = window.visualViewport
      const vvBottom = vv ? vv.offsetTop + vv.height : window.innerHeight
      const rawBottom = Math.max(0, Math.round(window.innerHeight - vvBottom))
      const kbOpen = rawBottom >= 80
      const inputFocused = isPracticeInput(document.activeElement)
      const docked = (kbOpen || inputFocused) && status !== "complete"
      // 抵消 mobile-density.css 挂在 .practice-shell 上的 zoom: 0.92，
      // 直接锚定到 visualViewport 底边（transform: translateY(-100%)），
      // 无论浏览器是 resizes-content 还是 resizes-visual，底栏都稳稳贴在键盘正上方。
      const shellEl = shellRef.current
      const rawZoom = shellEl ? Number.parseFloat(window.getComputedStyle(shellEl).zoom || "1") : 1
      const shellZoom = Number.isFinite(rawZoom) && rawZoom > 0.2 ? rawZoom : 1
      const nextTop = docked ? Math.round(vvBottom / shellZoom) : 0
      setFooterKbDock((prev) =>
        prev.docked === docked && Math.abs(prev.top - nextTop) <= 2
          ? prev
          : { docked, top: nextTop },
      )
    }

    const onFocusChange = () => {
      window.requestAnimationFrame(measure)
      if (t1 != null) window.clearTimeout(t1)
      if (t2 != null) window.clearTimeout(t2)
      t1 = window.setTimeout(measure, 140)
      t2 = window.setTimeout(measure, 360)
    }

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
      if (t1 != null) window.clearTimeout(t1)
      if (t2 != null) window.clearTimeout(t2)
      vv?.removeEventListener("resize", measure)
      vv?.removeEventListener("scroll", measure)
      window.removeEventListener("resize", measure)
      window.removeEventListener("orientationchange", measure)
      document.removeEventListener("focusin", onFocusChange)
      document.removeEventListener("focusout", onFocusChange)
    }
  }, [focusedSlot, status])

  /**
   * 是否正在用输入法组词（拼音还没上屏）。
   *
   * 组词期间 keydown 送进来的是一串拼音字母（`n`/`i`/`h`…），它们全都长得像
   * 合法答案字符 —— 不拦住就会被逐字打进槽位，还会 `preventDefault` 把输入法
   * 自己的组词打断。所以组词期间一律不碰，等 `compositionend` 再判断结果。
   */
  const imeComposingRef = useRef(false)
  const compositionStateRef = useRef(createPracticeCompositionState())

  // ── refs ───────────────────────────────────────────────────────────────────
  const shellRef = useRef<HTMLDivElement | null>(null)
  const interfaceRef = useRef<HTMLDivElement | null>(null)
  /** `.cyber-main`（内容滚动容器）——换句时要把滚动位置归零，见下方 effect。 */
  const mainRef = useRef<HTMLElement | null>(null)
  const lastPracticeSlotRef = useRef(0)
  const inputsRef = useRef<Array<HTMLInputElement | null>>([])
  const slotsRef = useRef<SlotInput[]>([])
  /**
   * `slots` 里装的是**哪一句**的槽位 —— 由「初始化当前句的输入槽」那个 effect
   * 在 `setSlots(list)` 之后写入。换句时 `sentence` 先变、`slots` 后变（两者
   * 隔了一次 setState），没有这个标记，下面那个聚焦 effect 会拿上一句的槽位
   * 算下标，聚焦到一个即将被换掉的输入框上 —— 这正是「进页面不自动聚焦」。
   */
  const slotsForRef = useRef<string | null>(null)
  /**
   * 已经为「哪一句 + 哪个阶段」抢过焦点。`slots` 每敲一个字符都会变，
   * 不记这一笔的话聚焦 effect 每次重跑都会把光标拽回第一个格子。
   */
  const focusedKeyRef = useRef<string | null>(null)
  /**
   * 「这一句/这一段全是要自己填的槽位」时，只自动过一次的凭证。
   *
   * 与 `focusedKeyRef` 同一套 key 口径（句子 + 状态 + 片段）。少了它，
   * auto-complete 会 setSlots → 重渲染 → 这个 effect 再跑 → 再判一次，死循环。
   */
  const autoDoneKeyRef = useRef<string | null>(null)
  const sentencesRef = useRef<Sentence[]>([])
  /** 已发起过语法解析补生成的句子 id —— 每句只发一次，失败等下次进入再试。 */
  const structureFillTriedRef = useRef<Set<string>>(new Set())
  const currentIndexRef = useRef(0)
  const statusRef = useRef<Status>("input")
  const completedRef = useRef<Set<number>>(new Set())
  const mistakenRef = useRef<Set<number>>(new Set())
  const sentenceMistakesRef = useRef(0)
  const mistakeRecordedRef = useRef(false)
  const sentenceStartRef = useRef(Date.now())
  const timerRef = useRef(0)
  const submittingRef = useRef(false)
  /** 已在本句按过 Tab/Enter 的标记，用于避免重复进回顾屏。 */
  const reviewEpochRef = useRef(0)
  /**
   * 单词发音的序号。连点两个不同单词的喇叭时，先发的请求可能后回来 ——
   * 没有它，`.playing` 脉冲会盖在错误的下标上，而且旧的会先把新的摘掉。
   */
  const wordSpeakEpochRef = useRef(0)
  /** 未受控输入框的「权威值」，防 IME 绕过 preventDefault 造成双字符。 */
  const kdValueRef = useRef<Map<number, string>>(new Map())
  /**
   * 触屏设备（`pointer: coarse`）。**只用于 `handleInput` 里的权威值闸门**。
   *
   * 用 ref 而不是 state：它在一个挂载期 effect 里量一次就固定，之后再变也不会
   * （也不可能）影响已经绑好的回调，放进 `handleInput` 的依赖数组只会多一次
   * 无意义的重建。
   *
   * 为什么需要它：`kdValueRef` 那个闸门是为「物理键盘 preventDefault 之后浏览器
   * 又替我们插一遍」设计的。而安卓/鸿蒙的输入法会把**所有** keydown 都接走
   * （真机日志：`key="Unidentified" keyCode=229 composing=true`），页面根本走不到
   * keydown 的追加分支，也就不存在「回声」；闸门留着只会把输入法上屏的文本改回
   * 旧值，表现就是「软键盘打不进字」。
   */
  const coarsePointerRef = useRef(false)
  /**
   * 「这一轮练习是不是在用实体键盘」——只服务触屏上的自动聚焦（2026-11，iPad 反馈）。
   *
   * iPad 接了 Magic Keyboard 后 `(pointer: coarse)` 仍然是 true，旧逻辑一刀切
   * 「触屏不抢焦点」，于是每进下一句都得再点一下输入框。这里用「软键盘有没有
   * 展开」来区分输入来源：软键盘没展开却收到 keydown → 实体键盘；软键盘一展开
   * 立刻降级为 false，屏幕键盘用户保持原来的「不自动抢焦点」。
   */
  const hardwareKeyboardRef = useRef(false)
  const pausedRef = useRef(false)
  /**
   * 上一拍的暂停态（只为「恢复」这一瞬间服务）。
   *
   * 恢复后要把光标还给输入框，但那个 effect 的依赖里有 `slots`/`focusedSlot`
   * ——每敲一个字符都会变，不加这道闸就会在用户主动点播放键、点设置图标时
   * 把焦点抢回来（手机上表现为键盘反复弹起）。所以只在 true→false 这一拍动手。
   */
  const wasPausedRef = useRef(false)
  /** 课时完成音只放一次（完成页因任何原因重渲染 / 二次进入 effect 时不再叠音）。 */
  const finishSfxPlayedRef = useRef(false)
  const autoNextRef = useRef(false)
   const autoRevealAfterRef = useRef(0)
   const practiceInputModeRef = useRef<PracticeSettings["practiceInputMode"]>("auto")
   const suppressSystemKeyboardRef = useRef(false)
   const tabletHandwritingEnabledRef = useRef(false)
   const externalKeyboardEnglishOnlyRef = useRef(false)
  const successPlayRef = useRef(DEFAULT_SUCCESS_PLAY)
  /**
   * 「自动播放次数」的同步镜像。
   *
   * 自动朗读发生在 `globalSpeak` 的 `setTimeout` 回调、快捷键监听器和底栏
   * `onClick` 里，这些地方要么绑在首渲染闭包上、要么不依赖 `loopCount`，
   * 所以一律读这个 ref 而不是 state。
   */
  const loopCountRef = useRef(1)
  /**
   * 手动播放按钮 / 播放快捷键要用的次数。
   *
   * 手动档（0）补成 1 次保证一定出声，其余档沿用设定次数。
   * 从 `loopCountRef` 直接推比再存一个 ref 稳妥：少一处渲染期写入。
   */
  const manualPlayCount = () => (loopCountRef.current === 0 ? 1 : loopCountRef.current)
  /**
   * 「答对烟花效果」（`confetti_effect`）的同步镜像。
   *
   * 在 `triggerSuccessEffects()` 里**按调用时刻**判断 —— 不是渲染期依赖。
   * 我们的答对分支分散在 4 个 `useCallback` 里（听写/片段/口语/拼图），
   * 顺着 ref 读省掉往 4 个依赖数组里塞 state。
   */
  const confettiRef = useRef(true)
  const confettiStyleRef = useRef<SuccessBurstStyle>("classic")
  /**
   * 答对时的视觉奖励。
   *
   * 只有「答对烟花效果」开着才炸；关掉时连彩带画布都不创建（该开关的 hint 正是「减少性能开销」）。
   */
  const triggerSuccessEffects = useCallback(() => {
    if (!confettiRef.current) return
    fireSuccessBurst(confettiStyleRef.current)
  }, [])
  const showChineseRef = useRef(true)
  const trackedCompleteRef = useRef(false)
  /** 收藏请求进行中的同步镜像：快捷键处理器在闭包里读它，避免依赖 state 重建监听 */
  const favoriteBusyRef = useRef(false)
  /**
   * 免费时长状态的同步镜像。
   *
   * `advance()` / 口语与学习模式的推进回调都绑在闭包或空依赖 useCallback 上，
   * 读 state 会拿到加载完成前的 `null`。用 ref 转一手，推进路径就能在同一处
   * 判断「免费时长是否已用完」。
   */
  const freeTimeRef = useRef<FreeTimeInfo | null>(null)
  /**
   * 宽度计算用的同步镜像。
   *
   * `setSlotValue` 是空依赖 useCallback（keydown 首渲染绑定一次就靠它），
   * 读 state 会永远停在「句子还没加载」的空数组上。镜像与渲染期赋值是本文件
   * 既有的做法（见下方 freeTimeRef / paywallRef）。
   */
  const baseWidthsRef = useRef<number[]>([])
  const activeTokensRef = useRef<string[]>([])
  const inFragmentRef = useRef(false)
  /**
   * 当前该朗读的文本：拆句重组读**片段**，整句练习读整句。
   *
   * 自动播放（进回合时）本来就按这个口径选文本，但**手动播放**（底栏按钮 +
   * 快捷键）两处都写死了 `sentence.english` —— 拆句重组时按播放键念的是整句，
   * 而屏幕上只显示这一段的几个词，听起来完全对不上。
   *
   * 用 ref 而不是直接用 `currentFragment`：手动播放挂在一个「只绑一次」的
   * 全局 keydown 里（靠 refs 拿最新值），把它变成依赖会让监听器每段重绑一次。
   */
  const speakTextRef = useRef("")
  /** 自动朗读的去抖定时器：快速切段/切句时只保留最后一次。 */
  const autoPlayTimerRef = useRef<number | null>(null)
  const listeningEpochRef = useRef(0)
  const listeningAutoNextRef = useRef(false)
  const listeningChapterEndRef = useRef<"stop" | "loop" | "next">("stop")
  const nextLessonRef = useRef<{ id: string; title?: string } | null>(null)
  /** 付费墙是否打开。全局快捷键监听器绑在空依赖 effect 上，只能经 ref 读。 */
  const paywallRef = useRef(false)
  /**
   * `checkAnswer` 的最新引用。
   *
   * `handleKeyDown` 的依赖是 `[focusSlot, setSlotValue]`，两者都是空依赖的
   * `useCallback`，所以它**只在首次渲染绑一次**。而首次渲染时 `sentences` 还
   * 没加载，`sentence` 是 `null` —— 它捕获的 `checkAnswer` 永远是那个
   * 「句子为 null」的版本。后果是回车提交虽然能判对错、能进回顾屏（那部分
   * 只读 `slotsRef`），但闭包里的 `sentence` 恒为 `undefined`：
   *   - `baseSentenceId(sentence?.id ?? "")` → `""`，`/api/practice/sessions`
   *     与错题上报全部静默跳过（`if (parentId)` 不成立）；
   *   - `playReviewAudio` 第一行 `const text = sentence?.english` 拿到 `undefined`，
   *     直接 `return` —— 于是**答对后既不朗读、也不会自动进入下一句**。
   *
   * 用 ref 转一手即可：`handleKeyDown` 绑定的仍是首次的那个函数，但它每次
   * 执行都去读当前渲染写下的最新 `checkAnswer`。移动端提交按钮
   * （`onClick` 直接闭包引用）本来就拿的是最新值，没有这个问题。
   */
  const checkAnswerRef = useRef<(() => void) | null>(null)
  /**
   * 已上报过完成进度的句子 id（口语 / 学习模式）。
   *
   * 为什么非要这个 ref：这两个模式把网络请求写在 `setCompleted` 的 updater
   * 里「顺手发一下」，而 **React 在开发模式下会双调用 reducer**（StrictMode 的
   * 一致性检查，也见于并发渲染重放）。updater 必须是纯函数 —— 副作用放进去
   * 就会被执行两次。实测（CDP 注入 fetch 并记调用栈）：进入学习模式首句时
   * `/api/practice/sessions` **确实发了两次**，栈顶都指向 `markLearningComplete`
   * 里的 `basicStateReducer` / `updateReducerImpl`。
   *
   * 修法是**把副作用移出 updater**：先用本 ref 同步判重（同一 tick 内重复调用
   * 也拦得住，不依赖「渲染已提交」），发完请求再改状态。用句子 id 而不是下标
   * 做键 —— 换课节时下标会重叠，id 不会。
   */
  const reportedCompleteRef = useRef<Set<string>>(new Set())

  /**
   * 本次练习（一次挂载 = 一轮）的累计错误数。 sessions 接口按
   * (userId, lessonId, mode) upsert 覆盖，只有最后一次上报会留下来；
   * 旧代码各模式都报 `mistakeCount: 0`（逐词模式只报本句），课程详情里
   * 的错误统计永远失真。改为每句完成时把本句错误累加进来，每次上报都带
   * 当前累计值 —— 最终留下来的就是本轮总错数。重置入口就是重挂载
   * （组件内部没有任何「重置」入口，重挂就是它的重置）。
   */
  const sessionMistakesRef = useRef(0)

  slotsRef.current = slots
  sentencesRef.current = sentences
  currentIndexRef.current = currentIndex
  statusRef.current = status
  completedRef.current = completed
  mistakenRef.current = mistaken
  pausedRef.current = paused
  autoNextRef.current = autoNext
   autoRevealAfterRef.current = practiceSettings.autoRevealAfter
   practiceInputModeRef.current = practiceSettings.practiceInputMode
   suppressSystemKeyboardRef.current = practiceSettings.suppressSystemKeyboard
   tabletHandwritingEnabledRef.current = practiceSettings.tabletHandwritingEnabled
   externalKeyboardEnglishOnlyRef.current = practiceSettings.externalKeyboardEnglishOnly
  successPlayRef.current = successPlayCount
  loopCountRef.current = loopCount
  listeningAutoNextRef.current = practiceSettings.listeningAutoNext
  listeningChapterEndRef.current = practiceSettings.listeningChapterEnd
  nextLessonRef.current = nextLesson
  confettiRef.current = confetti
  confettiStyleRef.current = practiceSettings.confettiStyle
  showChineseRef.current = showChinese
  timerRef.current = timer
  favoriteBusyRef.current = favoriteBusy
  freeTimeRef.current = freeTime
  paywallRef.current = paywallOpen
  baseWidthsRef.current = baseWidths

  const sentence = sentences[currentIndex] ?? null

  /**
   * 句子级语法解析懒生成（决议：练习路径逐句按需，~3s 后台补，不阻塞出题）。
   *
   * 新课的句子 sentence_structure 全空（老数据 75% 有）；结构视图只在练习里
   * 消费（看答案浮层 + 复习屏，buildStructuredAnswer），所以挂在这里而不是
   * 详情页。每句只发一次请求，失败静默 —— 本会话沿用「本句暂无语法解析」
   * 空态，下次进入直接命中写回 sentences 的缓存。
   */
  useEffect(() => {
    const s = sentence
    if (!s || s.sentenceStructure?.length) return
    if (structureFillTriedRef.current.has(s.id)) return
    structureFillTriedRef.current.add(s.id)
    let alive = true
    void (async () => {
      try {
        const res = await fetch(`/api/sentences/${s.id}/structure`, { method: "POST" })
        if (!res.ok) return
        const json = (await res.json()) as { structure?: Sentence["sentenceStructure"] }
        const structure = json.structure
        if (!alive || !Array.isArray(structure) || structure.length === 0) return
        setSentences((prev) =>
          prev.map((x) =>
            x.id === s.id && !x.sentenceStructure?.length ? { ...x, sentenceStructure: structure } : x,
          ),
        )
      } catch {
        /* 静默：下次进入该句自然重试 */
      }
    })()
    return () => {
      alive = false
    }
  }, [sentence])

  /**
   * 进入练习页（以及每切到下一句）时，把光标放进第一个可输入的词格。
   *
   * 之前完全没有自动聚焦：进来必须先点一下第一个输入格才能开始敲，鼠标/手指
   * 都得先找位置。这里按「句子 id + 状态」聚焦**一次**：
   *   · 依赖的是 sentenceId 而不是 slots —— slots 每次输入都会生成新数组，
   *     放进依赖会在每个按键后重新聚焦，把光标从用户手里抢走；
   *   · 只在 status === "input" 时聚焦：复习屏/完成页本来就没有输入框；
   *   · 跳过只读槽（数字、专有名词会自动填），与 focusSlot 的口径一致。
   */
  const sentenceId = sentence?.id ?? null
  /**
   * 当前这句答案**是否偏好**语法结构视图（2026-11 起默认 `true`）。
   *
   * 真正的「显示结构还是单词」由 `ReviewScreen` 决定：这句没有结构数据时
   * 无论偏好如何都只能显示单词视图。这里只表达「用户没有把它切回单词」。
   * 换句后 `viewForSentence` 里存的还是上一句的 id，派生值自动回到默认。
   */
  const structurePreferred = !(
    sentenceId !== null &&
    viewForSentence?.sid === sentenceId &&
    viewForSentence.view === "word"
  )
  /** 切换按钮：本句正在看结构 → 切回单词视图；否则把本句标回结构视图。 */
  const toggleLearningStructure = useCallback(() => {
    if (sentenceId === null) return
    const currentWord =
      viewForSentence?.sid === sentenceId && viewForSentence.view === "word"
    setViewForSentence({ sid: sentenceId, view: currentWord ? "structure" : "word" })
  }, [sentenceId, viewForSentence])

  /**
   * 成分翻译**预取**（2026-11 用户：「句子完成后，翻译还是会闪一下啊」）。
   *
   * 为什么会有那一下：上面那个 effect 只在「这一句已经要显示了」时才 POST
   * `/api/sentences/[id]/structure-translations`，服务端先查库、缺了还要当场
   * 生成 —— 回来通常是 0.5–3s。占位从「空着」变成「有字」，用户看到的就是
   * 闪一下（此前用 `hideGuesses` 把猜测和语法说明都按住，只解决了「先错后对」，
   * 没解决「先空后有」）。
   *
   * 修法是提前 2 句请求：服务端会把结果写回 `sentence_structure[].translation`，
   * 等用户真的翻到那一句（主组件的 sentences 数组），这一次请求就是纯 DB 命中，几十毫秒到位 —— 复习屏
   * 首帧就有译文，不存在「空 → 有」的闪烁。
   *
   * 为什么只提前 2 句、不是整节课：每句缺翻译都可能触发一次 LLM 生成，整节课
   * 预取等于开局打一串付费请求；2 句 ≈ 用户在当前句停留 20–40 秒，足够结算。
   * `prefetchedSids` 记住已发过的句子 id，快速连点「下一句」也不会重复打。
   * 失败一律静默：预取只是提速，真缺了还有原来的按需请求兜底。
   */
  const prefetchedSidsRef = useRef<Set<string>>(new Set())
  useEffect(() => {
    if (!structurePreferred) return
    const ahead = sentences.slice(currentIndex + 1, currentIndex + 3)
    for (const next of ahead) {
      const sid = next?.id
      if (!sid || prefetchedSidsRef.current.has(sid)) continue
      const raw = next.sentenceStructure
      // 没结构数据 / 已经有全量翻译 → 不值得请求（后者连 DB 都不用查）
      if (!Array.isArray(raw) || raw.length === 0) continue
      if (raw.every((c) => (c.translation ?? "").trim() !== "")) continue
      prefetchedSidsRef.current.add(sid)
      fetch(`/api/sentences/${sid}/structure-translations`, { method: "POST" }).catch(() => {
        // 预取失败不记账（下次切到这句时按需请求还会再试一次）
        prefetchedSidsRef.current.delete(sid)
      })
    }
    // sentences 整体变化（加载/扩写）或换句时才重算
  }, [sentences, currentIndex, structurePreferred])

 /** 本句的输入槽定义 —— 由英文分词推导，与 words 数组同源。 */
  const tokens = useMemo(
    () => (sentence ? dictationTokens(sentence.english) : []),
    [sentence],
  )

  /**
   * 逐词音标查表（归一化词形 → 音标串）。拆句重组的片段与整句槽位共用
   * 同一份 —— 片段文本重切后标点位置会变，所以按词查而不是按下标对。
   */
  const wordPhonetics = useMemo(
    () => buildWordPhoneticMap(sentence?.words),
    [sentence?.words],
  )

  /**
   * 当前句可以切出的听写片段（分层累积的 `chunks` 经 DP 线性化）。
   * 铺不满或只有 1 段时返回 null —— 该句不做拆句重组。
   */
  const fragments = useMemo(
    // 传「人名预设」开关：开着时整段都是人名的片段会被剔除（用户打不了），
    // 关掉后人名要自己敲，那些片段重新变得可练，不能再滤。
    () => fragmentsForSentence(sentence, { namePreset: slotHint }),
    [sentence, slotHint],
  )

  const fragmentSid = sentence?.id ?? ""
  /**
   * 当前是否处于拆句重组态。
   *
 * 四个条件逐条对应如下：
   *   1. 开关开着
   *   2. 有可拆句的片段
   *   3. 本句尚未跳过/结束（`fragmentDoneFor !== sid`）
   *   4. **本模式是听写** —— 本组件同时承载听写/口语/拼图/学习/指法五种模式
   *      （`mode` prop），所以第 4 条必须显式写出来，不能靠「本组件就是
   *      听写模式」这个已经失效的假设。会员门控在开关的 onClick 里做
   *      （`freeTime !== null`），不是这里的条件。
   *
   * 曾经的第 5 条 `!isInFragmentPractice` 是命令式状态机 +
   * `loadCurrentSentence()` 重入留下的痕迹；我们这个派生量
   * 没有重入问题，不需要。
   */
  const inFragmentPractice =
    mode === "dictation" &&
    fragmentMode &&
    fragments !== null &&
    fragmentSid !== "" &&
    fragmentDoneFor !== fragmentSid

  /** 相邻 3 段合并档（单段全过后、整句之前的过渡阶梯）；不足 4 段时为 null。 */
  const mergedGroups = useMemo(
    () => (fragments ? mergedFragmentGroups(fragments) : null),
    [fragments],
  )

  /**
   * 预热「下一句」的朗读音频（练习页「TTS 最好预先缓存」）。
   *
   * 进句即自动朗读，但音频是**按下播放的瞬间**才去合成的 —— 快慢取决于那一次
   * 网络往返，服务端 tts_cache 只让第二次免费，第一次仍要等有道。趁用户还在
   * 练上一句，把下一句的音频提前拉进浏览器 HTTP 缓存（GET 响应
   * `Cache-Control: immutable`，见 api/youdao/tts/route.ts），等他翻过来，
   * 朗读即时出声。
   *
   * 三个刻意的取舍：
   *   · **只预热下一句**，不整课预热 —— 每句一次真实合成（首次），整课预热
   *     是把用户可能根本练不到的句子先付一遍钱。
   *   · **拆句重组时不预热**：那一档自动朗读念的是片段而非整句
   *     （`inFragmentPractice ? currentFragment?.text : sentence.english`），
   *     整句音频预热了也永远不会被播，纯属白下载。片段级预热需要先跑切分，
   *     成本大于收益，先不做。
   *   · **参数必须与 globalSpeak 实际使用的完全一致**（音色/语速/音量）——
   *     它们是缓存键的一部分，差一个字符预热就白做。globalSpeak 不带 overrides
   *     时读的就是 `useTTSSettings` 的同一份 localStorage 设置，所以这里直接
   *     传 `ttsSettings` 的同名字段。
   *
   * deps 列基本类型而不是 `ttsSettings` 对象：hook 每次渲染都可能返回新引用，
   * 列对象会让 effect 空转（预热本身有 URL 去重兜底，但没必要依赖它）。
   */
  useEffect(() => {
    if (loadState !== "ready") return
    if (mode === "dictation" && fragmentMode) return
    if (ttsSettings.source !== "youdao") return
    const next = sentences[currentIndex + 1]
    if (!next?.english) return
    prefetchTtsAudio({
      text: next.english,
      voiceName: ttsSettings.youdaoVoice,
      speed: ttsSettings.rate,
      volume: ttsSettings.volume,
    })
    // `sentences` 只在加载/扩写时整体变化，凭下标取下一句足够
  }, [
    loadState,
    mode,
    fragmentMode,
    currentIndex,
    sentences,
    ttsSettings.source,
    ttsSettings.youdaoVoice,
    ttsSettings.rate,
    ttsSettings.volume,
  ])

  /** 当前档位。切句后 `fragmentPos.sid` 对不上即视作单段档的 0。 */
  const fragmentPhase = fragmentPos?.sid === fragmentSid ? fragmentPos.phase : "single"
  /** 本档的练习列表：单段档用线性化片段，合并档用 3 段合并组。 */
  const activeFragmentList =
    fragmentPhase === "merged" && mergedGroups !== null ? mergedGroups : fragments

  /** 当前片段下标（0 基）。切句后 `fragmentPos.sid` 对不上即视作 0。 */
  const fragmentIndex = fragmentPos?.sid === fragmentSid ? fragmentPos.index : 0

  /**
   * 换句 / 换阶段时把内容区滚回最上方。
   *
   * 聚焦已不再滚动（preventScroll，见下面自动聚焦的说明），所以这是**唯一**的
   * 定位动作：切句时浏览器会保持滚动位置，上一句滚到半腰、下一句一进来就停在
   * 半腰 —— 用户看到的是「新句子只有下半截」。依赖里**不放 `slots`**：每敲一个
   * 字符 slots 都会变，放进去会把用户正在看的位置一路拽回顶部。
   *
   * 2026-11 起滚动容器是**外壳**（`.practice-shell` 整页滚，底栏跟着走，见
   * practice.css 的注释），`.cyber-main` 不再自己滚 —— 所以这两处都要归零：
   * 外壳是主容器，window 兜底（万一哪天外壳高度被改成 100% 不滚了）。
   *
   * `requestAnimationFrame` 是必要的：布局收放引起的自动滚动是浏览器在同一帧里
   * 补的，同步设 scrollTop 会被它覆盖。
   */
  useEffect(() => {
    const shell = mainRef.current?.closest<HTMLElement>(".practice-shell") ?? null
    const reset = () => {
      if (mainRef.current) mainRef.current.scrollTop = 0
      if (shell) shell.scrollTop = 0
      window.scrollTo(0, 0)
    }
    reset()
    const raf = requestAnimationFrame(reset)
    return () => cancelAnimationFrame(raf)
  }, [sentenceId, status, inFragmentPractice, fragmentIndex])

  /**
   * 软键盘外壳锁（2026-11，用户明确要求「软键盘弹出后页面不要动」）。
   *
   * meta interactive-widget=resizes-visual（见 app/layout.tsx）只管得动认这个
   * 标志的内核（Chromium≥108）；微信旧 XWeb / 部分国产浏览器仍是 resizes-content
   * 行为：键盘一弹，布局视口直接变小，100dvh 的 .practice-shell 跟着缩，整页
   * 重排 —— 这就是「页面在动」。这里盯 visualViewport：高度骤减（阈值 120px，
   * 滤掉浏览器工具栏收展那种小抖动）判定为键盘弹出，把外壳钉死在弹出前的高度；
   * 键盘收起后解除。被键盘盖住的内容是明示可接受的（用户可以自己滚动）。
   *
   * 「innerHeight 也跟着缩」才是 resize-content 内核的签名 —— resizes-visual
   * 内核只有 vv 缩，不锁（避免 px 钉死值和 dvh 在工具栏动画时有几像素漂移）。
   * `stable` 只在无键盘时校准：resize-content 内核里 innerHeight 会跟着缩，
   * 不能拿弹出后的值当基准。
   */
  useEffect(() => {
    const vv = window.visualViewport
    if (!vv) return
    const shell = mainRef.current?.closest<HTMLElement>(".practice-shell")
    if (!shell) return
    let stable = window.innerHeight
    let lastWidth = window.innerWidth
    let orientationRaf = 0
    /*
      双指缩放（pinch）：视觉视口 `scale > 1.01` 时，整页布局跟着视觉视口走，
      横线和输入框会错位，手指一拖整页乱晃。typlingo 的做法就是缩放期间锁滚动，
      这里对齐：加 `is-pinched` 类（CSS 里关掉惯性滚动）+ 拦 touchmove。
      只在缩放开着时拦，正常竖滑不受影响。
    */
    const onTouchMove = (event: TouchEvent) => {
      if (!isPinched(vv.scale)) return
      if (event.cancelable) event.preventDefault()
    }
    window.addEventListener("touchmove", onTouchMove, { passive: false })
    const syncPinch = () => {
      shell.classList.toggle("is-pinched", isPinched(vv.scale))
    }
    vv.addEventListener("resize", syncPinch)
    vv.addEventListener("scroll", syncPinch)
    const recalibrateAfterOrientation = () => {
      shell.style.height = ""
      shell.style.minHeight = ""
      lastWidth = window.innerWidth
      if (orientationRaf) window.cancelAnimationFrame(orientationRaf)
      orientationRaf = window.requestAnimationFrame(() => {
        orientationRaf = 0
        stable = window.innerHeight
        lastWidth = window.innerWidth
      })
    }
    const onVVResize = () => {
      syncPinch()
      // 横竖屏切换或窗口宽度显著变化时，先解除高度锁定并在下一帧重算基准高度，
      // 避免竖屏转横屏被误判为软键盘弹出而锁死成竖屏高度。
      if (Math.abs(window.innerWidth - lastWidth) > 20) {
        recalibrateAfterOrientation()
        return
      }
      if (vv.height < stable - 120 && window.innerHeight < stable - 120) {
        /*
          2026-11（第二轮）：外壳现在是「height: 100dvh + overflow: auto」的
          滚动容器（见 practice-ui-tuning.css 的「0. 外壳」段），dvh 会跟着布局
          视口一起缩。所以这里**必须连 height 一起钉** —— 只钉 minHeight 时，
          height 仍取 100dvh，键盘一弹整页照样重排。

          钉死 height 不会再把内容裁掉：外壳自己滚，底栏仍在文档流里、能滚到。
        */
        shell.style.height = `${stable}px`
        shell.style.minHeight = `${stable}px`
      } else {
        shell.style.height = ""
        shell.style.minHeight = ""
        stable = window.innerHeight
      }
    }
    vv.addEventListener("resize", onVVResize)
    window.addEventListener("orientationchange", recalibrateAfterOrientation)
    return () => {
      vv.removeEventListener("resize", onVVResize)
      vv.removeEventListener("resize", syncPinch)
      vv.removeEventListener("scroll", syncPinch)
      window.removeEventListener("orientationchange", recalibrateAfterOrientation)
      window.removeEventListener("touchmove", onTouchMove)
      if (orientationRaf) window.cancelAnimationFrame(orientationRaf)
      shell.classList.remove("is-pinched")
      shell.style.height = ""
      shell.style.minHeight = ""
    }
  }, [])

  /**
   * 量一次「是不是触屏」，供 `handleInput` 判断要不要走权威值闸门。
   *
   * 只在挂载时量：`pointer: coarse` 在运行中不会变（用户不会边练边换设备），
   * 挂监听反而要在 `matchMedia` 上多挂一层 addEventListener。
   * 用 ref 不触发重渲染 —— 它只影响一次回调里的分支，跟画面无关。
   */
  useEffect(() => {
    coarsePointerRef.current =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(pointer: coarse)").matches
  }, [])

  /**
   * 追踪「实体键盘 / 屏幕键盘」——只给触屏的自动聚焦分支用。
   *
   * 为什么必须区分：iPad 接实体键盘时 pointer 仍是 coarse，程序化 focus 本身
   * 又可能把系统软键盘抬起来。所以不能简单地「触屏也自动聚焦」，只能在确认
   * 这一轮输入来自实体键盘时恢复自动聚焦。判定办法：
   *   · keydown 时软键盘**没**展开 → 按键只可能来自实体键盘，记 true；
   *   · visualViewport 一收缩（软键盘展开）→ 立刻记 false，避免屏幕键盘用户
   *     在换句时被自动弹出的键盘打扰。
   * 只对 iPad/iPhone 生效，安卓（小米平板等）保持原有行为不动。
   */
  useEffect(() => {
    if (typeof window === "undefined") return
    if (
      !isAppleTouchDevice({
        userAgent: navigator.userAgent,
        platform: navigator.platform,
        maxTouchPoints: navigator.maxTouchPoints,
      })
    ) {
      return
    }
    const vv = window.visualViewport
    const softKeyboardOpen = () =>
      !!vv &&
      isSoftKeyboardOpen({
        innerHeight: window.innerHeight,
        visualViewportHeight: vv.height,
      })
    const onKeyDown = () => {
      hardwareKeyboardRef.current = !softKeyboardOpen()
    }
    const onViewportResize = () => {
      if (softKeyboardOpen()) hardwareKeyboardRef.current = false
    }
    window.addEventListener("keydown", onKeyDown, true)
    vv?.addEventListener("resize", onViewportResize)
    return () => {
      window.removeEventListener("keydown", onKeyDown, true)
      vv?.removeEventListener("resize", onViewportResize)
    }
  }, [])

  /**
   * 进入页面 / 换句后自动把光标放进第一个可输入槽 —— 用户要求「进来就能直接
   * 打字，不用先点一下输入框」。
   *
   * 依赖里必须带 `slots`，并且要先确认槽位属于本句：槽位是在另一个 effect 里
   * `setSlots` 写进来的，只盯 `[sentenceId, status]` 时，聚焦会跑在槽位之前，
   * focus() 落到上一句残留（或还没挂载）的节点上，静默失败；而依赖此后不再
   * 变化，就再也没有第二次机会。
   *
   * `focusedKeyRef` 保证「同一句 + 同一阶段只抢一次」：`slots` 每敲一个字符
   * 都会变，少了这道闸，光标会被一路拽回第一个格子。
   *
   * 不抢已经在本页输入框里的焦点：用户手点到了第 3 个格子，就不该被拽回第 1 个。
   */
  useEffect(() => {
    if (status !== "input" || !sentenceId || !slots.length) return
    if (slotsForRef.current !== sentenceId) return
    /**
     * 聚焦凭证里必须带「片段身份」。
     *
     * 拆句重组时同一句会切成多个片段，每个片段都会重建 slots；只用
     * `${sentenceId}:${status}` 的话，这一句的**第一个片段**聚焦过一次之后，
     * 后面每个片段都会被 `focusedKeyRef` 判成「已经抢过焦点」直接 return ——
     * 表现就是「拆句重组后每段都不聚焦，得先点一下输入框」。
     *
     * 但「片段身份」不能只有序号：拼图最后一步是「合并成整句」（phase 从
     * `single` 翻到 `merged`），合并态的段落表是**从 0 重新数**的，于是
     * `f0` 会和刚才 single 态的第 0 段撞车 —— 凭证判成「已抢过焦点」，
     * 合并后那一段就没人聚焦（用户报「拆句重组最后一步要手动点一下」）。
     * 所以 key 里再带上阶段：`f0:merged` 与 `f0:single` 是两回事。
     */
    const stage = inFragmentPractice ? `f${fragmentIndex}:${fragmentPhase}` : "full"
    const key = `${sentenceId}:${status}:${stage}`
    if (focusedKeyRef.current === key) return
    const first = slots.findIndex((slot) => !slot.readonly)
    if (first < 0) {
      /*
        整段（或整句）**全是预设槽** —— 人名、数字这类由 buildSlotHints 直接填好
        的词，一个能输入的位置都没有。

        从前这里直接 return：用户打不了字（没有输入框可聚焦），也触发不了
        空格/回车提交（那两个动作都挂在输入框上），于是整页卡死在这一段。
        拆句重组里「Lily」单独成一段时必现。

        现在自动判题：这一段本来就是"全对"，没有可错的东西。拆句重组内部
        判完会再等 800ms 进下一段（与正常答对同一出口），整句练习则进复习屏。
        留 400ms 是让用户看清这一段是什么再走 —— 一闪而过更像卡了一下。
      */
      if (autoDoneKeyRef.current !== key) {
        autoDoneKeyRef.current = key
        const timer = window.setTimeout(() => {
          void checkAnswerRef.current?.()
        }, 400)
        return () => window.clearTimeout(timer)
      }
      return
    }
    const el = inputsRef.current[first]
    if (!el) return
    /*
      触屏设备默认**不自动抢焦点**，只有两种例外（2026-11 修正）：

      1. 确认在用实体键盘（`hardwareKeyboardRef`）——iPad 接 Magic Keyboard
         后 `(pointer: coarse)` 仍为 true，不能一刀切挡掉。
      2. iPad/iPhone 进入一个课时（`currentIndex === 0`），或从完成屏点
         「继续下一课」整页跳转过来（一次性 sessionStorage 标记）。这两种
         场景用户就是要马上开始打，等软键盘弹出来也符合预期；换句/换片段
         仍只走第 1 条，避免每句都突然抬键盘。

      2026-10-29 的背景：平板程序化 `focus()` 会把系统软键盘抬起来，把句子区
      顶掉一半；现在 reveal 已改成按需把输入框抬到键盘上方，所以课时入口可以
      恢复聚焦。
    */
    const coarsePointerAtMount =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(pointer: coarse)").matches
    const appleTouch =
      typeof window !== "undefined" &&
      isAppleTouchDevice({
        userAgent: navigator.userAgent,
        platform: navigator.platform,
        maxTouchPoints: navigator.maxTouchPoints,
      })
    let enteredNextLesson = false
    if (appleTouch) {
      try {
        if (sessionStorage.getItem(NEXT_LESSON_AUTOFOCUS_KEY) === "1") {
          sessionStorage.removeItem(NEXT_LESSON_AUTOFOCUS_KEY)
          enteredNextLesson = true
        }
      } catch {
        // 隐私模式禁用 storage：退化成旧行为，不阻断聚焦判断。
      }
    }
    const configuredSoftInput = practiceInputModeRef.current === "soft"
    const configuredHardwareInput = practiceInputModeRef.current === "hardware"
    const suppressTouchFocus = (suppressSystemKeyboardRef.current || externalKeyboardEnglishOnlyRef.current) && !tabletHandwritingEnabledRef.current && coarsePointerAtMount && !hardwareKeyboardRef.current
    const allowTouchFocus =
      !suppressTouchFocus &&
      (status === "input" ||
        (appleTouch &&
          !configuredSoftInput &&
          (configuredHardwareInput || currentIndex === 0 || enteredNextLesson)))
    const autoFocusByDevice = shouldAutoFocusPracticeInput({
      touchPrimary: coarsePointerAtMount,
      hardwareKeyboard: hardwareKeyboardRef.current || configuredHardwareInput,
    })
    /*
      这一串是「**不**抢焦点」的理由，每一项都必须是肯定式的否定条件，
      否则整个闸门会反过来 —— 2026-11 的平板输入改造（b8ae35f8）把
      `!shouldAutoFocusPracticeInput(...)` 写成了 `shouldAutoFocusPracticeInput(...)`，
      于是桌面（细指针，`shouldAutoFocusPracticeInput` 返回 true）反而
      **永远不聚焦**，用户报「练完一句要先用鼠标点一下才能打字」；
      触屏普通模式又反着抢焦点。这里把判据改回来并按理由分组：

      1. `suppressTouchFocus`：用户显式要求「不弹系统键盘」（外接键盘模式），
         此时程序化 focus 会抬起 iPad 的软键盘，唯一该跳过的情形。
      2. 设备规则：触屏且没检测到实体键盘 → 不抢 —— 但用户显式选了
         「屏幕键盘」模式，或是一次课时入口（`allowTouchFocus`），就照抢。
    */
    if (
      !allowTouchFocus &&
      !configuredSoftInput &&
      !configuredHardwareInput &&
      (suppressTouchFocus || !autoFocusByDevice)
    ) {
      return
    }
    focusedKeyRef.current = key
    const alreadyHere = document.activeElement === el
    if (alreadyHere) return
    // preventScroll（2026-11，用户明确要求）：聚焦/软键盘弹出**不许**带着页面滚，
    // 被键盘挡住是明示可接受的 —— 旧版这里聚焦后先「拉回顶部再往下滚露出输入格」，
    // 两段滚动叠在一起，看起来就是页面自己在动。现在一律不让浏览器滚。
    // 聚焦走公用工具：内置 rAF 重试，光标自动落末尾（见 lib/practice-focus）
    focusPracticeInput(el)
  }, [sentenceId, status, slots, inFragmentPractice, fragmentIndex, fragmentPhase, currentIndex])

  const currentFragment = inFragmentPractice
    ? (activeFragmentList?.[fragmentIndex] ?? null)
    : null

  /**
   * 「当前片段」伪装成一句话，专供答案浮层的单词视图（`AnnotatedSentence`）。
   *
   * 为什么只换 `english`、`words` 原样保留：`buildAnnotation` 是按顺序在
   * english 里查找每个词的（游标只前进），落在片段之外的词自然找不到、直接跳过，
   * 不需要先按片段裁剪词表 —— 裁剪反而要重算音标队列的下标。
   *
   * `useMemo` 的依赖带 `sentence`：换句时 `words` 会变，片段文本可能恰好相同
   * （比如两句都以 "I am" 开头），只依赖文本会拿到上一句的词表。
   */
  const fragmentSentence = useMemo(
    () =>
      sentence
        ? { ...sentence, english: currentFragment?.text ?? sentence.english }
        : null,
    [sentence, currentFragment],
  )

  /** 片段的分词（与整句同口径，标点已被抹掉，用户不需要敲标点）。 */
  const fragmentTokens = useMemo(
    () => (currentFragment ? dictationTokens(currentFragment.text) : []),
    [currentFragment],
  )

  /**
   * 配图。2026-11 用户定的规则：**有句图显示句图，没句图显示词图，都没有就不显示。**
   *
   * 这个优先级不是拍脑袋：句图按整句文本命名，画的就是这句话的场景，语义最准，
   * 但全库只覆盖 4.4%（419999 个唯一句里 18605 句有图，素材已榨干）；词图按单词
   * 命名，覆盖到一万多个词、短语阶段八个片段里有六个能配上。两层叠加，既保住
   * 「整句有场景图」的准，又补上「短语也有图」的密 —— 详见 `lib/practice-image`。
   *
   * 顺带说明两件**故意不做**的事：
   *   1. 不恢复课时级门控 `lessonImagesEnabled`。那门槛是治「整句碎图」的（同课里
   *      有的句子有图有的没有，看着像坏了）；现在没句图就退词图，根本不碎。
   *   2. 不恢复那个 1×1 的隐藏预载组件。它预热的是「下一句显示的那张图」——
   *      一次只预取一张，练到哪算到哪，网络一抖就是空白块。现在改成**整课预取**
   *      （见下面的 `prefetchUrls` effect 与 `lib/practice-image-prefetch`）：
   *      进课就把这一课所有会用到的图按句子顺序串行拉一遍，当前这句的图永远
   *      排在队首，剩下的一张接一张在空闲时补完。
   *
   * 开关生效值见上面的 `effectiveSentenceImage`（state 名与 localStorage key 都没改，
   * 老用户偏好不丢，UI 文案是「显示配图」）。
   */
  const availableSentenceImages = useSentenceImageIndex()

  /**
   * 整句阶段：句子课只用句图（无句图则不渲染，绝不用词图兜底）；
   * 仅单词课（`isWordCourse`）允许使用词图（2026-12-04 用户定）。
   */
  const sentenceStageImage = useMemo(
    () =>
      effectiveSentenceImage
        ? resolvePracticeImage(sentence?.english, null, availableSentenceImages, sentence?.words, {
            allowWordImages: isWordCourse,
            wordFallbackPos: courseImageTierState === "hot" ? "any" : "noun-only",
          })
        : null,
    [effectiveSentenceImage, sentence?.english, sentence?.words, availableSentenceImages, isWordCourse, courseImageTierState],
  )

  /** 拆句重组阶段：同上，句图与词图不混用，仅单词课允许词图。 */
  const fragmentStageImage = useMemo(
    () =>
      effectiveSentenceImage
        ? resolvePracticeImage(
            sentence?.english,
            currentFragment?.text,
            availableSentenceImages,
            sentence?.words,
            {
              allowWordImages: isWordCourse,
              wordFallbackPos: courseImageTierState === "hot" ? "any" : "noun-only",
            },
          )
        : null,
    [
      effectiveSentenceImage,
      sentence?.english,
      sentence?.words,
      currentFragment?.text,
      availableSentenceImages,
      isWordCourse,
      courseImageTierState,
    ],
  )

  /** 冷门课「此课程暂不支持图片」提示：档位=cold 且配图未开启时显示（2026-12-02 用户定）。 */
  const showCourseImageOffNotice = courseImageTierState === "cold" && !effectiveSentenceImage

  /**
   * 整课配图预取（2026-11 用户要求）。
   *
   * 队列**从当前的 `currentIndex` 起排**：按进度直接进第 5 句时，第 5 句的图排
   * 队首，第 1~4 句的图排到最后。不能写成「固定从第一句开始」——那样恢复进度
   * 后最该先到的几张反而在队尾。
   *
   * 依赖里带 `currentIndex` 是有意的：换句时重排一次队，让下一句的图插到队首。
   * 重排不会重复下载 —— 已 settle 的地址记在 `prefetchedRef` 里，重排时直接滤掉。
   *
   * `availableSentenceImages` 是异步到的（先空集合、后全量清单），所以这个 effect
   * 会跑两轮：第一轮只有词图，第二轮句图也进来。重复的那几张命中浏览器缓存，
   * 不发请求。
   */
  const prefetchedRef = useRef<Set<string>>(new Set())

  const prefetchOrder = useMemo(
    () =>
      effectiveSentenceImage && sentences.length > 0
        ? practiceImageUrls(
            sentences.map((s) => ({ english: s.english, words: s.words })),
            availableSentenceImages,
            {
              startIndex: currentIndex,
              allowWordImages: isWordCourse,
              wordFallbackPos: courseImageTierState === "hot" ? "any" : "noun-only",
            },
          )
        : [],
    [effectiveSentenceImage, sentences, availableSentenceImages, currentIndex, isWordCourse, courseImageTierState],
  )

  useEffect(() => {
    const pending = prefetchOrder.filter((url) => !prefetchedRef.current.has(url))
    if (pending.length === 0) return
    if (!shouldPrefetchImages()) return
    const handle = prefetchImageSequence(pending, {
      onSettled: (url) => prefetchedRef.current.add(url),
    })
    return () => handle.cancel()
  }, [prefetchOrder])

  /**
   * 本回合「要敲的词」。
   *
   * 拆句重组与整句练习共用同一套输入机件（`slots` / `inputsRef` / `focusSlot` /
 * `handleKeyDown`），只把词表换掉 —— 原本也是两份几乎逐行相同的代码
   * （拆句重组版与整句版各一份），差别仅在
   * 容器 id 与 `measureWordInputWidth` 的紧凑参数（片段传 80、整句传 100）。
   * 我们合并成一份，避免两份实现各自漂移。
   */
  const activeTokens = inFragmentPractice ? fragmentTokens : tokens
  /**
   * 每个槽位的界面提示（两侧标点 + 是否人名）。
   *
   * 与 `activeTokens` **一一对应且等长**（`buildSlotHints` 与 `dictationTokens`
   * 共用同一套切分口径），所以下面渲染时直接 `slotHints[i]` 取。
   *
   * 关掉开关时给空数组：渲染分支只看 `slotHints[i]` 存不存在，不必再判一次开关。
   *
   * 拆句重组传的是**片段文本**：标点从片段自身切；人名集仍取整句的
   * `sentence.words`（名字本来就是整句词表里的同一个 token）。
   */
  const hintText = inFragmentPractice ? (currentFragment?.text ?? "") : (sentence?.english ?? "")
  const slotHints = useMemo(
    () => (slotHint ? buildSlotHints(hintText, sentence?.words) : []),
    [slotHint, hintText, sentence?.words],
  )

  /**
   * 本回合有没有「需要用户动手输入」的槽位。
   *
   * 两类片段会得到 false（线上实测，6000 句里共 3.1%）：
   *   · 只剩标点的片段（`?` / `!`）—— 分词后是空数组，连输入框都不渲染；
   *   · 整段都是人名/数字（`Lisa`、`Tom's`、`Sarah ,`）—— 全部是预设只读槽。
   *
   * 这两种情况用户既打不了字、也触发不了提交，从前会**整页卡死**在这一段。
   * 口径与建槽时完全一致（`isName` 或自动填充），所以不会误判还有可输入的槽。
   */
  const hasEditableSlot = useMemo(() => {
    if (activeTokens.length === 0) return false
    return activeTokens.some((t, i) => !(slotHints[i]?.isName === true || isAutoFilledToken(t)))
  }, [activeTokens, slotHints])

  /**
   * 没有可输入槽的片段：**自动过**，别让用户卡住。
   *
   * 只在拆句重组下启用（整句练习由聚焦 effect 里 `first < 0` 那条兜底）。
   * `autoDoneKeyRef` 用与聚焦同一个 key（句子 + 状态 + 片段），保证一段只跳一次，
   * 否则判题 → setSlots → 重渲染 → 再跳，会变成死循环。
   *
   * 400ms 是让用户看清这一段是什么；判题本身在拆句重组里还会再等 800ms 才进
   * 下一段（与正常答对同一出口），所以观感是「闪一下自动过」而不是瞬移。
   */
  useEffect(() => {
    if (status !== "input" || !sentenceId || !inFragmentPractice) return
    if (hasEditableSlot) return
    // key 与聚焦 effect 同口径（含 phase）：合并态的第 0 段与 single 态的第 0 段
    // 是两段不同的内容，不加 phase 会被判成「这段已经自动过」而卡住。
    const key = `${sentenceId}:${status}:f${fragmentIndex}:${fragmentPhase}`
    if (autoDoneKeyRef.current === key) return
    autoDoneKeyRef.current = key
    const timer = window.setTimeout(() => {
      void checkAnswerRef.current?.()
    }, 400)
    return () => window.clearTimeout(timer)
  }, [status, sentenceId, inFragmentPractice, fragmentIndex, fragmentPhase, hasEditableSlot])

  /** 与自动播放同一口径（见建槽 effect 里的 `text`）：片段朗读片段，整句朗读整句。 */
  useEffect(() => {
    speakTextRef.current = inFragmentPractice
      ? (currentFragment?.text ?? "")
      : (sentence?.english ?? "")
  }, [inFragmentPractice, currentFragment, sentence?.english])

  useEffect(() => {
    return () => {
      if (autoPlayTimerRef.current !== null) window.clearTimeout(autoPlayTimerRef.current)
      autoPlayTimerRef.current = null
    }
  }, [])

  // 指法提示只读当前受控输入，不监听 window，也不参与判题。
  const fingeringNextChar = useMemo(() => {
    if (mode === "learning") return sentence?.english?.[0] ?? null
    // 光标恒在末尾：focusSlot 与 handleKeyDown 都只在尾部追加/删除，
    // 所以「下一键」就是 expected 的第 value.length 个字符，无需读 DOM。
    const slot = slots[focusedSlot ?? 0]
    if (!slot) return null
    return slot.expected[slot.value.length] ?? null
  }, [focusedSlot, mode, sentence?.english, slots])
  // 必须在 activeTokens / inFragmentPractice 声明之后赋值 —— 它们定义在本组件
  // 中段，放上面会踩 TDZ（渲染期直接 ReferenceError）。
  activeTokensRef.current = activeTokens
  inFragmentRef.current = inFragmentPractice

  /** 退回到整句练习：锁住本句，并清掉拆句重组态。 */
  const startFullSentencePractice = useCallback(() => {
    if (fragmentSid) setFragmentDoneFor(fragmentSid)
    setFragmentPos(null)
    setFragmentResult("")
    setShowHint(false)
  }, [fragmentSid])

  /**
   * 拆句重组总开关 —— 顶栏唯一入口（设置面板里不再放第二份）。
   *
   * 开关是**全局偏好**（`localStorage.fragment_mode`）、**按句生效**：
   * 打开后当前句立即进入，之后每一句进入时都按「逐段 → 3 段合并 → 整句」
   * 练，直到用户关掉；关闭只把本句拉回整句，不改课程进度与判题口径。
   *
   * 会员门控保留：`freeTime !== null` 表示免费用户（服务端对会员不下发
   * 免费时长状态，`loadFreeTimeState` 对 isPro 返回 null）。
   */
  const toggleSplitSentence = useCallback(() => {
    // 只在听写模式可用：拼图/口语/学习模式下按钮不渲染，这里兜一层防误触。
    if (mode !== "dictation") return

    if (freeTime !== null) {
      setFragmentMode(false)
      saveFragmentMode(false)
      toast.warning(`${SPLIT_SENTENCE_LABEL}是会员功能，开通后可用`, { duration: 2500 })
      return
    }

    const next = !fragmentMode
    setFragmentMode(next)
    saveFragmentMode(next)

    /*
      埋点：**开启的那一刻**上报，而不是等「真的进了片段练习」。
      原因：约 78% 的句子没有 chunks、拆不出有效片段，直接退化成整句听写 ——
      若按「进入片段练习」计数，这 78% 永远不会被记到，恰好把最该知道的信息
      （用户开了开关却用不上）漏掉。hasChunks 就是这一句能不能拆。
    */
    if (next) track("fragment_used", { hasChunks: fragments !== null && fragments.length >= 1 })

    if (!next) {
      // 关闭时若正在拆句中：回整句练习（片段进度作废）
      if (inFragmentPractice) {
        startFullSentencePractice()
        toast.info(`已关闭${SPLIT_SENTENCE_LABEL}，回到整句练习`, { duration: 2000 })
      }
      return
    }

    // 刚开启：按当前句有没有可用片段分两种提示
    if (fragments !== null && fragments.length >= 1) {
      // 重置本句的完成标记/进度 —— 允许本句重新进入
      setFragmentDoneFor(null)
      setFragmentPos(null)
      setFragmentResult("")
      toast.info(`已开启${SPLIT_SENTENCE_LABEL}`, { duration: 2000 })
    } else {
      toast.info(`当前句子拆不出有效片段，${SPLIT_SENTENCE_LABEL}从下一句开始生效`, {
        duration: 2500,
      })
    }
  }, [mode, freeTime, fragmentMode, inFragmentPractice, fragments, startFullSentencePractice])

  // ── 载入偏好 ───────────────────────────────────────────────────────────────
  useEffect(() => {
    setShowChinese(loadShowChinese(lessonId))
    // 指法键盘的默认值跟着设备与视口走：触屏（手机/平板）或手机窄屏（≤768px）默认关，桌面宽屏默认开。
    // 只影响「没存过值」的情况，用户主动拨过开关（存过 "on"/"off"）就以存储为准。
    const isMobileOrTouch = isTouchPrimaryNow() || window.innerWidth <= 768
    setFingeringEnabled(loadFingeringEnabled(lessonId, !isMobileOrTouch))
    setAutoNext(getPracticeSettingsSnapshot().puzzleAutoAdvance)
    setSuccessPlayCount(loadSuccessPlayCount())
    setPersonalization(loadDictationInputSettings())
    setShowPhonetics(loadShowPhonetics())
    setSlotPhonetics(loadSlotPhonetics())
    setNextPreview(loadNextPreview())
    setConfetti(loadConfetti())
    setAudioVisualizer(loadAudioVisualizer())
    // 只记「用户显式偏好」：没设置过（键不存在）留给上面的热度档 effect 按课程定默认。
    setImagePref(hasSentenceImagePref() ? loadSentenceImage() : null)
    setFragmentImage(loadFragmentImage())
    setFragmentMode(loadFragmentMode())
    setSlotHint(loadSlotHint())
    setLoopCount(loadLoopCount())
    setToolbarDensity(loadToolbarDensity())
    setThemeStyle(loadThemeStyle())
    setImmersive(loadImmersive())
    setShortcuts(loadShortcuts())
  }, [lessonId])

  /*
    课时完成音效（2026-11 恢复，换成新版 3.6s 长音）。

    2026-10 用户曾要求去掉（「答完一课时的音效先去掉」），因为老站那套 2.3s 的
    `finish` 音收尾太急、听感廉价。这次用户要求「结束的音效重新做一版、要 3-5s
    好听的」，于是换成拇指琴五声（public/sfx/lesson-finish.mp3，本地合成、版权
    干净），并在这里挂回来。

    为什么延迟 650ms：完成页出现的同时最后一句的 0.6s 短音还在响，两段叠在一起
    是一片糊音；错开之后先「叮」完再放结束乐，听感是「答对 → 这一课结束了」。

    为什么用 `finishSfxPlayedRef` 而不是把播放写进 `finishOrPaywall`：完成态有
    4 条互不相干的入口（见该函数注释），在每条入口各写一次迟早漏；挂在这个
    `status` 上，只要真正进了完成页就只响一次，重渲染也不会重复。
  */
  useEffect(() => {
    if (status !== "complete" || finishSfxPlayedRef.current) return
    finishSfxPlayedRef.current = true
    const timer = window.setTimeout(
      () => playLessonCompleteSound(0.85, getSfxEnabledSnapshot()),
      650,
    )
    return () => window.clearTimeout(timer)
  }, [status])

  // 沉浸模式落到壳元素上（不写 document.body：壳内的选择器才命中它）
  useEffect(() => {
    const el = shellRef.current
    if (!el) return
    applyImmersive(el, immersive)
  }, [immersive])

 // 全屏状态跟随浏览器（监听
  // fullscreenchange / webkitfullscreenchange 来换图标与显隐退出按钮）
  useEffect(() => {
    const sync = () => setFullscreen(!!document.fullscreenElement)
    sync()
    document.addEventListener("fullscreenchange", sync)
    document.addEventListener("webkitfullscreenchange", sync)
    return () => {
      document.removeEventListener("fullscreenchange", sync)
      document.removeEventListener("webkitfullscreenchange", sync)
    }
  }, [])

  // 个性化设置落到壳元素上，并让宽度测量缓存失效（字号变了，量出的宽也变了）
  useEffect(() => {
    const host = interfaceRef.current
    if (!host) return
    applyPersonalization(host, personalization)
    invalidateMeasureCache()
    disposeMeasureElements()
    configureMeasureHost(host)
    // 字体族/字号变化会改变每个词的像素宽，必须重新量一遍。
    // 实际宽度（slotWidths）也要跟着复位：旧字号算出的放大宽度在新字号下是错的。
    const widths = tokens.map((t) => measureWordInputWidth(t, window.innerWidth <= 1024))
    setBaseWidths(widths)
    setSlotWidths(widths)
  }, [personalization, tokens])

  // 卸载时清掉隐藏测量节点，避免多次进出练习页在 DOM 里累积
  useEffect(() => () => disposeMeasureElements(), [])

  /**
   * 宽度兜底校正：不信任探针，改用输入框**自己的** scrollWidth 再核一次。
   *
   * 现场（用户反馈，华为平板、偶发）：打错词、输入比原词长时框虽然在变宽，但打头的
   * 字母会被顶出下划线，一格里只能看到「3 个半 / 4 个半」字符。机制是
   * `text-align: center` + 光标在末尾：只要框比文字窄两三像素，浏览器为了露出光标
   * 就会 `scrollLeft > 0`，把内容整体左移，左边那截就看不见了。而「窄」的原因是
   * 部分内核上 `<input>` 自己的文字排版比探针 span 宽一点点（系统字体缩放、
   * HarmonyOS 排版），探针量不出来 —— 所以这里用输入框自身的滚动信息校正。
   *
   * 为什么放 useLayoutEffect 而不是 onChange 里：onChange 时 DOM 里还是**旧的**
   * 宽度与内容，量不出新内容的需求宽；useLayoutEffect 在 DOM 提交后、绘制前运行，
   * 改宽度不会闪。
   */
  const fitGuardRef = useRef<{ sig: string; attempts: number }>({ sig: "", attempts: 0 })
  useLayoutEffect(() => {
    if (focusedSlot == null) return
    const el = inputsRef.current[focusedSlot]
    if (!el) return
    const needed = inputOverflowWidth(el)
    if (needed == null) {
      // 没有溢出就顺手把横向滚动位置归零：保证打头字母一定在可视区里
      resetInputScroll(el)
      fitGuardRef.current = { sig: "", attempts: 0 }
      return
    }
    // 拿**元素当前真正渲染出来的宽**比，而不是 state 里的 slotWidths：onFocus 等处
    // 会直接把量出来的宽度写到行内样式上，那时 state 可能比实际 DOM 宽，只比 state
    // 会误判「已经够宽」而放任文字被裁。
    const rendered = el.getBoundingClientRect().width
    if (needed <= rendered + 0.5) {
      resetInputScroll(el)
      fitGuardRef.current = { sig: "", attempts: 0 }
      return
    }
    // 同一个「槽位 + 当前文字」最多只校正 3 次：正常情况下一次就够，上限是防止
    // 极端内核下「改宽 → 仍判溢出 → 再改宽」无限循环。
    const sig = `${focusedSlot}:${el.value}`
    if (fitGuardRef.current.sig !== sig) fitGuardRef.current = { sig, attempts: 0 }
    if (fitGuardRef.current.attempts >= 3) return
    fitGuardRef.current.attempts += 1
    // 先直接落到行内样式：这条路径不经过 React 的渲染，能保证绘制前就够宽；
    // onFocus 那些地方写过的「按探针量出的宽」也会在这里被覆盖掉。
    setInputWidth(el, needed)
    resetInputScroll(el)
    // 同步回 state，免得下一次渲染又把它改回探针量出的窄宽度
    setSlotWidths((prev) => {
      if ((prev[focusedSlot] ?? 0) >= needed) return prev
      const next = [...prev]
      next[focusedSlot] = needed
      return next
    })
  }, [focusedSlot, slots])

  /**
   * 字体晚到会让所有宽度偏小，必须重量一遍。
   *
   * 输入框字体是 `--dictation-input-font-family`（默认 Rajdhani），来自
   * `practice-fonts.css` 里的 Google Fonts `@import ... &display=swap`：字体没下载完时
   * 先按后备字体排版，我们的宽度也是按后备字体量的；字体一换、字变宽，框就窄了，
   * 又是「首字母被顶出去」。网络差的设备（华为平板连 fonts.googleapis.com 常常很慢
   * 甚至被墙）才会偶发 —— 正好对上用户说的「偶尔出现」。
   * 字体就绪后重量一遍，已经比基准宽的槽位只增不减，不会把用户打了一半的词缩回去。
   */
  useEffect(() => {
    if (typeof document === "undefined" || !document.fonts) return
    let disposed = false
    const remeasure = () => {
      if (disposed) return
      invalidateMeasureCache()
      const widths = tokens.map((t) => measureWordInputWidth(t, window.innerWidth <= 1024))
      setBaseWidths(widths)
      setSlotWidths((prev) => prev.map((w, i) => Math.max(w ?? 0, widths[i] ?? 0)))
    }
    document.fonts.ready.then(remeasure).catch(() => {})
    document.fonts.addEventListener("loadingdone", remeasure)
    return () => {
      disposed = true
      document.fonts.removeEventListener("loadingdone", remeasure)
    }
  }, [tokens])

  /**
   * 离开练习页时上报一次进度（见 lib/analytics 的 trackLessonExit）。
   *
   * 为什么必须有这条事件：`lesson_start` 与 `practice_complete` 之间此前**没有
   * 任何中间态**，于是「点进课时就退」和「练到第 3 句退」在数据上完全一样。
   * 2026-10-29 复盘当天数据：38 次进入练习、0 次练完 —— 却没法回答卡在哪一步。
   *
   * 为什么进度一律从 ref 读：卸载时的清理函数只能看到**首次渲染闭包**里的
   * state 值（那时是 0 句），直接引用 completed / currentIndex 报上去永远是 0。
   * 这几个 ref 本来就是为跨回调同步而维护的（见上方 currentIndexRef 等）。
   *
   * 一句都没加载出来时不报（total===0）：403 免费时长用尽、加载失败、还在
   * loading —— 那不属于"离开练习"，补一条 progress=0 只会把分母做大。
   */
  useEffect(() => {
    // 起点取在 effect 体内，而不是 useRef(Date.now())：后者只在**首次挂载**
    // 时赋值，切换 mode 触发 effect 重跑时会沿用最初的时间戳，durationMs 被
    // 一路放大（跨模式切几次就成了几小时）。这里每次跑都重新取，才是这一次
    // 练习的真实停留时长。
    const enteredAt = Date.now()
    /** 一次进入只上报一次：卸载与 pagehide 都会触发，不去重会把「离开」翻倍。 */
    let reported = false
    const report = () => {
      if (reported) return
      reported = true
      const total = sentencesRef.current.length
      if (total === 0) return
      // 已完成句数：completedRef 是 Set<number>（句子下标），size 即完成数。
      // 用它而不是 currentIndex，是因为「跳过」的句子不计入完成 —— 而
      // 「一句没练就退」必须明确落在 progress=0 上，才能和其他情况区分开。
      const progress = completedRef.current.size
      trackLessonExit({
        courseId,
        lessonId,
        mode,
        progress,
        total,
        index: progress > 0 ? Math.min(currentIndexRef.current + 1, total) : 0,
        completed: statusRef.current === "complete",
        durationMs: Date.now() - enteredAt,
      })
    }

    /*
      为什么光有卸载清理不够（2026-11 实测）：

      近 14 天 `lesson_start` 751 次、`lesson_exit` **只有 3 次** —— 不是因为
      用户从不离开，而是因为**大多数离开方式根本不触发 React 卸载**：
      关标签页、关浏览器、手机点返回离开站点，页面是被直接销毁的，清理函数
      不会执行。只有站内路由跳转（点「退出」、切模式整页跳）才会跑清理。

      `pagehide` 是这些场景里唯一可靠的钩子（页面进出 bfcache 也会触发），
      配合 `track()` 里已经开着的 `fetch(..., { keepalive: true })`，
      请求能在页面销毁后继续送达。

      **不用 visibilitychange**：切到别的 App/标签再切回来也会触发 hidden，
      那不是「离开练习」，按它上报会把一次练习拆成很多次（分母虚高）。
      宁可少报「切后台」这一种，也不要把正常练习切碎。
    */
    const onPageHide = () => report()
    window.addEventListener("pagehide", onPageHide)

    return () => {
      window.removeEventListener("pagehide", onPageHide)
      report()
    }
  }, [courseId, lessonId, mode])

  /**
   * 复习模式：`sentenceId → reviewId`。
   *
   * 队列项自带 reviewId，但练习页的推进/交卷全按句子走，交卷时才需要把
   * 句子换回队列行。用 ref 而不是 state —— 它只在下发 `/api/review/complete`
   * 时被读，不参与渲染，进 state 会让每次答对多一次无意义的重渲染。
   */
  const reviewIdsRef = useRef<Map<string, string>>(new Map())
  const reviewSubmissionsRef = useRef(new Map<string, ReturnType<typeof createReviewSubmission>>())
  const submitReviewAttempt = useCallback(async (parentId: string, mistakes: number) => {
    if (!parentId || !reviewIdsRef.current.has(parentId)) {
      toast.error("复习题目不可用，请返回后重试")
      return false
    }
    const key = `${currentIndexRef.current}:${parentId}`
    let submission = reviewSubmissionsRef.current.get(key)
    if (!submission) {
      submission = createReviewSubmission({ index: currentIndexRef.current, sentenceId: parentId, mistakes, grade: reviewGradeForMistakes(mistakes), mastered: false })
      reviewSubmissionsRef.current.set(key, submission)
    }
    try {
      return await submission.submit()
    } catch (error) {
      console.error("[Review] 复习交卷失败:", error)
      toast.error("复习保存失败，请重试")
      return false
    }
  }, [])

  // ── 取句 + 恢复进度（复用既有数据层） ────────────────────────────────────────
  useEffect(() => {
    /*
      复习模式（错题本 / 收藏的句子复习）走 `/api/review/queue`，**不碰**
      课时句子接口与练习会话恢复：队列的「进度」是服务端按 `next_review_at`
      排出来的，没有「上次练到第几句」这回事，沿用 `decideResume` 只会把
      用户莫名其妙地扔到队列中间。
    */
    const minLoadingWait = new Promise<void>((resolve) => {
      window.setTimeout(resolve, 2000)
    })
    if (reviewMode) {
      let aliveReview = true
      // 这里**不**调 setLoadState("loading")：在 effect 里同步 setState 会触发
      // react-hooks/set-state-in-effect（级联渲染）。loadState 初始值就是
      // "loading"，而 reviewMode 是进页面即定的常量，不会中途翻转。
      const params = new URLSearchParams()
      if (reviewSentenceIds) {
        // 点选模式：课程/课节范围不再参与筛选（用户已经从列表里挑好了）
        params.set("sentences", reviewSentenceIds)
      } else {
        if (courseId) params.set("courseId", courseId)
        if (lessonId) params.set("lessonId", lessonId)
      }
      const qs = params.toString()
      Promise.all([
        fetch(`/api/review/queue${qs ? `?${qs}` : ""}`).then((r) =>
          r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`)),
        ),
        minLoadingWait,
      ])
        .then(([json]) => {
          if (!aliveReview) return
          // 只有确实拿到数组才算成功 —— 请求失败绝不能伪装成「今日无待复习」
          if (!Array.isArray(json?.items)) {
            setLoadState("error")
            return
          }
          const items = json.items as ReviewQueueItem[]
          reviewIdsRef.current = new Map(items.map((i) => [i.sentenceId, i.reviewId]))
          setSentences(normalizeSentences(items.map(reviewItemToSentence)))
          setLoadState("ready")
        })
        .catch((e) => {
          console.error("[Practice] 复习队列加载失败:", e)
          if (aliveReview) setLoadState("error")
        })
      return () => {
        aliveReview = false
      }
    }
    trackLessonStart(courseId, lessonId)
    let alive = true
    Promise.all([
      fetch(`/api/courses/sentences?lessonId=${lessonId}`).then((r) => r.json()),
      fetch(`/api/practice/sessions?lessonId=${lessonId}&mode=${mode}`)
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
      minLoadingWait,
    ])
      .then(([json, sessionRes]) => {
        if (!alive) return
        if (!Array.isArray(json?.sentences)) {
          if (json?.code === "free_time_exhausted") {
            setFreeTime(json?.freeTime ?? null)
            setTrialAvailable(!!json?.trialAvailable)
            setLoadState("exhausted")
            return
          }
          setLoadState("error")
          return
        }
        const raw = json.sentences as Sentence[]
        const normalized = normalizeSentences(raw)
        setFreeTime(json?.freeTime ?? null)
        setTrialAvailable(!!json?.trialAvailable)
        setSentences(normalized)
        const session = sessionRes?.session
        const mapped =
          session && isExpandedIndexSpace(session.sentenceCount, raw)
            ? { ...session, currentIndex: mapExpandedIndexToRawIndex(session.currentIndex, raw) }
            : session
        const decision = decideResume(mapped, normalized.length)
        if (decision.restored) {
          setCurrentIndex(decision.index)
          setCompleted(new Set(Array.from({ length: decision.index }, (_, i) => i)))
        }
        setLoadState("ready")
      })
      .catch((e) => { console.error(e); if (alive) setLoadState("error") })
    return () => { alive = false }
  }, [courseId, lessonId, mode, reviewMode, reviewSentenceIds])

  // 课程 / 课节标题（头部会显示「课程名 > 课节名」）
  useEffect(() => {
    setIsWordCourse(false)
    fetch(`/api/courses/${courseId}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (!j?.data) return
        if (j.data.title) setCourseTitle(j.data.title)
        setIsWordCourse(j.data.categoryKey === "vocabulary")
        // 课程热度档：learner_count 直接来自课程行，句乐部（source_name="教材库"）常驻 hot（见 lib/course-image-tier）。
        setCourseImageTierState(courseImageTier(j.data.learnerCount, { sourceName: j.data.sourceName }))
      })
      .catch((e) => { console.error(e) })
    fetch(`/api/courses/${courseId}/lessons`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (!Array.isArray(j?.data)) return
        const list = j.data as Array<{ id: string; title?: string }>
        const cur = list.find((l) => l.id === lessonId)
        if (cur?.title) setLessonTitle(cur.title)
        setNextLesson(findNextLesson(list, lessonId))
      })
      .catch((e) => { console.error(e) })
  }, [courseId, lessonId])

  // ── 计时（暂停时不走） ──────────────────────────────────────────────────────
  useEffect(() => {
    const id = window.setInterval(() => {
      if (!pausedRef.current && statusRef.current !== "complete") {
        setTimer((t) => t + 1)
      }
    }, 1000)
    return () => window.clearInterval(id)
  }, [])

  // ── 免费时长心跳（非会员，练习计时走动时每 15s 一跳）────────────────────────
  // 客户端只上报「还在练」这个事实，不传任何秒数：服务端自己量
  // now - last_beat_at（间隔 ∈ (0,60] 才入账），所以本页可见计时器与真实扣减
  // 最多差一个心跳周期。会员 freeTime 为 null，直接不发请求。
  useEffect(() => {
    const id = window.setInterval(() => {
      if (pausedRef.current || statusRef.current === "complete") return
      if (!freeTimeRef.current) return
      fetch("/api/free-time", { method: "POST" })
        .then((r) => (r.ok ? r.json() : null))
        .then((json) => {
          if (json?.freeTime) setFreeTime(json.freeTime)
        })
        .catch(() => {})
    }, FREE_TIME_BEAT_SECONDS * 1000)
    return () => window.clearInterval(id)
  }, [])

  /**
 * 自动暂停（听写页**没有**手动暂停按钮）：
   *   - `visibilitychange` 且 `document.hidden` → 暂停
   *   - `window.blur` 且计时中 → 暂停
   *   - 2 分钟无操作 → 暂停（`INACTIVITY_TIMEOUT = 2 * 60 * 1000`，
   *     每 10s 检查一次；活动事件 mousedown/keydown/touchstart/scroll 刷新计时）
   * 恢复靠「点任意处」（排除设置面板）或「按任意键」。
   * 暂停时 `.header-stats` 加 `.paused`，时钟与倒计时变红
 * 还要延迟 300ms 才绑恢复监听，
   * 避免触发暂停的同一次事件立刻把练习恢复回来。
   *
 * 暂停时还要 `.pause()` 当前音频并停频谱动画：
   * 我们调 `stopSpeaking()`（它内部会 pause 并 resolve 等待中的 deferred），
   * 语义一致。
   */
  useEffect(() => {
    let inactivityTimer: number | null = null
    let lastActivity = Date.now()
    let resumeBound = false

    const bindResume = () => {
      if (resumeBound) return
      resumeBound = true
      document.addEventListener("click", handleResumeClick)
      document.addEventListener("keydown", handleResumeKeydown)
    }
    const unbindResume = () => {
      if (!resumeBound) return
      resumeBound = false
      document.removeEventListener("click", handleResumeClick)
      document.removeEventListener("keydown", handleResumeKeydown)
    }

    const doPause = () => {
      if (pausedRef.current || statusRef.current === "complete") return
      pausedRef.current = true
      setPaused(true)
      stopSpeaking()
      // 延迟绑定，避免本次事件立刻恢复
      window.setTimeout(bindResume, 300)
    }
    const doResume = () => {
      if (!pausedRef.current) return
      pausedRef.current = false
      setPaused(false)
      lastActivity = Date.now()
      unbindResume()
    }
    function handleResumeClick(e: MouseEvent) {
      const t = e.target as HTMLElement | null
      if (t?.closest(".settings-dropdown-panel") || t?.closest(".settings-trigger-btn")) return
      doResume()
    }
    function handleResumeKeydown(e: KeyboardEvent) {
      if (!pausedRef.current) return
      e.preventDefault()
      doResume()
    }

    const markActivity = () => { if (!pausedRef.current) lastActivity = Date.now() }
    const handleVisibility = () => { if (document.hidden) doPause() }
    const handleBlur = () => { if (!pausedRef.current) doPause() }

    const activityEvents = ["mousedown", "keydown", "touchstart", "scroll"] as const
    activityEvents.forEach((ev) => document.addEventListener(ev, markActivity))
    document.addEventListener("visibilitychange", handleVisibility)
    window.addEventListener("blur", handleBlur)
    inactivityTimer = window.setInterval(() => {
      if (pausedRef.current) return
      if (Date.now() - lastActivity > 2 * 60 * 1000) doPause()
    }, 10_000)

    return () => {
      activityEvents.forEach((ev) => document.removeEventListener(ev, markActivity))
      document.removeEventListener("visibilitychange", handleVisibility)
      window.removeEventListener("blur", handleBlur)
      unbindResume()
      if (inactivityTimer) window.clearInterval(inactivityTimer)
    }
  }, [])

  /**
   * 暂停恢复后把光标还给输入框。
   *
   * 为什么非要多一条 effect：暂停（切后台 / 窗口失焦 / 2 分钟无操作）只改
   * `paused`，句号、状态、slots 一个都没变 —— 上面那条自动聚焦 effect 的
   * 凭证 key 不变，不会再抢一次焦点。而恢复动作是「点任意处」或「按任意键」：
   * 点空白处时焦点落在 body（按键又只挂在输入框上），从别的窗口切回来时
   * 输入框也可能已经被系统摘掉焦点 —— 两种都得让用户先手点一下格子，
   * 正是用户报的「暂停回来要手动点击」。
   *
   * 优先回到用户原来那格（`focusedSlot`，它不可用时退回第一个可编辑槽），
   * 且照旧 `preventScroll` —— 键盘弹起来但不许带着页面滚（用户明示可接受遮挡）。
   */
  useEffect(() => {
    // 只在「暂停 → 恢复」这一拍动手：`paused` 之外槽位/焦点格也会变（每敲一个
    // 字符 slots 都换），若不加这道闸，用户点播放键、点设置图标这类「主动让输入框
    // 失焦」的操作会被立刻抢回焦点 —— 手机上等于键盘反复弹起。
    const wasPaused = wasPausedRef.current
    wasPausedRef.current = paused
    if (!wasPaused || paused) return
    if (status !== "input" || !sentenceId) return
    const active = document.activeElement
    if (active instanceof HTMLInputElement && active.classList.contains("word-input")) return
    const preferred =
      focusedSlot !== null && slots[focusedSlot] && !slots[focusedSlot].readonly
        ? focusedSlot
        : slots.findIndex((slot) => !slot.readonly)
    if (preferred < 0) return
    const el = inputsRef.current[preferred]
    if (!el) return
    focusPracticeInput(el)
    setFocusedSlot(preferred)
  }, [paused, status, sentenceId, slots, focusedSlot])

  /**
   * 软键盘弹起时把「正在输入的格子」抬到键盘上方（2026-11，iPad 反馈）。
   *
   * 两件事必须分开看：
   *   1. iPad Safari 的软键盘只缩 visualViewport、不改 innerHeight，所以上面的
   *      外壳锁不会触发；系统 caret reveal 又被全局 preventScroll + 整页高度锁
   *      抵消，结果就是「键盘弹了，输入框还盖在下面」。
   *   2. 之前这里监听 vv 的 scroll/resize，一有变化就 `window.scrollTo(0, 0)`。
   *      系统刚把页面/光标揭示动了一点，就被立刻拉回 —— 用户看到的是 100–200ms
   *      的「先上移再回弹」闪烁。
   *
   * 现在只做按需滚动：聚焦或键盘尺寸变化后，量输入框相对 visualViewport 的
   * 位置，只补「还差多少才能完整露出」这一小段（`behavior: "auto"`，跟键盘
   * 动画同一帧，不额外制造平滑动画）。已经露出就完全不动 —— 连续输入时不会
   * 每敲一个字就触发一次上移/回弹。
   *
   * 只对 iPad/iPhone 生效：小米等安卓平板本来就能正确上移，保留原来的
   * 「窗口归零」兜底，不改变已经正常的行为。
   */
  useEffect(() => {
    const vv = window.visualViewport
    if (!vv) return

    if (
      !isAppleTouchDevice({
        userAgent: navigator.userAgent,
        platform: navigator.platform,
        maxTouchPoints: navigator.maxTouchPoints,
      })
    ) {
      // 非 iOS：维持原行为（安卓本来就能把输入行滚进可视区）。
      const keepPageStill = () => {
        if (window.scrollY !== 0 || window.scrollX !== 0) window.scrollTo(0, 0)
      }
      vv.addEventListener("scroll", keepPageStill)
      vv.addEventListener("resize", keepPageStill)
      return () => {
        vv.removeEventListener("scroll", keepPageStill)
        vv.removeEventListener("resize", keepPageStill)
      }
    }

    /**
     * 键盘展开时给外壳补一段底部可滚空间。
     *
     * `.practice-shell` 是整页唯一的滚动容器，但练习页内容通常只有一屏高
     * （scrollHeight === clientHeight）。iOS 键盘只缩 visualViewport、不改内容
     * 高度，`scrollBy` 会被直接夹住 —— 用户看到的就是「页面确实上移了，但
     * 高度不够，输入框还盖着」。补一段和键盘等高的空白后，reveal 才有地方滚；
     * 空白挂在底栏之后，不会挪动任何已有内容。键盘收起时移除，scrollTop 由
     * 浏览器自动夹回去。
     */
    let keyboardSpacePoll: number | null = null

    const stopKeyboardSpacePoll = () => {
      if (keyboardSpacePoll !== null) {
        window.clearInterval(keyboardSpacePoll)
        keyboardSpacePoll = null
      }
    }

    /**
     * 删掉底部占位后，滚动位置可能还停在空白里；等一帧让 ::after 的高度先
     * 真正塌下去，再把 scrollTop 夹回内容范围，否则底部会留下一条空白。
     */
    const clearKeyboardScrollSpace = (shell: HTMLElement) => {
      shell.style.removeProperty("--practice-kb-space")
      window.requestAnimationFrame(() => {
        const maxTop = Math.max(0, shell.scrollHeight - shell.clientHeight)
        if (shell.scrollTop > maxTop) shell.scrollTop = maxTop
      })
    }

    /**
     * iOS 从「键盘上的收起按钮」切回来时，偶尔连最后一帧 resize 都不发；
     * 只靠事件永远等不到清理。占位存在期间轻量轮询，确认键盘真的收起就删。
     * 键盘一收起就停，不会长期跑。
     */
    const ensureKeyboardSpacePoll = () => {
      if (keyboardSpacePoll !== null) return
      keyboardSpacePoll = window.setInterval(() => {
        const shell = shellRef.current
        if (!shell || !shell.style.getPropertyValue("--practice-kb-space")) {
          stopKeyboardSpacePoll()
          return
        }
        if (
          isSoftKeyboardOpen({
            innerHeight: window.innerHeight,
            visualViewportHeight: vv.height,
          })
        ) {
          return
        }
        stopKeyboardSpacePoll()
        clearKeyboardScrollSpace(shell)
      }, 450)
    }

    const syncKeyboardScrollSpace = (shell: HTMLElement) => {
      if (
        isSoftKeyboardOpen({
          innerHeight: window.innerHeight,
          visualViewportHeight: vv.height,
        })
      ) {
        const inset = `${Math.max(0, window.innerHeight - vv.height) + 32}px`
        // 键盘顶部的联想条/快捷键栏会反复触发 resize；同值不重写，避免每敲一个
        // 字都让浏览器重排一次。
        if (shell.style.getPropertyValue("--practice-kb-space") !== inset) {
          shell.style.setProperty("--practice-kb-space", inset)
        }
        ensureKeyboardSpacePoll()
      } else if (shell.style.getPropertyValue("--practice-kb-space")) {
        clearKeyboardScrollSpace(shell)
      }
    }

    /**
     * 键盘收起后清理底部占位。
     *
     * iOS 的收起动画偶尔不发最后一帧 resize（点「收起键盘」或从别的窗口切回来
     * 时尤其明显）。只靠 vv.resize 会把 `--practice-kb-space` 留在页面上，
     * 底栏下面多出一条空白，看起来就是页面底部的一条白条。这里在每次
     * resize/focusout 后延迟复核一次，确认键盘真的收起才删；还开着就保持原值。
     */
    let keyboardHideTimer: number | null = null
    const scheduleKeyboardHideCheck = () => {
      if (keyboardHideTimer !== null) window.clearTimeout(keyboardHideTimer)
      keyboardHideTimer = window.setTimeout(() => {
        keyboardHideTimer = null
        const shell = shellRef.current
        if (!shell) return
        const open = isSoftKeyboardOpen({
          innerHeight: window.innerHeight,
          visualViewportHeight: vv.height,
        })
        if (open) {
          syncKeyboardScrollSpace(shell)
          return
        }
        stopKeyboardSpacePoll()
        clearKeyboardScrollSpace(shell)
      }, 420)
    }

    const isPracticeFocusInput = (target: EventTarget | null): target is HTMLInputElement =>
      target instanceof HTMLInputElement &&
      (target.classList.contains("word-input") || target.classList.contains("fg-mobile-input"))

    /** 把当前聚焦的输入框滚进可视区；没聚焦 / 已完整可见时什么也不做。 */
    const revealFocusedInput = () => {
      // 不能在 effect 挂载时缓存 shell：首帧是 loading 屏，真正的外壳要等数据
      // 回来才挂上，缓存下来会永远是 null，reveal 全部落到滚不动的 window 上。
      const shell = shellRef.current
      if (!shell) return
      syncKeyboardScrollSpace(shell)
      const el = document.activeElement
      if (!isPracticeFocusInput(el)) return
      const rect = el.getBoundingClientRect()
      const viewportTop = Math.max(0, vv.offsetTop)
      const viewportBottom = Math.min(vv.offsetTop + vv.height, window.innerHeight)
      const delta = revealScrollDelta({
        rectTop: rect.top,
        rectBottom: rect.bottom,
        viewportTop,
        viewportBottom,
      })
      if (delta === 0) return
      // 读一次 scrollHeight 强制布局，让上面刚写入的 ::after 空白先生效。
      void shell.scrollHeight
      const before = shell.scrollTop
      shell.scrollBy({ top: delta, behavior: "auto" })
      // 外壳已经滚到顶/底、滚不动时再退到 window（兜底未来外壳不滚的布局）。
      if (shell.scrollTop !== before) return
      window.scrollBy({ top: delta, behavior: "auto" })
    }

    // 键盘展开是逐帧动画，vv.resize 会连续来很多次；每次只补差额，最终停在
    // 「输入框完整可见」的最小滚动量上，不会跟着动画一路冲过头。
    const onViewportChange = () => {
      requestAnimationFrame(revealFocusedInput)
      scheduleKeyboardHideCheck()
    }
    // focus 先于键盘弹出：先量一次，等键盘动画开始后再由 resize 接手。
    const onFocusIn = (e: FocusEvent) => {
      if (!isPracticeFocusInput(e.target)) return
      // 换格子/重新聚焦时取消上一轮的收起检查，避免把刚补的空白删掉。
      if (keyboardHideTimer !== null) {
        window.clearTimeout(keyboardHideTimer)
        keyboardHideTimer = null
      }
      requestAnimationFrame(revealFocusedInput)
      // 个别版本键盘动画结束不再发 resize，补两次尾部校准。
      window.setTimeout(revealFocusedInput, 320)
      window.setTimeout(revealFocusedInput, 620)
    }
    const onFocusOut = (e: FocusEvent) => {
      if (!isPracticeFocusInput(e.target)) return
      scheduleKeyboardHideCheck()
    }

    vv.addEventListener("resize", onViewportChange)
    document.addEventListener("focusin", onFocusIn)
    document.addEventListener("focusout", onFocusOut)
    window.addEventListener("orientationchange", onViewportChange)
    return () => {
      vv.removeEventListener("resize", onViewportChange)
      document.removeEventListener("focusin", onFocusIn)
      document.removeEventListener("focusout", onFocusOut)
      window.removeEventListener("orientationchange", onViewportChange)
      if (keyboardHideTimer !== null) window.clearTimeout(keyboardHideTimer)
      stopKeyboardSpacePoll()
    }
  }, [])

  /**
   * 意见反馈上下文登记（2026-11 用户要求）：练习页的反馈要带上「当前练到哪」，
   * 否则用户口头描述问题我们没法复现。课程 / 课时名、模式、当前英文句在这里
   * 统一写进模块级单例（practice-feedback-context.ts），打开反馈弹窗那一刻取走。
   * 外壳四种模式共用 —— 在壳层登记一次即全覆盖，深层模式组件无需各自接线。
   * 依赖用 `sentence?.english`（字符串）而不是 sentence 对象：句对象每句都是
   * 新引用，只有内容变化才值得重登记。
   */
  useEffect(() => {
    setPracticeFeedbackContext({
      course: courseTitle || undefined,
      lesson: lessonTitle || undefined,
      mode: PRACTICE_MODE_LABELS[mode],
      sentence: sentence?.english || undefined,
    })
  }, [courseTitle, lessonTitle, mode, sentence?.english])

  // 这里**故意不写** `lesson_<id>_mode`。
  //
  // 曾经有过一段无条件的 `localStorage.setItem(..., mode)`（`mode` 恒为 "dictation"），
  // 它会把「模式记忆」彻底堵死：子组件 effect 先于父组件 effect 执行，
  // 于是首帧 `PracticeModeGate` 还在用 `storedMode=null` 渲染听写时，
  // 这个 effect 已经把用户存的 `puzzle` 覆盖成 `dictation`，
  // 父组件随后去读就只读到 `dictation` 了。实测：预设 stored=puzzle、不带 `?mode=`
  // 访问，仍然进听写，且 stored 被改写成 dictation。
  //
 // 原逻辑也**只在 URL 显式给模式时**才写（URL 合法 → 用它并写；
  // 否则用 savedMode，不写）。落库交给 `PracticeModeGate`，那里只在有 `urlMode` 时写。
  // 本组件的两处切换入口（`:1523` 下拉、`:2365` 确认弹窗）都是整页跳转并带上 `&mode=`，
  // 所以真切换一定经过 gate，不会漏记。

  // ── 初始化当前句的输入槽 ────────────────────────────────────────────────────
  useEffect(() => {
    if (!sentence) return
    const list: SlotInput[] = activeTokens.map((t, i) => {
      // 只读槽两类：含数字的词（日期/价格），以及「标点与人名」开关开着时的人名。
      // 两者都直接填好，用户按 Tab/空格跳过即可。
      const name = slotHints[i]?.isName === true
      const readonly = name || isAutoFilledToken(t)
      return { value: readonly ? t : "", expected: t, readonly, wasIncorrect: false }
    })
    setSlots(list)
    // 标记「这些槽位属于这一句」，上面那个聚焦 effect 靠它决定能不能聚焦。
    slotsForRef.current = sentence.id
    setFingeringErrorKey(null)
 // 片段用紧凑口径（`measureWordInputWidth(word, 80)`）；
    // 整句用默认 100。
    const widths = activeTokens.map((t) =>
      measureWordInputWidth(t, window.innerWidth <= 1024 || inFragmentPractice),
    )
    setBaseWidths(widths)
    setSlotWidths(widths)
    kdValueRef.current.clear()
    sentenceMistakesRef.current = 0
    mistakeRecordedRef.current = false
    sentenceStartRef.current = Date.now()
    setStatus("input")
    setShowHint(false)
    setFragmentResult("")
 // 进入本回合后自动朗读原音：拆分读片段，整句读整句。
    // 次数取「自动播放次数」——0 表示手动档，此时**不自动出声**
 // （`playbackCount = ttsPlaybackCount`，0 时循环不执行）。
    const text = inFragmentPractice ? currentFragment?.text : sentence.english
    /*
      自动朗读**去抖 220ms**，而不是进回合立刻发。

      原因（2026-10 实测）：拆句重组时每进入一个片段都会重建槽位、进而触发这里，
      60ms 的定时器在快速切段/切句时会堆起好几个 —— 而 `globalSpeak` 是
      「先 fetch 音频、再判是否被顶掉」，被判掉的那些照样已经把请求打到有道上，
      Youdao 侧看到的就是一串无用的瞬时爆发（errorCode 411 频率受限）。
      去抖之后，只有停下来的那一段才真正发请求。
    */
    if (autoPlayTimerRef.current !== null) window.clearTimeout(autoPlayTimerRef.current)
    const myListeningEpoch = ++listeningEpochRef.current
    if (text) {
      autoPlayTimerRef.current = window.setTimeout(() => {
        autoPlayTimerRef.current = null
        void (async () => {
          const played = await globalSpeak(text, { count: loopCountRef.current })
          // 听力自动切题只在学习模式（整句摊开、对应参考站的听力模式）生效：
          // 听写/拼图里用户还没作答，读完就切会把题直接跳过。
          if (mode !== "learning") return
          if (!played || !listeningAutoNextRef.current || myListeningEpoch !== listeningEpochRef.current) return
          await waitForSpeechEnd()
          if (
            myListeningEpoch !== listeningEpochRef.current ||
            !listeningAutoNextRef.current ||
            statusRef.current !== "input" ||
            pausedRef.current ||
            freeTimeRef.current?.exhausted
          ) {
            return
          }
          const idx = currentIndexRef.current
          if (idx < sentencesRef.current.length - 1) {
            // 听力自动切题只切换句子，不把听过记成答对/完成。
            setCurrentIndex(idx + 1)
            setStatus("input")
            sfxQuestion()
            return
          }
          const endAction = listeningChapterEndRef.current
          if (endAction === "loop") {
            setCurrentIndex(0)
            setStatus("input")
            sfxQuestion()
          } else if (endAction === "next" && nextLessonRef.current) {
            window.location.href = `/home/learn/${courseId}?lesson=${nextLessonRef.current.id}&mode=${mode}`
          }
        })()
      }, 220)
    }
    /*
      依赖里必须有 `inFragmentPractice`：**同一句话**上开关/跳过会切换词表
      （整句 ↔ 片段），而 `sentence?.id` 与 `fragmentIndex` 都没变 ——
      少了这一项，开启拆句重组后输入槽会仍是整句的那套。
      `activeTokens` 由这二者推导，所以不必单列。

      `slotHint` 必须进依赖：开关翻转后「哪些槽位只读」跟着变，不重建槽位的话
      用户得等下一句才看得到效果。代价是当前句会重新开始（已敲的内容与计时清零）
      —— 和 `fragmentMode` 切换是同一套取舍，翻开关本来就是在改「这一句怎么练」。
      注意只列 `slotHint` 而不是 `slotHints`：后者每次换句都是新数组，列进来
      会让本 effect 跟着数组身份抖动。
    */
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sentence?.id, fragmentIndex, inFragmentPractice, slotHint])

 // ── 键盘：完全接管（逐条对应如下） ──────────────────────────────────────
  const focusSlot = useCallback((from: number, dir: 1 | -1) => {
    const list = slotsRef.current
    let i = from + dir
    while (i >= 0 && i < list.length) {
 // 跳过只读槽（数字自动填入），原逻辑同样跳过
      if (!list[i].readonly) break
      i += dir
    }
    if (i < 0 || i >= list.length) {
      // 走到边界时回到另一端第一个可输入槽；都找不到就不动
      const first = list.findIndex((s) => !s.readonly)
      if (first < 0) return
      i = dir === 1 ? first : list.length - 1
      while (i >= 0 && list[i].readonly) i -= 1
      if (i < 0) return
    }
    const el = inputsRef.current[i]
    if (el) focusPracticeInput(el)
  }, [])

  /**
   * 当前槽位之后还有没有「要用户敲」的槽 —— 没有就说明这是本句最后一个词。
   *
   * 只读槽（数字、人名）不算目标：`Tom, where are you 2049?` 这种句子里，
   * 末尾的只读槽不会把「你」从「最后一格」的位置上挤下来。
   */
  const isLastEditableSlot = useCallback((index: number) => {
    const list = slotsRef.current
    for (let i = index + 1; i < list.length; i++) {
      if (!list[i].readonly) return false
    }
    return true
  }, [])

  const setSlotValue = useCallback((index: number, value: string) => {
    setSlots((prev) => {
      if (!prev[index]) return prev
      const next = [...prev]
      next[index] = { ...next[index], value }
      return next
    })
    // 宽度跟着内容走：打错词（比原词长）时框要变宽，否则后半截看不见。
    // 这里而不是渲染期算，是为了不在 render 里摸 DOM 探针（测量是命令式副作用），
    // 也避免每个按键都触发一次布局读取之外的重复计算。
    const base = baseWidthsRef.current[index] ?? 100
    const token = activeTokensRef.current[index] ?? ""
    const grown = dynamicInputWidth(
      value,
      base,
      token,
      window.innerWidth <= 1024 || inFragmentRef.current,
    )
    setSlotWidths((prev) => {
      if (prev[index] === grown) return prev
      const next = [...prev]
      next[index] = grown
      return next
    })
  }, [])

  /**
   * 把焦点挪到最近的可输入槽，返回是否挪成功。
   *
   * 只读槽（人名/数字预设）在拆句重组里很常见，用户点到它就会卡住 ——
   * 见 `handleKeyDown` 里只读分支的说明。
   *
   * 依赖方向而不是写成两个函数互相调用：`const a = useCallback(() => b())`
   * 而 b 在下面声明，会被 react-hooks/immutability 判成「声明前访问」。
   *
   * `dir === 1` 且后面没有可输入槽时，回退到前面最近的一个（只读槽在句尾的
   * 情形），所以两个循环写在一起而不是递归。
   */
  const focusNearestEditable = useCallback((from: number, dir: 1 | -1 = 1): boolean => {
    const list = slotsRef.current
    for (let i = from + dir; i >= 0 && i < list.length; i += dir) {
      if (list[i]?.readonly) continue
      const el = inputsRef.current[i]
      if (!el) return false
      el.focus({ preventScroll: true })
      try {
        el.setSelectionRange(el.value.length, el.value.length)
      } catch {}
      return true
    }
    if (dir === -1) return false
    for (let i = from - 1; i >= 0; i--) {
      if (list[i]?.readonly) continue
      const el = inputsRef.current[i]
      if (!el) return false
      el.focus({ preventScroll: true })
      try {
        el.setSelectionRange(el.value.length, el.value.length)
      } catch {}
      return true
    }
    return false
  }, [])

  /**
   * 逐词即时纠错（设置 → 练习 → 纠错方式 = 逐词）。
   *
   * 空格 = 「这个词打完了」，于是当场只判这一格：对就清掉红框，错就标红并响错误音，
   * 不等整句提交。判定口径与 `checkAnswer` 里那一遍**完全一致**
   * （trim + 小写 + 弯引号归一），只是范围收窄到一格，也不会提交整句。
   *
   * 为什么现读 store 而不是闭包捕获：这个函数被绑在一次性的 keydown 回调里，
   * 捕获到的 settings 会永远停在首渲染那一版（与 `checkAnswerRef` 同一个坑）。
   */
  const judgeWordNow = useCallback((index: number) => {
    if (!getPracticeSettingsSnapshot().instantWordCheck) return
    const slot = slotsRef.current[index]
    if (!slot || slot.readonly) return
    const raw = (slot.value ?? "").trim()
    if (!raw) return
    const ok =
      normalizeQuotes(raw.toLowerCase()) === normalizeQuotes(slot.expected.toLowerCase())
    setSlots((prev) => {
      const n = [...prev]
      if (!n[index]) return prev
      if (n[index].wasIncorrect === !ok) return prev
      n[index] = { ...n[index], wasIncorrect: !ok }
      return n
    })
    if (!ok) sfxError()
  }, [])

  const handleKeyDown = useCallback(
    (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
      const el = e.currentTarget
      const list = slotsRef.current
      const slot = list[index]
      if (!slot) return
      // 修饰方向键留给上层切题或系统选区，不要先在旧句跳格。
      if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && (e.shiftKey || e.ctrlKey || e.metaKey || e.altKey)) return
      if (slot.readonly) {
        /*
          焦点落在只读槽（人名/数字这类预设词）上时，**不能什么都不做**。

          只读框是可聚焦的（readOnly 不是 disabled），用户看到框里已经有字，
          很自然就点进去想改 —— 然后打不了字；空格和回车原本也会在这里被
          `if (slot.readonly) return` 吃掉，于是整页卡死，只能去点别的格子。

          现在：空格/回车照常提交（与可输入槽同一语义），Tab/方向键把焦点
          挪到最近的可输入槽，其余按键忽略。
        */
        if (e.key === " " || e.key === "Enter") {
          e.preventDefault()
          void checkAnswerRef.current?.()
          return
        }
        if (e.key === "Tab" || e.key === "ArrowRight") {
          if (focusNearestEditable(index)) e.preventDefault()
        } else if (e.key === "ArrowLeft") {
          if (focusNearestEditable(index, -1)) e.preventDefault()
        }
        return
      }
      if (pausedRef.current) return
      // 安卓英文联想键盘打字时（词下带细白线），imeComposingRef / isComposing 仍为 true；
      // 用户此时直接按回车/发送键想判题，不能吞掉 Enter 逼用户先点候选词！
      // 直接落定当前输入框实时值并提交判题。
      if (e.key === "Enter" || e.keyCode === 13) {
        if (coarsePointerRef.current || (!e.nativeEvent.isComposing && !imeComposingRef.current)) {
          e.preventDefault()
          imeComposingRef.current = false
          compositionStateRef.current = finishPracticeComposition(compositionStateRef.current)
          const live = el.value.replace(/\s+/g, "")
          if (live !== slotsRef.current[index]?.value) {
            el.value = live
            slotsRef.current[index] = { ...slotsRef.current[index], value: live }
            setSlotValue(index, live)
          }
          void checkAnswerRef.current?.()
          return
        }
      }
      // 输入法组词中：这些 keydown 是拼音字母（n/i/h…），不是答案。
      // 放行给输入法，别 preventDefault、也别写进槽位。
      if (imeComposingRef.current || e.nativeEvent.isComposing || e.key === "Process" || e.keyCode === 229) return

      // 字母/数字/撇号/连字符/斜杠 —— 手动追加，绝不让浏览器默认插入
      if (
        e.key.length === 1 &&
        /^[a-zA-Z0-9'\-\/]$/.test(e.key) &&
        !e.ctrlKey &&
        !e.metaKey
      ) {
        e.preventDefault()
        const next = el.value + e.key
        kdValueRef.current.set(index, next)
        setSlotValue(index, next)
        sfxTyping()
 // 用户一改动就清掉错误标记
        if (slot.wasIncorrect) {
          setSlots((prev) => {
            const n = [...prev]
            n[index] = { ...n[index], wasIncorrect: false }
            return n
          })
        }
 // 原逻辑的自动跳转是**注释掉**的：保留用户自由控制
        return
      }

      if (e.key === "Backspace") {
        e.preventDefault()
        if (slot.wasIncorrect) {
          setSlots((prev) => {
            const n = [...prev]
            n[index] = { ...n[index], wasIncorrect: false }
            return n
          })
        }
        if (el.value.length > 0) {
          const next = el.value.slice(0, -1)
          kdValueRef.current.set(index, next)
          setSlotValue(index, next)
          sfxTyping()
        } else {
          sfxTyping()
          focusSlot(index, -1)
        }
        return
      }

      if (e.key === "Delete") {
        e.preventDefault()
        kdValueRef.current.set(index, "")
        setSlotValue(index, "")
        sfxTyping()
        return
      }

      if (e.key === "Enter") {
        e.preventDefault()
        // 走 ref 而不是直接引用：本回调只在首渲染绑定一次（见 checkAnswerRef
        // 注释），直接引用会永远停在「sentences 尚未加载」那一版。
        // ref 里装的已经是「此刻该用的那个判题函数」（拆句重组/整句由渲染期选定，
        // 见 `checkAnswerRef.current = inFragmentPractice ? … : …`）。
        void checkAnswerRef.current?.()
        return
      }

      /*
        空格：**中间的词 = 跳到下一个词，最后一个词 = 直接提交**。
        为什么最后一格要提交：`focusSlot(index, 1)` 走到边界会绕回第一格
        （既有行为），用户打完最后一个词顺手一敲空格，光标突然回到句首，
        看起来就是「空格抽风」。而「这一句打完了 → 空格」是打字应用里最顺的
        收尾动作，所以最后一格按空格等价于按 Enter（走同一个
        checkAnswerRef，拆句重组时自然落到 checkFragmentAnswer）。

        右箭头/左箭头仍然只做跳格：它们是「移动光标」的语义，绕回第一格
        在这套语义下是合理的，不该顺手提交。
      */
      if (e.key === " ") {
        e.preventDefault()
        sfxTyping()
        if (isLastEditableSlot(index)) {
          void checkAnswerRef.current?.()
          return
        }
        // 逐词模式下，离开这一格之前先单独判它一次（整句模式下这里是空操作）
        judgeWordNow(index)
        focusSlot(index, 1)
        return
      }

      if (e.key === "ArrowRight") {
        e.preventDefault()
        sfxTyping()
        focusSlot(index, 1)
        return
      }

      if (e.key === "ArrowLeft") {
        e.preventDefault()
        sfxTyping()
        focusSlot(index, -1)
        return
      }

      /*
        Tab：整句练习里**保持原生行为**（跳到下一个可聚焦元素），拆句重组里
 原逻辑把它并入「跳下一格」（把
        `' ' || 'ArrowRight' || 'Tab'` 一起判的）。
        哪个分支渲染了这个 input 从 id 就能看出来 —— `fragment-word-N` 是拆句重组，
        `word-N` 是整句。用 DOM 判据免掉了第二个「同步镜像」ref。
      */
      if (e.key === "Tab") {
        if (el.id.startsWith("fragment-word-")) {
          e.preventDefault()
          sfxTyping()
          focusSlot(index, 1)
        }
        return
      }

      // 兜底：只拦未处理的单字符输入（如标点符号），放过方向键/功能键/IME，
      // 否则 ArrowUp 等快捷键会被 defaultPrevented 误杀。
      if (
        e.key.length === 1 &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        e.key !== "Unidentified" &&
        e.keyCode !== 229
      ) {
        e.preventDefault()
      }
    },
    // checkAnswer 在下方定义，通过 ref（checkAnswerRef）调用：既避开循环依赖，
    // 也绕开「首渲染绑定一次就再也拿不到新闭包」的陷阱。ref 本身是稳定引用，
    // 所以这里不再需要 exhaustive-deps 抑制。
    [focusSlot, focusNearestEditable, isLastEditableSlot, setSlotValue, judgeWordNow],
  )

  /**
   * input 事件兜底 —— 同时是**软键盘的唯一输入通道**。
   *
   * 两条路：
   *   1. `kdValueRef` 有记录 = keydown 已经手动设过值，浏览器又插了一次
   *      （部分 IME 不遵守 preventDefault），按权威值覆盖回去；
   *   2. 没有记录 = 输入法直接改 value。Android / Gboard 走的就是这条：
   *      字母、空格、退格全都只发 `keydown` 且 `key === "Unidentified"` /
   *      `keyCode === 229`，`handleKeyDown` 里按 `e.key` 分支的处理一条都命中不了。
   *      所以下面这段才是软键盘真正的行为定义（跳词 + 击键音）。
   */
  const handleInput = useCallback((index: number, e: React.FormEvent<HTMLInputElement>) => {
    const el = e.currentTarget
    const authoritative = coarsePointerRef.current ? undefined : kdValueRef.current.get(index)
    if (authoritative !== undefined) {
      if (el.value !== authoritative) el.value = authoritative
      return
    }
    const raw = el.value
    if (externalKeyboardEnglishOnlyRef.current && containsDisallowedEnglishInput(raw)) {
      el.value = slotsRef.current[index]?.value ?? ""
      showImeHintOnce()
      return
    }
    /*
      组词（composition）期间：**必须**把框里的半成品同步进格子。

      2026-11 回退教训：这里一度改成 `if (composing) return`（只等
      `compositionend` 提交）。结果是输入框是受控组件（`value={slot.value}`），
      本页每秒有一次计时器重渲染，而组词期间 state 没被写入 —— React 一重渲染
      就把 value 写回旧值，**正在组词的文本被抹掉、输入法会话被打断**，
      用户看到的就是「网站打不了字」。安卓更糟：真机日志里大量 IME 只发
      `keyCode=229` 的 keydown，`compositionend` 未必会来，一旦等它就永久卡死。

      所以这里保持老口径：只同步文本（整体覆盖、幂等），**不跳词、不提交**；
      语义仍由下面的空格分支和 `handleKeyDown` 决定。
    */
    if (imeComposingRef.current) {
      const composing = raw.replace(/\s+/g, "")
      if (composing !== raw) el.value = composing
      if (composing) {
        sfxTyping()
        setSlotValue(index, composing)
      } else if (raw === "") {
        // 组词期间把当前词删空时也要同步受控状态，避免计时器重渲染把最后一个字母弹回
        setSlotValue(index, "")
      }
      /*
        「出现了空白」= 这个词已经上屏，不再等 compositionend（部分安卓输入法
        根本不补发它；等下去 `imeComposingRef` 会一直是 true，空格永远不跳词）。
        这里清掉组词标记后继续走下面的空格分支。
      */
      if (composing === raw) return
      imeComposingRef.current = false
      compositionStateRef.current = finishPracticeComposition(compositionStateRef.current)
    }
    /*
      空格：软键盘会把一个真实的空格插进 value。语义必须和物理键盘一致 ——
      中间的词「跳到下一个词」，最后一个词「直接提交」（与 keydown 分支同一套
      判断），而不是往词里塞一个空格（塞进去这个词就永远判错，用户看到的
      正是「空格没反应」）。所有空白（含 IME 的 nbsp、自动补的尾随空格）一并抹掉。
    */
    if (/\s/.test(raw)) {
      const cleaned = raw.replace(/\s+/g, "")
      if (cleaned !== raw) {
        // 受控组件：DOM 先对齐，state 更新后 React 不会再把空格写回来
        el.value = cleaned
        setSlotValue(index, cleaned)
      }
      sfxTyping()
      if (isLastEditableSlot(index)) {
        void checkAnswerRef.current?.()
        return
      }
      // 软键盘同样按逐词模式判这一格（整句模式下是空操作）
      judgeWordNow(index)
      focusSlot(index, 1)
      return
    }
    /*
      软键盘下来的每个字符也照样出声。之前这里直接 return，于是
      「物理键盘有声音、软键盘全静音」—— 用户反馈的正是这个。
      `playTyping` 自带 40ms 节流，连打不会叠成噪音。
    */
    sfxTyping()
    setSlotValue(index, raw)
  }, [focusSlot, isLastEditableSlot, setSlotValue, judgeWordNow])

  // ── 判题 ───────────────────────────────────────────────────────────────────
  const checkAnswer = useCallback(async () => {
    if (submittingRef.current) return
    // 安卓英文联想键盘未点候选词直接点「✓ 确认」时，DOM 里的最新值可能还在组词态未同步到 React state，
    // 判题前统一把所有可见输入框的实时值落定到 slotsRef。
    imeComposingRef.current = false
    compositionStateRef.current = finishPracticeComposition(compositionStateRef.current)
    let syncedFromDom = false
    const nextSlots = slotsRef.current.map((s, i) => {
      if (s.readonly) return s
      const inputEl = inputsRef.current[i]
      if (!inputEl) return s
      const live = inputEl.value.replace(/\s+/g, "")
      if (live !== s.value) {
        syncedFromDom = true
        return { ...s, value: live }
      }
      return s
    })
    if (syncedFromDom) {
      slotsRef.current = nextSlots
      setSlots(nextSlots)
    }
    const list = slotsRef.current
    /*
      空槽位守卫（2026-11）。

      `slotsRef.current` 在首帧是 `[]`，而下面 `list.map(...)` 对空数组不会把
      `allCorrect` 置 false —— 于是「一句都没渲染出来」时按 Enter 会被判**全对**，
      直接记进度并推进到下一句。用户看到的就是「这一句没出现就跳到下一句」。

      实测触发窗口是「切句/切阶段的那一帧」：拆句重组练完最后一段时，
      `startFullSentencePractice()` 先把 `inFragmentPractice` 翻成 false，
      真正重建整句槽位的是另一个 effect（下一次渲染才跑）。这中间若来一次
      Enter（键盘长按、连点确认、或用户手快），就会走到这里。
      宁可丢掉这一次按键，也不能把没渲染的句子当成答对。
    */
    if (list.length === 0) return
    submittingRef.current = true
    try {
      const wrong: Array<{ expected: string; input: string; position: number }> = []
      let firstWrongIndex = -1
      let allCorrect = true
      const nextSlots = list.map((slot, i) => {
        if (slot.readonly) {
          return { ...slot, wasIncorrect: false }
        }
        const userValue = normalizeQuotes((inputsRef.current[i]?.value ?? slot.value).trim().toLowerCase())
        const ok = userValue === normalizeQuotes(slot.expected.toLowerCase())
        if (!ok) {
          allCorrect = false
          if (firstWrongIndex < 0) firstWrongIndex = i
          wrong.push({ expected: slot.expected, input: slot.value.trim(), position: i })
        }
        return { ...slot, value: userValue, wasIncorrect: !ok }
      })
      setSlots(nextSlots)

      // 提交后取消焦点，避免横线模式的焦点样式残留
      if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur()

 // 等价于 `resultMessage.classList.remove('show','success','error')`
      // —— 每次提交先清空状态；听写模式答对后直接进复习屏，不会再置回来。
      setResultMessage("")

      if (allCorrect) {
        const parentId = baseSentenceId(sentence?.id ?? "")
        if (reviewMode && !(await submitReviewAttempt(parentId, sentenceMistakesRef.current))) return
        sfxChime()
        setFingeringErrorKey(null)
        triggerSuccessEffects()
        setCompleted((prev) => new Set(prev).add(currentIndexRef.current))
        // 上报进度（fire-and-forget），与旧版走同一个接口
        if (parentId && !reviewMode) {
          sessionMistakesRef.current += sentenceMistakesRef.current
          void postPracticeSession({
            lessonId,
            courseId,
            mode,
              currentIndex: currentIndexRef.current + 1,
              sentenceCount: sentencesRef.current.length,
              mistakeCount: sessionMistakesRef.current,
              elapsedSeconds: timerRef.current,
              state: currentIndexRef.current >= sentencesRef.current.length - 1 ? "completed" : "active",
          })
        }
        if (autoNextRef.current) {
          advanceAfterAutoNext(currentIndexRef.current)
        } else {
          setStatus("review")
          await playReviewAudio()
        }
      } else {
        sfxError()
        // 答错时把「本该按的键」亮红：不是报错 UI，是教学提示 —— 用户看见
        // 正确起手键的位置，比看一排红输入框更知道下一步该按哪里。
        setFingeringErrorKey(wrong[0]?.expected.charAt(0) ?? null)
         const revealAfter = autoRevealAfterRef.current
         if (!reviewMode && revealAfter > 0 && sentenceMistakesRef.current + 1 >= revealAfter) {
           setShowHint(true)
         }
        sentenceMistakesRef.current += 1
        // 抖动/RED 高亮不在这里做：`.word-input.incorrect` 自带
        // `animation: shake 0.4s ease`，而槽位上的 `wasIncorrect` 已经在渲染时
        // 落到 input 的 class 上（打字时会清掉，所以连错两次动画会重新触发）。
 // `.shake-animation` 只用在拼拼乐模式的
        // `#puzzleAnswerArea` 上，听写模式没有这层包装动画。
        // 连错达到阈值 → 记入错题本（不自动弹答案：看答案走底栏
        // 「显示答案」按钮或快捷键，由用户自己点）。
        // 阈值与**服务端**同源（lib/review-rules）。这里只负责弹提示，
        // 真正入队的动作在 `/api/practice/record` 里 —— 两边各写一个 3 就会漂。
        const threshold = MISTAKE_THRESHOLD_FOR_REVIEW
        if (
          !reviewMode &&
          !mistakeRecordedRef.current &&
          threshold > 0 &&
          sentenceMistakesRef.current >= threshold
        ) {
          mistakeRecordedRef.current = true
          setMistaken((prev) => new Set(prev).add(currentIndexRef.current))
          // 「已加入错题本」通知从底部滑入，
          // 10ms 后加 .show，2s 后移除（再等 300ms 淡出后卸载）。
          setMistakeNoticeEpoch((e) => e + 1)
          const parentId = baseSentenceId(sentence?.id ?? "")
          if (parentId) {
            void fetch("/api/practice/record", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                sentenceId: parentId,
                mistakes: sentenceMistakesRef.current,
                userInput: nextSlots.map((s) => s.value).join(" ").trim() || null,
              }),
            }).catch((e) => { console.error(e) })
          }
        }
 // 答错时把结果条清空文本并
        // 置为 `result-message error show`（听写模式文案为空，靠 CSS 着色）。
        setResultMessage("error")
        if (firstWrongIndex >= 0) {
          const el = inputsRef.current[firstWrongIndex]
          if (el) focusPracticeInput(el)
        }
      }
    } finally {
      submittingRef.current = false
    }
    // playReviewAudio / sentence 通过 ref 或稳定引用访问
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [courseId, lessonId, mode, reviewMode, sentence?.id])

  /**
 * 逐段判题。
   *
 * 与整句 `checkAnswer` 的三点实质差异（不是风格差异，都是明确设计的行为）：
 * 1. **不记录错题、不上报进度** —— 口径是「拆句重组不记录错题」，
   *      连答案都不发 `/api/practice/record`；答错只弹「请再试一次」。
   *   2. 只读槽（数字/人名）不校验，直接标 `correct`。
   *   3. 全对后不是进复习屏，而是 800ms 后自动进入下一段（或整句练习）。
   *
   * 依赖里带 `fragments`（数组）而不是用 ref 镜像：本函数的引用会**每次渲染
   * 重新发布**到 `checkAnswerRef`，所以闭包永远是最新的，没有 `checkAnswer`
   * 那种「首渲染绑定后再也更新不了」的问题。
   */
  const checkFragmentAnswer = useCallback(() => {
    // 只可能在拆句重组态下被调用（`checkAnswerRef` 的发布处已按 inFragmentPractice 择一），
    // 这里只是给 TS 把 `fragments` 收窄成非 null。
    if (!fragments || submittingRef.current) return
    // 空槽位守卫，理由同 `checkAnswer` 里那段：空数组会让 allCorrect 恒真，
    // 把「还没渲染出这一段的输入格」判成全对，直接推进关卡。
    if (slotsRef.current.length === 0) return
    submittingRef.current = true
    try {
      const list = slotsRef.current
      let allCorrect = true
      let firstWrongIndex = -1
      const nextSlots = list.map((slot, i) => {
        if (slot.readonly) return { ...slot, wasIncorrect: false }
        const userValue = normalizeQuotes(
          (inputsRef.current[i]?.value ?? slot.value).trim().toLowerCase(),
        )
        const ok = userValue === normalizeQuotes(slot.expected.toLowerCase())
        if (!ok) {
          allCorrect = false
          if (firstWrongIndex < 0) firstWrongIndex = i
        }
        return { ...slot, value: userValue, wasIncorrect: !ok }
      })
      setSlots(nextSlots)

      if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur()

      if (allCorrect) {
        sfxChime()
        triggerSuccessEffects()
 // 延迟 800ms 再进下一段：给用户看「全绿」的那一下
        window.setTimeout(() => {
          setShowHint(false)
          setFragmentResult("")
          if (fragmentPhase === "single") {
            if (fragmentIndex < fragments.length - 1) {
              setFragmentPos({ sid: fragmentSid, index: fragmentIndex + 1, phase: "single" })
            } else if (mergedGroups !== null) {
              // 单段全过 → 相邻 3 段合并档（更接近整句语流的过渡阶梯）
              setFragmentPos({ sid: fragmentSid, index: 0, phase: "merged" })
            } else {
              startFullSentencePractice()
            }
          } else if (mergedGroups !== null && fragmentIndex < mergedGroups.length - 1) {
            setFragmentPos({ sid: fragmentSid, index: fragmentIndex + 1, phase: "merged" })
          } else {
            startFullSentencePractice()
          }
        }, 800)
      } else {
        sfxError()
        setFragmentResult("error")
        if (firstWrongIndex >= 0) {
          const el = inputsRef.current[firstWrongIndex]
          if (el) focusPracticeInput(el)
        }
      }
    } finally {
      submittingRef.current = false
    }
  }, [fragmentIndex, fragments, fragmentPhase, fragmentSid, mergedGroups, startFullSentencePractice, triggerSuccessEffects])

  // 每次渲染写下最新引用；`handleKeyDown` 只会读到首渲染绑定的那个本函数，
  // 所以必须走这条路把「当前闭包」递过去。
  //
  // 这里发布的是**当前该用的判题函数** —— 拆句重组与整句练习各一个
 // （也是按 `isInFragmentPractice\`
  // 分叉）。合并到一个 ref 里，回车路径就不需要第二个 ref 了。
  checkAnswerRef.current = inFragmentPractice ? checkFragmentAnswer : checkAnswer

  /**
   * 「这一节到此为止」的统一出口：会员进完成页，免费时长用完的非会员改弹付费墙。
   *
   * 为什么收敛成一个函数：完成态有 4 条互不相干的路径 —— 听写答完最后一句
   * （`advance`）、答对后自动下一句（`playReviewAudio`）、学习模式翻完最后
   * 一句（`handleLearningAdvance`）、口语模式练完最后一句（`handleSpeakingAdvance`）。
   * 时长判断必须四条路径一致生效，漏掉任何一条都意味着换个练习模式就能绕过
   * 付费墙拿到完成页（完成页上还有「下一课」入口）。
   */
  const finishOrPaywall = useCallback(() => {
    if (freeTimeRef.current?.exhausted) {
      setPaywallOpen(true)
      return
    }
    setStatus("complete")
  }, [])

  /**
   * 开了「自动下一句」时（对齐哇学社）：答对后不展示完成态（review 屏），
   * 短暂定格成功音效与反馈（220ms）后直接切入下一句输入态。
   */
  const advanceAfterAutoNext = useCallback((completedIdx: number) => {
    const epoch = ++reviewEpochRef.current
    const allDone =
      new Set([...completedRef.current, completedIdx]).size >= sentencesRef.current.length
    window.setTimeout(() => {
      if (epoch !== reviewEpochRef.current) return
      if (allDone) {
        finishOrPaywall()
        return
      }
      advance()
    }, 220)
    // advance / finishOrPaywall 定义在下方
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /** 答对后进回顾屏：朗读原音 N 次，之后视「自动下一句」决定是否推进。 */
  const playReviewAudio = useCallback(async () => {
    const text = sentence?.english
    if (!text) return
    const epoch = ++reviewEpochRef.current
    const times = Math.max(0, successPlayRef.current)
    for (let i = 0; i < times; i++) {
      if (epoch !== reviewEpochRef.current) return
      if (i > 0) await new Promise((r) => window.setTimeout(r, 1000))
      if (epoch !== reviewEpochRef.current) return
      const started = Date.now()
 // 这层循环自己负责「答对后播几次」（`successPlayCount`，这一层
 // 自己计数），所以每次只让它念 1 遍 —— 这里显式传
      // `overrideCount = 1`。传 `loopCount` 会让两个
      // 计数相乘，是错的。
      await globalSpeak(text, { count: 1 })
      // 每次播放至少停留 1.5s，防 TTS 静默失败时瞬间跳走
      const elapsed = Date.now() - started
      if (elapsed < 1500) await new Promise((r) => window.setTimeout(r, 1500 - elapsed))
    }
    if (epoch !== reviewEpochRef.current) return
    await new Promise((r) => window.setTimeout(r, 2000))
    if (epoch !== reviewEpochRef.current) return
    if (!autoNextRef.current) return
    if (completedRef.current.size >= sentencesRef.current.length) {
      finishOrPaywall()
      return
    }
    advance()
    // advance 定义在下方
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sentence?.english])

  /**
 * 播放单个单词的发音。
   *
 * 原设计优先用字幕时间轴从整句音频里截出那个词的片段，字幕数据不可用时
   * 兜底走独立单词 TTS。我们没有字幕接口，所以**始终**走兜底路径 ——
 * 与无字幕场景的原行为语义一致。
   *
   * `.playing` 类的生命周期照抄：开始时加、**播完**摘掉。注意不是 `globalSpeak`
   * 返回就摘 —— 它回答的是「出声了没有」，一开始播就 resolve，用它收尾会让
   * 脉冲动画一闪而过（实测 `finally` 里的 setState 与点击落在同一个事件循环里，
 * `playing` 从未被观察到）。原实现是 `await playTTS(...)`，而 `playTTS` 内部
   * `await playSingleAudio` 一直等到 `ended` 才返回。
   *
 * 重复点同一个按钮时原实现直接 return（`if (btn.classList.contains('playing')) return`），
   * 这里用同一个下标挡住。
   */
  const handleWordSpeak = useCallback(async (index: number, word: string) => {
    if (speakingWordIndex === index) return
    const epoch = ++wordSpeakEpochRef.current
    setSpeakingWordIndex(index)
    try {
      const played = await globalSpeak(word)
      // 自动播放被拦时根本不会响，等下去只会让按钮一直亮着。
      if (played) await waitForSpeechEnd()
    } finally {
      // 期间用户可能已经点了别的单词 —— 那次的 finally 负责摘，这次别抢。
      if (epoch === wordSpeakEpochRef.current) setSpeakingWordIndex(null)
    }
  }, [speakingWordIndex])

  const advance = useCallback(() => {
    // 免费时长闸门：放在 `advance` 顶口，所有「推进到下一句」的动作
    // （Enter / 底栏下一句 / 自动下一句 / 学习与指法模式的推进）都先撞它。
    // 句数截断时代这里拦的是最后一句，时长口径下拦的是**每一步**推进 ——
    // 已练到一半的本句不拦（答完、回顾都照常），想再往下走才拦。
    if (freeTimeRef.current?.exhausted) {
      setPaywallOpen(true)
      return
    }
    const idx = currentIndexRef.current
    if (idx >= sentencesRef.current.length - 1) {
      finishOrPaywall()
      return
    }
    reviewEpochRef.current += 1
    listeningEpochRef.current += 1
    stopSpeaking()
    setCurrentIndex(idx + 1)
    setStatus("input")
    sfxQuestion()
  }, [finishOrPaywall])


  const goPrev = useCallback(() => {
    const idx = currentIndexRef.current
    if (idx <= 0) return
    reviewEpochRef.current += 1
    listeningEpochRef.current += 1
    stopSpeaking()
    setCurrentIndex(idx - 1)
    setStatus("input")
  }, [])

  const jumpToSentence = useCallback((index: number) => {
    if (index < 0 || index >= sentencesRef.current.length) return
    reviewEpochRef.current += 1
    listeningEpochRef.current += 1
    stopSpeaking()
    setCurrentIndex(index)
    setShowHint(false)
    setStatus("input")
  }, [])

  const resetLessonProgress = useCallback(() => {
    reviewEpochRef.current += 1
    listeningEpochRef.current += 1
    stopSpeaking()
    reportedCompleteRef.current.clear()
    setCompleted(new Set())
    setMistaken(new Set())
    setCurrentIndex(0)
    setTimer(0)
    setShowHint(false)
    setStatus("input")
    if (!reviewMode) {
      void postPracticeSession({
        lessonId,
        courseId,
        mode,
        currentIndex: 0,
        sentenceCount: sentencesRef.current.length,
        mistakeCount: 0,
        elapsedSeconds: 0,
        state: "active",
      })
    }
    toast.success("已重置本课练习进度")
  }, [courseId, lessonId, mode, postPracticeSession, reviewMode])

  // ── 口语模式：评分回调与切句 ────────────────────────────────────────────────
  //
 // 原逻辑把这两件事都放在 `markCurrentSentenceComplete()`
  // 与 `nextSentence()` 里。
  //
  // 阈值分工照抄：**评分 ≥ 70 才记完成**（
  // `if (roundedScore >= 70) markCurrentSentenceComplete()`），而 ≥ 80 额外
  // 触发成功音效（`triggerSuccessEffects()` +
  // `playSuccessSound()`）。所以 70–79 之间是「记了进度但没庆祝」——
  // 这不是笔误。
  //
 // `completed` 这个 Set<number> 就是原 `completedIndexesSet` 与
 // `completedSentences` 的合并物：两个集合原逻辑里恒同增同减（见
  // `markCurrentSentenceComplete` 一次加两处），本仓的听写模式也一直只用下标
  // 这一套，没有理由为口语再拆一份按 id 的。
  const markSpeakingComplete = useCallback(async () => {
    const idx = currentIndexRef.current
    const s = sentencesRef.current[idx]
    const parentId = baseSentenceId(s?.id ?? "")
    /**
     * 副作用必须在 updater **外面**：网络请求写进 `setCompleted(prev => …)`
     * 会被 React 开发模式双调用（见 `reportedCompleteRef` 的注释）。这里先用
     * ref 同步判重，再发请求，最后才动状态。
     *
     * 键用句子 id（拿不到 id 时退回 `idx`），不用下标 —— 换课节时下标会重叠。
     */
    const key = s?.id ?? `idx:${idx}`
    if (reportedCompleteRef.current.has(key)) return true
    if (reviewMode && !(await submitReviewAttempt(parentId, 0))) return false
    reportedCompleteRef.current.add(key)

    // 纯函数地算出「加了这一句之后」的完成集合，供状态更新与上报共用。
    const next = new Set(completedRef.current).add(idx)
    setCompleted((prev) => (prev.has(idx) ? prev : new Set(prev).add(idx)))
    if (reviewMode) return true

 // 记完成时同时上报进度（`recordProgressV2(true,'', [])`）。
    // 分数 0 只是占位 —— `/api/practice/sessions` 的入参本来就只有
    // 下标/总数/用时，没有分数位。
    void postPracticeSession({
        lessonId,
        courseId,
        mode,
        currentIndex: idx + 1,
        sentenceCount: sentencesRef.current.length,
        mistakeCount: 0,
        elapsedSeconds: timerRef.current,
        state: next.size >= sentencesRef.current.length && sentencesRef.current.length > 0 ? "completed" : "active",
    })
    if (!reviewMode && parentId) {
      // `mistakes: 0` —— 口语模式没有「敲错」的概念，扣分走评分而不是错误计数。
      void fetch("/api/practice/record", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sentenceId: parentId, mistakes: 0, userInput: null }),
      }).catch((e) => { console.error(e) })
      void fetch("/api/coins/earn", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "sentence",
          refId: parentId,
          streak: 0,
          perfect: true,
          durationSeconds: Math.max(1, Math.round((Date.now() - sentenceStartRef.current) / 1000)),
        }),
      }).catch((e) => { console.error(e) })
    }
    return true
  }, [courseId, lessonId, mode, postPracticeSession, reviewMode, submitReviewAttempt])

  const handleSpeakingScore = useCallback(
    (score: number) => {
      if (score >= 80) {
 // 评测 ≥80 分时调 `window.triggerSuccessEffects()`
        // + `playSuccessSound()`：烟花（`createCanvasConfettiEffect`）与音效
        // 是**两个各自独立**的判断，只不过在这里阈值恰好相同。
        // 「答对烟花效果」（`confetti_effect`）这个开关只 gate 烟花，
        // 不 gate 音效 —— `playChime` 不读这个键（`src/lib/sfx.ts` 零 import），
        // 音效与否由上面的 `score >= 80` 单独决定。
        triggerSuccessEffects()
        sfxChime()
      }
      if (score >= 70) void markSpeakingComplete()
    },
    [markSpeakingComplete, triggerSuccessEffects],
  )

  /**
   * 口语模式的「下一句 / 完成」。
   *
 * 与听写模式的 `advance()` 有三处**刻意**的不同，全部沿用原
   * `nextSentenceAfterPaint` 的行为：
   *
 * 1. **先记完成再切。** `shouldMarkComplete = !completedIndexesSet.has(idx)`
   *      之后无条件 `commitSentenceSwitch` 前调用 `markCurrentSentenceComplete()`。
   *      即「点下一句」本身就算完成 —— 用户读完但不满意、直接跳过，也记进度。
   *   2. **走到最后一句 → 完成页**（不校验哪句练过，见 handleSpeakingAdvance 里
   *      的说明；2026-10 与听写模式统一成同一口径）。
   */
  const handleSpeakingAdvance = useCallback(async () => {
    // 与 `advance` 同一道时长闸门：口语模式不走 `advance`，自己直接
    // `setCurrentIndex` 推进，所以这里也要拦一次，否则换个模式就绕过了。
    if (freeTimeRef.current?.exhausted) {
      setPaywallOpen(true)
      return
    }
    const idx = currentIndexRef.current
    const total = sentencesRef.current.length
    if (!(await markSpeakingComplete())) return

 // 原逻辑在切句前有 5 秒冷却（`SENTENCE_SWITCH_COOLDOWN`），
    // 但那条只拦「用户主动切句」，`nextSentence` 内部推进不受限。我们的
    // Enter/点按都是主动切句，用 250ms 的物理去抖就够 —— 5 秒的冷却在口语
    // 模式下会让人以为按钮坏了（每句都要盯着读一遍再等 5 秒）。
    const done = new Set(completedRef.current).add(idx)
    if (done.size >= total && total > 0) {
      finishOrPaywall()
      return
    }
    if (idx < total - 1) {
      reviewEpochRef.current += 1
      stopSpeaking()
      setCurrentIndex(idx + 1)
      setStatus("input")
      sfxQuestion()
      return
    }
    /*
      走到最后一句 = 本课结束。

      2026-10 用户口径：「练到最后不校验哪句是否练了，直接完成即可」。
      原来这里有「末句还有漏做 → 跳回第一个未完成句」的分支，后果是：
      中途跳过一句，练到末尾被弹回那句，练完它之后后面的又得全部重练一遍。
      跳过本来就是用户的主动选择，不该在终点被追讨。
    */
    finishOrPaywall()
  }, [markSpeakingComplete, finishOrPaywall])

  /**
   * 底栏「下一句」与快捷键共用的推进逻辑。
   *
   * 口径（2026-10 最终）：
   *   · 句子之间**可以随便切**（不要求先完成本句，用户反馈禁用太绑手）；
   *   · **走到最后一句就进完成页**，不校验哪些句子练过 —— 跳过是用户的主动
   *     选择，不该在终点被弹回去重练（见下方说明）；
   *   · 口语：交给 handleSpeakingAdvance（它自己负责记完成，末句同样直接完成）。
   */
  const goNext = useCallback(() => {
    if (mode === "speaking") {
      handleSpeakingAdvance()
      return
    }
    /*
      2026-10 用户口径：**走到最后一句就完成，不再校验哪些句子练过**。

      原来这里有一道「末句还有漏做 → 跳回第一个未完成句」的关卡，本意是防
      「一个字没敲、连点下一句就进完成页」的假进度。但它伤到的是正常用户：
      中途主动跳过一句，练到末尾被弹回去，练完那句之后，它**后面**的句子又
      得全部重练一遍才能结束 —— 跳过变成了惩罚。

      取舍：句子之间本来就可以随便切（用户要求的），那么终点也不该追讨。
      进度的真实性由「答没答对」体现（完成页的准确率、错题本、打卡句数都按
      实际作答算），不靠完成集合卡人。
    */
    reviewEpochRef.current += 1
    advance()
  }, [advance, handleSpeakingAdvance, mode])

  // ── 拼图（拼拼乐）模式：判题回调 ──────────────────────────────────────────────
  //
 // 拼图**没有独立的判题函数**：`checkAnswer()`
  // 开头按 `practiceMode` 分了两条读答案的路径（拼图读
  // `selectedWords`，听写读输入框），但**从 `allCorrect` 往后完全共用**
  // —— 成功的上报/进复习屏、失败的错误音/错误计数/结果条都是同一段代码。
  //
  // 所以这里也不另起一条判题链：拼图组件把「拼对了没 + 拼出的句子」交回，
  // 由本回调走与听写相同的两条路径。两处**刻意**的差异：
  //
 // 1. **不写错题本，但照常统计准确率。** 写错题本的那次
  //      `recordProgressV2(false, …)` 外层条件是 `practiceMode === 'dictation'`
  //      时拼图落进下面的 `else if`，只把下标塞进
  //      `sentencesWithMistakes` 供准确率用。本仓对应 `setMistaken` ——
  //      已核过它只被 `accuracy` 与 `trackPracticeComplete`
  //      读取，**没有任何 JSX 消费**，所以加上它只影响准确率、不会长出
  //      错题本 UI；写错题本的动作是 `/api/practice/record`，
  //      那个请求这里一个都不发。
 // 2. **`sentenceMistakesRef.current += 1` 照加。** 对应的
  //      `currentSentenceMistakeCount++` 在拼图分支同样执行
  //      —— 那是「本句错了几次」的计数器，与写不写错题本是两回事。
 // 3. **答错不聚焦输入框。** `firstIncorrectInput` 只在听写分支
  //      被赋值（拼图没有输入框），拼图自然是 no-op。
  const handlePuzzleResult = useCallback(
    async (correct: boolean, userInput: string) => {
 // 每次提交都先清状态：`checkAnswer()` 开头
      // `resultMessage.classList.remove('show','success','error')`
      // 。听写分支已做了同一件事，拼图也必须做 ——
      // 否则「先答错、再改对」时 error 类会残留，并一直带到下一句，
 // 因为换句时会重建 `#resultMessage`（新元素只有基类），
      // 而 React 复用的是同一个节点、类名来自 state。
      setResultMessage("")
      if (correct) {
        const parentId = baseSentenceId(sentence?.id ?? "")
        if (reviewMode && !(await submitReviewAttempt(parentId, sentenceMistakesRef.current))) return
        sfxChime()
        triggerSuccessEffects()
        const idx = currentIndexRef.current
        const total = sentencesRef.current.length
        setCompleted((prev) => new Set(prev).add(idx))
 // 成功分支上报进度（`recordProgressV2(true,'', [])`）并
        // `completedIndexesSet.add(currentSentenceIndex)`。
        if (parentId && !reviewMode) {
          sessionMistakesRef.current += sentenceMistakesRef.current
          void postPracticeSession({
              lessonId,
              courseId,
              mode,
              currentIndex: idx + 1,
              sentenceCount: total,
              mistakeCount: sessionMistakesRef.current,
              elapsedSeconds: timerRef.current,
              state: idx >= total - 1 ? "completed" : "active",
        })
        }
 // 与听写同路径：立即进复习屏（即 
        // `if (practiceMode === 'dictation' || practiceMode === 'puzzle')
        //  { hideSentenceHint(); await showAnswerReview() }`）。
        if (autoNextRef.current) {
          advanceAfterAutoNext(idx)
        } else {
          setStatus("review")
          void playReviewAudio()
        }
      } else {
        sfxError()
        sentenceMistakesRef.current += 1
 // 拼图答错只做三件事：错误音、本句错误计数、结果条置 error。
        // `.shake-animation` 由拼图组件自己加在 `#puzzleAnswerArea` 上
        // （那是它自己的 DOM），这里不重复。
        //
 // 准确率统计：出错句会塞进 `sentencesWithMistakes`
        // ，那是**独立于错题本**的一个集合，只喂准确率。
        // 本仓对应 `setMistaken` —— 已核过：它只被 `accuracy`、
        // `trackPracticeComplete` 读取，**没有任何 JSX 消费它**，
 // 所以它同样只影响准确率，语义与听写侧的出错集合
        // 恰好对齐。
        //
 // 关键区别在**不**做的事：写错题本那次 `recordProgressV2(false, …)`
        // 由 `practiceMode === 'dictation'` 把拼图挡在外面，
        // 拼图只落到 `else if` 分支统计准确率、**不写错题本**。本仓写错题本
        // 的动作是 `/api/practice/record`，所以这里一个写请求
        // 都不发 —— 只统计，不记录。
        setMistaken((prev) => new Set(prev).add(currentIndexRef.current))
        setResultMessage("error")
 // `userInput` 是用户拼出的句子。`recordProgressV2` 会带上
        // `userInputs.join(' ')`，但既然拼图根本不走那条路径，这个值没有
        // 去处；留参数是为了让回调签名与听写一致，将来若要给拼图记错题
        // 不必再改组件协议。
        void userInput
      }
    },
    [courseId, lessonId, mode, postPracticeSession, sentence?.id, triggerSuccessEffects],
  )

  // ── 学习模式（原指法练习）：整句打完的回调 ────────────────────────────────
  //
  // FingeringPractice 自己逐字符判正误，只在**整句打完**时回调一次：
  // `correct` 恒为 true，`mistakeCount` 是本句累计打错的击键数。
  // 与拼图对齐（成功音效 + completed + sessions 上报），但不进复习屏 ——
  // 打字练的是连续击键的节奏，逐句弹复习页会打断节奏；直接 advance()。
  const handleFingeringResult = useCallback(
    async (correct: boolean, mistakeCount: number) => {
      setResultMessage("")
      if (!correct) return
      const parentId = baseSentenceId(sentence?.id ?? "")
      if (reviewMode && !(await submitReviewAttempt(parentId, mistakeCount))) return
      sfxChime()
      triggerSuccessEffects()
      const idx = currentIndexRef.current
      const total = sentencesRef.current.length
      setCompleted((prev) => new Set(prev).add(idx))
      if (mistakeCount > 0) setMistaken((prev) => new Set(prev).add(idx))
      if (parentId && !reviewMode) {
        sessionMistakesRef.current += mistakeCount
        void postPracticeSession({
            lessonId,
            courseId,
            mode,
            currentIndex: idx + 1,
            sentenceCount: total,
            mistakeCount: sessionMistakesRef.current,
            elapsedSeconds: timerRef.current,
            state: idx >= total - 1 ? "completed" : "active",
          })
        // practice_records 是首页统计、打卡、学习档案、错题本的唯一数据源，
        // 学习模式此前只报 sessions —— 用户照着整句敲 30 分钟、推进几十句，
        // 统计里一行记录都没有（2026-10-27 生产实测：practice_sessions 有
        // active 心跳、推进到 48/53，practice_records 该用户全表 0 行）。
        // 与听写/拼图整句完成的 review 上报对齐：打完一句落一条记录。
        //
        // userInput：错键不推进，整句打完时敲出的就是原句，直接存原句。
        // attemptId：每次完成即时生成（newRoundId ≤36 字符），重复提交撞
        // (user_id, attempt_id) 唯一键时服务端按重复丢弃，不会把量记成双份。
        //
        // 刻意不发 /api/coins/earn：学习模式整句英文全程可见，perfect 只取决于
        // 手滑次数，照屏敲即可白嫖金币（金币可兑换会员天数）。金币只认
        // 听写/拼图（要凭记忆作答）与口语路径，这里不补。
        void fetch("/api/practice/record", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            sentenceId: parentId,
            mistakes: mistakeCount,
            userInput: sentence?.english ?? null,
            attemptId: newRoundId(),
          }),
        }).catch((e) => { console.error(e) })
      }
      /*
        2026-11 用户原话：「怎么没有句子完成态了」。此前这里直接 `advance()`，
        整句打完 600ms 定格一过就跳下一句 —— 用户既看不到「这句打对了」的结果，
        也看不到译文/音标/结构，等于没有完成态。

        现在与听写、拼图走同一条收尾：进复习屏（`status === "review"`）停住，
        由用户点底栏「下一句」推进；开了「自动下一句」的，由 `playReviewAudio`
        在朗读结算后自动走（它在 `autoNext` 关着时不会推进，正好就是「停在完成
        态」）。学习模式原本的顾虑是「逐句弹复习页打断连续击键的节奏」，但用户
        要的恰恰是这句的完成态，节奏让位于可读的结果。
      */
      if (autoNextRef.current) {
        advanceAfterAutoNext(idx)
        return
      }
      setStatus("review")
      void playReviewAudio()
    },
    [advanceAfterAutoNext, courseId, lessonId, mode, playReviewAudio, postPracticeSession, sentence?.id, triggerSuccessEffects],
  )

  // ── 收藏当前句（底栏星标，⌘/Ctrl+U） ────────────────────────────────────────
  //
  // 每次切句都要重查：收藏状态是**按句**的，不能沿用上一句的星标。
  // 用 epoch 守卫避免快速切句时旧请求回来覆盖新状态（与 reviewEpoch 同一思路）。
  const favoriteEpochRef = useRef(0)
  useEffect(() => {
    const sid = sentence?.id
    if (!sid) { setFavorited(false); return }
    const epoch = ++favoriteEpochRef.current
    let alive = true
    fetch(`/api/sentences/favorites?sentenceId=${encodeURIComponent(sid)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (!alive || epoch !== favoriteEpochRef.current) return
        setFavorited(!!j?.favorited)
      })
      .catch(() => { /* 查询失败时保持未收藏，不打断练习 */ })
    return () => { alive = false }
  }, [sentence?.id])

  const toggleFavorite = useCallback(async () => {
    const sid = sentence?.id
    if (!sid || favoriteBusy) return
    setFavoriteBusy(true)
 // 乐观切换：请求期间只锁按钮、不改图标，所以这里也等响应落地再改，
    // 保证「看到的星标 == 服务端的真实状态」。
    try {
      const r = await fetch(
        favorited
          ? `/api/sentences/favorites?sentenceId=${encodeURIComponent(sid)}`
          : "/api/sentences/favorites",
        favorited
          ? { method: "DELETE" }
          : {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                sentenceId: sid,
                courseId,
                lessonId,
                sentenceText: sentence?.english ?? null,
              }),
            },
      )
      const data = await r.json().catch(() => null)
      if (!r.ok) {
 // 按 favorited 状态分「取消收藏失败」「收藏失败」两条文案
        // （服务端给了 message 就优先用它），但 catch 里是统一的「操作失败，请稍后重试」。
        toast.error(data?.error ?? (favorited ? "取消收藏失败" : "收藏失败"))
        return
      }
      setFavorited(!favorited)
      toast.success(favorited ? "已取消收藏" : "收藏成功")
    } catch {
      toast.error("操作失败，请稍后重试")
    } finally {
      setFavoriteBusy(false)
    }
  }, [sentence?.id, sentence?.english, favorited, favoriteBusy, courseId, lessonId])

  /**
 * 快捷键文案。默认 play=⌘/Ctrl+P、answer=⌘/Ctrl+A、favorite=⌘/Ctrl+U
   * （DEFAULT_SHORTCUTS 的出厂值），但这些是**用户可改**的，
   * 所以文案必须从 `shortcuts` 实时推导 —— 写死成常量就会出现
   * 「提示写着 ⌘+A、用户改成 ⌘+B 后按 ⌘+A 还有提示」的自相矛盾状态。
   */
  const shortcutText = useCallback(
    (id: ShortcutId) => shortcutKbdParts(id, shortcuts).join("+"),
    [shortcuts],
  )
  const answerShortcutKbd = shortcutText("answer")
  const playShortcutKbd = shortcutText("play")
 /** 单词发音按钮的 title 里要带快捷键。 */
  const wordSpeakShortcutKbd = shortcutText("wordSpeak")

  // ── 上报：整句完成 / 金币 / 分析 ─────────────────────────────────────────────
  useEffect(() => {
    if (status !== "review") return
    if (reviewMode) return
    const parentId = baseSentenceId(sentence?.id ?? "")
    const s = sentencesRef.current[currentIndexRef.current]
    if (!s?.id) return
    void fetch("/api/practice/record", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sentenceId: parentId,
        mistakes: sentenceMistakesRef.current,
        userInput: slotsRef.current.map((x) => x.value).join(" ").trim() || null,
      }),
    }).catch((e) => { console.error(e) })
    void fetch("/api/coins/earn", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        type: "sentence",
        refId: parentId,
        streak: 0,
        perfect: sentenceMistakesRef.current === 0,
        durationSeconds: Math.max(1, Math.round((Date.now() - sentenceStartRef.current) / 1000)),
      }),
    }).catch((e) => { console.error(e) })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status])

  // ── 完成结算 ────────────────────────────────────────────────────────────────
  const accuracy = useMemo(() => {
    const total = sentences.length
    if (total === 0) return 100
    return Math.round(((total - mistaken.size) / total) * 100)
  }, [sentences.length, mistaken.size])

  const elapsedMinutes = Math.max(1, Math.round(timer / 60))

  useEffect(() => {
    if (status !== "complete") return
    stopSpeaking()
    if (!trackedCompleteRef.current) {
      trackedCompleteRef.current = true
      trackPracticeComplete(Math.max(100, sentences.length * 500 - mistaken.size * 30), sentences.length)
    }
    void fetch("/api/user/progress", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ courseId, sentenceCount: sentences.length }),
    }).catch((e) => { console.error(e) })
  }, [status, courseId, sentences.length, mistaken.size])

  // 付费墙展示埋点：免费时长用完的转化点在弹窗打开这一刻，而不是完成页
  // （非会员现在根本到不了完成页）。
  useEffect(() => {
    if (paywallOpen) trackPaywallShown("trial_end")
  }, [paywallOpen])

  // 完成屏快捷键：Enter 下一课 / Space 返回课程
  useEffect(() => {
    if (status !== "complete") return
    const onKey = (e: KeyboardEvent) => {
      if (statusRef.current !== "complete") return
      if (e.key === "Enter" && nextLesson) { goNextLesson(); return }
      if (e.key === " ") { e.preventDefault(); goBack() }
    }
    document.addEventListener("keydown", onKey)
    return () => document.removeEventListener("keydown", onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, nextLesson])

  const goNextLesson = useCallback(() => {
    if (!nextLesson) return
    // 整页跳转后页面状态会清空：用一次性标记把「这是继续下一课」带过去。
    try {
      sessionStorage.setItem(NEXT_LESSON_AUTOFOCUS_KEY, "1")
    } catch {
      // 隐私模式禁用 storage 时退化成旧行为，不因为存标记失败拦住跳转。
    }
    window.location.href = `/home/learn/${courseId}?lesson=${nextLesson.id}&mode=${mode}`
  }, [courseId, nextLesson, mode])

 // ── 全局快捷键 ─────────────
  //
  // 绑定值来自 `shortcuts`（用户可改，存 localStorage.practice_shortcuts），
  // 默认 play=⌘/Ctrl+P、answer=⌘/Ctrl+A、prevSent=⌘/Ctrl+←、
  // nextSent=⌘/Ctrl+→、favorite=⌘/Ctrl+U。
  //
  // 匹配一律走 `matchShortcut`，它要求**修饰键完全一致**（绑了 ctrl 就必须按
  // ctrl/meta、没绑就一个都不许按；shift/alt 同理）。早先这里写死
  // `if (!mod || e.altKey || e.shiftKey) return`，等于把用户的改键完全忽略，
  // 所以改成逐项比对配置。
  //
 // 「answer」只在非学习模式下切换提示浮层（
  // `if (practiceMode !== 'learning') toggleSentenceHint()`）—— 学习模式恒为
  // no-op；其余模式恒可切换。
  //
  // 学习模式还要额外接管**裸回车**：那条分支要求
  // `practiceMode === 'learning'` 且无任何修饰键、焦点不在输入框里，按下即
  // `nextSentence('enter-learning')`。学习模式没有输入框，所以这里不必像听写
  // 那样判断焦点 —— 但门卫仍照抄四个修饰键的排除，否则 ⌘+Enter 之类的组合会被
  // 抢先吞掉（它本该落到下面 `nextSent` 之类的绑定上）。
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (statusRef.current === "complete") return
      // 付费墙打开时全局快捷键一律让路：它是模态的，Enter/空格/方向键都该由
      // 弹窗自己消费。否则用户按 Enter 想确认，底下还在推一句 —— 弹窗后面
      // 会连着再开一次，看起来像「点了没反应」。
      if (paywallRef.current) return
      // 快捷键弹窗正在录制按键时，全局绑定必须让路 —— 否则用户按 ⌘+A 想
      // 重绑「答案」，却同时把答案提示切了一次。录制 effect 用的是捕获阶段
 // 监听 + stopPropagation，本监听挂在冒泡阶段，理论上
      // 已经收不到；这里再挡一道，避免哪天监听阶段被改动时静默串味。
      if (recordingId !== null || practicePanelOpen || shortcutModalOpen || exitOpen || feedbackOpen || settingsOpen || personalizationOpen || directoryOpen) return
      if (e.defaultPrevented || e.isComposing || e.keyCode === 229) return
      const target = e.target instanceof HTMLElement ? e.target : null
      if (target?.closest('[role="dialog"],textarea,select,[contenteditable="true"],input:not(.word-input)')) return

      // 听写/拼图的复习屏：口语评估与下一句使用 Enter / 空格互换。
      // 默认 reviewSpeakingKey === "enter"（Enter 口语评估、空格下一句）；
      // 切为 "space" 时则是空格口语评估、Enter 下一句。
      const reviewNextMatches =
        practiceSettings.reviewSpeakingKey === "space"
          ? e.key === "Enter"
          : e.key === " " || e.code === "Space"
      if (
        statusRef.current === "review" &&
        reviewNextMatches && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey
      ) {
        if (e.repeat) return
        const target = e.target as HTMLElement | null
        if (target?.closest("button, a, input, select, textarea, [contenteditable], [role='button']")) return
        e.preventDefault()
        goNext()
        return
      }

      if (mode === "learning" && statusRef.current === "input" && !pausedRef.current && e.key === " " && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
        if (target?.closest("button,a,input,select,textarea,[contenteditable=true]")) return
        e.preventDefault()
        if (!e.repeat) setLearningAnswerHidden(value => !value)
        return
      }
      if (matchShortcut(e, "answer", shortcuts)) {
        e.preventDefault()
        // 学习与指法模式下是 no-op：学习模式整句摊开着，指法模式的输入
        // 目标本来就是看得见的整句英文 —— 提示浮层没有可揭示的东西。
        if (mode === "learning") return
        setShowHint((v) => !v)
        return
      }
      if (matchShortcut(e, "play", shortcuts)) {
        e.preventDefault()
 // 手动播放：`manualCount = ttsPlaybackCount === 0 ? 1 : null`
        // —— 手动档也要响一次，其余档沿用设定的次数。
        // 文本走 speakTextRef（拆句重组 = 当前片段，整句 = 整句），
        // 与自动播放同一口径；此前这里写死整句，拆句时念的是长句。
        if (speakTextRef.current) void globalSpeak(speakTextRef.current, { count: manualPlayCount() })
        return
      }
      if (matchShortcut(e, "markMastered", shortcuts)) {
        if (!(target instanceof HTMLInputElement) || !target.matches(".word-input:not([readonly])") || statusRef.current !== "input") return
        const slot = slotsRef.current[inputsRef.current.indexOf(target)]
        if (!slot?.expected || slot.readonly) return
        e.preventDefault()
        if (!e.repeat) {
          const word = slot.expected
          const normalized = word.trim().toLowerCase()
          // 「已掌握」= 移出生词本（不新增库表字段，避免迁移）；toast 提供撤销，误按可恢复。
          void fetch(`/api/wordbook?word=${encodeURIComponent(normalized)}`, { method: "DELETE" })
            .then(res => {
              if (!res.ok) throw new Error()
              toast.success(`已掌握「${word}」，已移出生词本`, {
                duration: 5000,
                action: {
                  label: "撤销",
                  onClick: () => {
                    void fetch("/api/wordbook", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ word: normalized, sourceSentenceId: sentenceId }) })
                      .then(r => { if (!r.ok) throw new Error(); toast.info(`已恢复「${word}」到生词本`) })
                      .catch(() => toast.error("撤销失败，请到生词本手动添加"))
                  },
                },
              })
            })
            .catch(() => toast.error("未能标记掌握，请重试"))
        }
        return
      }
      if (matchShortcut(e, "markWord", shortcuts)) {
        if (!(target instanceof HTMLInputElement) || !target.matches(".word-input:not([readonly])") || statusRef.current !== "input") return
        const slot = slotsRef.current[inputsRef.current.indexOf(target)]
        if (!slot?.expected || slot.readonly) return
        e.preventDefault()
        if (!e.repeat) {
          const word = slot.expected
          void fetch("/api/wordbook", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ word, sourceSentenceId: sentenceId }) })
            .then(res => { if (!res.ok) throw new Error(); toast.success(`已加入生词本：${word}`) })
            .catch(() => toast.error("未能加入生词本，请重试"))
        }
        return
      }
      if (matchShortcut(e, "favorite", shortcuts)) {
        e.preventDefault()
 // 长按重复与请求中重复都直接吞掉，避免连点产生一堆请求
        if (e.repeat || favoriteBusyRef.current) return
        void toggleFavorite()
        return
      }
      if (matchShortcut(e, "prevSent", shortcuts)) {
        e.preventDefault()
        goPrev()
        return
      }
      if (matchShortcut(e, "nextSent", shortcuts)) {
        e.preventDefault()
        goNext()
      }
    }
    document.addEventListener("keydown", onKey)
    return () => document.removeEventListener("keydown", onKey)
  }, [advance, goNext, goPrev, toggleFavorite, shortcuts, practiceSettings.reviewSpeakingKey, recordingId, mode, practicePanelOpen, shortcutModalOpen, exitOpen, feedbackOpen, settingsOpen, personalizationOpen, directoryOpen, sentenceId])

  /**
   * 快捷键弹窗里的「录制新按键」。
   *
 * 另一种做法是把捕获处理器挂在 `document` 的**捕获阶段**并
   * `stopImmediatePropagation`，
   * 让这一下击键既不改键也被全局快捷键吞掉。这里用 `recordingId` 驱动 +
   * 全局 effect 里提前 return 达到同样效果，但仍然用 capture:true ——
   * 否则输入框的 keydown 会先处理掉。
   *
   * 特殊处理「只按修饰键就松手」：keydown 时不认，等 keyup 且期间没有别的
 * 键按下，才把那个修饰键本身当成主键。
   */
  useEffect(() => {
    if (recordingId === null) return
    const actionId = recordingId

    const stopRecording = () => {
      setRecordingId(null)
      modifiersPressedRef.current = 0
      setRecordingWarning(null)
    }

    const commit = (combo: { key: string; ctrl: boolean; meta?: boolean; shift: boolean; alt: boolean }) => {
      const rejection = validateCombo(actionId, combo, shortcuts)
      if (rejection) {
        setRecordingWarning(rejection.inline)
        toast.warning(rejection.message, { duration: 3500 })
        return
      }
      const updated = combo.meta
        ? { label: shortcuts[actionId].label, key: combo.key, ctrl: combo.ctrl, meta: true, shift: combo.shift, alt: combo.alt }
        : { label: shortcuts[actionId].label, key: combo.key, ctrl: combo.ctrl, shift: combo.shift, alt: combo.alt }
      const next = { ...shortcuts, [actionId]: updated }
      setShortcuts(next)
      saveShortcuts(next)
      stopRecording()
      toast.info("快捷键已更新", { duration: 2000 })
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        // ESC 取消录制（行内恢复成原样，弹窗不关）
        e.preventDefault()
        e.stopPropagation()
        stopRecording()
        return
      }
      e.preventDefault()
      e.stopPropagation()
      if (["Control", "Meta", "Shift", "Alt"].includes(e.key)) {
        modifiersPressedRef.current += 1
        return
      }
      commit({
        key: e.key.length === 1 ? e.key.toLowerCase() : e.key,
        ctrl: e.ctrlKey,
        ...(e.metaKey ? { meta: true } : {}),
        shift: e.shiftKey,
        alt: e.altKey,
      })
    }

    const onKeyUp = (e: KeyboardEvent) => {
      if (!["Control", "Meta", "Shift", "Alt"].includes(e.key)) return
      // 有多个修饰键同时按下时，松开第一个不算「单按修饰键」
      if (modifiersPressedRef.current === 1) {
        commit({ key: e.key, ctrl: false, shift: false, alt: false })
      }
      modifiersPressedRef.current = 0
    }

    document.addEventListener("keydown", onKeyDown, true)
    document.addEventListener("keyup", onKeyUp, true)
    return () => {
      document.removeEventListener("keydown", onKeyDown, true)
      document.removeEventListener("keyup", onKeyUp, true)
    }
  }, [shortcuts, recordingId])

 // ESC：优先关闭已打开的模态框（两个
  // 模态框各绑了一个 Escape 监听），其次关闭答案提示浮层
 // （仅在浮层已显示时拦截）。
  //
  // 用 state 值而不是 setState 的 updater 来判断「有没有东西要关」：updater
  // 里的副作用在 React 里不保证同步执行，拿它设标志位再决定 preventDefault 会失效。
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return
      // 模式切换确认弹窗的 ESC 由 `ModeSwitcher` 自己收口（它会
      // stopImmediatePropagation 掉，所以到不了这里）；这里只管本页的浮层。
      // 关模态框时同时把草稿恢复成已保存值 —— 等价于 closePersonalization，
      // 就地写开是为了让这个 effect 不必依赖后面才声明的 useCallback。
      if (personalizationOpen) {
        setPersonalizationDraft(loadDictationInputSettings())
        setPersonalizationOpen(false)
        e.preventDefault()
        return
      }
 // 快捷键弹窗最后关（它是最上层的浮层）。关闭时还要
      // 顺手 cancelShortcutRecording，所以这里一并清掉录制态。
      if (shortcutModalOpen) {
        setShortcutModalOpen(false)
        setRecordingId(null)
        setRecordingWarning(null)
        e.preventDefault()
        return
      }
      if (showHint) { setShowHint(false); e.preventDefault() }
    }
    document.addEventListener("keydown", onKey)
    return () => document.removeEventListener("keydown", onKey)
  }, [personalizationOpen, showHint, shortcutModalOpen])

  /**
 * 点击面板外收起卡片下拉（全局 click 收口）：
   * 目标不在 `.info-card` / `.card-dropdown` / `.personalization-modal-content`
   * 之内就 `closeAllDropdowns()`。设置面板自身由 `.settings-wrapper` 的按钮
   * 切换，这里不碰，免得点卡片就把面板关了。
   */
  useEffect(() => {
    if (!openDropdown) return
    const onClick = (e: MouseEvent) => {
      const t = e.target as HTMLElement | null
      if (!t) return
      if (t.closest(".info-card") || t.closest(".card-dropdown")) return
      setOpenDropdown(null)
    }
    document.addEventListener("click", onClick)
    return () => document.removeEventListener("click", onClick)
  }, [openDropdown])

  /**
   * 卡片下拉的定位。
   *
   * `.card-dropdown` 在 CSS 里是 `position:absolute` 却**没有 top/left**
   * （这两个坐标原本写死在参考页的行内 style 上，抽取 CSS 时没被带过来），
   * 于是它按「静态位置」落在 `.dropdowns-container` 的原点 —— 也就是设置
   * 面板的左上角，打开时正好盖住刚加的面板标题。
   *
   * 打开时按触发卡片的实际位置算一次就行：下拉和卡片在同一个滚动容器里，
   * 一起滚，相对位置不会跑。
   */
  useEffect(() => {
    if (!openDropdown) return
    const target: Record<string, [string, string]> = {
      voice: ["voiceCard", "voiceCardDropdown"],
      skin: ["keyboardSkinCard", "skinCardDropdown"],
      loop: ["loopCard", "loopCardDropdown"],
    }
    const ids = target[openDropdown]
    if (!ids) return
    const card = document.getElementById(ids[0])
    const dropdown = document.getElementById(ids[1])
    const container = dropdown?.parentElement
    if (!card || !dropdown || !container) return
    const c = card.getBoundingClientRect()
    const d = container.getBoundingClientRect()
    dropdown.style.top = `${Math.round(c.bottom - d.top + 6)}px`
    if (openDropdown === "loop") {
      // 左列：左边缘对齐卡片，别推出面板右边
      dropdown.style.left = `${Math.max(0, Math.min(c.left - d.left, d.width - 248))}px`
      dropdown.style.right = "auto"
    } else {
      // 右列：右边缘对齐卡片，否则 200~240 宽的下拉会顶出面板
      dropdown.style.left = "auto"
      dropdown.style.right = `${Math.max(0, Math.round(d.right - c.right))}px`
    }
    dropdown.style.minWidth = `${Math.round(c.width)}px`
  }, [openDropdown])

  /**
   * 齿轮下拉（含「更多设置」入口）点外面收起。
   *
   * 以前只有按钮能切换它 —— 用户点空白处面板不动，观感就是「关不掉」。
   * 判断用的是整块 `.settings-wrapper`（按钮 + 面板都在里面），所以点按钮自己
   * 不会先被这里关掉再被按钮的 onClick 打开（那会变成点了没反应）。
   */
  useEffect(() => {
    if (!headerMoreOpen) return
    const onClick = (e: MouseEvent) => {
      const t = e.target as HTMLElement | null
      if (t?.closest(".header-more-wrapper")) return
      setHeaderMoreOpen(false)
    }
    document.addEventListener("click", onClick)
    return () => document.removeEventListener("click", onClick)
  }, [headerMoreOpen])

  useEffect(() => {
    if (!settingsOpen) return
    const onClick = (e: MouseEvent) => {
      const t = e.target as HTMLElement | null
      if (!t) return
      if (t.closest(".settings-wrapper")) return
      setSettingsOpen(false)
    }
    document.addEventListener("click", onClick)
    return () => document.removeEventListener("click", onClick)
  }, [settingsOpen])

  /**
   * 频谱必须在 `play()` **之前**接线。
   *
   * 之前的顺序是 `play()` → `setSpeaking(true)` → 本文件的 effect 里
   * `startVisualizer`，等于对着已经在播的 `<audio>` 调
   * `createMediaElementSource`。iOS Safari 会在中途改道时断一下声音，长句
   * 甚至只念出前半段。这里注册一个播放前回调，由 `globalSpeak` 在
   * `play()` 前调用；关掉频谱开关时立刻注销。
   */
  useEffect(() => {
    setVisualizerStyle(practiceSettings.speakVisualizerStyle)
  }, [practiceSettings.speakVisualizerStyle])

  // 录音声纹由口语组件以 DOM 竖条绘制（可能挂在弹窗里），样式开关挂在 <html> 上统一生效。
  useEffect(() => {
    const root = document.documentElement
    root.dataset.recordViz = practiceSettings.recordVisualizerStyle
    return () => {
      delete root.dataset.recordViz
    }
  }, [practiceSettings.recordVisualizerStyle])

  useEffect(() => {
    if (!audioVisualizer || isAppleTouchNow()) {
      setVisualizerPrepareHook(null)
      return
    }
    setVisualizerPrepareHook(attachVisualizer)
    return () => setVisualizerPrepareHook(null)
  }, [audioVisualizer])

  /**
   * iOS 的 AudioContext 只能在用户手势里创建/恢复。
   *
   * 键盘弹起、自动朗读都发生在手势之外；若不在这里解锁，`globalSpeak`
   * 取回音频后再建 AudioContext 会一直 suspended，频谱把声音接进这个不
   * 运行的图里，用户看到的就是「有进度条但没声音」。任一次 pointerdown /
   * keydown 都算手势，每次都尝试恢复（running 时是空操作）。
   */
  useEffect(() => {
    // Apple 触屏已关闭频谱接线，不需要再创建 AudioContext；少一个音频图，
    // 也少一个可能干扰 <audio> 直接输出的变量。
    if (isAppleTouchNow()) return
    const unlock = () => unlockAudioContext()
    // 不用 once：iOS 切后台、来电、锁屏后 AudioContext 会再次 suspended，
    // 下一次触摸必须能把它唤醒；unlockAudioContext 内部只在非 running 时 resume。
    window.addEventListener("pointerdown", unlock, { capture: true, passive: true })
    window.addEventListener("keydown", unlock, { capture: true })
    return () => {
      window.removeEventListener("pointerdown", unlock, true)
      window.removeEventListener("keydown", unlock, true)
    }
  }, [])

  /**
   * 声音频谱条跟随真实播放状态起停。
   *
   * 只在 `speaking` 为真时才接线：`getCurrentAudioElement()` 拿到的是
   * `useTTSSettings` 里正在播的那个 `<audio>`，而它正是在 `speaking` 变真
   * 的那一刻才被赋值的（见该文件 `if (currentAudio === audio) setSpeaking(true)`）。
   * 关掉「声音频谱动画」开关时既不起 rAF，也把已有的停掉。
   */
  useEffect(() => {
    // 系统语音降级路径没有 <audio> 元素（走 speechSynthesis），拿不到
    // AnalyserNode 可接的源 —— 不启动 rAF，省掉一圈空转。
    const el = getCurrentAudioElement()
    if (!speaking || !audioVisualizer || !el || isAppleTouchNow()) {
      stopVisualizer()
      return
    }
    startVisualizer(el)
  }, [speaking, audioVisualizer])

  // 离开练习页时收掉 rAF 与 AudioContext，避免切课后旧页面继续跑动画。
  useEffect(() => () => stopVisualizer(), [])

  /**
   * 「已加入错题本」通知的两段式时间线：
   *   挂载 → `setTimeout(add 'show', 10)` 滑入
   *        → `setTimeout(remove 'show', 2000)` 滑出
   *        → `setTimeout(remove node, 300)` 卸载
 * 用 `mistakeNoticeEpoch` 作依赖：若每次都 `createElement` 一个新节点，
   * 连续两次错误会叠两条；我们单实例，靠自增 epoch 重启时间线（旧通知先收、
   * 再重新滑入），视觉节奏一致，且每次触发前会先清掉上一条的定时器。
   */
  useEffect(() => {
    if (mistakeNoticeEpoch === 0) return
    const showTimer = window.setTimeout(() => setMistakeNoticeShow(true), 10)
    const hideTimer = window.setTimeout(() => setMistakeNoticeShow(false), 2000)
    const unmountTimer = window.setTimeout(() => setMistakeNoticeEpoch(0), 2300)
    return () => {
      window.clearTimeout(showTimer)
      window.clearTimeout(hideTimer)
      window.clearTimeout(unmountTimer)
    }
  }, [mistakeNoticeEpoch])

  const goBack = useCallback(() => {
    window.location.href = courseId ? `/home/courses/${courseId}` : "/home"
  }, [courseId])

  const claimTrial = useCallback(async (): Promise<boolean> => {
    try {
      const r = await fetch("/api/trial/claim", { method: "POST" })
      const data = await r.json().catch(() => null)
      if (r.ok) {
        trackTrialClaimed(TRIAL_DAYS)
        toast.success(`已领取 ${TRIAL_DAYS} 天体验会员`)
        return true
      }
      toast.error(data?.error ?? "领取失败，请稍后再试")
      return false
    } catch {
      toast.error("网络异常，请稍后再试")
      return false
    }
  }, [])

  /**
   * 付费墙上的「领取体验会员」：领到就整页重载。
   *
   * 必须重载 —— 领取成功后 `isPro` 变了，本页的免费时长状态（freeTime）是
   * 按「请求那一刻的会员身份」算的；不重载的话付费墙与底栏的剩余时长还会
   * 照旧拦人/展示过期数字。只弹一句 toast 会让用户以为「领了也没用」。
   */
  const claimTrialAndReload = useCallback(async () => {
    if (await claimTrial()) window.location.reload()
  }, [claimTrial])

  /**
   * 设置面板里「会员与体验」卡片的副标题。
   *
   * 用户侧的依据（2026-11）：小咪近 30 天首问 9/11 条都在问「怎么领 3 天体验 /
   * 免费能练多少 / 月卡多少钱」。练习页是沉浸路由，全站那条 TrialPromoBanner
   * 会被 `isImmersivePracticeRoute` 直接排掉（避免盖住题目），于是**正在练的人
   * 反而一个入口都看不到** —— 只能练到时长耗尽、撞上付费墙才知道有体验会员。
   * 这张卡补的就是这个缺口：不挡题面，藏在齿轮里，但一直可点。
   *
   * 价格从 `lib/pricing` 取，不写字面量。
   */
  const membershipCardValue = trialAvailable
    ? `可领 ${TRIAL_DAYS} 天体验`
    : (() => {
        const monthly = PLANS.find((p) => p.key === "monthly")
        return monthly ? `${formatYuan(monthly.firstAmount)}/月起` : "查看会员"
      })()

  // ── 派生显示值 ──────────────────────────────────────────────────────────────
  // 抬头分母就是本课真实句数：服务端对所有人下发**全量**句子，免费档的限制
  // 在时长而不是句数（lib/free-time），不存在「下发的比实际少」的口径差。
  const displayTotal = sentences.length
  const completedCount =
    status === "complete" ? displayTotal : Math.min(completed.size, displayTotal)
  /**
   * 顶栏那串「N / 总数」里的 N。
   *
   * 以前是 `completedCount`（已完成句数），但用户看的时候要找的是「我现在第几句」，
   * 「已完成 36」既不能定位位置，又和进度条重复。整课完成时直接顶到总数。
   */
  const currentPosition =
    status === "complete" ? displayTotal : Math.min(currentIndex + 1, displayTotal)
  const timerStr = `${String(Math.floor(timer / 60)).padStart(2, "0")}:${String(timer % 60).padStart(2, "0")}`

  const toggleChinese = useCallback(() => {
 // 先算出目标值再落库/提示：先 `showChineseGlobal = !showChineseGlobal`
    // 之后再 toast。不能把 toast 塞进 setState 的
    // updater —— updater 必须是纯函数，StrictMode 下会被调用两次，提示弹两遍。
    const next = !showChineseRef.current
    setShowChinese(next)
    saveShowChinese(lessonId, next)
    toast.info(next ? "已显示中文提示" : "已隐藏中文提示", { duration: 2000 })
  }, [lessonId])

  /**
   * 「标点 + 人名」提示总开关。
   *
   * 取反读 state 而不是塞进 `setState` 的 updater：updater 必须是纯函数，
   * StrictMode 下会跑两次，提示会弹两遍、localStorage 也会写两遍。
   * 本回调只由设置卡触发（没有快捷键入口），`slotHint` 进依赖即可保证不读到旧值。
   *
   * 文案要提「当前句重新开始」：槽位初始化 effect 依赖 `slotHint`，翻转后
   * 已敲内容、计时、错误计数都会清零 —— 不提前讲会像丢数据。
   */
  const toggleSlotHint = useCallback(() => {
    const next = !slotHint
    setSlotHint(next)
    saveSlotHint(next)
    toast.info(
      next
        ? "已开启：输入框之间显示标点，人名直接填好（当前句重新开始）"
        : "已关闭：不再显示标点、人名叫你自己敲（当前句重新开始）",
      { duration: 2600 },
    )
  }, [slotHint])

  const toggleAutoNext = useCallback(() => {
    const next = !autoNextRef.current
    setAutoNext(next)
    saveAutoNext(next)
 // （设置卡点击口径，非弹窗开关）。注意听写模式的设置卡
    // 是**直接**切 state，不像弹窗里的开关那样先算 `enabled` 再取反。
    toast.info(
      next ? "已开启自动下一句" : "已关闭自动下一句，需手动点击进入下一句",
      { duration: 2000 },
    )
  }, [])

  /**
 * 打开个性化模态框：先把草稿恢复成已保存的设置（打开即执行
   * `dictationInputSettings = loadDictationInputSettings()`），
   * 这样上次取消掉的改动不会残留。
   */
  const openPersonalization = useCallback(() => {
    setPersonalizationDraft(loadDictationInputSettings())
    setPersonalizationOpen(true)
  }, [])

 /** 关闭并丢弃草稿 —— 关闭时同样会重新读一次 localStorage。 */
  const closePersonalization = useCallback(() => {
    setPersonalizationDraft(loadDictationInputSettings())
    setPersonalizationOpen(false)
  }, [])

  /**
 * 答对后播放次数在 **1–3** 之间循环（即 
   * `successPlayCount = successPlayCount >= 3 ? 1 : successPlayCount + 1`），
   * 并给一条 info toast（`答对后将播放 N 次语音`）。
   * 上界用 `MAX_SUCCESS_PLAY`，避免与 `loadSuccessPlayCount()` 的夹取漂移。
   */
  const cycleSuccessPlay = useCallback(() => {
    setSuccessPlayCount((prev) => {
      const next = prev >= MAX_SUCCESS_PLAY ? 1 : prev + 1
      saveSuccessPlayCount(next)
      toast.info(`答对后将播放 ${next} 次语音`, { duration: 2000 })
      return next
    })
  }, [])

 /** 设置自动播放次数（顶栏手动播放指示按钮用）。 */
  const cycleLoopTo = useCallback((n: number) => {
    setLoopCount(n)
    saveLoopCount(n)
    toast.info(n === 0 ? "已设置为手动播放" : `已设置自动播放次数: ${n}次`, { duration: 2000 })
  }, [])

 /** 切换极简沉浸模式。 */
  const toggleImmersive = useCallback(() => {
    const next = !immersive
    // 两个来源要一起写：老键 `practice_immersive` 负责挂载时恢复，
    // `practiceSettings.immersiveMode` 负责设置面板里的开关显示 ——
    // 只写老键的话，从顶栏开了沉浸，设置面板里仍显示「关」。
    saveImmersive(next)
    updatePracticeSettings({ immersiveMode: next })
    toast.info(next ? "已开启极简沉浸模式" : "已恢复标准界面模式", { duration: 2000 })
  }, [immersive, updatePracticeSettings])

  /**
 * 全屏切换。
 * 对 `document.documentElement` 调 requestFullscreen。
 * 优先 `requestFullscreen`、退化到 `webkitRequestFullscreen`，
   * 两者都没有才提示「当前浏览器不支持全屏模式」。
   */
  const toggleFullscreen = useCallback(async () => {
    const docEl = document.documentElement
    if (!document.fullscreenElement) {
      if (!docEl.requestFullscreen) {
        toast.warning("当前浏览器不支持全屏模式", { duration: 2000 })
        return
      }
    }
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await docEl.requestFullscreen()
    } catch {
      toast.warning("切换全屏失败，请重试", { duration: 2000 })
    }
  }, [])

  // 点空白回焦的手势取消句柄：必须在任何提前 return 之前声明，避免触发 React #310 Hooks 顺序错误。
  const gestureFocusCancelRef = useRef<(() => void) | null>(null)
  useEffect(() => {
    return () => {
      gestureFocusCancelRef.current?.()
      gestureFocusCancelRef.current = null
    }
  }, [sentenceId])

  // ── 渲染 ────────────────────────────────────────────────────────────────────
  if (loadState === "loading") {
    return (
      <div className="practice-shell" data-theme={themeStyle === "light" ? "light" : undefined}>
        <div className="cyber-interface">
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              height: "100dvh",
            }}
          >
            <PracticeLoading />
          </div>
        </div>
      </div>
    )
  }
  if (loadState === "exhausted") {
    // 非会员免费时长已用完（进页时就是 0）：没有可练的内容，直接给付费引导。
    // 不走 FreeTimePaywallModal —— 那是盖在练习内容上的模态，这里背后没有内容；
    // 但要渲染在 .practice-shell 里，`.skip-fragment-btn` 等样式才有作用域。
    return (
      <div className="practice-shell">
        <div
          style={{
            minHeight: "60vh",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            padding: 24,
            textAlign: "center",
            gap: 10,
          }}
        >
          <div style={{ fontSize: 18, fontWeight: 600 }}>今日免费练习时长已用完</div>
          <div style={{ opacity: 0.7 }}>
            {`免费档每天可练 ${FREE_PRACTICE_MINUTES_PER_DAY} 分钟，全站课程完整可用，次日自动重置。开通会员即可不限时长畅练。`}
          </div>
          <a className="skip-fragment-btn" href="/home/membership">
            开通会员
          </a>
          <button type="button" className="skip-fragment-btn" onClick={goBack}>
            返回课程页
          </button>
        </div>
      </div>
    )
  }
  if (loadState === "error") {
    return <CenteredNotice title="课程内容加载失败" hint="请返回课程页重试" onBack={goBack} />
  }
  if (sentences.length === 0) {
    return <CenteredNotice title="这节课还没有可练习的句子" hint="换一节课试试" onBack={goBack} />
  }

  /**
   * 点空白处回焦（对齐 typlingo 的 `Ks`）。
   *
   * 只对触屏生效，且只在「能打字的输入阶段」：
   *   · 桌面端点空白通常是用户主动取消焦点（要选词、要滚动），抢回来很烦；
   *   · 触屏上点空白几乎总是「手滑没点中输入框」，此时键盘已收起，
   *     再敲键盘什么都不会发生 —— 用户会以为练习页卡住了。
   *
   * `preventDefault` 是必须的：不拦的话浏览器会把这次点击当成「取消焦点」，
   * 我们随后在 pointerup 里再聚焦，键盘就会闪一下又收回去。
   */
  const handleShellPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (status !== "input" || !coarsePointerRef.current) return
    if (isInteractiveTarget(e.target)) return
    // 用户正在拖选文字（看句子、复制），别把焦点抢回来
    if (typeof window !== "undefined" && window.getSelection()?.toString()) return
    let idx = focusedSlot ?? -1
    if (idx < 0 || slots[idx]?.readonly) idx = slots.findIndex((slot) => !slot.readonly)
    if (idx < 0) return
    const el = inputsRef.current[idx]
    if (!el || el.readOnly) return
    e.preventDefault()
    gestureFocusCancelRef.current?.()
    gestureFocusCancelRef.current = focusPracticeInputOnGesture(el)
  }

  const answerRevealPanel = (
    <div
      className={`answer-reveal-panel answer-reveal-inline${showHint && status === "input" ? " show" : ""}`}
      id="sentenceHint"
    >
      <div id="sentenceHintContent">
        {inFragmentPractice && currentFragment ? (
          <div style={{ padding: "6px 10px", textAlign: "center" }}>
            <AnnotatedSentence sentence={fragmentSentence} />
          </div>
        ) : (
          <div style={{ padding: "4px 10px" }}>
            <AnnotatedSentence sentence={sentence} />
          </div>
        )}
        {inFragmentPractice && currentFragment ? null : (
          <div className="answer-panel-footer">
            <div className="footer-hint">{answerShortcutKbd} 或 ESC 收起</div>
          </div>
        )}
      </div>
    </div>
  )

  return (
    <div
      className={[
        "practice-shell",
        showChinese ? "" : "hide-chinese",
        showPhonetics ? "" : "hide-phonetics",
        toolbarDensity === "compact" ? "toolbar-compact" : "",
      ]
        .filter(Boolean)
        .join(" ")}
      /**
       * 主题写在壳层元素上：抽取出来的 CSS 选择器全是
       * `.practice-shell[data-theme="light"] …`，写到 documentElement 会漏进别处。
       *
       * 由 React 渲染而不是在 ref 回调里手写：服务端也能把首帧的属性渲出来
       * （值来自 `site_theme` cookie），浅色用户刷新时不会先看到一帧深色。
       */
      data-theme={themeStyle === "light" ? "light" : undefined}
      data-custom-accent={practiceSettings.accentColor !== "default" ? "true" : undefined}
      data-custom-bg={practiceSettings.customBgColor ? "true" : undefined}
      data-custom-text={practiceSettings.customTextColor ? "true" : undefined}
      data-custom-answer={practiceSettings.customAnswerColor ? "true" : undefined}
      data-answer-color={practiceSettings.answerRevealColor ? "true" : undefined}
      /*
        字号 / 字族 / 中文题字号以 CSS 变量下发，由设置面板（外观 tab）驱动。
        走变量而不是逐组件传参：能打字的输入槽、提示位、中文题分散在十几个
        子组件里，变量是唯一不需要一层层透传的通道。
      */
      style={
        {
          ...practiceStyleVars(practiceSettings),
          "--sentence-image-scale": String(SENTENCE_IMAGE_SCALE_VALUES[sentenceImageScale]),
        } as CSSProperties
      }
      onPointerDown={handleShellPointerDown}
      ref={(el) => {
        shellRef.current = el
      }}
    >
      <div
        className="cyber-interface"
        ref={interfaceRef}
        /*
          答案浮层点空白区关闭（2026-11 用户反馈：此前只能再点一次「显示答案」或按 ESC）。
          用 pointerdown 而不是 click：click 要等 mousedown→mouseup 成对完成，
          触摸手势/拖拽打断时关闭会静默失效（「更多设置」已经踩过这个坑，同口径）。
          命中判定放宽成「不在浮层里就不算」：
            · `#sentenceHint` 内部的手势不关（用户可能在选中成分看说明）；
            · `#showEnglishBtn` 例外 —— 它自己 onClick 会 toggle，这里不抢，
              否则 pointerdown 先关、click 再开，表现为「点两次都没反应」。
        */
        onPointerDown={(e) => {
          if (!showHint) return
          const t = e.target as HTMLElement | null
          if (t?.closest("#sentenceHint") || t?.closest("#showEnglishBtn")) return
          setShowHint(false)
        }}
      >
        <header className="cyber-header">
          {/*
            顶栏三层（2026-10 UI 微调；样式由 practice-ui-tuning.css 在
            practice.css 之后覆盖实现）：
              第一层 .header-top     —— 标题层：返回键 + 课程/课节标题 + 模式切换与功能键；
              第二层 .header-progress —— 整课进度条（从贴岛底的 3px 细线改成独立一层）；
              第三层 .header-meta    —— 进度数字 / 用时 + 免费时长倒计时。
            类名与 id（lessonName / timerValue / completedCount / totalCount /
            progressbar 语义）全部保留 —— DOM 探针与旧 JS 钩子都按 id/class 找。
          */}

          <div className="header-top">
          <div className="header-left">
            <button
              type="button"
              className="btn-abort"
              title="退出练习（可选择回首页 / 课程详情 / 上下课）"
              onClick={() => setExitOpen(true)}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><polyline points="16 17 21 12 16 7" /><line x1="21" y1="12" x2="9" y2="12" /></svg>
              <span className="btn-abort-text">退出</span>
            </button>
            <div className="header-course-info">
              <div className="header-title-main">
                <span className="unit-name" id="lessonName">{lessonTitle || "课节"}</span>
                {displayTotal > 0 ? (
                  <span className="header-title-count">({currentPosition}/{displayTotal})</span>
                ) : null}
              </div>
              <span className="course-sep">&gt;</span>
              <span className="course-name">{courseTitle || BRAND.nameZh}</span>
            </div>
          </div>

          <div className="header-right">
            {/*
              模式切换器已抽成共用组件（`ModeSwitcher`），非听写模式也用它，
              否则切到拼图/学习/口语之后就再也切不回来。
            */}
            <ModeSwitcher
              courseId={courseId}
              lessonId={lessonId}
              mode={mode}
              completedCount={completedCount}
            />

            <div className="header-divider" />

            <div className="header-controls">
              {/*
 顶栏的顺序是：手动播放指示 → 全屏（开关）→ 退出沉浸 → 设置。
 全屏与退出全屏原本是两个按钮，2026-11 用户要求合成一个 switch；
 明暗开关也按同一轮要求从顶栏收回了设置面板（见下方 settings-theme-row）。
 这里此前自作主张放了一个「暂停」按钮 —— 但没有暂停
                按钮。暂停是练习的自动行为
                （失焦 / 页面隐藏 / 2 分钟无操作 → pausePractice），只把
                `.header-stats` 加 `.paused` 变红，不存在手动切换入口。
              */}
              <button
                type="button"
                id="manualPlayIndicator"
                className="header-icon-btn manual-play-indicator"
                title="自动播放已关闭，点击恢复"
                style={{ display: loopCount === 0 ? undefined : "none" }}
                onClick={() => cycleLoopTo(1)}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#ef4444" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M11 5L6 9H2v6h4l5 4z" />
                  <line x1="23" y1="9" x2="17" y2="15" />
                  <line x1="17" y1="9" x2="23" y2="15" />
                </svg>
              </button>
              {/*
                全屏（2026-11-19 用户要求改写）：
                此前是一个 `role="switch"` 的滑块（2026-11 用户当时要求「改为 switch」），
                但它和旁边「常见问题 / 反馈 / 设置」三个按钮长得完全不是一类，
                一排控件里混进一个滑块很跳。现在统一成**文字按钮**：
                图标 + 「全屏 / 退出全屏」，与同排其它按钮同一套 .header-icon-btn 样式。
                沉浸模式与手机端只留图标（CSS 收 label），因为那两种情况顶栏最挤。
                `aria-pressed` 表达开关状态，语义上仍是"开/关"，只是不再是滑块。
              */}
              <PracticeHeaderButton
                id="sentenceDirectoryBtn"
                label="句表"
                title="查看本课全部句子并快速跳转"
                onClick={() => setDirectoryOpen(true)}
                icon={
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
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
                id="exitImmersiveBtn"
                label="沉浸"
                pressed={immersive}
                title={immersive ? "退出沉浸模式" : "开启极简沉浸模式"}
                onClick={() => toggleImmersive()}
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
                  id="headerMoreBtn"
                  label="更多"
                  pressed={headerMoreOpen}
                  title="更多操作（全屏 / 常见问题 / 反馈 / 重置进度）"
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
                    id="headerFullscreenBtn"
                    label={fullscreen ? "退出全屏" : "全屏"}
                    pressed={fullscreen}
                    ariaLabel={fullscreen ? "退出全屏" : "进入全屏"}
                    title={fullscreen ? "退出全屏" : "进入全屏（隐藏浏览器地址栏，练习区更大）"}
                    onClick={() => {
                      setHeaderMoreOpen(false)
                      void toggleFullscreen()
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
                  <div onClick={() => setHeaderMoreOpen(false)}>
                    <PracticeFaqButton />
                  </div>
                  <PracticeHeaderButton
                    label="意见反馈"
                    title="意见反馈"
                    onClick={() => {
                      setHeaderMoreOpen(false)
                      setFeedbackSuffix(buildPracticeFeedbackSuffix(getPracticeFeedbackContext()))
                      setFeedbackOpen(true)
                    }}
                    icon={
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" /><line x1="12" y1="7" x2="12" y2="13" /><line x1="9" y1="10" x2="15" y2="10" /></svg>
                    }
                  />
                  <PracticeHeaderButton
                    id="headerResetProgressBtn"
                    label="重置本课进度"
                    title="从第 1 句重新开始本课"
                    onClick={() => {
                      setHeaderMoreOpen(false)
                      if (window.confirm("确定要将本课进度重置回第 1 句吗？")) {
                        resetLessonProgress()
                      }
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
              <div className="settings-wrapper">
                <PracticeHeaderButton
                  id="settingsTriggerBtn"
                  label="设置"
                  title="练习设置"
                  onClick={() => setPracticePanelOpen(true)}
                  icon={
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" /></svg>
                  }
                />
                {/*
                  必须**常驻 DOM** + 用 `.show` 切换，不能条件渲染：移植过来的
 基础规则是 `display:none`，`.show` 才 `display:block`（同样靠
                  `#settingsPanel.classList` 增删
                  `show`）。条件渲染会让基础规则永远生效 —— 面板压根不显示。
                */}
                <div className={`settings-dropdown-panel${settingsOpen ? " show" : ""}`} id="settingsPanel">
                  {/*
                    面板以前没有任何标题：14 张卡两列平铺，用户打开只看到一片格子，
                    不知道这是「练习设置」、也没有分区。头 + 三个分区标题只加 DOM，
                    不加包裹层 —— `.info-cards-stack` 是 2 列 grid，
                    分区标题用 `grid-column: 1 / -1` 占满整行即可。
                  */}
                  <div className="settings-panel-head">
                    <span className="settings-panel-title">更多设置</span>
                    <span className="isp-eyebrow">More Settings</span>
                  </div>
                  <div className="info-cards-stack">
                      <div className="settings-section-title">界面与声音</div>
                      {/*
                        练习页明暗：**放回设置里**（2026-11 用户要求）。

                        沿革：最初在「更多设置」→ 2026-10 挪到进度条右下 →
                        又挪到顶栏工具行。顶栏留给「这一次怎么练」的即时开关
                        （拆句重组 / 指法 / 全屏），明暗是「界面偏好」而不是
                        练习参数 —— 它改一次就一直生效，放在齿轮里更合适，
                        也把顶栏从 4 个开关收回 3 个。

                        只影响练习页自己的 `practice_theme`，不动站点主题。
                      */}
                      <div className="settings-theme-row">
                        <div className="ic-left">
                          <span className="ic-label">练习页主题</span>
                          <span className="ic-value">{themeStyle === "dark" ? "深色" : "浅色"}</span>
                        </div>
                        <button
                          type="button"
                          id="practiceThemeSwitch"
                          className="header-fingering-switch"
                          role="switch"
                          aria-checked={themeStyle === "dark"}
                          data-on={themeStyle === "dark"}
                          aria-label={`练习页主题：${themeStyle === "dark" ? "深色" : "浅色"}`}
                          title={themeStyle === "dark" ? "切换到浅色模式" : "切换到深色模式"}
                          onClick={() => {
                            changeThemeStyle(themeStyle === "dark" ? "light" : "dark")
                          }}
                        >
                          <span className="header-fingering-switch-track" aria-hidden="true">
                            <span className="header-fingering-switch-thumb" />
                          </span>
                        </button>
                      </div>
                      <InfoCard
                        id="immersiveCard"
                        title="切换沉浸/极简练习模式"
                        label="界面模式"
                        /*
 toggleImmersiveMode 的行为：
                          `#immersiveDisplay` 文本在「沉浸 / 标准」间切换，
                          沉浸时加 `status-ok`，并 toast
                          `已开启极简沉浸模式` / `已恢复标准界面模式`。
                        */
                        value={immersive ? "沉浸" : "标准"}
                        valueId="immersiveDisplay"
                        status={immersive ? "ok" : "plain"}
                        icon={<IconExpand />}
                        iconId="immersiveIcon"
                        onClick={(e) => { e.stopPropagation(); toggleImmersive() }}
                      />
                      <InfoCard
                        id="voiceCard"
                        title="选择发音来源与音色（有道 TTS / 系统语音）"
                        label="发音偏好"
                        value={ttsVoiceShort}
                        valueId="voiceDisplayShort"
                        status={ttsSettings.source === "youdao" ? "ok" : "plain"}
                        icon={<IconMic />}
                        onClick={(e) => {
                          e.stopPropagation()
                          setOpenDropdown((v) => (v === "voice" ? null : "voice"))
                        }}
                      />
                      <InfoCard
                        id="soundCard"
                        title="开启/关闭打字时的机械键盘音效"
                        label="键盘音效"
                        value={sfxEnabled ? "ON" : "OFF"}
                        valueId="kbdSoundDisplay"
                        status={sfxEnabled ? "ok" : "muted"}
                        icon={<IconSpeaker />}
                        onClick={() => setSfxEnabled(!sfxEnabled)}
                      />
                      {/*
                        键盘风格（2026-11 用户要求从「更多设置」提到一级）：
                        换皮肤是高频审美操作，藏在二级弹窗里要多点两下、还看不到
                        当前选的是哪套 —— 一级面板每行都带「当前值」，正好。
                        选项文案取自 `PKB_SKIN_LIST`，不要在这里另写中文（与
                        /keyboard-lab 预览页共用同一份）。
                      */}
                      <InfoCard
                        id="keyboardSkinCard"
                        title="练习页键盘的外观风格（只影响视觉，不参与判题）"
                        label="键盘风格"
                        value={pkbSkinMeta(keyboardSkin).label}
                        valueId="keyboardSkinDisplay"
                        status="cyan"
                        icon={<IconKeyboard />}
                        onClick={(e) => {
                          e.stopPropagation()
                          setOpenDropdown((v) => (v === "skin" ? null : "skin"))
                        }}
                      />
                      <div className="settings-section-title">练习与输入</div>
                      <InfoCard
                        id="loopCard"
                        title="句子练习时英文语音自动播放的次数"
                        label="自动播放次数"
                        value={loopCount === 0 ? "手动" : `${loopCount}次`}
                        valueId="loopDisplayValue"
                        status="plain"
  /* 手动播放时值变红 */
                        valueColor={loopCount === 0 ? "#ef4444" : undefined}
                        icon={<IconLoop />}
                        onClick={(e) => {
                          e.stopPropagation()
                          setOpenDropdown((v) => (v === "loop" ? null : "loop"))
                        }}
                      />
                      <InfoCard
                        id="successPlayCard"
                        title="答对后自动播放句子语音的次数（1-3次），点击切换"
                        label="答对播放次数"
                        value={`${successPlayCount}X`}
                        valueId="successPlayDisplay"
                        status="ok"
                        icon={<IconSpeaker />}
                        onClick={cycleSuccessPlay}
                      />
                      <InfoCard
                        id="fragmentImageCard"
                        title="开启/关闭拆句重组时显示的单词配图（可节省流量）"
                        label="拆句重组配图"
                        value={fragmentImage ? "ON" : "OFF"}
                        valueId="fragmentImageDisplay"
                        status={fragmentImage ? "ok" : "muted"}
                        icon={<IconImage />}
                        onClick={() => {
                          const next = !fragmentImage
                          setFragmentImage(next)
                          saveFragmentImage(next)
                          toast.info(
                            next ? "已开启拆句重组配图" : "已关闭拆句重组配图",
                            { duration: 2000 },
                          )
                        }}
                      />
                      <InfoCard
                        id="slotHintCard"
                        title="开启后：输入框之间按原句显示标点（不用敲），人名直接填好也不要求敲；关闭则回到只有一排输入框的形态"
                        label="标点与人名"
                        value={slotHint ? "ON" : "OFF"}
                        valueId="slotHintDisplay"
                        status={slotHint ? "ok" : "off"}
                        icon={<IconQuote />}
                        onClick={toggleSlotHint}
                      />
                      <InfoCard
                        id="autoNextCard"
                        title="开启后，答对跳过完成态直接进入下一句输入；关闭后停留在完成态，需手动进入下一句"
                        label="自动下一句"
                        value={autoNext ? "ON" : "OFF"}
                        valueId="autoNextDisplay"
                        status={autoNext ? "ok" : "off"}
                        icon={<IconChevronRight />}
                        onClick={toggleAutoNext}
                      />
                      <div className="settings-section-title">更多</div>
                      <InfoCard
                        id="personalizationCard"
                        title="自定义听写输入框的字体和字号"
                        label="个性化"
                        value={`${DICTATION_FONT_LABELS[personalization.font]} · ${(personalization.size / 10).toFixed(1)}rem · ${personalization.inputStyle === "underline" ? "横线" : "方框"}`}
                        valueId="personalizationDisplay"
                        status="cyan"
                        icon={<IconSliders />}
                        onClick={(e) => { e.stopPropagation(); openPersonalization() }}
                      />
                      <InfoCard
                        id="shortcutCard"
                        title="自定义全局操作快捷键"
                        label="自定义快捷键"
                        value={isDefaultShortcuts(shortcuts) ? "默认" : "自定义"}
                        valueId="shortcutDisplay"
                        status="cyan"
                        icon={<IconKeyboard />}
                        onClick={() => {
 // 打开快捷键弹窗：
                          // 渲染列表 + 加 `.show`。这里是受控渲染，只置开。
                          setShortcutModalOpen(true)
                        }}
                      />
                      <InfoCard
                        id="moreSettingsCard"
                        title="更多个性化设置（快捷键提示等）"
                        label="更多设置"
                        value="打开"
                        valueId="moreSettingsDisplay"
                        status="cyan"
                        icon={<IconMore />}
                        onClick={(e) => {
                          e.stopPropagation()
                          // 打开模态框时把齿轮下拉收掉：否则关掉模态框后下拉还在，
                          // 用户会以为「点了空白但没关」。
                          setSettingsOpen(false)
                        }}
                      />
                    </div>

                    {/*
                      「会员与体验」——练习页是沉浸路由，全站横幅被排掉了，
                      这里是在练习现场唯一能看见体验/价格的常驻入口。
                      有体验资格时点一下直接领（领完整页重载，权益立刻生效）；
                      否则去会员页看完整档位。不放在顶部是因为它会挡题面。
                    */}
                    <InfoCard
                      id="membershipCard"
                      title="会员与体验：免费额度、3 天体验、价格"
                      label="会员与体验"
                      value={membershipCardValue}
                      valueId="membershipDisplay"
                      status={trialAvailable ? "ok" : "cyan"}
                      icon={<IconMore />}
                      onClick={(e) => {
                        e.stopPropagation()
                        if (trialAvailable) {
                          void claimTrialAndReload()
                          return
                        }
                        // 跨产品线跳转用整页导航（与付费墙的 <a> 同口径）
                        window.location.assign("/home/membership")
                      }}
                    />

                    {/*
 卡片下拉。`.dropdowns-container` 铺满面板并
                      `pointer-events:none` 让点击穿透，真正可点的 `.card-dropdown`
                      再单独 `pointer-events:auto` —— 这两条都在移植的 CSS 里。
                    */}
                    <div className="dropdowns-container">
                      <div className={`card-dropdown custom-scrollbar${openDropdown === "voice" ? " active" : ""}`} id="voiceCardDropdown">
                        {/* 有道 TTS 音色（默认来源）。选中即持久化并试听 ——
                            globalSpeak 的 overrides 支持「试听非当前来源」，见 hook 注释。 */}
                        {YOUDAO_EN_VOICES.map((v) => (
                          <button
                            key={v.name}
                            type="button"
                            className={`card-opt-btn voice-opt${ttsSettings.source === "youdao" && ttsSettings.youdaoVoice === v.name ? " active" : ""}`}
                            data-youdao={v.name}
                            onClick={(e) => {
                              e.stopPropagation()
                              updateTtsSettings({ source: "youdao", youdaoVoice: v.name })
                              setOpenDropdown(null)
                              void globalSpeak(VOICE_SAMPLE_TEXT, { source: "youdao", youdaoVoice: v.name })
                            }}
                          >
                            有道 · {v.label}
                          </button>
                        ))}
                        {/* 系统语音（兜底来源）：enVoices 是白名单过滤后的英文语音 */}
                        {ttsBrowserVoices.length > 0 && (
                          <>
                            <button
                              type="button"
                              className={`card-opt-btn voice-opt${ttsSettings.source === "browser" && !ttsSettings.voice ? " active" : ""}`}
                              data-voice=""
                              onClick={(e) => {
                                e.stopPropagation()
                                updateTtsSettings({ source: "browser", voice: "" })
                                setOpenDropdown(null)
                                void globalSpeak(VOICE_SAMPLE_TEXT, { source: "browser", voice: "" })
                              }}
                            >
                              系统 · 默认英文
                            </button>
                            {ttsBrowserVoices.map((v) => (
                              <button
                                key={v.name}
                                type="button"
                                className={`card-opt-btn voice-opt${ttsSettings.source === "browser" && ttsSettings.voice === v.name ? " active" : ""}`}
                                data-voice={v.name}
                                onClick={(e) => {
                                  e.stopPropagation()
                                  updateTtsSettings({ source: "browser", voice: v.name })
                                  setOpenDropdown(null)
                                  void globalSpeak(VOICE_SAMPLE_TEXT, { source: "browser", voice: v.name })
                                }}
                              >
                                系统 · {v.name}
                              </button>
                            ))}
                          </>
                        )}
                      </div>

                      <div
                        className={`card-dropdown custom-scrollbar${openDropdown === "skin" ? " active" : ""}`}
                        id="skinCardDropdown"
                      >
                        {PKB_SKIN_LIST.map((skin) => (
                          <button
                            key={skin.id}
                            type="button"
                            className={`card-opt-btn skin-opt${keyboardSkin === skin.id ? " active" : ""}`}
                            data-skin={skin.id}
                            title={skin.hint}
                            onClick={(e) => {
                              e.stopPropagation()
                              setPkbSkin(skin.id)
                              setOpenDropdown(null)
                              toast.info(`已切换为${skin.label}`, { duration: 2000 })
                            }}
                          >
                            {skin.label}
                          </button>
                        ))}
                      </div>

                      <div className={`card-dropdown${openDropdown === "loop" ? " active" : ""}`} id="loopCardDropdown">
                        {[0, 1, 2, 3, 4, 5].map((n) => (
                          <button
                            key={n}
                            type="button"
                            className={`card-opt-btn loop-opt${loopCount === n ? " active" : ""}`}
                            data-count={n}
                            onClick={(e) => {
                              e.stopPropagation()
                              setLoopCount(n)
                              saveLoopCount(n)
                              setOpenDropdown(null)
                            }}
                          >
                            {n === 0 ? "手动" : `${n}次`}
                          </button>
                        ))}
                      </div>
                    </div>
                </div>
              </div>
            </div>
          </div>
          </div>

          <div
            className="header-progress"
            role="progressbar"
            aria-label="练习进度"
            aria-valuemin={0}
            aria-valuemax={displayTotal}
            aria-valuenow={completedCount}
          >
            <div
              className="header-progress-fill"
              style={{
                width: `${displayTotal > 0 ? Math.min(100, (completedCount / displayTotal) * 100) : 0}%`,
                // 完成 1 句时 0.2% 宽会看不见，给个最小可见宽度
                minWidth: completedCount > 0 ? 6 : 0,
              }}
            />
          </div>

          {/*
            第三层：进度数字 / 用时 + 免费时长倒计时。会员（freeTime 为 null）
            只看到左边一组；非会员右侧常驻今日剩余时长（原先是页面下方一行
            12px 小字，太不显眼 —— 现在按用户要求挂到进度条正下方）。
          */}
          <div className="header-meta">
            <div className={`header-stats${paused ? " paused" : ""}`}>
              <div className="timer-display" title="本次练习用时">
                <span className="stats-label">用时</span>
                <svg className="timer-icon" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10" /><polyline points="12 6 12 12 16 14" /></svg>
                <span id="timerValue" className="mono-text">{timerStr}</span>
              </div>
              <span className="stats-sep" aria-hidden="true" />
              {/*
                这里显示的是**当前第几句**，不是已完成句数（那是进度条要表达的）。
                id 仍叫 `completedCount` —— 上面 DOM 探针/旧钩子按 id 找元素，
                改 id 会打断它们；名字是历史遗留，值已经换成位置。
              */}
              <span className="counter mono-text" title="当前第几句 / 整课句数">
                <span id="completedCount">{currentPosition}</span>
                <span className="counter-separator">/</span>
                {/* 分母是**整课真实句数**（试学用户也显示 517，而不是 5） */}
                <span id="totalCount">{displayTotal}</span>
                <span className="counter-unit">句</span>
              </span>
            </div>
            <div className="header-meta-right">
              {freeTime && (
                <span className={`header-free-note${freeTime.exhausted ? " exhausted" : ""}`}>
                  {freeTime.exhausted ? "今日免费时长已用完" : `今日免费时长剩 ${formatRemainingSeconds(freeTime.remainingSeconds)}`}
                  <span className="free-note-tail"> · 每天可练 {FREE_PRACTICE_MINUTES_PER_DAY} 分钟</span>
                </span>
              )}

              {/*
                拆句重组：**进度条右下方**（2026-10 用户要求从顶栏移到这里，
                并改成开关）。与明暗、指法并排，三者都是「这一次怎么练」的开关。
                只在听写模式出现 —— 拼图没有键入、口语没有拼写，学习模式本来就是
                逐字符跟打，拆句对它们没有意义。
              */}
              {mode === "dictation" && (
                <button
                  type="button"
                  id="splitSentenceToggle"
                  className="header-fingering-switch"
                  role="switch"
                  aria-checked={fragmentMode}
                  data-on={fragmentMode}
                  aria-label={`${SPLIT_SENTENCE_LABEL}（${fragmentMode ? "已开启" : "已关闭"}）`}
                  title={`${SPLIT_SENTENCE_LABEL}：先逐段打，再按相邻 3 段合并打，最后整句（仅听写模式，会员功能）`}
                  onClick={toggleSplitSentence}
                >
                  <span className="header-fingering-switch-track" aria-hidden="true">
                    <span className="header-fingering-switch-thumb" />
                  </span>
                  <span className="header-fingering-switch-label">{SPLIT_SENTENCE_LABEL}</span>
                </button>
              )}

              {/*
                指法开关：按用户要求放在**进度条右下方**（也就是这条 meta 行的
                最右端），只有学习 / 听写两种模式出现 —— 拼图没有键入、口语没有
                拼写，指法键盘对它们没有意义。
                长度按课时持久化（默认开），与「更多设置」里旧的那行共用同一个
                存储键，两个入口不会各说各话。
              */}
              {(mode === "dictation" || mode === "learning") && (
                <button
                  type="button"
                  id="fingeringEnabledSwitch"
                  className="header-fingering-switch"
                  role="switch"
                  aria-checked={fingeringEnabled}
                  data-on={fingeringEnabled}
                  title={fingeringEnabled ? "隐藏键盘指法" : "显示键盘指法"}
                  onClick={() => {
                    const next = !fingeringEnabled
                    setFingeringEnabled(next)
                    saveFingeringEnabled(lessonId, next)
                  }}
                >
                  <span className="header-fingering-switch-track" aria-hidden="true">
                    <span className="header-fingering-switch-thumb" />
                  </span>
                  <span className="header-fingering-switch-label">显示键盘指法</span>
                </button>
              )}

              {mode !== "speaking" && (
                <button
                  type="button"
                  id="courseImageQuickSwitch"
                  className="header-fingering-switch"
                  role="switch"
                  aria-checked={practiceSettings.showCourseImage}
                  data-on={practiceSettings.showCourseImage}
                  title={practiceSettings.showCourseImage ? "隐藏练习配图" : "显示练习配图"}
                  onClick={() => updatePracticeSettings({ showCourseImage: !practiceSettings.showCourseImage })}
                >
                  <span className="header-fingering-switch-track" aria-hidden="true">
                    <span className="header-fingering-switch-thumb" />
                  </span>
                  <span className="header-fingering-switch-label">显示配图</span>
                </button>
              )}
            </div>
          </div>
        </header>

        <main
          ref={mainRef}
          className="cyber-main"
          id="practiceContent"
          /*
            输入法组词的开始/结束。只挂在 main 上、靠冒泡覆盖所有答题输入框 ——
            逐个 input 挂一遍，将来新增一处渲染位就会漏。
          */
          /*
            点到只读槽（人名/数字预设）时把焦点挪走。

            它是 readOnly 不是 disabled，所以能聚焦；用户看到框里有字、点进去
            想改，结果打不了字，空格回车又都被只读分支吃掉 —— 这就是「遇到人名
            就卡住」的实际成因。用 focusin 的捕获阶段兜住（focus 本身不冒泡），
            比在每个输入框上各挂一次可靠：将来新增渲染位也不会漏。
          */
          onFocusCapture={(e) => {
            /*
              焦点一换，任何进行中的组词都已经结束（组词不会跨元素）。
              这里兜底清标记：输入法丢事件、节点被重渲染替换时，标记不会残留成
              「永久组词中」把后续输入全部吃掉。
            */
            imeComposingRef.current = false
            compositionStateRef.current = finishPracticeComposition(compositionStateRef.current)
            const el = e.target
            if (!(el instanceof HTMLInputElement) || !el.classList.contains("word-input")) return
            const idx = Number(el.dataset.index)
            if (!Number.isFinite(idx) || !slotsRef.current[idx]?.readonly) return
            if (!focusNearestEditable(idx)) void checkAnswerRef.current?.()
          }}
          onBlurCapture={() => {
            imeComposingRef.current = false
            compositionStateRef.current = finishPracticeComposition(compositionStateRef.current)
          }}
          onCompositionStart={(e) => {
            const target = e.target
            if (!(target instanceof HTMLInputElement) || !target.classList.contains("word-input")) return
            imeComposingRef.current = true
            compositionStateRef.current = startPracticeComposition(compositionStateRef.current)
          }}
          onCompositionEnd={(e) => {
            /*
              先无条件清标记，再判 target。反过来的话，只要这一次事件的目标不是
              答题框（重渲染换过节点、事件来自别的输入控件、个别输入法直接丢事件），
              标记就会永远留在 true —— 之后每次 input 都被当成「组词中」丢掉，
              表现就是整页彻底打不进字。
            */
            imeComposingRef.current = false
            compositionStateRef.current = finishPracticeComposition(compositionStateRef.current)
            const target = e.target
            if (!(target instanceof HTMLInputElement) || !target.classList.contains("word-input")) return
            const idx = Number(target.dataset.index)
            if (!Number.isFinite(idx)) return
            const raw = target.value
            if (externalKeyboardEnglishOnlyRef.current && containsDisallowedEnglishInput(raw)) {
              target.value = slotsRef.current[idx]?.value ?? ""
              showImeHintOnce()
              return
            }
            const result = acceptCommittedPracticeText(compositionStateRef.current, raw.replace(/\s+/g, ""))
            const committed = result.text ?? ""
            target.value = committed
            kdValueRef.current.delete(idx)
            if (slotsRef.current[idx]?.value !== committed) setSlotValue(idx, committed)
          }}
        >
          {/*
            === Layer 2.4: 触屏设备提示（PC 优先）===

 位置放在 `main` 的第一子节点而不是 `header` 里：顶栏是
            `position:fixed`（`height:44px`），而 `.cyber-main` 用
            `padding-top:54px` 让开它；把提示条塞进 fixed 顶栏会撑破那 44px，
            放在这里则自然落在顶栏正下方、把内容往下推一行。

            样式用内联而不是新建类：`practice.css` 是
 `scripts/extract-practice-css.py` 抽取的产物，文件头写着
            「自动生成 —— 请勿手改」，手写类会在下次重新生成时被抹掉。
            这里取壳上已有的 `--neon-yellow` 变量，保证深浅三种主题下都不跑偏。
          */}
          {status === "complete" ? (
            <CompletionScreen
              sentenceCount={sentences.length}
              elapsedMinutes={elapsedMinutes}
              accuracy={accuracy}
                round={completedRounds}
              nextLesson={nextLesson}
              completionConfetti={practiceSettings.completionConfetti}
              onNextLesson={goNextLesson}
              onBack={goBack}
            />
          ) : status === "review" ? (
            <ReviewScreen
              sentence={sentence}
              nextSentence={sentences[currentIndex + 1] ?? null}
              currentIndex={currentIndex}
              total={displayTotal}
              showNextPreview={nextPreview}
              autoNext={autoNext}
              showAfterSpeaking={practiceSettings.showAfterSpeaking}
              reviewSpeakingKey={practiceSettings.reviewSpeakingKey}
              freeTime={freeTime}
              trialAvailable={trialAvailable}
              onClaimTrial={claimTrial}
              structurePreferred={structurePreferred}
              onToggleLearningStructure={toggleLearningStructure}
              onNext={goNext}
            />
          ) : mode === "speaking" ? (
            /*
 口语跟读模式。只把 `main#practiceContent` 的内容换掉
              （`initSpeakingMode(document.getElementById('practiceContent'), …)`），
              顶栏 / 进度条 / 计时器 / 底部工具栏全部照旧 —— 所以这里是
              `main` 里的一个分支，不是另起一个满屏组件。
            */
            <SpeakingPractice
              // 同视频课：换句重挂，避免「下一句还显示上一句的评分/逐词结果」
              key={sentence?.id ?? currentIndex}
              text={sentence?.english ?? ""}
              translation={sentence?.chinese ?? ""}
              sentenceId={sentence?.id ?? ""}
              sentenceWords={sentence?.words}
              showPhonetics={slotPhonetics}
              /*
                配图：2026-11 用户要求「口语模式也可以选是否展示配图」。
                开关生效值用 `effectiveSentenceImage`（与听写共用同一个偏好，
                不另开一个键 —— 用户的心智是「我练的时候要不要看图」，
                不是「听写要不要看、口语要不要看」两套）。

                图交给 SpeakingPractice 内部渲染，因为它自己画英文句和中文
                译文；只有画在它里面，才能保证「中文在上、图在下」这条
                统一顺序（见该组件的 `image` prop）。
              */
              image={effectiveSentenceImage ? sentenceStageImage : null}
              onResult={handleSpeakingScore}
              onAdvance={handleSpeakingAdvance}
            />
          ) : mode === "puzzle" ? (
            /*
              拼图（拼拼乐）模式。
 把整个模式的 DOM 建在 `#inputContainer.input-slots-container`
              **里面**（`initInputs()`：拿到 `#inputContainer`
              后 `container.innerHTML = ''` 再 `initPuzzleMode(container)`），
              而 `#inputContainer` 是整句渲染模板的一部分 —— 所以拼图模式
              **保留**中文提示条与 `#resultMessage` 结果条，只把输入槽换成词按钮。

              这一点与口语模式不同：口语连中文提示条一起换掉
              （`initSpeakingMode` 直接 `container.innerHTML = ''` 覆写整个
              `main#practiceContent`）。拼图是「听写的容器 + 拼图的填充物」，
              所以下面把中文提示条与结果条按整句分支原样保留。

              容器仍复用 `inputContainer` / `.input-slots-container`：
 `initPuzzleMode` 收的就是这个同一容器；`.puzzle-container`
              自带 `align-items:center`（生成 CSS `:3900`），不会串听写样式。
            */
            <>
              {/*
                顺序：**中文提示在上、配图在下**（2026-11 用户要求统一）。

                此前各分支说法不一致 —— 拼图 / 学习 / 整句听写把图放在中文
                **上方**，只有拆句重组是中文在上、图在下。而「拆句重组」是全局
                开关，于是用户在不同课程里看到两种排法，看起来像随课程变化的 bug。
                现在四个分支一律「中文 → 图 → 输入区」。
              */}
              <div className="mission-prompt-wrapper">
                <div className="prompt-border-left" />
                <div className="chinese-prompt">
                  {sentence?.chinese || "（无中文翻译）"}
                </div>
              </div>
              {sentenceStageImage ? (
                <PracticeImage key={sentenceStageImage.url} image={sentenceStageImage} />
              ) : showCourseImageOffNotice ? (
                <div className="course-image-off">此课程暂不支持图片</div>
              ) : null}

              {answerRevealPanel}

              <div className="input-slots-container" id="inputContainer">
                {/*
                  `key` 是必需的，不是可选优化：拼图组件的词表由挂载时的
                  lazy initializer 洗牌一次（`useState(() => …)`），
                  换句时靠**整体重挂**来重新洗牌并把已选词归零 ——
 等价于 `initPuzzleMode()` 里 `container.innerHTML =''`
                  的「拆了重建」。若不加 key，React 会复用实例，
                  下一句的按钮还是上一句的词。
                */}
                {tokens.length <= 1 ? (
                  /*
                    单词条目（背单词课里占 80.6%）改走字母拼图：把这个词
                    自己的字母打乱后点选填空。词序拼图在这里只会渲染出
                    一个按钮 —— 点一下就判对，等于没有练习。
                    中文提示条仍由上面的整句模板提供，所以不再往组件里传
                    translation，否则同一句话会连着显示两遍。
                  */
                  <LetterPuzzlePractice
                    key={sentence?.id ?? ""}
                    text={sentence?.english ?? ""}
                    phonetic={phoneticForToken(wordPhonetics, tokens[0])}
                    onResult={handlePuzzleResult}
                  />
                ) : (
                  <PuzzlePractice
                    key={sentence?.id ?? ""}
                    text={sentence?.english ?? ""}
                    onResult={handlePuzzleResult}
                  />
                )}
              </div>

              <div style={{ textAlign: "center" }}>
                <div className={`result-message${resultMessage ? ` ${resultMessage} show` : ""}`} id="resultMessage" />
              </div>
            </>
          ) : mode === "learning" ? (
            /*
              学习模式 = 原来的「指法练习（打字教练）」。

              2026-10-23 用户决定：把独立指法模式的界面恢复回来，但改名为
              「学习」—— 即学习模式不再是「读懂即完成」的阅读屏，而是
              「照着整句英文逐字符敲一遍」的练习。听写用输入框、学习用打字行，
              两者都能通过顶栏的「指法」开关控制是否显示屏幕键盘。

              完成一句由 `handleFingeringResult` 记进度后自动 advance，
              不进复习屏（打字练的是连续击键的节奏）。
            */
            <>
              {/*
                顺序：**中文提示在上、配图在下**（2026-11 用户要求统一）。

                此前各分支说法不一致 —— 拼图 / 学习 / 整句听写把图放在中文
                **上方**，只有拆句重组是中文在上、图在下。而「拆句重组」是全局
                开关，于是用户在不同课程里看到两种排法，看起来像随课程变化的 bug。
                现在四个分支一律「中文 → 图 → 输入区」。
              */}
              <div className="mission-prompt-wrapper">
                <div className="prompt-border-left" />
                <div className="chinese-prompt">
                  {sentence?.chinese || "（无中文翻译）"}
                </div>
              </div>
              {sentenceStageImage ? (
                <PracticeImage key={sentenceStageImage.url} image={sentenceStageImage} />
              ) : showCourseImageOffNotice ? (
                <div className="course-image-off">此课程暂不支持图片</div>
              ) : null}

              <div className="input-slots-container" id="inputContainer">
                {/*
                  `key` 与拼图同理：换句必须整体重挂，让打字位置、错误
                  计数、定时器全部归零 —— 组件内部没有任何「重置」入口，
                  重挂就是它的重置。
                */}
                <FingeringPractice
                  key={sentence?.id ?? ""}
                  text={sentence?.english ?? ""}
                  words={sentence?.words}
                  showPhonetics={slotPhonetics}
                  hideAnswer={learningAnswerHidden}
                  paused={paused || practicePanelOpen || shortcutModalOpen || exitOpen || feedbackOpen || paywallOpen || settingsOpen || personalizationOpen || directoryOpen}
                  showKeyboard={fingeringEnabled}
                  onResult={handleFingeringResult}
                />
              </div>

              <div style={{ textAlign: "center" }}>
                <div className={`result-message${resultMessage ? ` ${resultMessage} show` : ""}`} id="resultMessage" />
              </div>
            </>
          ) : (
            <>
              {/*
 拆句重组与整句练习的容器结构不同，差异如下：
                  · 整句（静态 HTML .cyber-main 首屏）：
                    `.mission-prompt-wrapper` > `.prompt-border-left` **在**
                    `.chinese-prompt` **之前**
                    `#inputContainer.input-slots-container`
                    结果条外面套一层 `div`（`text-align:center`）
                  · 拆句重组（`loadFragmentPractice` 注入的
                    innerHTML）：外层多一个 `.fragment-practice-container`，
                    `.chinese-prompt` 在 `.prompt-border-left` **之前**
                    （顺序真的反过来，见源码），
                    `#fragmentInputContainer.input-container`
                    结果条自己带 `style="text-align: center;"`，不套外层 div。
 两处顺序差异是原有设计，不是笔误 —— DOM 对比时会看出来。
              */}
              {inFragmentPractice && currentFragment ? (
                <div className="fragment-practice-container">
                  <div className="mission-prompt-wrapper">
                    <div className="chinese-prompt">
                      {currentFragment.meaning || "（无中文翻译）"}
                    </div>
                    <div className="prompt-border-left" />
                  </div>

                  {/*
 短语配图（2026-11 起）。

                    原产品这里挂的是 `#fragmentWordImage`：`loadFragmentWordImage`
                    调 `GET /api/searchWord/image` 按片段取图。那个接口我们没有，
                    所以以前整块不渲染。现在改成查**本地词图清单**（`lib/word-images`，
                    本地 50 + CDN 一万多个词），零网络请求、零接口依赖 —— 挑词规则
                    见 `lib/fragment-image`（从右往左取第一个有图的实词）。

                    没有对应词图时整块不渲染：不留占位灰块（这条是 WordDetailCard
                    早先删掉 16:9 灰块时定下的规矩）。
                  */}
                  {fragmentStageImage ? (
                    <PracticeImage key={fragmentStageImage.url} image={fragmentStageImage} compact />
                  ) : showCourseImageOffNotice ? (
                    <div className="course-image-off">此课程暂不支持图片</div>
                  ) : null}

                  {answerRevealPanel}

                  <div
                    className={`input-container${slotPhonetics ? " show-slot-phonetics" : ""}`}
                    id="fragmentInputContainer"
                  >
                    {activeTokens.map((token, i) => {
                      const slot = slots[i]
                      if (!slot) return null
                      // 标点只展示、不参与判题；关掉开关时 `slotHints` 是空数组，
                      // 下面两个 `hint?.` 全部为 undefined，DOM 与旧版完全一致。
                      const hint = slotHints[i]
                      return (
                        <div
                          className={`word-input-wrapper${slot.wasIncorrect ? " incorrect" : ""}${slot.readonly ? " read-only" : ""}`}
                          key={`${sentence?.id}-f${fragmentIndex}-${i}`}
                        >
                          {hint?.prefix ? (
                            <span className="slot-punct slot-punct-prefix" aria-hidden="true">{hint.prefix}</span>
                          ) : null}
                          <input
                            ref={(el) => { inputsRef.current[i] = el }}
                            id={`fragment-word-${i}`}
                            className={`word-input${slot.readonly ? " correct proper-name" : ""}${slot.wasIncorrect ? " incorrect" : ""}${focusedSlot === i ? " typing" : ""}`}
                            type="text"
                            data-index={i}
                            data-was-incorrect={slot.wasIncorrect ? "true" : undefined}
                            autoComplete="off"
                            autoCorrect="off"
                            autoCapitalize="off"
                            spellCheck={false}
                            /* 自动填充加固：iOS 强密码条 / 1Password / LastPass / Bitwarden
                               都会把这类单行输入当成可填字段，在练习页弹出一整条建议栏，
                               把句子区顶掉。各家认的私有属性不同，只能一起写。 */
                            data-form-type="other"
                            data-lpignore="true"
                            data-1p-ignore="true"
                            data-bwignore="true"
                            lang="en"
                            enterKeyHint="send"
                            /*
                              平板手写：放开成 "text"，让系统手写/输入法自己上屏；
                              外接键盘英文-only：用 "none" 压掉软键盘（这是「只用
                              外接键盘」的明确意图）；
                              其余一律 "text"。

                              注意：`suppressSystemKeyboard`（不主动弹出系统键盘）
                              的语义是「不要去抢焦点」，靠聚焦逻辑实现 —— 不能在这里
                              写 "none"，那会让触屏设备**彻底无法调出键盘**，
                              表现就是「网站打不进字」。
                            */
                            inputMode={practiceSettings.tabletHandwritingEnabled ? "text" : practiceSettings.externalKeyboardEnglishOnly || practiceSettings.practiceInputMode === "hardware" ? "none" : "text"}
                            readOnly={slot.readonly}
                            value={slot.value}
                            style={{ width: `${slotWidths[i] ?? baseWidths[i] ?? 80}px` }}
                            onChange={(e) => handleInput(i, e)}
                            onKeyDown={(e) => handleKeyDown(i, e)}
                            onFocus={(e) => {
                              setFocusedSlot(i); lastPracticeSlotRef.current = i
                              const w = dynamicInputWidth(
                                e.currentTarget.value,
                                baseWidths[i] ?? 80,
                                token,
                                true,
                              )
                              e.currentTarget.style.width = `${w}px`
                            }}
                            onBlur={() => {
                              setFocusedSlot((cur) => (cur === i ? null : cur))
                            }}
                          />
                          {/*
 拆句重组**没有**单词发音按钮 ——
                            `initFragmentInputs` 只创建
                            `input`，整段的 `word-speak-btn` 一个都没有。
                          */}
                          {hint?.suffix ? (
                            <span className="slot-punct slot-punct-suffix" aria-hidden="true">{hint.suffix}</span>
                          ) : null}
                          {slotPhonetics ? (
                            <span className="slot-phonetic" aria-hidden="true">
                              {phoneticForToken(wordPhonetics, token)}
                            </span>
                          ) : null}
                        </div>
                      )
                    })}
                  </div>

                  <div
                    className={`result-message${fragmentResult ? ` ${fragmentResult} show` : ""}`}
                    id="fragmentResultMessage"
                    style={{ textAlign: "center" }}
                  >
                    {fragmentResult === "error" ? "请再试一次" : ""}
                  </div>
                </div>
              ) : (
                <>
                  <div className="mission-prompt-wrapper">
                    <div className="prompt-border-left" />
                    <div className="chinese-prompt">
                      {sentence?.chinese || "（无中文翻译）"}
                    </div>
                  </div>

                  {/*
                    整句听写的配图（2026-11 用户反馈「关掉拆句重组，一句都没图」）。

                    这里原本漏了渲染点：上一版把 `PracticeImage` 只挂在了拼图、
                    学习和拆句重组三处，**纯整句听写这条分支一个都没有** ——
                    于是关掉「拆句重组」开关的人永远看不到图，而这恰恰是默认
                    路径。判定仍是 `lib/practice-image`：有句图用句图，没句图
                    用词图，都没有就不渲染。

                    位置在**中文提示下方**：2026-11 统一了四个分支的顺序
                    （此前这条与拼图/学习都是图在上，只有拆句重组是中在上）。
                  */}
                  {sentenceStageImage ? (
                    <PracticeImage key={sentenceStageImage.url} image={sentenceStageImage} />
                  ) : showCourseImageOffNotice ? (
                    <div className="course-image-off">此课程暂不支持图片</div>
                  ) : null}

                  {answerRevealPanel}

                  {/*
                    指法键盘**放在输入框下方**（用户明确要求）：眼睛与手的视线
                    路径是「中文提示 → 正在打的词 → 该按哪个键」——键盘在输入框
                    上方时，每打一个词视线都要往回跳一次。所以这块 JSX 在下面
                    `#inputContainer` 之后渲染，不在这里。
                  */}
                  <div
                    /* slots-many：格子多（长句）时给 CSS 一个信号，手机竖屏据此把
                       配图与提示再压小一档 —— 17 个格子的句子在 390×844 上要占
                       6 行，图还占 184px 就会把底栏顶出屏幕（量过：footer 721→813，
                       视口只有 776）。CSS 数不出子元素个数，所以由这里标记。 */
                    className={`input-slots-container${slotPhonetics ? " show-slot-phonetics" : ""}${tokens.length >= 9 ? " slots-many" : ""}`}
                    id="inputContainer"
                  >
                     {tokens.map((token, i) => {
                      const slot = slots[i]
                      if (!slot) return null
                      // 与拆句重组分支同源：标点只展示、不参与判题。
                      const hint = slotHints[i]
                      return (
                        <div
                          className={`word-input-wrapper${slot.wasIncorrect ? " incorrect" : ""}${slot.readonly ? " read-only" : ""}`}
                          key={`${sentence?.id}-${i}`}
                        >
                          {hint?.prefix ? (
                            <span className="slot-punct slot-punct-prefix" aria-hidden="true">{hint.prefix}</span>
                          ) : null}
                          <input
                            ref={(el) => { inputsRef.current[i] = el }}
                            id={`word-${i}`}
                            className={`word-input${slot.readonly ? " correct proper-name" : ""}${slot.wasIncorrect ? " incorrect" : ""}${focusedSlot === i ? " typing" : ""}`}
                            type="text"
                            data-index={i}
                        /**
 * `input.dataset.wasIncorrect ='true'`（，
                         * 答错时打标；拆句重组同理）。`dataset.wasIncorrect`
                         * 落到 DOM 上就是 `data-was-incorrect`。当前 CSS 里没有规则用
 * 它，但它是会写在 DOM 上的真实状态，且曾用于
                         * 「输满长度自动跳下一格」的兜底判断（
                         * 现已注释掉）。保留以备对齐。
                         */
                        data-was-incorrect={slot.wasIncorrect ? "true" : undefined}
                        autoComplete="off"
                        autoCorrect="off"
                        autoCapitalize="off"
                        spellCheck={false}
                        /* 自动填充加固（同拆句重组那处）：挡住 iOS 强密码条 /
                           1Password / LastPass / Bitwarden 的建议栏 */
                        data-form-type="other"
                        data-lpignore="true"
                        data-1p-ignore="true"
                        data-bwignore="true"
                        lang="en"
                        enterKeyHint="send"
                        /**
 * 这里写的是 `inputmode="latin"`（HTML 规范里的合法值，
                         * 让移动端弹拉丁键盘而不是本地语言键盘）。React 的
                         * `inputMode` 类型联合里**没有** "latin"（它只收 none/text/
                         * tel/url/email/numeric/decimal/search），所以需要断言绕过；
                         * 但属性名必须用驼峰 `inputMode` —— 直接写小写 `inputmode`
                         * 会被 React 当成未知属性并打警告
                         * 「Invalid DOM property `inputmode`. Did you mean `inputMode`?」。
                         * 两者输出的 DOM 属性都是 `inputmode="latin"`。
                         */
                        /*
                              平板手写：放开成 "text"，让系统手写/输入法自己上屏；
                              外接键盘英文-only：用 "none" 压掉软键盘（这是「只用
                              外接键盘」的明确意图）；
                              其余一律 "text"。

                              注意：`suppressSystemKeyboard`（不主动弹出系统键盘）
                              的语义是「不要去抢焦点」，靠聚焦逻辑实现 —— 不能在这里
                              写 "none"，那会让触屏设备**彻底无法调出键盘**，
                              表现就是「网站打不进字」。
                            */
                            inputMode={practiceSettings.tabletHandwritingEnabled ? "text" : practiceSettings.externalKeyboardEnglishOnly || practiceSettings.practiceInputMode === "hardware" ? "none" : "text"}
                        readOnly={slot.readonly}
                        value={slot.value}
                        style={{ width: `${slotWidths[i] ?? baseWidths[i] ?? 100}px` }}
                        onChange={(e) => handleInput(i, e)}
                        onKeyDown={(e) => handleKeyDown(i, e)}
                        onFocus={(e) => {
 // focus 时打 `typing`
                          setFocusedSlot(i); lastPracticeSlotRef.current = i
                          // 聚焦时按当前值重算一次宽度（个性化变更后可能不准了）
                          const w = dynamicInputWidth(
                            e.currentTarget.value,
                            baseWidths[i] ?? 100,
                            token,
                            window.innerWidth <= 1024,
                          )
                          e.currentTarget.style.width = `${w}px`
                        }}
                        onBlur={() => {
 // blur 时摘掉 `typing`
                          setFocusedSlot((cur) => (cur === i ? null : cur))
                        }}
                      />
                      <button
                        type="button"
                        className={`word-speak-btn${speakingWordIndex === i ? " playing" : ""}`}
                        tabIndex={-1}
                        title={`播放单词发音(${wordSpeakShortcutKbd})`}
                        data-word={token}
                        data-word-index={i}
                        onClick={(e) => {
 // 先拦默认行为与冒泡：这个按钮
                          // 就在输入框旁边，不拦的话点它会先把焦点从 input 上抢走。
                          e.preventDefault()
                          e.stopPropagation()
                          void handleWordSpeak(i, token)
                        }}
                      >
 {/* 原样 SVG（12×12、polygon + path）。 */}
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                          <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
                          <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
                        </svg>
                      </button>
                      {hint?.suffix ? (
                        <span className="slot-punct slot-punct-suffix" aria-hidden="true">{hint.suffix}</span>
                      ) : null}
                      {slotPhonetics ? (
                        <span className="slot-phonetic" aria-hidden="true">
                          {phoneticForToken(wordPhonetics, token)}
                        </span>
                      ) : null}
                    </div>
                  )
                })}
              </div>

              <div style={{ textAlign: "center" }}>
                <div className={`result-message${resultMessage ? ` ${resultMessage} show` : ""}`} id="resultMessage" />
              </div>
                </>
              )}
            </>
          )}

          {/*
            指法键盘 —— **内容区的一部分**，不是固定底栏。

            为什么必须放这里（2026-11 用户反馈）：平板上一屏放不下「配图 +
            中文 + 输入槽 + 键盘」时，键盘原先挂在 `.cyber-footer`（fixed）里，
            于是它不跟着内容滚 —— 要么盖住输入槽，要么把内容挤出一截空白，
            用户没法「往上滑把键盘让出来」。挪进 main 之后，顶部顶栏与底部
            按钮区之间的一切（图片、中文、输入槽、音标、键盘）是同一个滚动
            容器，滚到哪看到哪。

            位置仍在输入槽**下方**：视线路径是「中文提示 → 正在打的词 →
            该按哪个键」，键盘在输入框上方时每打一个词视线都要往回跳一次。

            只在「还没提交」的输入态显示：答完进复习屏，输入框已卸载，
            键盘留着既没用又挡视线。
          */}
          {fingeringEnabled && mode === "dictation" && status === "input" && (
            // 键盘风格只影响视觉：`nextChar` / `errorKey` 的语义与原来那块键盘
            // 完全一致（同一套 lib/fingering 换算），换皮肤不动任何输入/判题逻辑。
            <PracticeKeyboard
              skin={keyboardSkin}
              nextChar={fingeringNextChar}
              errorKey={fingeringErrorKey}
            />
          )}

        </main>

        {/*
          付费墙必须渲染在 `.practice-shell` **内部**：`.custom-modal-*` 的样式
          全部挂在 `.practice-shell` 后代选择器下，portal 到 body 会一条都命中
          不了（`mode-switcher-scope` 那套同理）。它也不该被 `status !== "complete"`
          挡住 —— 会员进完成页时它本来就不会打开。
        */}
        <FreeTimePaywallModal
          open={paywallOpen}
          trialAvailable={trialAvailable}
          onClose={() => setPaywallOpen(false)}
          onClaimTrial={claimTrialAndReload}
        />

        {status !== "complete" && (
          <footer
            className={`cyber-footer${footerKbDock.docked ? " kb-docked" : ""}`}
            style={footerKbDock.docked ? { top: footerKbDock.top } : undefined}
          >
            <div className="footer-stack">
              {/*
 声音频谱条：footer > .footer-stack 的**第一个子节点**。
                基类虽然 `visibility:hidden; opacity:0`，但它仍占 30px 布局
                （`height:30px; margin:0 auto 4px`）—— 漏掉整块会让底栏相对
 预期位置上移 34px。

 `.active` 跟随真实播放状态增删（在
                `_webAudioAvailable && vizEnabled` 时加，stopAudioVisualizer
                里删）。静态 HTML 快照里带 `.active` 只是因为抓取那一刻
                首句 TTS 正在自动播。
              */}
              <div
                className={`audio-visualizer${speaking && audioVisualizer ? " active" : ""}`}
                id="audioVisualizer"
              >
                <canvas id="audioCanvas" width={600} height={120} style={{ width: 300, height: 60 }} />
              </div>
              {/*
 底栏按以下 DOM 顺序逐项对齐：
                prevBtn → 分隔 → ttsBtn → showEnglishBtn → favoriteBtn → 分隔
                → fragmentInfo → fragmentDivider → submitAnswerBtn → nextBtn
                → 三个被 CSS 强制隐藏的兼容占位 → voiceSelect。

 `#chineseToggleBtn` 这类占位**必须渲染出来**：CSS 用
                `display:none !important` 把它们压成 0 尺寸（见
                「Force hide compatibility elements」段），所以
                它们在视觉与布局上都不可见 —— 渲染它们既不影响像素，又让
 DOM 结构与设计保持一致（否则任何按结构做的对比都会误报）。
              */}
              <div
                className="control-dock"
                id="bottomToolbar"
                onPointerDown={(e) => {
                  if (footerKbDock.docked) e.preventDefault()
                }}
              >
                <button
                  type="button"
                  id="prevBtn"
                  className="dock-btn"
                  /*
                    快捷键常显在按钮上（2026-10 用户要求：底栏按钮「文字+快捷键」
                    长条常驻，不再悬停才展示；后续反馈又去掉了图标 —— 只剩
                    文字与键位）。文案从 `shortcuts` 实时推导 ——
                    用户改键后按钮上的键位必须跟着变，写死常量会出现
                    「按钮写着 ⌘+←、实际按了没反应」。
                  */
                  title={`上一句（${shortcutText("prevSent")}）`}
                  disabled={currentIndex === 0}
                  onClick={goPrev}
                >
                  {/*
                    窄屏 / 触屏「只展示图标」（2026-11 用户要求）——图标是 CSS 层
                    的兜底，桌面端 `.dock-ico` 恒为 display:none，按钮里只剩
                    「中文 + 键位」一行。所以图标和文字都要渲染，由样式决定谁可见。
                  */}
                  <span className="dock-ico"><IconChevronLeft /></span>
                  <span className="dock-label">上一句</span>
                  <span className="dock-kbd">{shortcutText("prevSent")}</span>
                </button>

                <div className="dock-divider" />

                <button
                  type="button"
                  id="ttsBtn"
                  className="dock-btn btn-main"
                  title={`播放语音（${shortcutText("play")}）`}
                  onClick={() => {
                    // 与快捷键同源（speakTextRef）：拆句重组时念当前片段。
                    if (speakTextRef.current) void globalSpeak(speakTextRef.current, { count: manualPlayCount() })
                  }}
                >
                  <span className="dock-ico"><IconSpeaker /></span>
                  <span className="dock-label">朗读</span>
                  <span className="dock-kbd">{playShortcutKbd}</span>
                </button>

 {/* 慢声发音按钮已被后端停用，DOM 留在注释里。 */}
                {/* <button className="dock-btn" id="slowTtsBtn" disabled>…</button> */}

                <button
                  type="button"
                  id="showEnglishBtn"
                  className="dock-btn"
                  title={`显示答案（${answerShortcutKbd}）`}
                  /*
 口语、学习与指法模式隐藏「显示答案」（`updateBottomToolbar`
                    里 `showEnglishBtn.style.display = 'none'`）。
                    口语/学习整句本来就摊开着；指法模式更要摊开 ——
                    打字教练的输入目标就是看得见的整句英文。
                    听写/拼图恢复 `flex`。
                  */
                  style={{ display: mode === "speaking" || mode === "learning" ? "none" : "flex" }}
                  onClick={() => setShowHint((v) => !v)}
                >
                  {/* 箭头跟着状态走（2026-11 用户要求）：未展开＝上箭头「显示答案」，
                      展开后＝下箭头「隐藏答案」—— 浮层是从底栏往上翻的，
                      箭头方向就是浮层将要移动的方向。 */}
                  <span className="dock-ico">
                    {showHint ? <IconArrowDown /> : <IconArrowUp />}
                  </span>
                  <span className="dock-label">{showHint ? "隐藏答案" : "显示答案"}</span>
 {/* 用这个 span 存文案给 JS 读，自身恒为 display:none */}
                  {/* 常显键位提示（practice-ui-tuning.css）。下面的隐藏 .kbd 是旧 JS
                      读文案用的，保持 display:none 原样，别合并。 */}
                  <span className="dock-kbd">{answerShortcutKbd}</span>
                  <span className="kbd" style={{ display: "none" }}>{answerShortcutKbd}</span>
                </button>

                {/* 学习模式专属：隐藏/显示英文答案（模糊化）。
                    只在学习模式出现 —— 听写的「显示答案」是浮层，语义不同，
                    不能共用同一个按钮。 */}
                {mode === "learning" && (
                  <button
                    type="button"
                    id="learningAnswerToggle"
                    className="dock-btn"
                    title={
                      learningAnswerHidden
                        ? "显示英文答案（当前已模糊）"
                        : "隐藏英文答案（模糊处理，便于自测）"
                    }
                    aria-pressed={learningAnswerHidden}
                    onClick={() => setLearningAnswerHidden((v) => !v)}
                  >
                    {/* 箭头跟文案一致：显示答案 ↑、隐藏答案 ↓ */}
                    <span className="dock-ico">
                      {learningAnswerHidden ? <IconArrowUp /> : <IconArrowDown />}
                    </span>
                    <span className="dock-label">
                      {learningAnswerHidden ? "显示答案" : "隐藏答案"}
                    </span>
                    <span className="dock-kbd">空格</span>
                  </button>
                )}

                <button
                  type="button"
                  id="favoriteBtn"
                  className={`dock-btn${favorited ? " favorited" : ""}`}
                  title={`收藏句子（${shortcutText("favorite")}）`}
                  aria-busy={favoriteBusy}
                  disabled={favoriteBusy}
                  onClick={() => { void toggleFavorite() }}
                >
                  {/* 收藏态改由文字（已收藏）+ 金色键位表达（practice-ui-tuning.css
                      .dock-btn.favorited），窄屏/触屏下这个星形图标才出现。 */}
                  <span className="dock-ico"><IconStar /></span>
                  <span className="dock-label">{favorited ? "已收藏" : "收藏"}</span>
                  <span className="dock-kbd">{shortcutText("favorite")}</span>
                </button>

                <div className="dock-divider" />

                {/*
 拆句重组信息条。`#fragmentInfo` 的可见性只由
                  `updateFragmentInfo()` / `hideFragmentInfo()`
                  控制：进入拆句重组置 `flex`（注意**不是** `''` —— 它显式写
                  `flex`，因为基类 `.fragment-info` 本身就是 `display:flex`，
 写空串也能复原，但显式写死 `flex`），`#fragmentDivider`
                  置空串（恢复样式表默认的可视态）。

                  这里不再写 `mode !== "speaking"`：`inFragmentPractice` 的
                  定义里已经含 `mode === "dictation"`，TypeScript 的
                  别名条件收窄会认定该比较恒真并报 TS2367。拆句重组本就只属于
                  听写模式，条件简化为单一来源也更难写错。
                */}
                <div
                  className="fragment-info"
                  id="fragmentInfo"
                  style={{ display: inFragmentPractice ? "flex" : "none" }}
                >
                  <span className="fragment-badge">拆句重组</span>
                  <span className="fragment-step" id="fragmentStep">
                    {inFragmentPractice
                      ? `${fragmentIndex + 1}/${activeFragmentList?.length ?? 0}`
                      : ""}
                  </span>
                  <button
                    type="button"
                    className="skip-fragment-btn"
                    onClick={startFullSentencePractice}
                  >
                    跳过 →
                  </button>
                </div>

                <div
                  className="dock-divider"
                  id="fragmentDivider"
                  style={{ display: inFragmentPractice ? "" : "none" }}
                />

                {/*
                  听写确认按钮（原「移动端提交键」）。2026-10-23 起桌面端也常显：
                  只由 `mode === 'dictation' && status === 'input'` 决定，
                  不再依赖 isMobile —— 用户要求底栏能直接看到 Enter 确认。
                */}
                <button
                  type="button"
                  id="submitAnswerBtn"
                  /*
                    2026-10-23 用户要求：底栏要有可见的「Enter 确认」按钮，
                    不再只给移动端。听写输入态出现，点了等价于按 Enter 提交
                    （拆句重组走 checkFragmentAnswer，整句走 checkAnswer）。
                  */
                  /*
                    审查态（status === "review"）也保留这个按钮、只置灰：
                    否则它会 display:none，后面的「下一句」整体左移一格，正好落到
                    用户刚点过「确认」的手指下面 —— 手机上是图标按钮，第二下
                    （或键盘收起导致的回流）就会变成「没判题直接下一句」。
                  */
                  className={`dock-btn btn-main submit-dock-btn${mode === "dictation" && (status === "input" || status === "review") ? " is-visible" : ""}`}
                  aria-label={status === "review" ? "已提交，等待进入下一句" : "确认答案"}
                  disabled={!(mode === "dictation" && status === "input")}
                  /*
                    pointerdown 里拦掉默认行为：手机上点按钮会先把焦点从输入框抢走，
                    iOS 随即收起软键盘、底栏整体下移，click 的落点就未必还是这个按钮。
                    这里只拦焦点转移，click 照常触发；提交后 checkAnswer 自己会 blur。
                  */
                  onPointerDown={(e) => e.preventDefault()}
                  onClick={() => {
                    if (inFragmentPractice) checkFragmentAnswer()
                    else void checkAnswer()
                  }}
                >
                  <span className="dock-ico"><IconCheck /></span>
                  <span className="dock-label">确认</span>
                  <span className="dock-kbd">Enter</span>
                </button>

                <button
                  type="button"
                  id="nextBtn"
                  /*
                    ✓/`.finish-btn` 的判据是**全部完成**，不是「停在最后一句」。
 判据公式：
                      allCompleted = (mode==='learning'||mode==='speaking')
                        ? completedSentences.size >= totalSentenceCount
                        : completedCount >= totalSentenceCount
                    而 `completedCount = completedSentences.size`，
                    两条分支判的是同一个集合大小 —— 所以这里一个条件通吃四模式。
                    用下标判是错的：末句还没做时它就会亮✓，而中间几句没做、
                    停在末句上时反而该亮。
                  */
                  className={`dock-btn${completedCount >= sentences.length && sentences.length > 0 ? " finish-btn" : ""}`}
                  title={`下一句（${shortcutText("nextSent")}）`}
                  onClick={goNext}
                >
                  {completedCount >= sentences.length && sentences.length > 0 ? "✓" : (
                    <>
                      <span className="dock-ico"><IconChevronRight /></span>
                      <span className="dock-label">下一句</span>
                      <span className="dock-kbd">{shortcutText("nextSent")}</span>
                    </>
                  )}
                </button>

 {/* 以下四项是 JS 兼容占位，被 CSS 强制隐藏，无视觉影响。 */}
                <button type="button" id="chineseToggleBtn" style={{ display: "none" }} aria-hidden="true" />
                <button type="button" id="immersiveToggleBtn" style={{ display: "none" }} aria-hidden="true" />
                <span id="playShortcutDisplay" style={{ display: "none" }}>{playShortcutKbd}</span>
                <select id="voiceSelect" style={{ display: "none" }} aria-hidden="true" tabIndex={-1} defaultValue="">
                  <option value="English_magnetic_voiced_man">美式男声</option>
                </select>
              </div>
            </div>
          </footer>
        )}

        {/*
 答案揭示浮层。结构是 `div.answer-reveal-panel#sentenceHint` >
          `div#sentenceHintContent`，由 `_renderSentenceHintWithCurrentData()`
          注入，再**恒定**追加 `.answer-panel-footer`
          显示「{快捷键} 或 ESC」——这条页脚是浮层唯一常驻的操作提示。

          内容只有一种形态：**逐词注音**（`AnnotatedSentence`，与复习屏的
          「单词视图」同一个组件）。2026-11 曾改成语法结构视图，用户用下来要求
          改回单词形式（边打边看时想知道的是「这个词怎么读」，不是句法树）；
          结构视图仍然留在复习屏。拆句重组是唯一的例外：那一支只显示片段原文。

          关闭方式三条，缺一不可：再点一次「显示答案」、ESC、
          **点浮层以外的任意空白区**（挂在 `.cyber-interface` 的 pointerdown 上）。

          页脚只剩 `.footer-hint`（快捷键提示）。这里原是 `space-between`：
          左「问小咪」右提示；2026-11 移除问小咪后由覆盖层把提示改成靠右。

          **常驻 DOM + `.show` 切换**，理由同设置面板：移植过来的 CSS 是
          `.answer-reveal-panel:not(.show) { display:none }`（practice.css:1961），
          条件渲染虽然视觉等价，但会让 `#sentenceHint` 在收起时不存在，
 而 `toggleSentenceHint` 判断的正是
          `hintBox.classList.contains('show')`，DOM 对比也会缺 id。
        */}
        {!(status === "input" && (mode === "dictation" || mode === "puzzle")) ? answerRevealPanel : null}

        {/*
 「已加入错题本」通知。时间线：出现后 10ms 加 `.show` 滑入，
          2s 后移除 `.show`、再 300ms 后卸载；用 epoch + show 两个相位
          驱动（CSS 已移植：`position:fixed` + `bottom` 从下方滑入）。
        */}
        {mistakeNoticeEpoch > 0 && (
          <div className={`mistake-notification${mistakeNoticeShow ? " show" : ""}`}>
            <span className="mistake-icon">📝</span>
            <div className="mistake-content">
              <div>已加入错题本</div>
              <div className="mistake-subtitle">该句已记录，完成练习后可在错题本中复习</div>
            </div>
          </div>
        )}
      </div>

      {/*
        退出确认弹窗（2026-11 用户要求）：点顶栏「退出」先弹四选一 ——
        首页 / 课程详情 / 上一课 / 下一课。组件自己拉课时列表算前后课，
        当前模式原样带过去（换课不换练法）。
      */}
      <SentenceDirectoryDrawer
        open={directoryOpen}
        lessonTitle={lessonTitle}
        sentences={sentences}
        currentIndex={currentIndex}
        completed={completed}
        onSelect={jumpToSentence}
        onResetProgress={resetLessonProgress}
        onClose={() => setDirectoryOpen(false)}
      />

      <ExitPracticeModal
        open={exitOpen}
        onClose={() => setExitOpen(false)}
        courseId={courseId}
        lessonId={lessonId}
        kind="sentence"
        mode={mode}
      />

      {/*
 快捷键设置弹窗。
        结构是 `.shortcut-modal > .shortcut-modal-content > header/body/hint/footer`；
        body 里的行由 `VISIBLE_SHORTCUT_IDS.map()` 动态生成。

        同样**不能**条件渲染：`.shortcut-modal` 基类是 `display:none`，
        靠 `.show` 切成 `flex`。

 点遮罩即关：判 `e.target === e.currentTarget`，点到弹窗内容不会误关。
      */}
      <div
        className={`shortcut-modal${shortcutModalOpen ? " show" : ""}`}
        id="shortcutModal"
        onClick={(e) => { if (e.target === e.currentTarget) setShortcutModalOpen(false) }}
      >
        <div className="shortcut-modal-content">
          <div className="shortcut-modal-header">
            <div className="isp-head-l">
              <span className="isp-eyebrow">Shortcuts</span>
              <h3>快捷键设置</h3>
            </div>
            <button type="button" className="shortcut-close-btn" id="shortcutCloseBtn"
              aria-label="关闭" onClick={() => setShortcutModalOpen(false)}>✕</button>
          </div>
          <div className="shortcut-modal-body" id="shortcutList">
            {VISIBLE_SHORTCUT_IDS.map((id) => {
              const isRecording = recordingId === id
              return (
                <div
                  key={id}
                  className={`shortcut-row${isRecording ? " recording" : ""}`}
                  data-action-id={id}
                >
                  <span className="shortcut-label">{shortcuts[id].label}</span>
                  <div className="shortcut-key-display">
                    {isRecording ? (
                      <span className="shortcut-recording-text">
                        {recordingWarning ?? "⏺ 请按下新快捷键..."}
                      </span>
                    ) : (
 // 每一段都包一层 <kbd>，段间用 + 连。
                      shortcutKbdParts(id, shortcuts).map((p, i) => (
                        <span key={i}>
                          {i > 0 && "+"}
                          <kbd>{p}</kbd>
                        </span>
                      ))
                    )}
                  </div>
                  <button
                    type="button"
                    className="shortcut-edit-btn"
                    data-action={id}
                    title={isRecording ? "取消" : "修改"}
                    onClick={() => {
                      if (isRecording) {
                        setRecordingId(null)
                        setRecordingWarning(null)
                        modifiersPressedRef.current = 0
                      } else {
                        setRecordingWarning(null)
                        modifiersPressedRef.current = 0
                        setRecordingId(id)
                      }
                    }}
                  >
                    {isRecording ? "✕" : "✏️"}
                  </button>
                </div>
              )
            })}
          </div>
          <div className="shortcut-modal-hint">
            💡 支持修饰键（{isMac ? "Option / Control / Command / Shift" : "Alt / Ctrl / Win / Shift"}）或功能键单按。⚠️ 字母键需搭配修饰键以防打字冲突。
          </div>
          <div className="shortcut-modal-footer">
            <button
              type="button"
              className="shortcut-reset-btn"
              id="shortcutResetBtn"
              onClick={() => {
                setShortcuts(resetShortcuts())
                setRecordingId(null)
                setRecordingWarning(null)
                toast.info("快捷键已恢复默认")
              }}
            >
              恢复默认
            </button>
            <button
              type="button"
              className="shortcut-close-action-btn"
              id="shortcutCloseActionBtn"
              onClick={() => setShortcutModalOpen(false)}
            >
              关闭
            </button>
          </div>
        </div>
      </div>

      {/*
         练习设置面板（一比一复刻 typlingo 的四 tab 面板）。

         与原来的 `.settings-dropdown-panel` 的分工：
         · 齿轮 → 本面板，四个 tab 完全按 typlingo 的「外观 / 音频 / 练习 / 快捷键」；
         · 面板里「更多设置」→ 原来的下拉面板，那里放 TypeNow 独有的项
           （键盘风格、播放次数、拆句配图、标点与人名、自动下一句、个性化、会员）。
         面板内部用 portal 挂到 body，见 PracticeSettingsPanel 的注释。
      */}
      <PracticeSettingsPanel
        open={practicePanelOpen}
        settings={practiceSettings}
        onChange={updatePracticeSettings}
        themeStyle={themeStyle}
        onThemeStyleChange={changeThemeStyle}
        onClose={() => {
          setPracticePanelOpen(false)
          if (status !== "input" || mode !== "dictation" || paused) return
          const index = lastPracticeSlotRef.current
          const input = inputsRef.current[index]
          if (shouldAutoFocusPracticeInput({ touchPrimary: window.matchMedia("(pointer: coarse)").matches, hardwareKeyboard: hardwareKeyboardRef.current || practiceInputModeRef.current === "hardware" }) || practiceInputModeRef.current === "soft") {
            focusPracticeInput(input && !input.readOnly ? input : inputsRef.current.find(node => node && !node.readOnly))
          }
        }}
        onShowChineseChange={(next) => updatePracticeSettings({ showChinese: next })}
        sentenceImageScale={sentenceImageScale}
        sentenceImageScaleOptions={(Object.keys(SENTENCE_IMAGE_SCALE_LABELS) as SentenceImageScaleKey[]).map((k) => ({
          id: k,
          label: SENTENCE_IMAGE_SCALE_LABELS[k],
        }))}
        onSentenceImageScaleChange={(id) => {
          const key = id as SentenceImageScaleKey
          setSentenceImageScale(key)
          saveSentenceImageScale(key)
        }}
        sentenceAudio={{
          count: loopCount, setCount: cycleLoopTo,
          volume: ttsSettings.volume, setVolume: volume => updateTtsSettings({ volume }),
          reviewCount: successPlayCount, setReviewCount: count => { setSuccessPlayCount(count); saveSuccessPlayCount(count) },
          preview: () => { if (speakTextRef.current) void globalSpeak(speakTextRef.current, { count: 1 }) },
          prefillNames: slotHint, toggleNames: toggleSlotHint,
        }}
        voiceValue={voiceChoice.value}
        voiceOptions={voiceChoice.options}
        onVoiceChange={changeVoice}
        skin={keyboardSkin}
        skinOptions={PKB_SKIN_LIST}
        onSkinChange={(id) => {
          const next = id as PracticeKeyboardSkin
          setPkbSkin(next)
          toast.info(`已切换为${pkbSkinMeta(next).label}`, { duration: 2000 })
        }}
        showSegmentPractice={mode === "dictation" || mode === "learning"}
        shortcutRows={VISIBLE_SHORTCUT_IDS.map((id) => ({
          id,
          label: shortcuts[id].label,
          parts: shortcutKbdParts(id, shortcuts),
        }))}
        onEditShortcuts={() => {
          setPracticePanelOpen(false)
          setShortcutModalOpen(true)
        }}
        onResetShortcuts={() => {
          setShortcuts(resetShortcuts())
          updatePracticeSettings({ reviewSpeakingKey: "enter" })
          setRecordingId(null)
          setRecordingWarning(null)
          toast.info("快捷键已恢复默认")
        }}
      />

      {/*
        切换练习模式的确认弹窗已随切换器一起移进 `ModeSwitcher`
        （听写页与非听写页共用）。它用 portal 挂到 `document.body`，
        而不是继续留在这里 —— 这里在 `.learning-container` 内部，
        而后者带 `animation: … forwards`，computed `transform` 非 none，
        会让参考 CSS 的 `position:fixed` 改以它为 containing block、遮罩盖不满屏。
        内联口语条已踩过同一个坑。样式前缀也换成了 `.mode-switcher-scope`，
        `.practice-shell .custom-modal-*` 在非听写页一条都命中不了。
      */}

      {/*
 个性化设置模态框。模态框 id 为 `#personalizationModal`，块级 `position:fixed`
        且默认 `display:none`，靠 `.show` 切成 flex —— 不能用条件渲染，否则
        `input#previewInput` 等受控节点会在关闭时被卸载、CSS 过渡也失效。

 交互口径：模态框里改的是一个**草稿**，只有点
        「应用设置」才 `saveDictationInputSettings` + 落到壳元素上；「恢复默认」
        只把草稿改回默认值并刷新界面、**不写盘**；关闭/ESC/点遮罩都是丢弃草稿、
        重新从 localStorage 读回。
      */}
      <div className={`personalization-modal${personalizationOpen ? " show" : ""}`} id="personalizationModal"
        onClick={(e) => { if (e.target === e.currentTarget) closePersonalization() }}>
        <div className="personalization-modal-content">
          <div className="personalization-modal-header">
            <div className="isp-head-l">
              <span className="isp-eyebrow">Input Style</span>
              <h3>个性化设置</h3>
            </div>
            <button type="button" className="personalization-close-btn" id="closePersonalizationModal"
              aria-label="关闭" onClick={closePersonalization}>
              <IconClose />
            </button>
          </div>
          <div className="personalization-modal-body">
            <div className="personalization-section">
              <div className="personalization-label">输入框字体</div>
              <div className="font-options">
                {(Object.keys(DICTATION_FONT_LABELS) as Array<DictationInputSettings["font"]>).map((f) => (
                  <button
                    key={f}
                    type="button"
                    className={`font-option-btn${personalizationDraft.font === f ? " active" : ""}`}
                    data-font={f}
                    onClick={() => setPersonalizationDraft((d) => ({ ...d, font: f }))}
                  >
                    {/*
 外层 button + 内层 span[style=fontFamily]，
                      内层 span 里再套一个 1.2em 的「Aa」。字体族必须落在
                      内层 span 上，落在 button 上会被按钮自身样式覆盖。
                    */}
                    <span style={{ fontFamily: DICTATION_FONT_OPTIONS[f] }}>
                      <span style={{ fontSize: "1.2em", marginRight: 4 }}>Aa</span>{" "}
                      {DICTATION_FONT_MODAL_LABELS[f]}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <div className="personalization-section">
              <div className="personalization-label">字号大小</div>
              <div className="font-size-value" id="fontSizeValue">
                {(personalizationDraft.size / 10).toFixed(1)}rem
              </div>
              <input
                type="range"
                className="font-size-slider"
                id="fontSizeSlider"
                min={16}
                max={40}
                step={2}
                value={personalizationDraft.size}
                onChange={(e) => setPersonalizationDraft((d) => ({ ...d, size: Number(e.target.value) }))}
              />
              <div className="font-size-marks">
                <span>小</span><span>中</span><span>大</span><span>超大</span>
              </div>
            </div>

            <div className="personalization-section">
              <div className="personalization-label">输入框样式</div>
              <div className="input-style-options">
                {(
                  [
                    ["box", "▢", "方框"],
                    ["underline", "▁", "横线"],
                  ] as Array<[DictationInputSettings["inputStyle"], string, string]>
                ).map(([style, glyph, text]) => (
                  <button
                    key={style}
                    type="button"
                    className={`input-style-btn${personalizationDraft.inputStyle === style ? " active" : ""}`}
                    data-style={style}
                    onClick={() => setPersonalizationDraft((d) => ({ ...d, inputStyle: style }))}
                  >
                    <span className="style-icon">{glyph}</span>
                    <span>{text}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="personalization-section">
              <div className="personalization-label">预览效果</div>
              {/*
 `input-style-underline` 与 `input-style-box` 两个类必须互斥（切换时一加一减），
                只加不减会让方框模式被横线模式的规则覆盖。
              */}
              <div
                className={`personalization-preview${personalizationDraft.inputStyle === "underline" ? " input-style-underline" : " input-style-box"}`}
                id="previewArea"
              >
                <div className="preview-input-wrapper">
                  <input
                    className="preview-input"
                    id="previewInput"
                    readOnly
                    value="Hello"
                    style={{
                      fontFamily: DICTATION_FONT_OPTIONS[personalizationDraft.font],
                      fontSize: `${(personalizationDraft.size / 10).toFixed(1)}rem`,
                    }}
                  />
                </div>
              </div>
            </div>
          </div>
          <div className="personalization-modal-footer">
            <button
              type="button"
              className="personalization-reset-btn"
              id="resetPersonalization"
 // 只改草稿 + 刷新界面，不写盘 —— 写盘要等「应用设置」
              onClick={() => setPersonalizationDraft(DEFAULT_DICTATION_INPUT_SETTINGS)}
            >
              恢复默认
            </button>
            <button
              type="button"
              className="personalization-apply-btn"
              id="applyPersonalization"
              onClick={() => {
                setPersonalization(personalizationDraft)
                saveDictationInputSettings(personalizationDraft)
                setPersonalizationOpen(false)
                toast.info("已应用输入框个性化设置", { duration: 2000 })
              }}
            >
              应用设置
            </button>
          </div>
        </div>
      </div>

 {/* 「更多设置」模态框 —— 与个性化设置并列的独立模态框 */}
      {/*
        点遮罩关闭：只有 `e.target === e.currentTarget` 才算「点在空白处」。
        面板内部的事件也会冒泡上来，不判这一下，点任何一行开关都会顺手把面板关掉。
        写法与上面的个性化设置一致（它一直就是这么做的）。
      */}
      <FeedbackModal
        open={feedbackOpen}
        onClose={() => setFeedbackOpen(false)}
        context={feedbackSuffix || undefined}
      />
    </div>
  )
}

/** 「更多设置」里的一行：左侧标签 + 提示，右侧控件 */
function MoreSettingsRow({
  label, hint, control, children,
}: {
  label: string
  hint: string
  control?: ReactNode
  children?: ReactNode
}) {
  return (
    <div className="more-settings-row">
      <div className="more-settings-row-main">
        <div className="more-settings-row-label">{label}</div>
        <div className="more-settings-row-hint">{hint}</div>
      </div>
      {control ?? children}
    </div>
  )
}

/**
 * 开关是 `button.more-settings-toggle-btn[data-on]`，文案为
 * 「已开启」/「已关闭」，选中态完全由 `[data-on="true"]` 的 CSS 决定。
 */
function MoreSettingsToggle({
  id, on, onChange,
}: {
  id: string
  on: boolean
  onChange: (next: boolean) => void
}) {
  return (
    <button
      type="button"
      className="more-settings-toggle-btn"
       role="switch"
       aria-checked={on}
      id={id}
      data-on={on}
      onClick={() => onChange(!on)}
    >
      {on ? "已开启" : "已关闭"}
    </button>
  )
}

// ─── 子组件 ──────────────────────────────────────────────────────────────────

/*
 * 早先这里有 `switchText(from, to)` 与 `ModeIcon(mode)` 两个私有小函数。
 * 它们（连同模式下拉和切换确认弹窗）都随 `ModeSwitcher` 一起提成了共用组件：
 * 非听写模式也必须能切回听写，否则用户切过去就回不来了。
 * 文案仍复用 `practice-mode.ts` 的 `switchModeConfirmText` —— 早先这里把来源
 * 模式写死成「听写模式」，一旦四种模式都能进，对「从拼图切到学习」这种路径
 * 就会撒谎（文案必须按当前模式动态取名）。
 */

/**
 * 设置面板的一张信息卡，结构为 `div.info-card > .ic-left > (.ic-label +
 * .ic-value#xxxDisplay) + .ic-icon`。
 *
 * `status` 的取值：`ok`/`off`/`muted`/`purple`/`cyan`，另外加了一个
 * `plain` 表示不带状态类（「界面模式」「发音偏好」「自动播放次数」三张卡
 * 都会用到）。`.status-off` / `.status-muted` 在参考 CSS 里没有基础规则
 * （grep 计数 0），颜色只靠内联样式给出 —— 我们这里显式带上内联色保持一致。
 */
function InfoCard({
  id, title, label, value, valueId, status, valueColor, icon, iconId, onClick,
}: {
  id: string
  title: string
  label: string
  value: string
 /** 这几张卡的值 id 并不等于 `${id去掉Card}Display`：
   *  `soundCard→kbdSoundDisplay`、`loopCard→loopDisplayValue`、
   *  `voiceCard→voiceDisplayShort`。做成显式参数比推导更忠实。 */
  valueId: string
  status: "ok" | "off" | "muted" | "purple" | "cyan" | "plain"
 /** `#loopDisplayValue` 需要单独写内联色：
   *  手动播放时 `style.color = '#ef4444'`，否则清空。 */
  valueColor?: string
  icon: ReactNode
 /** 只有 themeCard / immersiveCard 的图标写了 id。 */
  iconId?: string
  onClick: (e: React.MouseEvent<HTMLDivElement>) => void
}) {
  const statusClass = status === "plain" ? "" : ` status-${status}`
  const inlineColor = valueColor
    ? { color: valueColor }
    : status === "ok"
      ? { color: "var(--neon-green, #22c55e)" }
      : status === "off" || status === "muted"
        ? { color: "#666" }
        : undefined
  return (
    <div
      className="info-card interactive"
      id={id}
      title={title}
      role="button"
      tabIndex={0}
      onClick={onClick}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault()
          onClick(e as unknown as React.MouseEvent<HTMLDivElement>)
        }
      }}
    >
      <div className="ic-left">
        <span className="ic-label">{label}</span>
        <span className={`ic-value${statusClass}`} id={valueId} style={inlineColor}>
          {value}
        </span>
      </div>
 {/* 只有 themeCard / immersiveCard 的 .ic-icon 写了 id，其余 10 张
          卡的图标没有 id —— 不自己补。 */}
      <div className="ic-icon" id={iconId}>{icon}</div>
    </div>
  )
}

/* ── 设置面板图标（面板用到的 svg 集中在这里） ─────────────────────────── */

function SvgIcon({ children, size = 16 }: { children: ReactNode; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      {children}
    </svg>
  )
}

function IconMoon() {
  return <SvgIcon size={14}><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" /></SvgIcon>
}
function IconExpand() {
  return (
    <SvgIcon size={14}>
      <path d="M15 3h6v6" /><path d="M9 21H3v-6" /><path d="M21 3l-7 7" /><path d="M3 21l7-7" />
    </SvgIcon>
  )
}
function IconMic() {
  return (
    <SvgIcon size={14}>
      <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
      <path d="M19 10v2a7 7 0 0 1-14 0v-2" /><path d="M12 19v4" /><path d="M8 23h8" />
    </SvgIcon>
  )
}
function IconSpeaker() {
  return (
    <SvgIcon size={14}>
      <path d="M11 5L6 9H2v6h4l5 4z" />
      <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
      <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
    </SvgIcon>
  )
}
function IconLoop() {
  return (
    <SvgIcon size={14}>
      <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" /><path d="M3 3v5h5" />
    </SvgIcon>
  )
}
/** 「标点与人名」：两个引号形，示意「按原句显示标点」。 */
function IconQuote() {
  return (
    <SvgIcon size={14}>
      <path d="M8 6H5a1 1 0 0 0-1 1v3a1 1 0 0 0 1 1h3V6z" />
      <path d="M8 6c0 5-1 7-3 8" />
      <path d="M18 6h-3a1 1 0 0 0-1 1v3a1 1 0 0 0 1 1h3V6z" />
      <path d="M18 6c0 5-1 7-3 8" />
    </SvgIcon>
  )
}
function IconImage() {
  return (
    <SvgIcon size={14}>
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <circle cx="8.5" cy="8.5" r="1.5" /><path d="M21 15l-5-5L5 21" />
    </SvgIcon>
  )
}
function IconChevronRight() {
  return <SvgIcon size={14}><path d="M9 18l6-6-6-6" /></SvgIcon>
}
function IconChevronLeft() {
  return <SvgIcon size={14}><path d="M15 18l-6-6 6-6" /></SvgIcon>
}
/**
 * 显示答案：上箭头。2026-11 用户要求「显示答案上箭头，隐藏答案下箭头」——
 * 底栏贴在页面最下方，答案是从底栏往上翻开的，箭头指翻开的方向；
 * 顺带和快捷键对齐（显示答案的键就是 ↑，见 src/lib/practice-shortcuts.ts）。
 * 底栏按钮的图标只在窄屏/触屏出现（桌面只留文字+键位）。
 */
function IconArrowUp() {
  return (
    <SvgIcon size={14}>
      <path d="M12 19V5" />
      <path d="M5 12l7-7 7 7" />
    </SvgIcon>
  )
}
/** 隐藏答案：下箭头。已摊开的答案收回去，与上箭头互为一对。 */
function IconArrowDown() {
  return (
    <SvgIcon size={14}>
      <path d="M12 5v14" />
      <path d="M19 12l-7 7-7-7" />
    </SvgIcon>
  )
}
function IconStar() {
  return (
    <SvgIcon size={14}>
      <path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01z" />
    </SvgIcon>
  )
}
/** 提交答案：对勾。窄屏下它是这一排里唯一的主 CTA，颜色靠底色区分。 */
function IconCheck() {
  return <SvgIcon size={14}><path d="M20 6L9 17l-5-5" /></SvgIcon>
}
function IconSliders() {
  return (
    <SvgIcon size={14}>
      <path d="M4 21v-7" /><path d="M4 10V3" /><path d="M12 21v-9" /><path d="M12 8V3" />
      <path d="M20 21v-5" /><path d="M20 12V3" /><path d="M1 14h6" /><path d="M9 8h6" /><path d="M17 16h6" />
    </SvgIcon>
  )
}
function IconKeyboard() {
  return (
    <SvgIcon size={14}>
      <rect x="2" y="6" width="20" height="12" rx="2" />
      <path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M8 14h8" />
    </SvgIcon>
  )
}
function IconMore() {
  return (
    <SvgIcon size={14}>
      <circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" /><circle cx="5" cy="12" r="1" />
    </SvgIcon>
  )
}
function IconSun() {
  return (
    <SvgIcon size={14}>
      <circle cx="12" cy="12" r="5" />
      <line x1="12" y1="1" x2="12" y2="3" /><line x1="12" y1="21" x2="12" y2="23" />
      <line x1="4.22" y1="4.22" x2="5.64" y2="5.64" /><line x1="18.36" y1="18.36" x2="19.78" y2="19.78" />
      <line x1="1" y1="12" x2="3" y2="12" /><line x1="21" y1="12" x2="23" y2="12" />
      <line x1="4.22" y1="19.78" x2="5.64" y2="18.36" /><line x1="18.36" y1="5.64" x2="19.78" y2="4.22" />
    </SvgIcon>
  )
}
function IconClose() {
  return (
    <SvgIcon size={18}>
      <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
    </SvgIcon>
  )
}

/**
 * 「学习容器」主体：中文翻译 + 视图切换 + 注音/结构化句子 + 口语评估条。
 *
 * 这套标记在旧代码里被**两处**几乎重复地拼出来：
 *   · `loadCurrentSentence()` 的学习模式分支
 *   · `renderAnswerReviewContent()`（听写/拼图答对后的复习屏）
 * 两者只在三处不同，所以这里用一个组件 + `variant` 承载，而不是抄两份：
 *   1. 外层类名：学习模式按 `targetSentence.length > 80` 追加 `long-content`
 *      复习屏恒为 `learning-container`。
 * ⚠️ `long-content` 没有任何 CSS 规则（`grep -c` 为 0），
 *      纯 DOM 标记 —— 加上它只为结构对比一致，不影响像素。
 *   2. 结构化容器的字号：学习模式写
 *      `calc(1.5rem * var(--dictation-review-font-scale, 1))`，
 *      复习屏写死 `1.5rem`。
 *   3. 底部「下一句预览」：只在听写/拼图模式的复习屏出现
 *      （守卫条件：模式为 `'dictation'` 或 `'puzzle'`），
 *      学习模式**永远没有**（学习模式不自动推进，由用户点下一句）。
 *      这里用 `showNextPreview` 表达，学习模式传 `false`。
 */
function ReviewScreen({
  sentence, nextSentence, currentIndex, total, showNextPreview, autoNext, showAfterSpeaking = true, reviewSpeakingKey = "enter", freeTime, trialAvailable, onClaimTrial,
  structurePreferred, onToggleLearningStructure, onNext,
  variant = "review",
}: {
  sentence: Sentence | null
  nextSentence: Sentence | null
  currentIndex: number
  total: number
  /**
   * 点「下一句预览」里的 Enter 徽标时推进下一句（2026-11 用户要求
   * 「所有端的【即将练习 2/22】后的 Enter 要可以点击」）。
   *
   * 为什么必须传进来而不是在组件内自己跳：换句的状态全在父组件的
   * `goNext` 里（防抖闸门、付费墙、最后一句进完成屏都在那儿）。这里再写一份
   * 就是第二条推进路径 —— 两条路径各自维护，迟早出现「键盘能跳、点不能跳」
   * 或者「点了跳两句」。徽标只负责发出"用户想推进"这一个意图。
   */
  onNext?: () => void
  /** 「更多设置」→「下一句预览」；关掉后复习界面不显示底部下一句提示
 * （默认开）。 */
  showNextPreview: boolean
 /** 设置里的「自动下一句」。开着时不渲染内联口语评估条：门槛是
   *  `!autoNextEnabled`，自动跳转下没有回顾停留时间。 */
  autoNext: boolean
  showAfterSpeaking?: boolean
  reviewSpeakingKey?: "enter" | "space"
  /** 非会员的免费时长状态（会员为 null，底栏时长行不渲染）。 */
  freeTime: FreeTimeInfo | null
  trialAvailable: boolean
  onClaimTrial: () => void
  /**
   * 偏好语法结构视图（2026-11 起默认 true）。
   *
   * 真正渲染什么还要过一道 `hasStructureData` —— 没有结构数据的句子只能显示
   * 单词视图，否则用户看到的是一句「本句暂无语法解析」加一片空白。
   */
  structurePreferred: boolean
  onToggleLearningStructure: () => void
  /** `"learning"` 时对齐 `loadCurrentSentence()` 学习模式分支的三处差异
   *  （见本组件顶部注释），`"review"` 时对齐复习屏。 */
  variant?: "review" | "learning"
}) {
  const hasNext = currentIndex + 1 < total
 // 学习模式的长内容类。阈值 80 是写死的。
  const isLongContent = variant === "learning" && (sentence?.english?.length ?? 0) > 80
 // 注音版延后到空闲时机再换（同步注音在 iPad 上
  // 会阻塞主线程 100–400ms），这里先渲纯文本、下一帧再换 —— 用同一套
  // 「先给内容，再补装饰」的顺序，慢设备上不会白屏。
  //
 // 注意判据是 `segments` 而不是 `words`：只要 `english` 非空，`buildAnnotation`
  // 就会产出 segments，`<div class="annotated-sentence">` 也照常渲染；
  // 词表为空时整句并成一个纯文本段。
  // 只有 `english` 本身为空才会走到纯文本分支。
  // `enableFallback=false`：复习界面结构与原句对不上也照渲。
  /**
   * 成分中文：先看库里 `sentence_structure[].translation`（看过的句子都有），
   * 缺了再向接口要一次 —— 服务端会把结果写回 JSON 列，之后永久命中。
   *
   * 失败一律静默：`buildStructuredAnswer` 内部还有 chunks/words 拼装兜底
   * （实测覆盖 94% 的成分），拿不到 ai 只是少数长短语退化成语法说明。
   *
   * 「先一段文本、马上变成另一段」的修复（2026-10-26 第二版）：
   * 缺翻译的成分在请求回来前会走 chunks/words 逐词拼装兜底（「提前·的·时间」
   * 这种），请求回来又被换成 LLM 的正式翻译（「提前」）—— 读起来像两种翻译
   * 都对，伤信任。修复是**在途期间按住兜底**（hideGuesses），那一格先空着，
   * 等正式翻译一次到位 —— 空着是「还没出」，换字是「刚才那句是错的」。
   *
   * 第一版用 post-paint 的 effect 置 pending 标记，但**首帧渲染发生在 effect
   * 之前**，猜测仍然闪一帧（这正是用户复测仍见「两种翻译」的原因）；第二版把
   * 「要不要按住」改成**渲染期派生**：本句需要请求 且 这句还没结算过结果 ⇒
   * 按住 —— 首帧就正确，不依赖任何 effect 时序。
   *
   * 第三处漏洞（2026-10-26 晚补）：`hideGuesses` 只压住了「猜测」，渲染层还有
   * 一条回落到 `explanation` 的分支 —— 那一格其实**从来不会是空的**，会先显示
   * 语法说明（「这是介词短语，作状语…」），等翻译回来再整行换掉，闪变照旧。
   * 现在同一个 `hideGuesses` 也透传给 `<StructuredAnswerView pendingTranslations>`，
   * 让在途期间渲染空白占位（占位而不删元素，行高不变、不跳）。
   *
   * `{sid, zh}` 记「这份结果属于哪句」：换句后的首帧里，旧句子的结果一律视为
   * null（既不会把上一句的翻译串到这一句，也照常按住），等新句子的请求结算。
   *
   * 结算时**必须**写一个终态：拿到了放 got；没拿到（接口失败/空结果）放 {}。
   * {} 让 hideGuesses 变回 false、兜底照常显示 —— 请求失败时宁可晚一点出
   * 猜测，也不能让那些成分永远空着。
   */
  const [aiZhState, setAiZhState] = useState<{
    sid: string | null
    zh: Record<string, string> | null
  }>({ sid: null, zh: null })
  const structureSid = sentence?.id ?? null
  // 渲染期派生（不是 state）：旧句子的结果对新句一律视为 null，杜绝串句
  const aiStructureZh = aiZhState.sid === structureSid ? aiZhState.zh : null
  const structureRaw = sentence?.sentenceStructure
  const needsAiFetch =
    !!structureSid &&
    structurePreferred &&
    Array.isArray(structureRaw) &&
    structureRaw.length > 0 &&
    !structureRaw.every((c) => (c.translation ?? "").trim() !== "")
  // 首帧即生效：需要请求且还没结算 → 按住猜测兜底（空着等正式翻译一次到位）
  const hideGuesses = needsAiFetch && aiStructureZh === null

  useEffect(() => {
    if (!structureSid || !needsAiFetch) return
    // 这句已结算（拿到结果或确认没有）→ 不再请求；切视图回来也不重发
    if (aiZhState.sid === structureSid && aiZhState.zh !== null) return
    let alive = true
    const sid = structureSid
    fetch(`/api/sentences/${sid}/structure-translations`, { method: "POST" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { translations?: Record<string, string> } | null) => {
        // 卸载后不 setState：换句后旧请求的收尾不该碰到新句子的状态
        if (!alive) return
        const got = j?.translations
        setAiZhState({
          sid,
          zh: got && Object.keys(got).length > 0 ? got : {},
        })
      })
      .catch(() => {
        if (alive) setAiZhState({ sid, zh: {} })
      })
    return () => {
      alive = false
    }
    // needsAiFetch 已覆盖 sentenceStructure / structurePreferred 的变化
  }, [structureSid, needsAiFetch, aiZhState])


  const structure = useDeferredValue(
    buildStructuredAnswer(sentence, "us", false, aiStructureZh, { hideGuesses }),
  )
  const hasStructureData = structure.structured
  /** 真正的显示判据：有结构数据 **且** 用户没把这一句切回单词视图。 */
  const showStructure = hasStructureData && structurePreferred

  /*
    埋点：结构视图**真正渲染出来**的那一句上报一次（每句一次）。
    不能只在「点切换按钮」时上报 —— 2026-11 起结构是默认视图，绝大多数用户
    根本不会点那个按钮，按点击统计会把使用量严重低估，进而得出「没人看语法结构、
    不值得补数据」的错误结论。用 ref 记已上报的句子 id，避免重渲染重复计数。
  */
  const structureTrackedRef = useRef<string | null>(null)
  useEffect(() => {
    if (!showStructure || !structureSid) return
    if (structureTrackedRef.current === structureSid) return
    structureTrackedRef.current = structureSid
    track("structure_viewed", { hasData: true })
  }, [showStructure, structureSid])

  return (
    <div className={`learning-container${isLongContent ? " long-content" : ""}`}>
      <div className="learning-chinese">{sentence?.chinese || "（无中文翻译）"}</div>

      {/*
 语法结构 / 单词视图切换按钮。只有**有结构数据**时才渲染它
        （`if (hasStructureData)`），且文案与图标随当前状态翻转：
        结构视图（2026-11 起的默认）→「切换到单词视图」+ 列表图标；
        单词视图 →「查看语法结构」+ 宫格图标。
        居中靠 inline style，因为参考 CSS 里**没有** `.view-switch-container` 规则
        （grep 计数 0，只有 JS 里出现）。
      */}
      {!hasStructureData && (
        /*
          没有结构数据时，原来这里什么都不渲染 —— 用户看到的是"没有切换按钮"的界面，
          会以为功能坏了。其实是这句在库里没有 sentence_structure
          （分级阅读这类课时覆盖率接近 0，全库 34%）。
          给一句说明，把"没数据"和"按钮没了"区分开。
        */
        <div
          className="view-switch-container"
          style={{ display: "flex", justifyContent: "center", marginBottom: 6 }}
        >
          <span style={{ fontSize: 12, opacity: 0.55 }}>本句暂无语法解析</span>
        </div>
      )}

      {hasStructureData && (
        <div className="view-switch-container" style={{ display: "flex", justifyContent: "center", marginBottom: 6 }}>
          <button
            type="button"
            className="skip-fragment-btn"
            style={{ fontSize: 12, padding: "4px 12px", display: "inline-flex", alignItems: "center" }}
            onClick={onToggleLearningStructure}
          >
            <svg
              viewBox="0 0 24 24"
              width="14"
              height="14"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              style={{ marginRight: 4, marginBottom: 1 }}
            >
              {showStructure ? (
                <path d="M4 6h16M4 12h16M4 18h7" />
              ) : (
                <>
                  <rect x="3" y="3" width="7" height="7" />
                  <rect x="14" y="3" width="7" height="7" />
                  <rect x="14" y="14" width="7" height="7" />
                  <rect x="3" y="14" width="7" height="7" />
                </>
              )}
            </svg>
            {showStructure ? "切换到单词视图" : "查看语法结构"}
          </button>
        </div>
      )}

      {/*
        主体：结构模式下换成 `.structure-view-wrapper` 里的结构化答案。
 结构模式时**完全替换**掉注音视图，不是并列显示。
        外层 inline style 的 margin 两处一致（12px 0），字号则按 variant 分开：
        复习屏写死 `1.5rem`，学习模式带字号变量
        `calc(1.5rem * var(--dictation-review-font-scale, 1))`
        —— 学习模式跟着「设置 → 字号」缩放，复习屏不跟。这不是笔误。
      */}
      {showStructure ? (
        <div
          className="structure-view-wrapper"
          style={{
            fontSize: variant === "learning" ? "calc(1.5rem * var(--dictation-review-font-scale, 1))" : "1.5rem",
            margin: "12px 0",
          }}
        >
          {/*
            复习屏不做聚焦高亮 —— 那时输入框已经不存在了（status === "review"），
 没有 focus 事件可挂。highlightAnswerWord 虽然在复习屏
            也能生效（它只找 `.answer-reveal-panel.show`），但复习屏里那个
            浮层是收起的，实际永远不触发。

            `pendingTranslations` 与上面的 `hideGuesses` 是**同一份判断**，
            不新增状态：在途期间连「语法说明回落」也一并按住（否则渲染层会把
            `explanation`（「这是介词短语，作状语…」）填进那一格，等翻译回来
            再换掉，就是用户复测仍看到的那个闪变）。
          */}
          <StructuredAnswerView answer={structure} pendingTranslations={hideGuesses} />
        </div>
      ) : (
        <AnnotatedSentence sentence={sentence} />
      )}

      {/*
 内联口语评估入口。门槛：
        `!autoNextEnabled && practiceMode !== 'speaking'`。第一个条件由设置里的
        「自动下一句」决定 —— 开了自动跳转就没有回顾屏停留时间，这条自然不该
        出现。第二个条件在这个组件里**结构上已经满足**：本组件只在
        `status === "review"` 时渲染，而口语模式永远不进 review 态
        （`handleSpeakingAdvance` 只在 `input` / `complete` 之间切），
        所以不必再判一次 mode。
      */}
      {!autoNext && showAfterSpeaking && sentence && (
        <InlineSpeakingBar
          text={sentence.english}
          sentenceId={sentence.id}
          triggerKey={reviewSpeakingKey}
        />
      )}

      {/*
        AI 句子讲解：仅复习屏（variant="review"）且未开自动下一句时出现。
        门控多一道 variant 判断是因为 ReviewScreen 同时服务学习模式
        （variant="learning"，:2908 调用点）—— spec 限定只在复习屏给入口。
        key=sentence.id：句子切换即重置面板状态，每句独立请求/缓存。
      */}
      {SHOW_AI_EXPLAIN && variant === "review" && !autoNext && sentence && (
        <SentenceExplainPanel key={sentence.id} english={sentence.english} />
      )}

      {/*
        单词卡：点击提示浮层/复习屏里的 `.clickable-word` 弹出。
 提示浮层监听的是 document 上的全局 click，
        所以这里渲染位置无所谓 —— 它自己 portal 到 `.practice-shell`
        （不能挂 body：抽取后的样式都收敛在 `.practice-shell` 下）。
        挂载点必须在本组件内，以便拿到当前句的 id 去收藏。
      */}
      <WordDetailCard sentenceId={sentence?.id} words={sentence?.words} />



      {(freeTime || trialAvailable) && (
        <div
          className="view-switch-container"
          style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 6 }}
        >
          {/*
            非会员的免费时长倒计时已上移到顶栏第三层（.header-meta）常驻展示
            —— 原先是这里一行 12px 小字，太不显眼。这里只保留转化入口
            （领取体验 / 开通会员）。
          */}
          {trialAvailable ? (
            <button type="button" className="skip-fragment-btn" onClick={onClaimTrial}>
              领取 {TRIAL_DAYS} 天体验会员
            </button>
          ) : (
            <a className="skip-fragment-btn" href="/home/membership">
              开通会员，不限练习时长
            </a>
          )}
        </div>
      )}

      {/*
 `.grammar-info` 整块只在 `grammarNotes` 存在时才拼出来
        （`if (grammarTags.length > 0)`），标签来自
        `grammarNotes.Tense/Structure/Points`。我们的 `sentences` 表没有
 对应的语法列，所以这里保持「整块不渲染」——与无语法数据时
 的行为一致。此前硬编码的 `答案` 标签是发明出来的，从未被
        `grammarTags.push` 推入（只有那三个来源）。
      */}

      {hasNext && showNextPreview && (
        <div style={{ display: "flex", justifyContent: "center", width: "100%" }}>
          {/*
 三处易漏：
            - `data-next-index` 是 0 基下标（`currentSentenceIndex + 1`），
              而 `.nsp-label` 里的数字是 1 基（`currentSentenceIndex + 2`）。
            - `.nsp-enter-hint` 同时有 `title` 和 `aria-label`（同文案）。
            - 有 nextSentence 但没有中文时是「（无中文翻译）」，
              只有 nextSentence 整个缺失才是「下一句数据准备中...」。
          */}
          <div
            className={`next-sentence-preview${nextSentence ? " is-ready" : ""}`}
            data-next-index={currentIndex + 1}
          >
            <div className="nsp-header">
              <span className="nsp-indicator" />
              <span className="nsp-label">即将练习 {currentIndex + 2}/{total}</span>
            </div>
            <div className="nsp-content">
              {nextSentence
                ? (nextSentence.chinese || "（无中文翻译）")
                : "下一句数据准备中..."}
            </div>
            {/*
              徽标本身可点（2026-11 用户要求：「所有端的【即将练习 2/22】后的
              Enter 要可以点击」）。

              为什么它以前只是 <span>：那时它是纯提示，告诉用户"这里有个 ↵ 可以按"。
              但触屏设备没有 Enter 键 —— 手机上这枚徽标是**唯一**看得见"可以进入
              下一句"的入口，却不能点，等于在手机上给了一个按不动的指示。
              改成 <button> 之后三端一致：能看到的就能点。

              `type="button"` 是必须的：练习页可能嵌在表单结构里，默认 submit
              会顺带触发表单提交。

              `disabled={!nextSentence}` 对应旧 `title` 里「下一句数据准备中，
              暂不可跳转」那句 —— 文案与行为必须一致，否则点了没反应看起来像坏了。
              也要挡 `!onNext`：没有推进回调时（理论上不该出现）不要渲染成可点。
            */}
            <button
              type="button"
              className="nsp-enter-hint"
              onClick={onNext}
              disabled={!nextSentence || !onNext}
              title={nextSentence ? (reviewSpeakingKey === "space" ? "按 Enter 进入下一句（已准备就绪）" : "按空格进入下一句（已准备就绪）") : "下一句数据准备中，暂不可跳转"}
              aria-label={nextSentence ? (reviewSpeakingKey === "space" ? "按 Enter 进入下一句" : "按空格进入下一句") : "下一句数据准备中"}
            >
              {reviewSpeakingKey === "space" ? <>Enter <span aria-hidden="true">↵</span></> : <>空格 <span aria-hidden="true">␣</span></>}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

function CompletionScreen({
  sentenceCount, elapsedMinutes, accuracy, round, nextLesson, completionConfetti = true, onNextLesson, onBack,
}: {
  sentenceCount: number
  elapsedMinutes: number
  accuracy: number
  /** 这是第几次练完本课（服务端 completed_rounds）；0 = 没拿到，不显示。 */
  round: number
  nextLesson: { id: string; title?: string } | null
  completionConfetti?: boolean
  onNextLesson: () => void
  onBack: () => void
}) {
  /**
 * 课节完成烟花。
   *
 * 顺序是：先 `currentAudio.pause()` + `currentAudio = null` +
   * `stopAudioVisualizer()` + 退出答案复习模式，**然后**才
   * `triggerCompletionFireworks()`，最后播完成音效。这里同样先掐掉语音，
   * 免得 TTS 拖着「答案复习」的尾音把庆祝盖过去。
   *
 * 注意**不受「答对烟花效果」开关控制**：`triggerCompletionFireworks()`
   * 开头只判 `typeof confetti !== 'function'`，压根不读 `confettiEffectEnabled`
   * —— 那个开关只 gate 答对时的那一发（`createCanvasConfettiEffect`）。
   * 所以这里不要传 `confetti` 进来。
   */
  useEffect(() => {
    stopSpeaking()
    if (!completionConfetti) return
    const stop = startCompletionFireworks(6000)
    return () => {
      stop()
      // 画布是模块级单例、挂在 document.body 上，离开完成屏必须回收，
      // 否则残留的粒子会飘到下一句练习上面。
      resetConfetti()
    }
  }, [completionConfetti])

  return (
    <div className="celebration-container">
      <div className="celebration-icon">🎉</div>
      <div className="celebration-title">恭喜完成！</div>
      <div className="celebration-message">
        太棒了！你已经完成该课节的所有练习！
        <br />
        继续保持这样的学习热情！
      </div>
      {/*
        「已练 N 次」的完成页回声：次数在课程详情页也显示，但用户最想知道
        「我又练了一遍」的瞬间是这里。至少第 2 次才显示 —— 第一次练完
        说「这是你第 1 次完成本课」像废话。
      */}
      {round > 1 && (
        <div className="celebration-round">这是你第 {round} 次完成本课</div>
      )}
      <div className="celebration-stats">
        <div className="celebration-stat-item">
          <div className="stat-number">{sentenceCount}</div>
          <div className="stat-label">完成句子</div>
        </div>
        <div className="celebration-stat-item">
          <div className="stat-number">{elapsedMinutes}</div>
          <div className="stat-label">用时(分钟)</div>
        </div>
        <div className="celebration-stat-item">
          <div className="stat-number">{accuracy}%</div>
          <div className="stat-label">准确率</div>
        </div>
      </div>
      <div className="celebration-buttons">
        {nextLesson && (
          <button type="button" className="celebration-button next-lesson-btn" onClick={onNextLesson}>
            <span className="btn-icon">▶</span>
            <div className="btn-text">
              <span className="btn-title">继续下一课</span>
              <span className="btn-subtitle">{nextLesson.title}</span>
            </div>
          </button>
        )}
        <button type="button" className="celebration-button secondary-btn" onClick={onBack}>
          返回课程
        </button>
      </div>
      <div className="celebration-shortcuts-hint">
        {nextLesson && <span><kbd>Enter</kbd> 下一课</span>}
        <span><kbd>Space</kbd> 返回课程</span>
      </div>
    </div>
  )
}

function CenteredNotice({ title, hint, onBack }: { title: string; hint?: string; onBack?: () => void }) {
  return (
    <div className="practice-shell" data-theme="light">
      <div className="cyber-interface">
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", height: "100dvh", gap: 8 }}>
          <p style={{ fontSize: 14, fontWeight: 500 }}>{title}</p>
          {hint && <p style={{ fontSize: 12, opacity: 0.7 }}>{hint}</p>}
          {onBack && (
            <button type="button" className="dock-btn" onClick={onBack} style={{ marginTop: 8 }}>
              返回课程
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
