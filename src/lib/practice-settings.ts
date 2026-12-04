/**
 * 练习页设置数据层 —— 一比一对应 typlingo 的 `typlingo_practice_settings`。
 *
 * 为什么单开一份而不是复用 practice.css 那套 state：typlingo 的设置面板是
 * 「一个对象 + 四个 tab」的形态（外观 / 音频 / 练习 / 快捷键），开关、下拉、
 * 滑杆的取值全部落在这一个对象里、一次写盘。TypeNow 原来的设置是十几个独立
 * key（`practice_theme` / `sfx` / `personalization` …），在这里做一层归一化，
 * 面板只认这一个对象，需要联动老 key 的地方由调用方在 onChange 里转写。
 *
 * 存储 key 用 `tn_practice_settings`（不沿用 typlingo 的 key —— 同源部署时
 * 两边会互相覆盖）。
 */

/**
 * 练习页只有明 / 暗两种主题，且**唯一来源**是 `practice_theme`（见 practice-prefs）。
 *
 * 这里曾经还有一个 `PracticeThemeId`（四档：浅色标准 / 浅色纯白 / 深色标准 /
 * 深色纯黑）挂在 `PracticeSettings.theme` 上，于是同一个「练习页是深还是浅」
 * 有两份状态：`DEFAULT_PRACTICE_SETTINGS.theme = "light"` 与 `practice_theme`
 * 缺省 `"dark"`。两者不一致的直接后果是**练习页默认进去是黑的、设置面板却是
 * 浅色的**（面板读 settings.theme，壳读 practice_theme）。2026-11 用户拍板：
 * 只留两个主题、只留一个来源，四档与 `theme` 字段一并删除。
 */
export type VoiceTypeId = "male" | "female"
export type FontFamilyId =
  | "modern"
  | "quicksand"
  | "playfair"
  | "lora"
  | "mulish"
  | "fredoka"
  | "poppins"
  | "classic"
export type InputStyleId = "underline" | "box"
export type CompactLayoutId = "auto" | "compact" | "wide"
export type CorrectDisplayModeId = "concise" | "rich"
export type KeyboardSoundId = "sound1" | "sound2" | "sound3" | "sound4"
export type SuccessSoundId = "bingo" | "classic" | "meow"
export type ErrorSoundId = "ripple" | "soft"
export type QuestionSoundId = "next" | "ding"
export type PracticeInputMode = "auto" | "soft" | "hardware"
export type ListeningChapterEndId = "stop" | "loop" | "next"
export type AccentColorId = "default" | "ocean" | "emerald" | "violet" | "amber"
export type ConfettiStyleId = "classic" | "burst" | "party" | "sparkle"
export type VisualizerStyleId = "bars" | "wave" | "dots"
export type SyntaxColorSchemeId = "vivid" | "soft" | "mono"

/** 视频跟练的画面位置：沉浸居中 / 画面在左 / 画面在右（练习区占另一侧）。 */
export type VideoLayoutId = "center" | "left" | "right"
/** 答案回顾页的口语评估快捷键：enter = Enter 评估 / 空格下一句；space = 空格评估 / Enter 下一句。 */
export type ReviewSpeakingKeyId = "enter" | "space"

