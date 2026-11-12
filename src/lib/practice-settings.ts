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

export type PracticeThemeId = "light" | "light-white" | "dark" | "dark-black"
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
export type SuccessSoundId = "bingo" | "classic"
export type ErrorSoundId = "ripple" | "soft"
export type QuestionSoundId = "next" | "ding"

export interface PracticeSettings {
  theme: PracticeThemeId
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
  showCourseImage: boolean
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
}

/* ── 选项表 ──────────────────────────────────────────────────────────────── */

export interface ChoiceOption<T extends string> {
  id: T
  label: string
}

/** 显示风格。`swatch` 是左上角色块，值与原站逐字节一致。 */
export const THEME_OPTIONS: Array<ChoiceOption<PracticeThemeId> & { group: "light" | "dark"; swatch: string }> = [
  { id: "light", label: "浅色标准", group: "light", swatch: "linear-gradient(160deg, #eff6ff, #ffffff)" },
  { id: "light-white", label: "浅色纯白", group: "light", swatch: "#ffffff" },
  { id: "dark", label: "深色标准", group: "dark", swatch: "linear-gradient(160deg, #0f1419, #0a0d12)" },
  { id: "dark-black", label: "深色纯黑", group: "dark", swatch: "#000000" },
]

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

/** 朗读语速。原站只认这五档，别的值一律回落 1。 */
export const SPEECH_RATES = [0.75, 0.9, 1, 1.1, 1.25] as const

export const KEYBOARD_SOUND_OPTIONS: Array<ChoiceOption<KeyboardSoundId>> = [
  { id: "sound1", label: "嘀嗒" },
  { id: "sound2", label: "青轴" },
  { id: "sound3", label: "轻音" },
  { id: "sound4", label: "清脆" },
]

export const SUCCESS_SOUND_OPTIONS: Array<ChoiceOption<SuccessSoundId>> = [
  { id: "bingo", label: "Bingo" },
  { id: "classic", label: "经典" },
]

export const ERROR_SOUND_OPTIONS: Array<ChoiceOption<ErrorSoundId>> = [
  { id: "ripple", label: "涟漪" },
  { id: "soft", label: "轻柔" },
]

export const QUESTION_SOUND_OPTIONS: Array<ChoiceOption<QuestionSoundId>> = [
  { id: "next", label: "风铃" },
  { id: "ding", label: "叮铃" },
]

/* ── 数值范围 ────────────────────────────────────────────────────────────── */

export const FONT_SIZE_RANGE = { min: 1.5, max: 5, step: 0.5, fallback: 3 }
export const CHINESE_FONT_SIZE_RANGE = { min: 1.25, max: 4, step: 0.25, fallback: 2 }
export const COURSE_IMAGE_SCALE_RANGE = { min: 50, max: 150, step: 5, fallback: 100 }

/** `courseImageScale` 的「自适应」哨兵值 —— 等于它就显示「自适应」而不是百分比。 */
export const COURSE_IMAGE_SCALE_AUTO = 100

/* ── 默认值 ──────────────────────────────────────────────────────────────── */

export const DEFAULT_PRACTICE_SETTINGS: PracticeSettings = {
  theme: "light",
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
  puzzleAutoAdvance: true,
  showCourseImage: true,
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
  "showCourseImage",
  "greenScreenSafe",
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

function pickOne<T extends string>(value: unknown, options: Array<{ id: T }>, fallback: T): T {
  const found = options.find((o) => o.id === value)
  return found ? found.id : fallback
}

/** 深色系主题判定 —— 面板的 dark 变体、练习页的壳 class 都靠它。 */
export function isDarkTheme(theme: PracticeThemeId): boolean {
  return theme === "dark" || theme === "dark-black"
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

  out.theme = pickOne(input.theme, THEME_OPTIONS, base.theme)
  out.voiceType = pickOne(input.voiceType, VOICE_OPTIONS, base.voiceType)
  out.fontFamily = pickOne(input.fontFamily, FONT_OPTIONS, base.fontFamily)
  out.inputStyle = pickOne(input.inputStyle, INPUT_STYLE_OPTIONS, base.inputStyle)
  out.compactLayout = pickOne(input.compactLayout, COMPACT_LAYOUT_OPTIONS, base.compactLayout)
  out.correctDisplayMode = pickOne(input.correctDisplayMode, CORRECT_DISPLAY_OPTIONS, base.correctDisplayMode)
  out.keyboardSoundId = pickOne(input.keyboardSoundId, KEYBOARD_SOUND_OPTIONS, base.keyboardSoundId)
  out.successSoundId = pickOne(input.successSoundId, SUCCESS_SOUND_OPTIONS, base.successSoundId)
  out.errorSoundId = pickOne(input.errorSoundId, ERROR_SOUND_OPTIONS, base.errorSoundId)
  out.questionSoundId = pickOne(input.questionSoundId, QUESTION_SOUND_OPTIONS, base.questionSoundId)

  for (const key of BOOLEAN_KEYS) {
    if (key in input) out[key] = Boolean(input[key])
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

  return out
}

/* ── 持久化 ──────────────────────────────────────────────────────────────── */

export const PRACTICE_SETTINGS_STORAGE_KEY = "tn_practice_settings"

/** 读盘。SSR / 隐私模式 / 脏 JSON 一律回落默认值，绝不抛。 */
export function loadPracticeSettings(): PracticeSettings {
  if (typeof window === "undefined") return { ...DEFAULT_PRACTICE_SETTINGS }
  try {
    const raw = window.localStorage.getItem(PRACTICE_SETTINGS_STORAGE_KEY)
    if (!raw) return { ...DEFAULT_PRACTICE_SETTINGS }
    return normalizePracticeSettings(JSON.parse(raw))
  } catch {
    return { ...DEFAULT_PRACTICE_SETTINGS }
  }
}

/** 写盘。跟 load 一样静默失败。 */
export function savePracticeSettings(settings: PracticeSettings): void {
  if (typeof window === "undefined") return
  try {
    window.localStorage.setItem(PRACTICE_SETTINGS_STORAGE_KEY, JSON.stringify(settings))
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

export function themeLabel(theme: PracticeThemeId): string {
  return THEME_OPTIONS.find((t) => t.id === theme)?.label ?? "浅色标准"
}

export function inputStyleLabel(inputStyle: InputStyleId): string {
  return INPUT_STYLE_OPTIONS.find((s) => s.id === inputStyle)?.label ?? "横线"
}

/** 练习页壳元素上要挂的 CSS 变量 —— 字号/字族/中文题字号都由它下发。 */
export function practiceStyleVars(settings: PracticeSettings): Record<string, string> {
  /**
   * 只下发「中文题目字号」。
   *
   * 英文字号与字体族不走这里：它们由 `personalization`（个性化）统一写到壳上，
   * 两处都写会互相覆盖。中文题目在那套机制里没有对应变量，才单独开一个。
   * 倍数 0.8 是换算：原站默认 2 对应本页既有的 1.6rem，保持默认外观不变。
   */
  return {
    "--practice-prompt-size": `${Math.round(settings.chineseFontSize * 0.8 * 100) / 100}rem`,
  }
}