export interface PracticeSettings {
  voiceType: VoiceTypeId
  autoPlayAudioEnabled: boolean
  speechRate: number
  keyboardSoundEnabled: boolean
  keyboardSoundId: KeyboardSoundId
  keyboardSoundVolume: number
  successSoundEnabled: boolean
  successSoundId: SuccessSoundId
  successSoundVolume: number
  errorSoundEnabled: boolean
  errorSoundId: ErrorSoundId
  errorSoundVolume: number
  recordStartSoundEnabled: boolean
  recordStartSoundVolume: number
  questionSoundEnabled: boolean
  questionSoundId: QuestionSoundId
  questionSoundVolume: number
  segmentPracticeEnabled: boolean
  showBlankPhonetic: boolean
  instantWordCheck: boolean
  puzzleAutoAdvance: boolean
  /** 普通练习连续答错达到该次数后自动显示答案；0 = 从不。 */
  autoRevealAfter: number
  /** 平板输入策略：自动、屏幕键盘或外接键盘优先。 */
  practiceInputMode: PracticeInputMode
  /** 外接键盘模式下不主动唤起系统软键盘（浏览器仍可能响应用户主动点击）。 */
  suppressSystemKeyboard: boolean
  /** 使用系统输入法的平板手写，不由 TypeNow 绘制笔画。 */
  tabletHandwritingEnabled: boolean
  /** 外接键盘英文输入：不切换系统输入法，仅抑制软键盘并拦截最终中文输入。 */
  externalKeyboardEnglishOnly: boolean
  showChinese: boolean
  showPhonetics: boolean
  slotPhonetics: boolean
  showCourseImage: boolean
  nextPreview: boolean
  confetti: boolean
  audioVisualizer: boolean
  toolbarDensity: "normal" | "compact"
  courseImageScale: number
  immersiveMode: boolean
  immersiveHideFooter: boolean
  immersiveHideSegment: boolean
  immersiveHideModeSwitch: boolean
  fontFamily: FontFamilyId
  fontSize: number
  chineseFontSize: number
  inputStyle: InputStyleId
  correctDisplayMode: CorrectDisplayModeId
  compactLayout: CompactLayoutId
  greenScreenSafe: boolean
  /** 听力：一句读完自动切到下一题（仅切题，不记为答对）。 */
  listeningAutoNext: boolean
  /** 听力：一章读完后的行为（结束朗读 / 循环本章 / 进入下一章）。 */
  listeningChapterEnd: ListeningChapterEndId
  /** 口语评测结束后自动播放原音。 */
  speakingAutoPlay: boolean
  /** 口语评测结束提示音。 */
  speakingEndSoundEnabled: boolean
  /** 录音增强（开启麦克风自动增益与降噪，与评分输入分离）。 */
  recordingEnhance: boolean
  /** 答题后回顾屏展示口语评测入口。 */
  showAfterSpeaking: boolean
  /** 答案回顾屏口语评估快捷键（enter = Enter 评估 / 空格下一句；space = 空格评估 / Enter 下一句）。 */
  reviewSpeakingKey: ReviewSpeakingKeyId
  /** 页面配色方案。 */
  accentColor: AccentColorId
  /** 语法词性字号倍率（1 = 默认）。 */
  syntaxFontScale: number
  /** 语法词性色彩亮度（1 = 默认）。 */
  syntaxBrightness: number
  /** 语法词性配色方案：鲜艳 / 柔和 / 单色（只调饱和度，不改色相，绿幕安全）。 */
  syntaxColorScheme: SyntaxColorSchemeId
  /** 学习模式隐藏答案时的模糊程度（px）。 */
  answerBlur: number
  /** 「显示答案」浮层与复习页答案的字号倍率（1 = 跟随输入字号，不额外缩放）。 */
  answerRevealScale: number
  /** 「显示答案」浮层与复习页答案的文字颜色（空串 = 跟随主题）。 */
  answerRevealColor: string
  /** 答题正确特效类型。 */
  confettiStyle: ConfettiStyleId
  /** 课程完成特效开关。 */
  completionConfetti: boolean
  /** 自定义答题高亮颜色（空串表示默认主题色）。 */
  customAnswerColor: string
  /** 自定义练习页字体颜色（空串表示默认主题色）。 */
  customTextColor: string
  /** 自定义练习页背景颜色（空串表示默认主题色）。 */
  customBgColor: string
  /** 录音时声纹样式。 */
  recordVisualizerStyle: VisualizerStyleId
  /** 朗读时声纹样式。 */
  speakVisualizerStyle: VisualizerStyleId

  /* ── 视频跟练（2026-11 用户要求，设置面板与句子页统一） ────────────────
   *
   * 这些字段全部集中在 `tn_practice_settings` 一个键里：视频页不再是另一套
   * 皮肤，用户在两页之间切换时同一项设置只能有一个值。默认值一律对齐改造前
   * 的实际行为（句间停顿 0、答对后自动走、空格跳格、居中布局、HUD 全开），
   * 所以老用户升级后观感不变。
   */
  /** 上一句结束到下一句开始的静默时长（秒），0 = 立即。 */
  videoPauseAfter: number
  /** 答对后停留多久再走（秒），0 = 手动（停在结果上，等用户按 → / 下一句）。 */
  videoAfterCorrect: number
  /** 同一句连续提交答错几次后自动展开答案，0 = 从不。 */
  videoAutoRevealAfter: number
  /** 判分：忽略大小写。默认开（改造前就是 toLowerCase 后比较）。 */
  videoIgnoreCase: boolean
  /** 判分：撇号可省（don't = dont）。默认关，保持改造前的严格口径。 */
  videoApostropheOptional: boolean
  /** 判分：忽略首尾标点。默认开（改造前 normalizeWord 就会裁掉首尾标点）。 */
  videoIgnorePunctuation: boolean
  /** 判分：连字符可省（well-known = wellknown）。默认关。 */
  videoHyphenTolerant: boolean
  /** 空格行为：true = 空格直接提交整句；false = 空格跳格、Enter 提交（现状）。 */
  videoSpaceSubmits: boolean
  videoLayout: VideoLayoutId
  /** 左右分栏时画面占的百分比（其余给练习区）。 */
  videoShare: number
  /** 遮挡原片硬字幕的遮罩。 */
  videoMaskEnabled: boolean
  /** 遮罩顶边距画面顶部的百分比。 */
  videoMaskTop: number
  /** 遮罩高度占画面的百分比。 */
  videoMaskHeight: number
  /** 底部 HUD 四块的开关。 */
  videoHudTime: boolean
  videoHudStudy: boolean
  videoHudCombo: boolean
  videoHudCounter: boolean
  /** 明暗跟随系统（面板里与「深色 / 浅色」并列的第三档）。 */
  followSystemTheme: boolean
  /** 播放倍速 / 复读次数 / 字幕开关：2026-11 起全局化，不再按课时存。 */
  videoRate: number
  videoRepeat: number
  videoSubsEn: boolean
  videoSubsZh: boolean
  videoSubsPhonetic: boolean
  videoSubsPos: boolean
  videoSubsDefinition: boolean
  /** 是否已把旧的按课时偏好（anim_rate_* / anim_subs_*）迁移到上面这些全局字段。 */
  videoPrefsMigrated: boolean
}

/* ── 选项表 ──────────────────────────────────────────────────────────────── */

export interface ChoiceOption<T extends string> {
  id: T
  label: string
}

/** 输入框字体。每款都带一个 `Aa` 样本，按钮里按自己的字族渲染。 */
export const FONT_OPTIONS: Array<
  ChoiceOption<FontFamilyId> & { family: string; weight: number; sample: string }
> = [
  { id: "modern", label: "现代无衬线", family: "'Inter', 'Noto Sans SC', sans-serif", weight: 500, sample: "Aa" },
  { id: "quicksand", label: "流沙无衬线", family: "'Quicksand', 'Noto Sans SC', sans-serif", weight: 500, sample: "Aa" },
  { id: "playfair", label: "高对比衬线", family: "'Playfair Display', 'Noto Serif SC', serif", weight: 600, sample: "Aa" },
  { id: "lora", label: "阅读衬线", family: "'Lora', 'Noto Serif SC', serif", weight: 400, sample: "Aa" },
  { id: "mulish", label: "柔和无衬线", family: "'Mulish', 'Noto Sans SC', sans-serif", weight: 600, sample: "Aa" },
  { id: "fredoka", label: "圆角无衬线", family: "'Fredoka', 'Noto Sans SC', sans-serif", weight: 400, sample: "Aa" },
  { id: "poppins", label: "无衬线加粗", family: "'Poppins', 'Noto Sans SC', sans-serif", weight: 700, sample: "Aa" },
  { id: "classic", label: "古典优雅", family: "'Merriweather', 'Noto Serif SC', serif", weight: 700, sample: "Aa" },
]

export const INPUT_STYLE_OPTIONS: Array<ChoiceOption<InputStyleId>> = [
  { id: "underline", label: "横线" },
  { id: "box", label: "方框" },
]

export const COMPACT_LAYOUT_OPTIONS: Array<ChoiceOption<CompactLayoutId>> = [
  { id: "auto", label: "自动" },
  { id: "compact", label: "手机布局" },
  { id: "wide", label: "宽屏布局" },
]

export const CORRECT_DISPLAY_OPTIONS: Array<ChoiceOption<CorrectDisplayModeId>> = [
  { id: "concise", label: "简洁模式" },
  { id: "rich", label: "丰富模式" },
]

export const VOICE_OPTIONS: Array<ChoiceOption<VoiceTypeId>> = [
  { id: "male", label: "男声" },
  { id: "female", label: "女声" },
]

/**
 * 朗读语速。
 *
 * 原站只认 0.75/0.9/1/1.1/1.25 五档；2026-11 用户要求「最高 2X」，
 * 补上 1.5/2 —— 有道 TTS 的 speed 与浏览器 speechSynthesis.rate 都能到 2，
 * 再高会明显失真，所以上限就是 2。别的值一律回落默认 1。
 */
export const SPEECH_RATES = [0.75, 0.9, 1, 1.1, 1.25, 1.5, 2] as const

export const KEYBOARD_SOUND_OPTIONS: Array<ChoiceOption<KeyboardSoundId>> = [
  { id: "sound1", label: "嘀嗒" },
  { id: "sound2", label: "青轴" },
  { id: "sound3", label: "轻音" },
  { id: "sound4", label: "清脆" },
]

export const SUCCESS_SOUND_OPTIONS: Array<ChoiceOption<SuccessSoundId>> = [
  { id: "bingo", label: "Bingo" },
  { id: "classic", label: "经典" },
  { id: "meow", label: "喵~ 彩蛋" },
]

export const ERROR_SOUND_OPTIONS: Array<ChoiceOption<ErrorSoundId>> = [
  { id: "ripple", label: "涟漪" },
  { id: "soft", label: "轻柔" },
]

export const QUESTION_SOUND_OPTIONS: Array<ChoiceOption<QuestionSoundId>> = [
  { id: "next", label: "风铃" },
  { id: "ding", label: "叮铃" },
]

export const LISTENING_CHAPTER_END_OPTIONS: Array<ChoiceOption<ListeningChapterEndId>> = [
  { id: "stop", label: "结束朗读" },
  { id: "loop", label: "循环本章" },
  { id: "next", label: "进入下一章" },
]

export const REVIEW_SPEAKING_KEY_OPTIONS: Array<ChoiceOption<ReviewSpeakingKeyId>> = [
  { id: "enter", label: "Enter 评估 · 空格下一句" },
  { id: "space", label: "空格评估 · Enter 下一句" },
]

export const ACCENT_COLOR_OPTIONS: Array<ChoiceOption<AccentColorId> & { swatch: string }> = [
  { id: "default", label: "默认品牌蓝", swatch: "#2563eb" },
  { id: "ocean", label: "海湾蓝", swatch: "#0ea5e9" },
  { id: "emerald", label: "松石绿", swatch: "#10b981" },
  { id: "violet", label: "星云紫", swatch: "#8b5cf6" },
  { id: "amber", label: "琥珀橙", swatch: "#f59e0b" },
]

export const CONFETTI_STYLE_OPTIONS: Array<ChoiceOption<ConfettiStyleId> & { icon: string }> = [
  { id: "classic", label: "经典彩带", icon: "🎊" },
  { id: "burst", label: "礼花连放", icon: "🎆" },
  { id: "party", label: "双侧礼炮", icon: "🎉" },
  { id: "sparkle", label: "星光闪烁", icon: "✨" },
]

export const VISUALIZER_STYLE_OPTIONS: Array<ChoiceOption<VisualizerStyleId>> = [
  { id: "bars", label: "默认竖条" },
  { id: "wave", label: "柔和波浪" },
  { id: "dots", label: "律动圆点" },
]

export const SYNTAX_COLOR_SCHEME_OPTIONS: Array<ChoiceOption<SyntaxColorSchemeId> & { saturate: number }> = [
  { id: "vivid", label: "鲜艳彩色", saturate: 1 },
  { id: "soft", label: "柔和淡彩", saturate: 0.5 },
  { id: "mono", label: "单色素雅", saturate: 0 },
]

export const CUSTOM_COLOR_PRESETS = [
  "",
  "#ef4444",
  "#f59e0b",
  "#10b981",
  "#0ea5e9",
  "#8b5cf6",
  "#f8fafc",
  "#0f172a",
] as const

/* ── 视频跟练选项 ────────────────────────────────────────────────────────── */

export const VIDEO_LAYOUT_OPTIONS: Array<ChoiceOption<VideoLayoutId>> = [
  { id: "center", label: "沉浸居中" },
  { id: "left", label: "画面在左" },
  { id: "right", label: "画面在右" },
]

/** 与 AnimationPractice 里的 SPEEDS 同一组取值（0.5–2x）。 */
export const VIDEO_SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2] as const
export const VIDEO_REPEATS = [1, 2, 3] as const
/** 句间停顿（秒）。0 保留给「不停」，默认就是它。 */
export const VIDEO_PAUSE_AFTER_OPTIONS = [0, 0.5, 1, 2] as const
/** 答对停留（秒）。0 = 手动，需要用户自己翻下一句。 */
export const VIDEO_AFTER_CORRECT_OPTIONS = [0.5, 1, 2] as const
/** 自动显示答案：0 = 从不，其余为连错次数阈值。 */
export const VIDEO_AUTO_REVEAL_OPTIONS = [0, 1, 2, 3, 4, 5] as const
export const VIDEO_SHARE_OPTIONS = [25, 35, 45, 55] as const

export function videoLayoutLabel(id: VideoLayoutId): string {
  return VIDEO_LAYOUT_OPTIONS.find((o) => o.id === id)?.label ?? "沉浸居中"
}

export function videoPauseAfterLabel(seconds: number): string {
  return seconds > 0 ? `停 ${seconds} 秒` : "不停"
}

export function videoAfterCorrectLabel(seconds: number): string {
  return seconds > 0 ? `停 ${seconds} 秒` : "手动翻句"
}

export function videoAutoRevealLabel(times: number): string {
  return times > 0 ? `连错 ${times} 次后显示` : "从不"
}

/* ── 数值范围 ────────────────────────────────────────────────────────────── */

export const FONT_SIZE_RANGE = { min: 1.5, max: 5, step: 0.5, fallback: 3 }
export const CHINESE_FONT_SIZE_RANGE = { min: 1.25, max: 4, step: 0.25, fallback: 2 }
export const COURSE_IMAGE_SCALE_RANGE = { min: 50, max: 150, step: 5, fallback: 100 }
export const SYNTAX_FONT_SIZE_RANGE = { min: 0.75, max: 1.5, step: 0.05, fallback: 1 }
export const SYNTAX_BRIGHTNESS_RANGE = { min: 0.6, max: 1.4, step: 0.1, fallback: 1 }
/** 学习模式「隐藏答案」时未输入字符的模糊半径（px）；9 = 改造前的固定值。 */
export const ANSWER_BLUR_RANGE = { min: 3, max: 15, step: 1, fallback: 9 }
export const ANSWER_REVEAL_SCALE_RANGE = { min: 0.8, max: 1.6, step: 0.1, fallback: 1 }

/** `courseImageScale` 的「自适应」哨兵值 —— 等于它就显示「自适应」而不是百分比。 */
export const COURSE_IMAGE_SCALE_AUTO = 100

/* ── 默认值 ──────────────────────────────────────────────────────────────── */

export const DEFAULT_PRACTICE_SETTINGS: PracticeSettings = {
  voiceType: "male",
  autoPlayAudioEnabled: true,
  speechRate: 1,
  keyboardSoundEnabled: true,
  keyboardSoundId: "sound1",
  keyboardSoundVolume: 1,
  successSoundEnabled: true,
  successSoundId: "bingo",
  successSoundVolume: 1,
  errorSoundEnabled: true,
  errorSoundId: "ripple",
  errorSoundVolume: 1,
  recordStartSoundEnabled: true,
  recordStartSoundVolume: 0.35,
  questionSoundEnabled: true,
  questionSoundId: "next",
  questionSoundVolume: 1,
  segmentPracticeEnabled: false,
  showBlankPhonetic: false,
  instantWordCheck: false,
  puzzleAutoAdvance: false,
  autoRevealAfter: 0,
  practiceInputMode: "auto",
  suppressSystemKeyboard: false,
  tabletHandwritingEnabled: false,
  externalKeyboardEnglishOnly: false,
  showChinese: true,
  showPhonetics: true,
  slotPhonetics: false,
  showCourseImage: true,
  nextPreview: true,
  confetti: true,
  audioVisualizer: true,
  toolbarDensity: "normal",
  courseImageScale: COURSE_IMAGE_SCALE_AUTO,
  immersiveMode: false,
  immersiveHideFooter: false,
  immersiveHideSegment: false,
  immersiveHideModeSwitch: false,
  fontFamily: "modern",
  fontSize: 3,
  chineseFontSize: 2,
  inputStyle: "underline",
  correctDisplayMode: "concise",
  compactLayout: "auto",
  greenScreenSafe: false,
  listeningAutoNext: false,
  listeningChapterEnd: "stop",
  speakingAutoPlay: true,
  speakingEndSoundEnabled: true,
  recordingEnhance: true,
  showAfterSpeaking: true,
  reviewSpeakingKey: "enter",
  accentColor: "default",
  syntaxFontScale: 1,
  syntaxBrightness: 1,
  syntaxColorScheme: "vivid",
  answerBlur: 9,
  answerRevealScale: 1,
  answerRevealColor: "",
  confettiStyle: "classic",
  completionConfetti: true,
  customAnswerColor: "",
  customTextColor: "",
  customBgColor: "",
  recordVisualizerStyle: "bars",
  speakVisualizerStyle: "bars",
  // 视频跟练：默认值 = 2026-11 改造前的实际行为
  videoPauseAfter: 0,
  videoAfterCorrect: 1,
  videoAutoRevealAfter: 0,
  videoIgnoreCase: true,
  videoApostropheOptional: false,
  videoIgnorePunctuation: true,
  videoHyphenTolerant: false,
  videoSpaceSubmits: false,
  videoLayout: "center",
  videoShare: 35,
  videoMaskEnabled: false,
  videoMaskTop: 82,
  videoMaskHeight: 12,
  videoHudTime: true,
  videoHudStudy: true,
  videoHudCombo: true,
  videoHudCounter: true,
  followSystemTheme: false,
  videoRate: 1,
  videoRepeat: 1,
  videoSubsEn: true,
  videoSubsZh: true,
  videoSubsPhonetic: true,
  videoSubsPos: true,
  videoSubsDefinition: true,
  videoPrefsMigrated: false,
}

/* ── 归一化 ──────────────────────────────────────────────────────────────── */

const IMMERSIVE_KEYS = [
  "immersiveMode",
  "immersiveHideFooter",
  "immersiveHideSegment",
  "immersiveHideModeSwitch",
] as const

const BOOLEAN_KEYS = [
  "autoPlayAudioEnabled",
  "keyboardSoundEnabled",
  "successSoundEnabled",
  "errorSoundEnabled",
  "recordStartSoundEnabled",
  "questionSoundEnabled",
  "segmentPracticeEnabled",
  "showBlankPhonetic",
  "instantWordCheck",
  "puzzleAutoAdvance",
  "suppressSystemKeyboard",
  "tabletHandwritingEnabled",
  "externalKeyboardEnglishOnly",
  "showChinese",
  "showPhonetics",
  "slotPhonetics",
  "showCourseImage",
  "nextPreview",
  "confetti",
  "audioVisualizer",
  "greenScreenSafe",
  "listeningAutoNext",
  "speakingAutoPlay",
  "speakingEndSoundEnabled",
  "recordingEnhance",
  "showAfterSpeaking",
  "completionConfetti",
  "videoIgnoreCase",
  "videoApostropheOptional",
  "videoIgnorePunctuation",
  "videoHyphenTolerant",
  "videoSpaceSubmits",
  "videoMaskEnabled",
  "videoHudTime",
  "videoHudStudy",
  "videoHudCombo",
  "videoHudCounter",
  "followSystemTheme",
  "videoSubsEn",
  "videoSubsZh",
  "videoSubsPhonetic",
  "videoSubsPos",
  "videoSubsDefinition",
  "videoPrefsMigrated",
  ...IMMERSIVE_KEYS,
] as const

const VOLUME_KEYS = [
  "keyboardSoundVolume",
  "successSoundVolume",
  "errorSoundVolume",
  "recordStartSoundVolume",
  "questionSoundVolume",
] as const

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, n))
}

function snap(value: unknown, range: { min: number; max: number; step: number; fallback: number }): number {
  const n = Number(value)
  if (!Number.isFinite(n)) return range.fallback
  const snapped = Math.round((Math.min(range.max, Math.max(range.min, n)) - range.min) / range.step) * range.step + range.min
  // 浮点步进会攒出 2.9999999996 这种尾巴，落盘前收敛到两位小数
  return Math.round(snapped * 100) / 100
}

function pickNumber(value: unknown, options: readonly number[], fallback: number): number {
  const n = Number(value)
  return options.includes(n) ? n : fallback
}

function pickOne<T extends string>(value: unknown, options: Array<{ id: T }>, fallback: T): T {
  const found = options.find((o) => o.id === value)
  return found ? found.id : fallback
}

export function isAutoCourseImageScale(scale: number): boolean {
  return scale === COURSE_IMAGE_SCALE_AUTO
}

/**
 * 把任意来源（localStorage / 老 key / 脏数据）收敛成一份合法设置。
 * 每一项都夹在合法区间内，选项型字段不认识就回落默认 —— 面板据此可以
 * 无条件信任 `settings.xxx` 的取值。
 */
export function normalizePracticeSettings(raw: unknown): PracticeSettings {
  const base = DEFAULT_PRACTICE_SETTINGS
  if (!raw || typeof raw !== "object") return { ...base }
  const input = raw as Record<string, unknown>
  const out: PracticeSettings = { ...base }

  out.voiceType = pickOne(input.voiceType, VOICE_OPTIONS, base.voiceType)
  out.fontFamily = pickOne(input.fontFamily, FONT_OPTIONS, base.fontFamily)
  out.inputStyle = pickOne(input.inputStyle, INPUT_STYLE_OPTIONS, base.inputStyle)
  out.compactLayout = pickOne(input.compactLayout, COMPACT_LAYOUT_OPTIONS, base.compactLayout)
  out.correctDisplayMode = pickOne(input.correctDisplayMode, CORRECT_DISPLAY_OPTIONS, base.correctDisplayMode)
  out.keyboardSoundId = pickOne(input.keyboardSoundId, KEYBOARD_SOUND_OPTIONS, base.keyboardSoundId)
  out.successSoundId = pickOne(input.successSoundId, SUCCESS_SOUND_OPTIONS, base.successSoundId)
  out.errorSoundId = pickOne(input.errorSoundId, ERROR_SOUND_OPTIONS, base.errorSoundId)
  out.questionSoundId = pickOne(input.questionSoundId, QUESTION_SOUND_OPTIONS, base.questionSoundId)
  out.listeningChapterEnd = pickOne(input.listeningChapterEnd, LISTENING_CHAPTER_END_OPTIONS, base.listeningChapterEnd)
  out.reviewSpeakingKey = pickOne(input.reviewSpeakingKey, REVIEW_SPEAKING_KEY_OPTIONS, base.reviewSpeakingKey)
  out.accentColor = pickOne(input.accentColor, ACCENT_COLOR_OPTIONS, base.accentColor)
  out.confettiStyle = pickOne(input.confettiStyle, CONFETTI_STYLE_OPTIONS, base.confettiStyle)
  out.recordVisualizerStyle = pickOne(input.recordVisualizerStyle, VISUALIZER_STYLE_OPTIONS, base.recordVisualizerStyle)
  out.speakVisualizerStyle = pickOne(input.speakVisualizerStyle, VISUALIZER_STYLE_OPTIONS, base.speakVisualizerStyle)
  out.syntaxColorScheme = pickOne(input.syntaxColorScheme, SYNTAX_COLOR_SCHEME_OPTIONS, base.syntaxColorScheme)
  out.practiceInputMode = pickOne(
    input.practiceInputMode,
    [
      { id: "auto" as const },
      { id: "soft" as const },
      { id: "hardware" as const },
    ],
    base.practiceInputMode,
  )

  for (const key of BOOLEAN_KEYS) {
    if (key in input && typeof input[key] === "boolean") out[key] = input[key]
  }
  for (const key of VOLUME_KEYS) {
    out[key] = clampNumber(input[key], 0, 1, base[key])
  }

  out.speechRate = SPEECH_RATES.includes(Number(input.speechRate) as (typeof SPEECH_RATES)[number])
    ? Number(input.speechRate)
    : base.speechRate
  out.fontSize = snap(input.fontSize, FONT_SIZE_RANGE)
  out.chineseFontSize = snap(input.chineseFontSize, CHINESE_FONT_SIZE_RANGE)
  out.courseImageScale = snap(input.courseImageScale, COURSE_IMAGE_SCALE_RANGE)
  out.syntaxFontScale = snap(input.syntaxFontScale, SYNTAX_FONT_SIZE_RANGE)
  out.syntaxBrightness = snap(input.syntaxBrightness, SYNTAX_BRIGHTNESS_RANGE)
  out.answerBlur = snap(input.answerBlur, ANSWER_BLUR_RANGE)
  out.answerRevealScale = snap(input.answerRevealScale, ANSWER_REVEAL_SCALE_RANGE)
  const hexRe = /^#[0-9a-fA-F]{6}$/
  out.answerRevealColor = typeof input.answerRevealColor === "string" && hexRe.test(input.answerRevealColor) ? input.answerRevealColor : ""
  out.customAnswerColor = typeof input.customAnswerColor === "string" && hexRe.test(input.customAnswerColor) ? input.customAnswerColor : ""
  out.customTextColor = typeof input.customTextColor === "string" && hexRe.test(input.customTextColor) ? input.customTextColor : ""
  out.customBgColor = typeof input.customBgColor === "string" && hexRe.test(input.customBgColor) ? input.customBgColor : ""
  out.toolbarDensity = input.toolbarDensity === "compact" ? "compact" : base.toolbarDensity
  out.autoRevealAfter = pickNumber(input.autoRevealAfter, VIDEO_AUTO_REVEAL_OPTIONS, base.autoRevealAfter)

  // 视频跟练：选项型只认白名单，数值型夹在区间里。
  out.videoLayout = pickOne(input.videoLayout, VIDEO_LAYOUT_OPTIONS, base.videoLayout)
  out.videoPauseAfter = pickNumber(input.videoPauseAfter, VIDEO_PAUSE_AFTER_OPTIONS, base.videoPauseAfter)
  out.videoAfterCorrect = pickNumber(
    input.videoAfterCorrect,
    [0, ...VIDEO_AFTER_CORRECT_OPTIONS] as const,
    base.videoAfterCorrect,
  )
  out.videoAutoRevealAfter = pickNumber(
    input.videoAutoRevealAfter,
    VIDEO_AUTO_REVEAL_OPTIONS,
    base.videoAutoRevealAfter,
  )
  out.videoShare = clampNumber(input.videoShare, 20, 60, base.videoShare)
  out.videoMaskTop = clampNumber(input.videoMaskTop, 0, 95, base.videoMaskTop)
  out.videoMaskHeight = clampNumber(input.videoMaskHeight, 2, 40, base.videoMaskHeight)
  out.videoRate = pickNumber(input.videoRate, VIDEO_SPEEDS, base.videoRate)
  out.videoRepeat = pickNumber(input.videoRepeat, VIDEO_REPEATS, base.videoRepeat)

  return out
}

/* ── 持久化 ──────────────────────────────────────────────────────────────── */

export const PRACTICE_SETTINGS_STORAGE_KEY = "tn_practice_settings"

/* ── 迁移 ────────────────────────────────────────────────────────────────── */

/**
 * 存储版本。只有「默认值变更需要改写老盘里的数据」时才升。
 *
 * v2（2026-11）：「答对后自动进入下一题」默认值由**开**改**关**。
 * 老用户盘里的 `puzzleAutoAdvance: true` 基本都不是主动选的 —— 开关上线时默认
 * 是开，只要存过一次设置，这个 true 就被顺带落盘了。所以升版时统一改回关，
 * 用户之后手动打开才会保留。
 */
export const PRACTICE_SETTINGS_VERSION = 2
const PRACTICE_SETTINGS_VERSION_KEY = "tn_practice_settings_v"

function readStoredSettingsVersion(): number {
  try {
    return Number(window.localStorage.getItem(PRACTICE_SETTINGS_VERSION_KEY)) || 0
  } catch {
    return 0
  }
}

/**
 * 把老盘里的设置迁到当前版本。返回迁移后的对象（需要时也会落盘）。
 * 只在客户端调用 —— `loadPracticeSettings` 之前已经拦掉 SSR。
 */
export function migratePracticeSettings(settings: PracticeSettings): PracticeSettings {
  const stored = readStoredSettingsVersion()
  if (stored >= PRACTICE_SETTINGS_VERSION) return settings
  // 未来加 v3/v4 时在这里按版本追加，别重排已有分支。
  const next: PracticeSettings = { ...settings, puzzleAutoAdvance: false }
  savePracticeSettings(next)
  return next
}

/** 读盘。SSR / 隐私模式 / 脏 JSON 一律回落默认值，绝不抛。 */
export function loadPracticeSettings(): PracticeSettings {
  if (typeof window === "undefined") return { ...DEFAULT_PRACTICE_SETTINGS }
  try {
    const raw = window.localStorage.getItem(PRACTICE_SETTINGS_STORAGE_KEY)
    if (!raw) return { ...DEFAULT_PRACTICE_SETTINGS }
    return migratePracticeSettings(normalizePracticeSettings(JSON.parse(raw)))
  } catch {
    return { ...DEFAULT_PRACTICE_SETTINGS }
  }
}

/** 写盘。跟 load 一样静默失败。 */
export function savePracticeSettings(settings: PracticeSettings): void {
  if (typeof window === "undefined") return
  try {
    window.localStorage.setItem(PRACTICE_SETTINGS_STORAGE_KEY, JSON.stringify(settings))
    // 版本随每次写入一起刷新：之后用户手动改过的值不会被再次迁移覆盖。
    window.localStorage.setItem(PRACTICE_SETTINGS_VERSION_KEY, String(PRACTICE_SETTINGS_VERSION))
  } catch {
    /* 配额满 / 隐私模式：只是不持久化 */
  }
}

/* ── 外部 store（useSyncExternalStore） ──────────────────────────────────
 *
 * 为什么需要这一层：设置只在客户端可读（localStorage），但首帧必须和 SSR 画成
 * 同一棵树，否则 hydration 会报不匹配。`useState(() => load())` 在渲染期读盘，
 * 服务端读不到、客户端读得到 —— 正是要避免的那种不一致。
 *
 * 走 `useSyncExternalStore` 就能「服务端快照恒为默认值、客户端首次订阅时换成
 * 真值」，和本页 sfx / 键盘皮肤用的是同一套办法。
 *
 * 快照必须是稳定引用：每次 getSnapshot 都新建对象会让 React 无限重渲染，
 * 所以这里缓存一份，只有 `writePracticeSettings` 才替换。
 */

let snapshot: PracticeSettings | null = null
const listeners = new Set<() => void>()

export function getPracticeSettingsSnapshot(): PracticeSettings {
  if (!snapshot) snapshot = loadPracticeSettings()
  return snapshot
}

/** 服务端渲染用的恒定快照 —— 必须和客户端的首帧默认值完全一致。 */
export function getPracticeSettingsServerSnapshot(): PracticeSettings {
  return DEFAULT_PRACTICE_SETTINGS
}

export function subscribePracticeSettings(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** 写入新设置：更新快照、落盘、通知所有订阅者。 */
export function writePracticeSettings(next: PracticeSettings): void {
  snapshot = next
  savePracticeSettings(next)
  for (const listener of listeners) listener()
}

/* ── 派生样式 ────────────────────────────────────────────────────────────── */

export function fontOption(fontFamily: FontFamilyId) {
  return FONT_OPTIONS.find((f) => f.id === fontFamily) ?? FONT_OPTIONS[0]
}

export function inputStyleLabel(inputStyle: InputStyleId): string {
  return INPUT_STYLE_OPTIONS.find((s) => s.id === inputStyle)?.label ?? "横线"
}

/** 练习页壳元素上要挂的 CSS 变量 —— 字号/字族/中文题字号都由它下发。 */
export function practiceStyleVars(settings: PracticeSettings): Record<string, string> {
  /**
   * 只下发「中文题目字号」与自定义主题强调色。
   *
   * 英文字号与字体族不走这里：它们由 `personalization`（个性化）统一写到壳上，
   * 两处都写会互相覆盖。中文题目在那套机制里没有对应变量，才单独开一个。
   * 倍数 0.8 是换算：原站默认 2 对应本页既有的 1.6rem，保持默认外观不变。
   */
  const vars: Record<string, string> = {
    "--practice-prompt-size": `${Math.round(settings.chineseFontSize * 0.8 * 100) / 100}rem`,
    "--syntax-font-scale": String(settings.syntaxFontScale),
    "--syntax-brightness": String(settings.syntaxBrightness),
    "--syntax-saturate": String(
      SYNTAX_COLOR_SCHEME_OPTIONS.find((o) => o.id === settings.syntaxColorScheme)?.saturate ?? 1,
    ),
    "--answer-blur": `${settings.answerBlur}px`,
    "--answer-reveal-scale": String(settings.answerRevealScale),
  }
  if (settings.accentColor !== "default") {
    const accent = ACCENT_COLOR_OPTIONS.find((o) => o.id === settings.accentColor)
    if (accent) {
      vars["--brand"] = accent.swatch
      vars["--brand-soft"] = `color-mix(in srgb, ${accent.swatch} 16%, transparent)`
      vars["--brand-border"] = `color-mix(in srgb, ${accent.swatch} 42%, transparent)`
    }
  }
  if (settings.customAnswerColor) vars["--practice-answer-color"] = settings.customAnswerColor
  if (settings.customTextColor) vars["--practice-text-color"] = settings.customTextColor
  if (settings.customBgColor) vars["--practice-bg-color"] = settings.customBgColor
  if (settings.answerRevealColor) vars["--answer-reveal-color"] = settings.answerRevealColor
  return vars
}

/* ── 颜色对比度（自定义颜色的可读性提示） ─────────────────────────────── */

function relativeLuminance(hex: string): number {
  const n = Number.parseInt(hex.slice(1), 16)
  const channel = (v: number) => {
    const c = v / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255)
}

/** WCAG 对比度（1–21）。非法色值返回 21，视为「无需提示」。 */
export function contrastRatio(a: string, b: string): number {
  const re = /^#[0-9a-fA-F]{6}$/
  if (!re.test(a) || !re.test(b)) return 21
  const la = relativeLuminance(a)
  const lb = relativeLuminance(b)
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
}

/** 未自定义时各主题下的页面底色 / 字色近似值，用于和自定义颜色比对。 */
export const THEME_BASE_COLORS = {
  dark: { bg: "#0f172a", text: "#e2e8f0" },
  light: { bg: "#f1f5f9", text: "#1e293b" },
} as const

/**
 * 自定义颜色的可读性问题（中文提示，空数组 = 没问题）。
 * 阈值 3：低于它时大号文字也难以辨认（WCAG 大字号 AA 线）。
 */
export function customColorWarnings(settings: PracticeSettings, theme: "dark" | "light"): string[] {
  const base = THEME_BASE_COLORS[theme]
  const bg = settings.customBgColor || base.bg
  const text = settings.customTextColor || base.text
  const out: string[] = []
  if ((settings.customBgColor || settings.customTextColor) && contrastRatio(bg, text) < 3) {
    out.push("字体颜色和背景颜色太接近，练习时会看不清字。")
  }
  if (settings.customAnswerColor && contrastRatio(bg, settings.customAnswerColor) < 3) {
    out.push("答题输入颜色和背景颜色太接近，打的字会看不清。")
  }
  if (settings.answerRevealColor && contrastRatio(theme === "dark" ? "#111827" : "#ffffff", settings.answerRevealColor) < 3) {
    out.push("答案文字颜色和答案浮层底色太接近，显示答案时会看不清。")
  }
  return out
}
